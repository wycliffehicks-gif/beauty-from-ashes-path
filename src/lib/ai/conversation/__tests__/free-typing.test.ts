import { describe, expect, it, vi } from "vitest";
import { ConversationService } from "../service/service";
import { createFreeTypingRehearsal } from "../service/free-typing";
import { SEMANTIC_FIXTURE_CASES } from "../service/semantic-fixtures";
import type { ConversationProviderRequest } from "../service/provider";
import { serializeConversationGroundedPayload } from "../service/serialize";
import { DEPTH_POLICY_SHA256 } from "../service/depth-policy";

const response = { text: "Fictional reply.", sourceIds: [], interpretation: null };
const commit = { accept: () => true, apply: () => {} };

describe("Private free typing", () => {
  it("excludes every exact developer trigger, interpretation, source and permission while retaining the actual words", async () => {
    const calls: ConversationProviderRequest[] = [];
    const service = new ConversationService({
      freeTyping: true,
      provider: { async generate(request) { calls.push(request); return response; } },
    });
    service.ensureThread("test", false);
    for (const example of SEMANTIC_FIXTURE_CASES) {
      const turn = service.admitUserMessage("test", example.id, example.text);
      expect(await service.runTurn("test", turn, commit)).toBe("committed");
      const request = calls.at(-1)!;
      expect(request.context.message).toBe(example.text);
      expect(request.policySha256).toBe(DEPTH_POLICY_SHA256);
      expect(request.fixture).toEqual({ caseId: null, recallRequest: false, mockInterpretation: null, grantKind: null });
      const payload = JSON.parse(serializeConversationGroundedPayload(request));
      expect(payload).toMatchObject({
        sources: [], sharedExcerpts: [], effectiveContext: [],
        spiritual: { prayerPermitted: false, scripturePermitted: false, devotionalContentPermitted: false },
      });
    }
    expect(calls).toHaveLength(SEMANTIC_FIXTURE_CASES.length);
    expect(calls.at(-1)!.history.filter(h => h.role === "user").map(h => h.text))
      .toEqual(SEMANTIC_FIXTURE_CASES.slice(0,-1).map(e => e.text));
  });

  it("cannot import the ordinary preview, add private text, start voice or silently change spiritual preferences", () => {
    const previous = new ConversationService();
    previous.ensureThread("test", false);
    const service = new ConversationService({ freeTyping: true, provider: { generate: async () => response } });
    service.ensureThread("test", false);
    expect(() => service.restoreAuthority(previous.exportAuthority("test"), "test")).toThrow();
    expect(() => service.exportAuthority("test")).toThrow();
    expect(() => service.recordSharedExcerpt("test", "id", "secret", "rev", "now")).toThrow();
    expect(() => service.recordSharedTeaching("test", "id", "lesson", "text")).toThrow();
    expect(() => service.ensureThread("other", true)).toThrow();
    expect(() => service.setPreference("test", true)).toThrow();
    expect(() => service.saveThread("test")).toThrow();
    expect(service.startVoice("test")).toBeNull();
    expect(() => new ConversationService({ freeTyping: true })).toThrow();
  });

  it("stops a waiting provider and withholds its late result, even after a new thread reuses the name", async () => {
    let release!: () => void;
    let notify!: (signal: AbortSignal) => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<AbortSignal>(resolve => { notify = resolve; });
    const requests: ConversationProviderRequest[] = [];
    const service = new ConversationService({ freeTyping: true, provider: {
      async generate(req, signal) { requests.push(req); notify(signal); await gate; return response; },
    } });
    service.ensureThread("test", false);
    const turn = service.admitUserMessage("test", "first", "Leave this behind.");
    const apply = vi.fn();
    const pending = service.runTurn("test", turn, { ...commit, apply });
    const signal = await ready;
    service.cancelThread("test", "stop");
    expect(signal.aborted).toBe(true);
    expect(() => service.admitUserMessage("test", "next", "Another message")).toThrow();
    service.clearAll();
    service.ensureThread("test", false);
    release();
    expect(await pending).toBe("stale");
    expect(apply).not.toHaveBeenCalled();
    await service.runTurn("test", service.admitUserMessage("test", "new", "New thread"), commit);
    expect(requests[1].history).toEqual([]);
  });

  it("never includes an unanswered turn in a follow-up or retries it", async () => {
    const generate = vi.fn(async () => { throw new Error("Offline"); });
    const service = new ConversationService({ freeTyping: true, provider: { generate } });
    service.ensureThread("test", false);
    const id = service.admitUserMessage("test","one","This should not carry over.");
    await service.runTurn("test", id, commit);
    expect(await service.runTurn("test", id, commit)).toBe("stale");
    expect(() => service.admitUserMessage("test","two","Another turn")).toThrow();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("keeps each browser rehearsal separate and closes on stop", async () => {
    const session = createFreeTypingRehearsal();
    expect(await session.send("  ")).toEqual({ kind: "invalid" });
    expect(await session.send("a".repeat(4001))).toEqual({ kind: "invalid" });
    const first = session.send("A fictional note from the bus.");
    expect(await session.send("duplicate")).toEqual({ kind: "busy" });
    expect(await first).toMatchObject({ kind: "reply", text: expect.stringContaining("first message") });
    expect(await session.send("The fare went up.")).toMatchObject({ kind: "reply", text: expect.stringContaining("1 earlier message") });
    const pending = session.send("Stop now");
    session.end();
    expect(await pending).toEqual({ kind: "closed" });
    expect(await session.send("new")).toEqual({ kind: "closed" });
    const fresh = createFreeTypingRehearsal();
    expect(await fresh.send("new")).toMatchObject({ kind: "reply", text: expect.stringContaining("first message") });
    fresh.end();
  });
});
