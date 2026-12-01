// The PostgreSQL engine and encrypted records are real. Auth sessions are local fixtures.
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
const functions = ["bfa_rr_save", "bfa_rr_get", "bfa_rr_list", "bfa_rr_delete"];
type Role = "service_role" | "anon" | "authenticated";
type Actor = { ownerId: string; authSessionId: string; expiresAt: number };

suite("private Return and Reflect SQL with a reopened on-disk database", () => {
  let dir: string;
  let db: PrivateSpendDatabase;
  let openDatabase: () => Promise<PrivateSpendDatabase>;
  let key: CryptoKey;
  const sql = async (file: string) => db.exec(await readFile(file, "utf8"));

  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(engine!).href);
    dir = await mkdtemp(path.join(tmpdir(), "bfa-saved-reflections-"));
    db = await PGlite.create({ dataDir: dir });
    await db.exec("CREATE DATABASE bfa_p5_offline_fixture");
    await db.close();
    openDatabase = () => PGlite.create({ dataDir: dir, database: "bfa_p5_offline_fixture" });
    db = await openDatabase();
    await sql("scripts/conversation-eval/p5-sql/bootstrap.sql");
    await sql("drizzle/migrations/0000_p3b_locked_conversation_foundation.sql");
    await db.exec(
      "CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, not_after timestamptz)",
    );
    await sql("docs/pilot/conversation/sql-drafts/return-and-reflect-saves.sql");
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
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

  // Validate named RPC arguments using PostgreSQL's real function signatures.
  function repository(actor: Actor) {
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
    const account = repository(actor);
    await account.save(id, firstEntry);
    await account.save(otherId, secondEntry);
    const stored = await db.query(
      "SELECT envelope FROM bfa_return_reflect.saved_reflections WHERE owner_id=$1 AND record_id=$2",
      [actor.ownerId, id],
    );
    expect(stored.rows[0].envelope).toEqual(expect.stringMatching(/^v1\./));
    expect(stored.rows[0].envelope).not.toContain(firstEntry.reading.text);
    await db.query("DELETE FROM auth.sessions WHERE id=$1", [actor.authSessionId]);
    await expect(account.list()).rejects.toThrow();
    await expect(account.reopen(id)).rejects.toThrow();
    await expect(account.remove(id)).rejects.toThrow();
    await expect(account.save(randomUUID(), firstEntry)).rejects.toThrow();
    await db.close();
    db = await openDatabase();
    const restored = repository(await login(actor.ownerId));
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
    const alice = repository(a),
      bob = repository(b);
    await alice.save(id, firstEntry);
    expect(await bob.list()).toEqual([]);
    expect(await bob.reopen(id)).toBeNull();
    expect(await bob.remove(id)).toBe(false);
    const mismatch = repository({ ...a, authSessionId: b.authSessionId });
    await expect(mismatch.reopen(id)).rejects.toThrow();
    await expect(mismatch.remove(id)).rejects.toThrow();
    await bob.save(id, secondEntry);
    expect(await bob.reopen(id)).toEqual(secondEntry);
    expect(await bob.remove(id)).toBe(true);
    expect(await alice.reopen(id)).toEqual(firstEntry);
  });

  it("rejects an expired token even when its matching session and admission are current", async () => {
    const actor = await login();
    const id = randomUUID();
    await repository(actor).save(id, firstEntry);
    const expired = repository({ ...actor, expiresAt: Date.now() - 1 });
    await expect(expired.reopen(id)).rejects.toThrow();
    await expect(expired.save(randomUUID(), secondEntry)).rejects.toThrow();
    await expect(expired.remove(id)).rejects.toThrow();
    expect(await repository(actor).reopen(id)).toEqual(firstEntry);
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
      account = repository(actor);
    await account.save(id, firstEntry);
    await db.query(update, [actor.ownerId]);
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

  it.each(["anon", "authenticated"] as const)(
    "keeps %s outside the storage table and RPCs",
    async (role) => {
      const { rows } = await db.query(
        "SELECT p.proname, has_function_privilege($1,p.oid,'execute') AS allowed FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY($2::text[])",
        [role, functions],
      );
      expect(rows).toHaveLength(functions.length);
      expect(rows.every((row) => row.allowed === false)).toBe(true);
      await expect(
        asRole(role, () => db.query("SELECT * FROM bfa_return_reflect.saved_reflections")),
      ).rejects.toMatchObject({ code: "42501" });
    },
  );
});
