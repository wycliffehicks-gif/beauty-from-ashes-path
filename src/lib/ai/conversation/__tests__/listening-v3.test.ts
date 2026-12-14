// Request checks only. No model, stored transcript, credential, grant or call.
// The isolated test substitutes just the listening instructions. The actual
// service still assembles the message, restrictions and same-thread history.
// It creates no saved state and does not migrate the owner's v2 history.
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { LISTENING_V3 } from "../../../../../scripts/conversation-eval/listening-v3";
import { FICTIONAL_SITUATIONS } from "../../../../components/conversation-preview/fictional-situations";
import { CONVERSATION_POLICY_BLOCK } from "../policy";
import { describePrivateTypedWire } from "../service/openai-provider.server";
import type { ConversationProviderRequest } from "../service/provider";
import {
  buildConversationInstructions, CONVERSATION_TRANSPORT_FORMAT_NOTE,
  serializeConversationGroundedPayload,
} from "../service/serialize";
import { ConversationService } from "../service/service";

vi.mock("../service/private-listening", async importOriginal => {
  const original = await importOriginal<typeof import("../service/private-listening")>();
  const candidate = await import("../../../../../scripts/conversation-eval/listening-v3");
  return { ...original, PRIVATE_LISTENING: candidate.LISTENING_V3 };
});

const stories = [
  ...FICTIONAL_SITUATIONS,
  {
    id: "weekends", title: "Saturdays",
    turns: [
      "I still wake up early to make breakfast for my uncle. He died in January.",
      "Those mornings meant a lot to me. I liked getting the pancakes just right.",
      "No advice, please. I just wanted to say that out loud.",
    ],
  },
  {
    id: "rehearsals", title: "Sharing the work",
    turns: [
      "I keep having to set up for choir rehearsals.",
      "Actually, everyone sets up. What wears me out is assigning each person a job.",
      "Give me one sentence asking a friend to coordinate the setup next month.",
    ],
  },
  {
    id: "change", title: "A new home",
    turns: [
      "I chose to move closer to family. I still look for my old neighbours.",
      "They always asked my opinion. Here I feel like the new person.",
      "Can we talk about what I miss about myself?",
    ],
  },
  {
    id: "quiet", title: "Being included",
    turns: [
      "I get invited out, but sometimes I just want someone to sit quietly with me.",
      "Please don't ask me any questions.",
      "That's plenty for today. Let's stop.",
    ],
  },
];

describe("Listening v3 offline comparison", () => {
  it("keeps the underlying policy, has a distinct hash and includes no case text", async () => {
    const { PRIVATE_LISTENING: original } = await vi.importActual<typeof import("../service/private-listening")>(
      "../service/private-listening",
    );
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
      verifiedOwnerId: "fictional-review-owner",
      privateTyped: true,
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
