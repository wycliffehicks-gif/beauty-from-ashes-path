// Local receipts only. This checks the actual inputs for the private review
// path and the state carried between turns, never the quality of a model reply.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEPTH_CATALOG } from "../../../../../scripts/conversation-eval/depth-catalog";
import { CONVERSATION_POLICY_BLOCK } from "../policy";
import { DEPTH_POLICY_SHA256 } from "../service/depth-policy";
import { explicitTypedLimits, PRIVATE_LISTENING } from "../service/private-listening";
import { canContinueTypedHistory, COMPARISON_TYPED_VERSION } from "../service/typed-history";
import { SEMANTIC_FIXTURE_CASES } from "../service/semantic-fixtures";
import { serializeConversationGroundedPayload } from "../service/serialize";
import { describePrivateTypedWire } from "../service/openai-provider.server";
import type { ConversationProviderRequest } from "../service/provider";
import { ConversationService } from "../service/service";

const owner = "00000000-0000-4000-8000-000000000104";
const thread = "00000000-0000-4000-8000-000000000105";
const commit = { accept: () => true, apply() {} };
const response = { text: "Fictional receipt.", sourceIds: [], interpretation: null };

function localSession(calls: ConversationProviderRequest[], preference = false) {
  const s = new ConversationService({
    verifiedOwnerId: owner, privateTyped: true,
    provider: { async generate(request) { calls.push(request); return response; } },
  });
  s.ensureThread(thread, preference);
  return s;
}

describe("Listening instructions for the private owner screen", () => {
  it("pins the complete guide separately from the earlier evaluation and leaves the base intact", () => {
    expect(PRIVATE_LISTENING.policyBody.startsWith(CONVERSATION_POLICY_BLOCK)).toBe(true);
    expect(createHash("sha256").update(PRIVATE_LISTENING.policyBody).digest("hex"))
      .toBe(PRIVATE_LISTENING.policySha256);
    expect(PRIVATE_LISTENING.policySha256).not.toEqual(DEPTH_POLICY_SHA256);
    for (const example of DEPTH_CATALOG) {
      for (const message of example.turns) expect(PRIVATE_LISTENING.policyBody).not.toContain(message);
    }
  });

  it.each([...DEPTH_CATALOG, {
    caseId: "fresh",
    turns: [
      "I handed the garden keys back today. No advice, please.",
      "I thought it was the garden. Actually I miss having people who noticed if I wasn’t there.",
      "Can you help me put that into one sentence?",
      "That's enough. Let's stop here.",
    ],
  }])("rebuilds the sealed thread for every message in $caseId without importing an earlier case", async ({ turns }) => {
    const calls: ConversationProviderRequest[] = [];
    const expected: string[] = [];
    let state = localSession(calls).exportAuthority(thread);
    for (const [index, message] of turns.entries()) {
      const service = localSession(calls);
      service.restoreAuthority(structuredClone(state), thread);
      const turn = service.admitUserMessage(thread, "m-" + index, message);
      expect(await service.runTurn(thread, turn, commit)).toBe("committed");
      expect(calls).toHaveLength(index + 1);
      const req = calls[index];
      expect(req).toMatchObject(PRIVATE_LISTENING);
      expect(req.context.message).toBe(message);
      expect(req.history.map(h => h.text)).toEqual(expected);
      expect(req.fixture.caseId).toBeNull();
      expect(describePrivateTypedWire(req, {
        model: "gpt-6-luna", maxOutputTokens: 512, maxInputBytes: 12_000, deadlineMs: 20_000,
      })).not.toBeNull();
      expected.push(message, response.text);
      service.saveThread(thread);
      state = service.exportAuthority(thread);
      expect(state.record.events.map(e => e.text)).toEqual(expected);
    }
  });

  it("keeps all earlier refusal limits without granting permissions or inferring intent from examples", async () => {
    for (const example of SEMANTIC_FIXTURE_CASES) {
      const calls: ConversationProviderRequest[] = [];
      const service = localSession(calls);
      const turn = service.admitUserMessage(thread, example.id, example.text);
      await service.runTurn(thread, turn, commit);
      const request = calls[0];
      expect(request.fixture).toEqual({
        caseId: null, recallRequest: false, mockInterpretation: null, grantKind: null,
      });
      const payload = JSON.parse(serializeConversationGroundedPayload(request));
      expect(payload).toMatchObject({
        message: example.text, history: [], effectiveContext: [],
        restrictions: example.derivations.flatMap(d => d.kind === "restriction" ? d.add : []),
        spiritual: { prayerPermitted: false, scripturePermitted: false, devotionalContentPermitted: false },
      });
      expect(service.inspect(thread)).toMatchObject({ derived: [], grants: [] });
    }
  });

  it("keeps a narrower opt-out after reopening with the general setting on", async () => {
    const calls: ConversationProviderRequest[] = [];
    const first = localSession(calls, true);
    const text = "Please don’t give me prayer or Bible advice right now. I don’t want to make this into a lesson.";
    await first.runTurn(thread, first.admitUserMessage(thread, "one", text), commit);
    first.saveThread(thread);
    const second = localSession(calls);
    second.restoreAuthority(first.exportAuthority(thread), thread);
    second.discardThread(thread);
    second.openThread(thread);
    await second.runTurn(thread, second.admitUserMessage(thread, "two", "I miss being known."), commit);
    expect(calls).toHaveLength(2);
    for (const request of calls) {
      expect(request.context.spiritual).toMatchObject({ prayerPermitted: false, scripturePermitted: false });
      expect(request.context.restrictions).toEqual(["no-prayer", "no-bible", "no-advice"]);
    }
  });

  it.each([
    ["I'd like to leave prayer and Scripture out of this conversation today.", ["no-prayer", "no-bible"]],
    ["Please leave Scripture out of this conversation.", ["no-bible"]],
    ["Please leave advice out of this conversation.", ["no-advice"]],
    ["I don’t want advice in this conversation.", ["no-advice"]],
    ["She said, ‘I don’t want advice in this conversation.’", []],
    ["I don’t want advice about the appointment right now.", []],
    ["Please leave advice out of this conversation today.", []],
    ["Please leave prayer out of this conversation.", ["no-prayer"]],
    ["I wouldn't like to leave prayer and Scripture out of this conversation.", []],
    ["She said, ‘Please leave prayer out of this conversation.’", []],
  ] as const)("applies an explicit personal opt-out to this thread: %s", async (message, expected) => {
    const calls: ConversationProviderRequest[] = [];
    const service = localSession(calls, true);
    await service.runTurn(thread, service.admitUserMessage(thread, "first", message), commit);
    const resumed = localSession(calls);
    resumed.restoreAuthority(service.exportAuthority(thread), thread);
    const next = "I miss how we used to talk.";
    await resumed.runTurn(thread, resumed.admitUserMessage(thread, "second", next), commit);
    expect(calls.map(request => request.context.message)).toEqual([message, next]);
    for (const request of calls) {
      const payload = JSON.parse(serializeConversationGroundedPayload(request));
      expect(payload.restrictions).toEqual(expected);
      expect(payload.spiritual).toMatchObject({
        prayerPermitted: !expected.some(limit => limit === "no-prayer"),
        scripturePermitted: !expected.some(limit => limit === "no-bible"),
      });
    }
  });

  it("keeps the separately versioned comparison on its original restriction rules", () => {
    const message = "I'd like to leave prayer and Scripture out of this conversation today.";
    expect(explicitTypedLimits(message, COMPARISON_TYPED_VERSION)).toEqual([]);
    expect(explicitTypedLimits("I don't want advice in this conversation.", COMPARISON_TYPED_VERSION)).toEqual([]);
  });

  it("prevents a mock continuation, an incomplete pair and a mixed version from being used", async () => {
    const calls: ConversationProviderRequest[] = [];
    const privateService = localSession(calls);
    const first = privateService.admitUserMessage(thread, "one", "An ordinary message.");
    expect(() => privateService.admitUserMessage(thread, "two", "Still waiting.")).toThrow();
    await privateService.runTurn(thread, first, commit);
    const state = privateService.exportAuthority(thread);
    const [user, reply] = state.record.events;
    expect(canContinueTypedHistory([user, reply], true)).toBe(true);
    expect(canContinueTypedHistory([user, { ...reply, turnId: "different" }], true)).toBe(false);
    expect(canContinueTypedHistory([user, { ...reply, privateTypedVersion: "earlier" }], true)).toBe(false);
    expect(canContinueTypedHistory([user, { ...reply, status: "cancelled" }], true)).toBe(false);
    const mock = new ConversationService({ verifiedOwnerId: owner });
    mock.restoreAuthority(state, thread);
    expect(mock.inspect(thread)?.events.map(e => e.text)).toEqual([user.text, reply.text]);
    expect(() => mock.admitUserMessage(thread, "three", "Mock follow-up")).toThrow();
    expect(calls).toHaveLength(1);
  });

  it("requires an owner and separate provider and cannot combine with a rehearsal, voice or test sources", () => {
    const options = { verifiedOwnerId: owner, privateTyped: true, provider: { generate: async () => response } };
    expect(() => new ConversationService({ ...options, verifiedOwnerId: undefined })).toThrow();
    expect(() => new ConversationService({ ...options, provider: undefined })).toThrow();
    expect(() => new ConversationService({ ...options, freeTyping: true })).toThrow();
    expect(() => new ConversationService({ ...options, allowTestSources: true })).toThrow();
    expect(localSession([]).startVoice(thread)).toBeNull();
  });
});
