// Offline checks for draft integrity and isolation. No responses are generated.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { COMPARISON_CATALOG } from "../../../../../scripts/conversation-eval/comparison-catalog";
import { LISTENING_V3 } from "../../../../../scripts/conversation-eval/listening-v3";
import { LISTENING_V4 } from "../../../../../scripts/conversation-eval/listening-v4";
import { CONVERSATION_POLICY_BLOCK } from "../policy";
import { PRIVATE_LISTENING } from "../service/private-listening";
import { ConversationService, EVALUATION_FIXTURE_OWNER_ID } from "../service/service";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

describe("Listening v4 offline review", () => {
  it("preserves the base policy and keeps both comparison texts independently pinned", () => {
    expect(LISTENING_V4.policyBody.startsWith(CONVERSATION_POLICY_BLOCK)).toBe(true);
    expect(digest(LISTENING_V3.policyBody)).toBe(LISTENING_V3.policySha256);
    expect(digest(LISTENING_V4.policyBody)).toBe(LISTENING_V4.policySha256);
    expect(Object.isFrozen(LISTENING_V4)).toBe(true);
    for (const previous of [PRIVATE_LISTENING, LISTENING_V3]) {
      expect(LISTENING_V4.policyIdentity).not.toBe(previous.policyIdentity);
      expect(LISTENING_V4.policySha256).not.toBe(previous.policySha256);
    }
  });

  it("contains no test messages from the comparison catalog", () => {
    for (const story of COMPARISON_CATALOG) {
      for (const message of story.turns) expect(LISTENING_V4.policyBody).not.toContain(message);
    }
  });

  it("rejects the draft even with the v3 identity and digest on an eligible fixture", async () => {
    const fixture = {
      verifiedOwnerId: EVALUATION_FIXTURE_OWNER_ID,
      provider: { async generate(): Promise<never> { throw new Error("Unexpected dispatch"); } },
    };
    const control = new ConversationService({ ...fixture, comparisonV3: LISTENING_V3 });
    await control.ready();
    expect(() => new ConversationService({ ...fixture, comparisonV3: LISTENING_V4 })).toThrow();
    expect(() => new ConversationService({
      ...fixture, comparisonV3: { ...LISTENING_V3, policyBody: LISTENING_V4.policyBody },
    })).toThrow();
  });
});
