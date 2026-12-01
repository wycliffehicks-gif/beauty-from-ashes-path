// Real PostgreSQL, pgcrypto and encrypted envelopes. Auth sessions and the Vault API are disposable fixtures.
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SavedReflection } from "../model";
import type { PrivateSpendDatabase } from "@/lib/ai/conversation/__tests__/private-typed-spend-fixture";
import { createSavedReflectionRepository } from "../saved-reflection-repository.server";

const engine = process.env.BFA_PGLITE_MODULE;
const suite = engine ? describe : describe.skip;
const firstEntry: SavedReflection = {
  checkIn: { feeling: "Tired", preference: null, showSpiritual: false },
  reading: { text: "Fictional reading about pausing.", question: "A fictional question?" },
  closing: { text: "Fictional closing." },
};
const secondEntry: SavedReflection = {
  ...firstEntry,
  closing: { text: "Another fictional closing." },
};
const functions = [
  "bfa_rr_save",
  "bfa_rr_get",
  "bfa_rr_list",
  "bfa_rr_delete",
  "bfa_rr_owner_key",
  "bfa_rr_sample_status",
];
const migrationFile = "drizzle/migrations/0012_install_private_reflection_saves.sql";
type Role = "service_role" | "anon" | "authenticated";
type Actor = { ownerId: string; authSessionId: string; expiresAt: number };

suite("private Return and Reflect SQL with a reopened on-disk database", () => {
  let dir: string;
  let db: PrivateSpendDatabase;
  let openDatabase: () => Promise<PrivateSpendDatabase>;
  let migration: string;
  const sql = async (file: string) => db.exec(await readFile(file, "utf8"));

  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(engine!).href);
    const { pgcrypto } = await import(
      /* @vite-ignore */ pathToFileURL(path.join(path.dirname(engine!), "contrib/pgcrypto.js")).href
    );
    dir = await mkdtemp(path.join(tmpdir(), "bfa-saved-reflections-"));
    db = await PGlite.create({ dataDir: dir });
    await db.exec("CREATE DATABASE bfa_p5_offline_fixture");
    await db.close();
    openDatabase = () =>
      PGlite.create({ dataDir: dir, database: "bfa_p5_offline_fixture", extensions: { pgcrypto } });
    db = await openDatabase();
    await sql("scripts/conversation-eval/p5-sql/bootstrap.sql");
    await sql("drizzle/migrations/0000_p3b_locked_conversation_foundation.sql");
    await db.exec(
      "CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, not_after timestamptz)",
    );
    // Match the hosted Vault signatures without connecting to or emulating production encryption at rest.
    await db.exec(`
      CREATE SCHEMA extensions;
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
      CREATE SCHEMA vault;
      CREATE TABLE vault.secrets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, secret text NOT NULL);
      CREATE VIEW vault.decrypted_secrets AS SELECT id, name, secret AS decrypted_secret FROM vault.secrets;
      CREATE FUNCTION vault.create_secret(text,text,text,uuid) RETURNS uuid LANGUAGE sql AS $$
        INSERT INTO vault.secrets (secret,name) VALUES ($1,$2) RETURNING id;
      $$;
      INSERT INTO vault.secrets(name, secret) VALUES ('other_fixture', 'unrelated fixture');
    `);
    migration = await readFile(migrationFile, "utf8");
    await db.exec(`BEGIN;
${migration}
COMMIT;`);
  }, 60_000);

  afterAll(async () => {
    try {
      if (db && !db.closed) await db.close();
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  async function login(ownerId: string = randomUUID()): Promise<Actor> {
    const authSessionId = randomUUID();
    await db.query("INSERT INTO auth.sessions (id, user_id) VALUES ($1,$2)", [
      authSessionId,
      ownerId,
    ]);
    await db.query(
      `INSERT INTO public.bfa_p3b_staging_accounts (user_id, admitted, expires_at)
      VALUES ($1,true,now()+interval '1 hour') ON CONFLICT (user_id) DO NOTHING`,
      [ownerId],
    );
    return { ownerId, authSessionId, expiresAt: Date.now() + 3_600_000 };
  }

  async function asRole<T>(role: Role, run: () => Promise<T>) {
    await db.exec(`SET ROLE ${role}`);
    try {
      return await run();
    } finally {
      await db.exec("RESET ROLE");
    }
  }

  async function deriveKey(actor: Actor) {
    const { rows } = await asRole("service_role", () =>
      db.query(
        "SELECT public.bfa_rr_owner_key(p_owner => $1, p_session => $2, p_token_expires_at => $3) AS value",
        [actor.ownerId, actor.authSessionId, new Date(actor.expiresAt).toISOString()],
      ),
    );
    const hex = rows[0].value;
    if (typeof hex !== "string" || !/^[0-9a-f]{64}$/.test(hex))
      throw Error("Invalid fixture owner key");
    return crypto.subtle.importKey(
      "raw",
      Uint8Array.from(Buffer.from(hex, "hex")),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  }

  // Validate named RPC arguments using PostgreSQL's real function signatures.
  function repository(actor: Actor, key: CryptoKey) {
    const auth = () => ({ ...actor, verifiedAt: Date.now() });
    return createSavedReflectionRepository({
      key,
      auth: { initialAuth: auth(), readAuth: async () => auth() },
      async rpc(name, args) {
        if (!functions.includes(name)) throw Error("Unexpected RPC");
        const entries = Object.entries(args);
        if (entries.some(([arg]) => !/^[a-z_]+$/.test(arg)))
          throw Error("Invalid fixture argument");
        const parameters = entries.map(([arg], i) => `${arg} => $${i + 1}`).join(",");
        try {
          const data = await asRole("service_role", async () => {
            const call = `public.${name}(${parameters})`;
            const query =
              name === "bfa_rr_list"
                ? `SELECT to_jsonb(item) AS value FROM ${call} AS item`
                : `SELECT ${call} AS value`;
            const { rows } = await db.query(
              query,
              entries.map(([, val]) => val),
            );
            return name === "bfa_rr_list" ? rows.map((row) => row.value) : rows[0].value;
          });
          return { data, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
    });
  }

  it("restores the explicitly saved entry after sign-out, engine restart and a new owner session", async () => {
    const actor = await login();
    const id = randomUUID(),
      otherId = randomUUID();
    const account = repository(actor, await deriveKey(actor));
    await account.save(id, firstEntry);
    await account.save(otherId, secondEntry);
    const stored = await db.query(
      "SELECT envelope FROM bfa_return_reflect.saved_reflections WHERE owner_id=$1 AND record_id=$2",
      [actor.ownerId, id],
    );
    expect(stored.rows[0].envelope).toEqual(expect.stringMatching(/^v1\./));
    expect(stored.rows[0].envelope).not.toContain(firstEntry.reading.text);
    await db.query("DELETE FROM auth.sessions WHERE id=$1", [actor.authSessionId]);
    await expect(deriveKey(actor)).rejects.toMatchObject({ code: "42501" });
    await expect(account.list()).rejects.toThrow();
    await expect(account.reopen(id)).rejects.toThrow();
    await expect(account.remove(id)).rejects.toThrow();
    await expect(account.save(randomUUID(), firstEntry)).rejects.toThrow();
    await db.close();
    db = await openDatabase();
    const nextSession = await login(actor.ownerId);
    // Reapplying the deployment must preserve the original key and all encrypted entries.
    await db.exec(`BEGIN;
${migration}
COMMIT;`);
    const restored = repository(nextSession, await deriveKey(nextSession));
    const metadata = await db.query(
      "SELECT count(*) AS n FROM vault.secrets WHERE name IN ('other_fixture', 'bfa_return_reflect_root_v1')",
    );
    expect(metadata.rows).toEqual([{ n: 2 }]);
    const ids = (await restored.list()).map((item) => item.recordId);
    expect(ids.sort()).toEqual([id, otherId].sort());
    expect(await restored.reopen(id)).toEqual(firstEntry);
    await restored.save(id, firstEntry);
    await expect(restored.save(id, secondEntry)).rejects.toThrow();
    expect(await restored.remove(id)).toBe(true);
    expect(await restored.remove(id)).toBe(true);
    await expect(restored.save(id, firstEntry)).rejects.toThrow();
    expect(await restored.reopen(id)).toBeNull();
    expect(await restored.reopen(otherId)).toEqual(secondEntry);
    expect((await restored.list()).map((item) => item.recordId)).toEqual([otherId]);
    expect(
      (
        await db.query(
          "SELECT envelope IS NULL AND deleted_at IS NOT NULL AS cleared FROM bfa_return_reflect.saved_reflections WHERE owner_id=$1 AND record_id=$2",
          [actor.ownerId, id],
        )
      ).rows,
    ).toEqual([{ cleared: true }]);
  }, 30_000);

  it("separates two admitted owners and denies an owner paired with someone else's session", async () => {
    const a = await login(),
      b = await login(),
      id = randomUUID();
    const aliceKey = await deriveKey(a);
    const bobKey = await deriveKey(b);
    const alice = repository(a, aliceKey),
      bob = repository(b, bobKey);
    await alice.save(id, firstEntry);
    expect(await bob.list()).toEqual([]);
    expect(await bob.reopen(id)).toBeNull();
    expect(await bob.remove(id)).toBe(false);
    // Even with the same owner and ID passed to the AES-GCM reader, the other key cannot decrypt.
    await expect(repository(a, bobKey).reopen(id)).rejects.toThrow();
    const wrongSession = { ...a, authSessionId: b.authSessionId };
    await expect(deriveKey(wrongSession)).rejects.toMatchObject({ code: "42501" });
    const mismatch = repository(wrongSession, aliceKey);
    await expect(mismatch.reopen(id)).rejects.toThrow();
    await expect(mismatch.remove(id)).rejects.toThrow();
    await bob.save(id, secondEntry);
    expect(await bob.reopen(id)).toEqual(secondEntry);
    expect(await bob.remove(id)).toBe(true);
    expect(await alice.reopen(id)).toEqual(firstEntry);
  });

  it("keeps a deleted sample completed across sign-ins and separate from another owner's status", async () => {
    const actor = await login();
    const other = await login();
    const id = randomUUID();
    const sampleStatus = async (who: Actor) => {
      const { rows } = await asRole("service_role", () =>
        db.query(
          "SELECT public.bfa_rr_sample_status(p_owner => $1, p_session => $2, p_token_expires_at => $3, p_record => $4) AS status",
          [who.ownerId, who.authSessionId, new Date(who.expiresAt).toISOString(), id],
        ),
      );
      return rows[0].status;
    };
    const account = repository(actor, await deriveKey(actor));
    expect(await sampleStatus(actor)).toBe("absent");
    await account.save(id, firstEntry);
    expect(await sampleStatus(actor)).toBe("present");
    expect(await sampleStatus(other)).toBe("absent");
    await account.remove(id);
    await db.query("DELETE FROM auth.sessions WHERE id=$1", [actor.authSessionId]);
    await expect(sampleStatus(actor)).rejects.toMatchObject({ code: "42501" });
    expect(await sampleStatus(await login(actor.ownerId))).toBe("deleted");
    expect(await sampleStatus(other)).toBe("absent");
  });

  it("rejects an expired token even when its matching session and admission are current", async () => {
    const actor = await login();
    const id = randomUUID();
    const key = await deriveKey(actor);
    await repository(actor, key).save(id, firstEntry);
    const expiredToken = { ...actor, expiresAt: Date.now() - 1 };
    await expect(deriveKey(expiredToken)).rejects.toMatchObject({ code: "42501" });
    const expired = repository(expiredToken, key);
    await expect(expired.reopen(id)).rejects.toThrow();
    await expect(expired.save(randomUUID(), secondEntry)).rejects.toThrow();
    await expect(expired.remove(id)).rejects.toThrow();
    expect(await repository(actor, key).reopen(id)).toEqual(firstEntry);
  });

  it.each([
    [
      "revoked admission",
      "UPDATE public.bfa_p3b_staging_accounts SET admitted=false WHERE user_id=$1",
    ],
    [
      "expired admission",
      "UPDATE public.bfa_p3b_staging_accounts SET expires_at=now() WHERE user_id=$1",
    ],
    ["expired session", "UPDATE auth.sessions SET not_after=now() WHERE user_id=$1"],
  ])("denies each operation after %s", async (_label, update) => {
    const actor = await login(),
      id = randomUUID(),
      account = repository(actor, await deriveKey(actor));
    await account.save(id, firstEntry);
    await db.query(update, [actor.ownerId]);
    await expect(deriveKey(actor)).rejects.toMatchObject({ code: "42501" });
    await expect(account.list()).rejects.toThrow();
    await expect(account.reopen(id)).rejects.toThrow();
    await expect(account.remove(id)).rejects.toThrow();
    await expect(account.save(randomUUID(), secondEntry)).rejects.toThrow();
    expect(
      (
        await db.query(
          "SELECT count(*) AS n FROM bfa_return_reflect.saved_reflections WHERE owner_id=$1 AND deleted_at IS NULL",
          [actor.ownerId],
        )
      ).rows[0].n,
    ).toBe(1);
  });

  it.each([
    ["missing pinned root", "DELETE FROM vault.secrets WHERE name='bfa_return_reflect_root_v1'"],
    ["missing pin", "DELETE FROM bfa_return_reflect.key_binding"],
    [
      "malformed root",
      "UPDATE vault.secrets SET secret='fixture' WHERE name='bfa_return_reflect_root_v1'",
    ],
    [
      "browser-readable vault",
      "GRANT USAGE ON SCHEMA vault TO anon; GRANT SELECT ON vault.decrypted_secrets TO anon",
    ],
  ])("refuses to install over %s", async (_case, change) => {
    await db.exec("BEGIN");
    try {
      await db.exec(change);
      await expect(db.exec(migration)).rejects.toThrow(/Private reflection key/);
    } finally {
      await db.exec("ROLLBACK");
    }
  });

  it.each(["anon", "authenticated"] as const)(
    "keeps %s outside the storage table and RPCs",
    async (role) => {
      const { rows } = await db.query(
        "SELECT p.proname, has_function_privilege($1,p.oid,'execute') AS allowed FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY($2::text[])",
        [role, functions],
      );
      expect(rows).toHaveLength(functions.length);
      expect(rows.every((row) => row.allowed === false)).toBe(true);
      for (const relation of [
        "bfa_return_reflect.saved_reflections",
        "bfa_return_reflect.key_binding",
        "vault.decrypted_secrets",
      ]) {
        await expect(
          asRole(role, () => db.query(`SELECT 1 FROM ${relation} LIMIT 0`)),
        ).rejects.toMatchObject({ code: "42501" });
      }
    },
  );
});
