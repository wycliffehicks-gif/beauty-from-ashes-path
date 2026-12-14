// Real service assembly with a local receipt provider only. These tests
// check input, history and permissions, never live model quality.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ADDITIONAL_STORIES } from "../../../../../scripts/conversation-eval/comparison-catalog";
import { LISTENING_V3 } from "../../../../../scripts/conversation-eval/listening-v3";
import { FICTIONAL_SITUATIONS } from "../../../../components/conversation-preview/fictional-situations";
import { CONVERSATION_POLICY_BLOCK } from "../policy";
import { describePrivateTypedWire } from "../service/openai-provider.server";
import type { ConversationProviderRequest } from "../service/provider";
import {
  buildConversationInstructions, CONVERSATION_TRANSPORT_FORMAT_NOTE,
  serializeConversationGroundedPayload,
} from "../service/serialize";
import { PRIVATE_LISTENING as original } from "../service/private-listening";
import { ConversationService, EVALUATION_FIXTURE_OWNER_ID } from "../service/service";

const stories = [
  ...FICTIONAL_SITUATIONS,
  ...ADDITIONAL_STORIES,
];

describe("Listening v3 offline comparison", () => {
  it("keeps the underlying policy, has a distinct hash and includes no case text", async () => {
    expect(original.policyIdentity).toBe("bfa-private-typed-listening-v2");
    expect(original.policySha256).not.toBe(LISTENING_V3.policySha256);
    expect(LISTENING_V3.policyBody.startsWith(CONVERSATION_POLICY_BLOCK)).toBe(true);
    expect(createHash("sha256").update(LISTENING_V3.policyBody).digest("hex")).toBe(LISTENING_V3.policySha256);
    for (const story of stories) for (const line of story.turns) {
      expect(LISTENING_V3.policyBody).not.toContain(line);
    }
  });

  it.each(stories)("prepares $id in order with no future messages or borrowed context", async story => {
    const requests: ConversationProviderRequest[] = [];
    const service = new ConversationService({
      verifiedOwnerId: EVALUATION_FIXTURE_OWNER_ID,
      comparisonV3: LISTENING_V3,
      provider: { async generate(request) {
        requests.push(request);
        return { text: "Offline receipt " + requests.length, sourceIds: [], interpretation: null };
      } },
    });
    await service.ready();
    const thread = "fictional-" + story.id;
    service.ensureThread(thread, false);
    const prior: string[] = [];
    for (const [i, message] of story.turns.entries()) {
      const turn = service.admitUserMessage(thread, "example-" + i, message);
      expect(await service.runTurn(thread, turn, { accept: () => true, apply() {} })).toBe("committed");
      expect(requests).toHaveLength(i + 1);
      const req = requests[i];
      expect(req).toMatchObject(LISTENING_V3);
      expect(buildConversationInstructions(req)).toBe(
        LISTENING_V3.policyBody + "\n\n" + CONVERSATION_TRANSPORT_FORMAT_NOTE,
      );
      const payload = JSON.parse(serializeConversationGroundedPayload(req));
      expect(payload).toMatchObject({
        message, policyIdentity: LISTENING_V3.policyIdentity, effectiveContext: [], sources: [], sharedExcerpts: [],
        spiritual: { devotionalContentPermitted: false, prayerPermitted: false, scripturePermitted: false },
      });
      expect(payload.history.map((entry: { text: string }) => entry.text)).toEqual(prior);
      if (story.id === "quiet" && i > 0) expect(payload.restrictions).toContain("no-questions");
      expect(describePrivateTypedWire(req, {
        model: "gpt-6-luna", maxOutputTokens: 512, maxInputBytes: 12000, deadlineMs: 20000,
      })).not.toBeNull();
      prior.push(message, "Offline receipt " + (i + 1));
    }
  });
});
