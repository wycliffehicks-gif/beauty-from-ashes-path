import "@tanstack/react-start/server-only";
import { Buffer } from "node:buffer";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isPrivateProjectPreview } from "@/lib/ai/conversation/staging/private-preview-origin";
import {
  createPrivateTypedRequestAuth,
  readPrivateTypedBearer,
} from "@/lib/ai/conversation/staging/private-typed-auth.server";
import type { SavedReflection } from "./model";
import type {
  SavedWalkthroughAction,
  SavedWalkthroughResult,
} from "./private-saved-walkthrough-input";
import { createSavedReflectionRepository } from "./saved-reflection-repository.server";

// The database keys records by (owner, record). This ID is reserved for one fictional
// rehearsal per owner. A deleted sample retains its tombstone across future sessions.
const sampleRecordId = "f1bcdb2e-32e0-4c0f-a8de-b238aef88903";
const sample: SavedReflection = {
  checkIn: { feeling: "Not sure", preference: null, showSpiritual: false },
  reading: {
    text: "Fictional sample: Riley paused for one quiet minute before an appointment.",
    question: "What did Riley notice?",
  },
  closing: { text: "Fictional sample: Riley chose to pause again tomorrow." },
};

type AuthClient = Parameters<typeof createPrivateTypedRequestAuth>[0];
type RepositoryRpc = Parameters<typeof createSavedReflectionRepository>[0]["rpc"];
type WalkthroughRpc = (
  name: Parameters<RepositoryRpc>[0] | "bfa_rr_owner_key" | "bfa_rr_sample_status",
  args: Record<string, string>,
) => ReturnType<RepositoryRpc>;

const serviceRpc: WalkthroughRpc = (name, args) =>
  supabaseAdmin.rpc(name as never, args as never).retry(false);
const unavailable = () => new Error("The private saved sample is unavailable.");

export async function runSavedWalkthrough(
  request: Request,
  client: AuthClient,
  claims: unknown,
  action: SavedWalkthroughAction,
  rpc: WalkthroughRpc = serviceRpc,
): Promise<SavedWalkthroughResult> {
  try {
    if (!isPrivateProjectPreview(request.url)) throw unavailable();
    const origin = request.headers.get("origin");
    if (origin !== null && origin !== new URL(request.url).origin) throw unavailable();

    const token = readPrivateTypedBearer(request.headers);
    if (!token) throw unavailable();
    const auth = await createPrivateTypedRequestAuth(client, claims, token);
    if (!auth || request.headers.get("x-bfa-saved-session") !== auth.initialAuth.authSessionId) {
      throw unavailable();
    }

    const { ownerId, authSessionId, expiresAt } = auth.initialAuth;
    const access = {
      p_owner: ownerId,
      p_session: authSessionId,
      p_token_expires_at: new Date(expiresAt).toISOString(),
    };
    if (action === "list") {
      const status = await rpc("bfa_rr_sample_status", { ...access, p_record: sampleRecordId });
      if (status.error || !(await auth.readAuth())) throw unavailable();
      if (status.data === "absent") return { status: "absent", sample };
      if (status.data === "deleted") return { status: "deleted" };
      if (status.data !== "present") throw unavailable();
    }

    const { data, error } = await rpc("bfa_rr_owner_key", access);
    if (error || typeof data !== "string" || !/^[0-9a-f]{64}$/.test(data)) throw unavailable();
    const key = await crypto.subtle.importKey("raw", Buffer.from(data, "hex"), "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    const repo = createSavedReflectionRepository({ auth, key, rpc });
    if (action === "save") {
      await repo.save(sampleRecordId, sample);
      return { status: "saved" };
    }

    // Even the list operation is a lookup of just the rehearsal record.
    const entry = await repo.reopen(sampleRecordId);
    if (!entry) return { status: action === "list" ? "deleted" : "absent" };
    if (JSON.stringify(entry) !== JSON.stringify(sample)) throw unavailable();
    switch (action) {
      case "list":
        return { status: "present" };
      case "open":
        return { status: "opened", entry };
      case "delete":
        return { status: (await repo.remove(sampleRecordId)) ? "deleted" : "absent" };
    }
  } catch {
    throw unavailable();
  }
}
