import { expect, it, vi } from "vitest";
import { createSavedReflectionRepository } from "../saved-reflection-repository.server";

const ownerId = "aa9fe2a7-36be-4c39-bc2f-6442850cc1e2";
const sessionId = "059c16c3-7965-4f42-b264-3d4112fb4ea8";
const recordId = "d47e73a5-0976-4a7a-af4e-6840961d0fae";
const entry = {
  checkIn: { feeling: "Tired", preference: null, showSpiritual: false },
  reading: { text: "A fictional reading.", question: "What do you notice?" },
  closing: { text: "A fictional closing." },
};

async function setup() {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const initialAuth = { ownerId, authSessionId: sessionId, verifiedAt: Date.now(), expiresAt: Date.now() + 60000 };
  const readAuth = vi.fn(async (): Promise<typeof initialAuth | null> => initialAuth);
  let firstEnvelope: string | null = null;
  const rpc = vi.fn(async (name: string, args: Record<string, string>) => {
    let data: unknown;
    if (name === "bfa_rr_save") {
      data = firstEnvelope === null;
      firstEnvelope ??= args.p_envelope;
    } else if (name === "bfa_rr_get") {
      data = firstEnvelope;
    } else if (name === "bfa_rr_list") {
      data = firstEnvelope ? [{ record_id: recordId, saved_at: "2026-12-01T10:00:00+00:00" }] : [];
    } else {
      data = true;
    }
    return { data, error: null as unknown };
  });
  const repository = createSavedReflectionRepository({ key, auth: { initialAuth, readAuth }, rpc });
  return { readAuth, rpc, repository, initialAuth };
}

it("retries the same stable record after a lost acknowledgement without replacing it", async () => {
  const { repository, rpc, initialAuth } = await setup();
  const execute = rpc.getMockImplementation()!;
  rpc.mockImplementationOnce(async (name, args) => {
    await execute(name, args);
    throw new Error("fictional private diagnostics");
  });
  await expect(repository.save(recordId, entry)).rejects.toThrow("Saved reflections are unavailable.");
  await repository.save(recordId, entry);
  const writes = rpc.mock.calls.filter(([name]) => name === "bfa_rr_save");
  expect(writes).toHaveLength(2);
  expect(writes[0][1].p_envelope).not.toEqual(writes[1][1].p_envelope);
  expect(writes[0][1]).toMatchObject({ p_owner: ownerId, p_session: sessionId,
    p_record: recordId, p_token_expires_at: new Date(initialAuth.expiresAt).toISOString() });
  await expect(repository.save(recordId, { ...entry, closing: { text: "Different." } })).rejects.toThrow();
  expect(await repository.reopen(recordId)).toEqual(entry);
  expect(await repository.list()).toEqual([{ recordId, savedAt: "2026-12-01T10:00:00+00:00" }]);
});

it("checks request identity anew for each operation and releases no reading after a session change", async () => {
  const { repository, readAuth, rpc, initialAuth } = await setup();
  await repository.save(recordId, entry);
  readAuth.mockResolvedValueOnce(initialAuth).mockResolvedValueOnce({ ...initialAuth, authSessionId: recordId });
  await expect(repository.reopen(recordId)).rejects.toThrow();
  readAuth.mockResolvedValue(null);
  rpc.mockClear();
  await expect(repository.save(recordId, entry)).rejects.toThrow();
  await expect(repository.list()).rejects.toThrow();
  await expect(repository.reopen(recordId)).rejects.toThrow();
  await expect(repository.remove(recordId)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});

it("does not accept a failed read, unknown save outcome or a malformed listing as success", async () => {
  const { repository, rpc } = await setup();
  rpc.mockResolvedValueOnce({ data: null, error: new Error("fictional sensitive detail") });
  await expect(repository.reopen(recordId)).rejects.toThrow("Saved reflections are unavailable.");
  rpc.mockResolvedValueOnce({ data: null, error: null });
  await expect(repository.save(recordId, entry)).rejects.toThrow();
  rpc.mockResolvedValueOnce({ data: [{ record_id: null }], error: null });
  await expect(repository.list()).rejects.toThrow();
});
