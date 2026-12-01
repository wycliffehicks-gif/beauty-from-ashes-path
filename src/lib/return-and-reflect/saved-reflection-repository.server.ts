import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { PrivateTypedRequestAuth } from "@/lib/ai/conversation/staging/private-typed-auth.server";
import { normalizeSavedReflection, openSavedReflection, sealSavedReflection } from "./saved-reflection.server";

type Rpc = (
  name: "bfa_rr_save" | "bfa_rr_get" | "bfa_rr_list" | "bfa_rr_delete",
  args: Record<string, string>,
) => PromiseLike<{ data: unknown; error: unknown }>;

const recordIdSchema = z.string().uuid().refine(id => id === id.toLowerCase());
const listing = z.array(z.object({
  record_id: recordIdSchema,
  saved_at: z.string().datetime({ offset: true }),
}));
const unavailable = () => new Error("Saved reflections are unavailable.");

/** A request-owned adapter. The caller provides verified request Auth and a server-side RPC client. */
export function createSavedReflectionRepository({
  auth, key, rpc,
}: { auth: PrivateTypedRequestAuth; key: CryptoKey; rpc: Rpc }) {
  const { ownerId, authSessionId } = auth.initialAuth;

  async function verify() {
    const live = await auth.readAuth();
    if (!live || live.ownerId !== ownerId || live.authSessionId !== authSessionId) throw unavailable();
    return live;
  }

  async function call(name: Parameters<Rpc>[0], recordId?: string, envelope?: string) {
    try {
      const live = await verify();
      const args: Record<string, string> = {
        p_owner: live.ownerId, p_session: live.authSessionId,
        p_token_expires_at: new Date(live.expiresAt).toISOString(),
      };
      if (recordId !== undefined) args.p_record = recordIdSchema.parse(recordId);
      if (envelope !== undefined) args.p_envelope = envelope;
      const { data, error } = await rpc(name, args);
      if (error) throw unavailable();
      return data;
    } catch {
      throw unavailable();
    }
  }

  async function reopen(recordId: string) {
    const sealed = await call("bfa_rr_get", recordId);
    if (sealed === null) return null;
    if (typeof sealed !== "string") throw unavailable();
    const entry = await openSavedReflection(key, ownerId, recordId, sealed);
    await verify();
    return entry;
  }

  return {
    async save(recordId: string, input: unknown) {
      await verify();
      const entry = normalizeSavedReflection(input);
      const sealed = await sealSavedReflection(key, ownerId, recordId, entry);
      const created = await call("bfa_rr_save", recordId, sealed);
      if (created === true) return;

      // An acknowledged or lost first save may already hold the same content under
      // a different random IV. Never overwrite the first save or revive a deletion.
      if (created === false) {
        const saved = await reopen(recordId);
        if (saved && JSON.stringify(saved) === JSON.stringify(entry)) return;
      }
      throw unavailable();
    },
    reopen,
    async list() {
      const result = listing.safeParse(await call("bfa_rr_list"));
      if (!result.success) throw unavailable();
      await verify();
      return result.data.map(row => ({ recordId: row.record_id, savedAt: row.saved_at }));
    },
    async remove(recordId: string) {
      const removed = await call("bfa_rr_delete", recordId);
      if (typeof removed !== "boolean") throw unavailable();
      return removed;
    },
  };
}
