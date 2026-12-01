import { expect, it, vi } from "vitest";
import { privateSavedWalkthroughInput } from "../private-saved-walkthrough-input";
import { runSavedWalkthrough } from "../private-saved-walkthrough.server";
import { sealSavedReflection } from "../saved-reflection.server";

const privateOrigin = "https://preview--beauty-from-ashes-path.lovable.app";
const publicOrigin = "https://beauty-from-ashes-path.lovable.app";
const owner = "c5c76fff-74b4-4ade-9d9b-4d050f986d9a";
const session = "db10173e-11eb-4e24-86fb-6d1207291345";
const failure = "The private saved sample is unavailable.";
const fictionalKey = "08".repeat(32);
type Action = Parameters<typeof runSavedWalkthrough>[3];

function identity(sub = owner, sessionId = session) {
  const claims = { sub, session_id: sessionId, exp: Math.floor(Date.now() / 1000) + 600 };
  const getClaims = vi.fn(async () => ({ data: { claims }, error: null }));
  const getUser = vi.fn(async () => ({ data: { user: { id: sub } }, error: null }));
  const client = { auth: { getClaims, getUser } } as unknown as Parameters<
    typeof runSavedWalkthrough
  >[1];
  return { client, claims, getClaims, getUser };
}

function request(host = privateOrigin, headerOverrides: Record<string, string> = {}) {
  return new Request(host + "/_serverFn/test", {
    method: "POST",
    headers: {
      origin: host,
      authorization: "Bearer fake.test.token",
      "x-bfa-saved-session": session,
      ...headerOverrides,
    },
  });
}

function storage() {
  const rows = new Map<string, string | null>();
  const rpc = vi.fn(async (name: string, args: Record<string, string>) => {
    const row = args.p_owner + "/" + args.p_record;
    let data: unknown;
    switch (name) {
      case "bfa_rr_owner_key":
        data = fictionalKey;
        break;
      case "bfa_rr_sample_status":
        data = !rows.has(row) ? "absent" : rows.get(row) === null ? "deleted" : "present";
        break;
      case "bfa_rr_save":
        data = !rows.has(row);
        if (data) rows.set(row, args.p_envelope);
        break;
      case "bfa_rr_get":
        data = rows.get(row) ?? null;
        break;
      case "bfa_rr_delete":
        data = rows.has(row);
        if (data) rows.set(row, null);
        break;
      default:
        throw new Error("Unexpected operation");
    }
    return { data, error: null };
  });
  const run = (
    action: Action,
    who = identity(),
    req = request(privateOrigin, { "x-bfa-saved-session": who.claims.session_id }),
  ) => runSavedWalkthrough(req, who.client, who.claims, action, rpc);
  return { run, rpc, rows };
}

it("recovers just the fictional sample in a new verified session, then permanently deletes it", async () => {
  const { run, rpc, rows } = storage();
  rows.set(owner + "/unrelated-record", "untouched");
  expect(await run("list")).toEqual({
    status: "absent",
    sample: expect.objectContaining({
      reading: expect.objectContaining({
        text: "Fictional sample: Riley paused for one quiet minute before an appointment.",
      }),
    }),
  });
  expect(await run("save")).toEqual({ status: "saved" });
  expect(await run("save")).toEqual({ status: "saved" });

  const returning = identity(owner, "a190a6ef-0e2d-435c-b953-ead43032991c");
  expect(await run("list", returning)).toEqual({ status: "present" });
  expect(await run("open", returning)).toEqual({
    status: "opened",
    entry: {
      checkIn: { feeling: "Not sure", preference: null, showSpiritual: false },
      reading: {
        text: "Fictional sample: Riley paused for one quiet minute before an appointment.",
        question: "What did Riley notice?",
      },
      closing: { text: "Fictional sample: Riley chose to pause again tomorrow." },
    },
  });
  const otherOwner = identity(
    "81aa5b70-e9a8-4797-a741-43813be78cf9",
    "417858a6-e7db-41a7-bbdc-f95b7e709103",
  );
  expect(await run("open", otherOwner)).toEqual({ status: "absent" });
  expect(await run("delete", otherOwner)).toEqual({ status: "absent" });
  expect(await run("delete", returning)).toEqual({ status: "deleted" });
  expect(await run("list", identity(owner, "55d3cb96-6db7-4c09-bf82-b0f6311cf78a"))).toEqual({
    status: "deleted",
  });
  for (const action of ["open", "delete"] as const) {
    expect(await run(action, returning)).toEqual({ status: "absent" });
  }
  await expect(run("save", returning)).rejects.toThrow(failure);
  expect(rows.get(owner + "/unrelated-record")).toBe("untouched");
  const storageCalls = rpc.mock.calls.filter(([name]) => name !== "bfa_rr_owner_key");
  expect(new Set(storageCalls.map(([, args]) => args.p_record)).size).toBe(1);
  expect(rpc.mock.calls.some(([name]) => name === "bfa_rr_list")).toBe(false);
  for (const [name, args] of rpc.mock.calls) {
    expect(args).toHaveProperty("p_token_expires_at");
    if (name === "bfa_rr_save") expect(args.p_envelope).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
  }
});

it("checks the actual host, origin, bearer, verified user and originating login before any private RPC", async () => {
  const { rpc, run } = storage();
  const who = identity();
  for (const req of [
    request(publicOrigin, {
      "x-forwarded-host": new URL(privateOrigin).host,
      origin: privateOrigin,
    }),
    request(privateOrigin, { origin: publicOrigin }),
    request(privateOrigin, { authorization: "" }),
    request(privateOrigin, { "x-bfa-saved-session": "" }),
    request(privateOrigin, { "x-bfa-saved-session": owner }),
  ]) {
    await expect(run("open", who, req)).rejects.toThrow(failure);
  }
  who.getUser.mockResolvedValueOnce({ data: { user: { id: session } }, error: null });
  await expect(run("open", who)).rejects.toThrow(failure);
  expect(rpc).not.toHaveBeenCalled();
});

it("refuses a session change after key acquisition and conceals key-service failures", async () => {
  const { rpc, run, rows } = storage();
  const who = identity();
  rpc.mockImplementationOnce(async () => {
    who.getClaims.mockResolvedValue({
      data: { claims: { ...who.claims, session_id: owner } },
      error: null,
    });
    return { data: fictionalKey, error: null };
  });
  await expect(run("save", who)).rejects.toThrow(failure);
  rpc.mockResolvedValueOnce({ data: "private malformed key material", error: null });
  await expect(run("open")).rejects.toThrow(failure);
  rpc.mockRejectedValueOnce(new Error("private SQL diagnostic"));
  await expect(run("open")).rejects.toThrow(failure);
  rpc.mockResolvedValueOnce({ data: "unknown status value", error: null });
  await expect(run("list")).rejects.toThrow(failure);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([
    "bfa_rr_owner_key",
    "bfa_rr_owner_key",
    "bfa_rr_owner_key",
    "bfa_rr_sample_status",
  ]);
  expect(rows.size).toBe(0);
});

it("never returns or deletes other content even if the reserved identifier collides", async () => {
  const { rpc, run, rows } = storage();
  await run("save");
  const record = rpc.mock.calls.find(([name]) => name === "bfa_rr_save")![1].p_record;
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(fictionalKey, "hex"),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const unrelated = await sealSavedReflection(key, owner, record, {
    checkIn: { feeling: "Low", preference: null, showSpiritual: false },
    reading: { text: "Different fictional content.", question: "What changed?" },
    closing: { text: "End." },
  });
  rows.set(owner + "/" + record, unrelated);
  for (const action of ["open", "list", "delete", "save"] as const) {
    await expect(run(action)).rejects.toThrow(failure);
  }
  expect(rows.get(owner + "/" + record)).toBe(unrelated);
  expect(rpc.mock.calls.some(([name]) => name === "bfa_rr_delete")).toBe(false);
});

it("accepts only one action and no browser-supplied content, identity, or identifiers", () => {
  expect(privateSavedWalkthroughInput.parse({ action: "save" })).toEqual({ action: "save" });
  for (const field of ["recordId", "text", "entry", "ownerId", "key", "session"]) {
    expect(
      privateSavedWalkthroughInput.safeParse({ action: "save", [field]: "untrusted" }).success,
    ).toBe(false);
  }
  expect(privateSavedWalkthroughInput.safeParse({ action: "send" }).success).toBe(false);
});
