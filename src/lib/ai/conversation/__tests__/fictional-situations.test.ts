// The browser rehearsal is local. These separate checks run the same fictional
// lines through the private owner profile with a local receipt instead of AI.
import { describe, expect, it } from "vitest";
import { FICTIONAL_SITUATIONS } from "../../../../components/conversation-preview/fictional-situations";
import { ConversationService } from "../service/service";
import { describePrivateTypedWire } from "../service/openai-provider.server";
import type { ConversationProviderRequest } from "../service/provider";
import { PRIVATE_LISTENING } from "../service/private-listening";
import { serializeConversationGroundedPayload } from "../service/serialize";

describe("Fictional relationship situations", () => {
  it.each([...FICTIONAL_SITUATIONS])("uses only submitted words in $id", async ({ turns, title }) => {
    const calls: ConversationProviderRequest[] = [];
    const service = new ConversationService({
      privateTyped: true,
      verifiedOwnerId: "00000000-0000-4000-8000-000000000104",
      provider: { async generate(req) {
        calls.push(req);
        return { text: "Local receipt " + calls.length, sourceIds: [], interpretation: null };
      } },
    });
    const thread = "00000000-0000-4000-8000-000000000105";
    service.ensureThread(thread, false);
    const history: string[] = [];
    for (const [i, message] of turns.entries()) {
      const turn = service.admitUserMessage(thread, "m-" + i, message);
      const status = await service.runTurn(thread, turn, { accept: () => true, apply() {} });
      expect(status).toBe("committed");
      expect(calls).toHaveLength(i + 1);
      const req = calls[i];
      expect(req).toMatchObject(PRIVATE_LISTENING);
      expect(req.context.message).toBe(message);
      expect(req.history.map(event => event.text)).toEqual(history);
      expect(req.fixture.caseId).toBeNull();
      expect(req.context.spiritual.devotionalContentPermitted).toBe(false);
      expect(req.effective).toEqual([]);
      expect(describePrivateTypedWire(req, {
        model: "gpt-6-luna", maxOutputTokens: 512, maxInputBytes: 12_000, deadlineMs: 20_000,
      })).not.toBeNull();
      const text = JSON.stringify(JSON.parse(serializeConversationGroundedPayload(req)));
      expect(text).not.toContain(title);
      for (const future of turns.slice(i + 1)) expect(text).not.toContain(future);
      history.push(message, "Local receipt " + calls.length);
    }
  });
});
