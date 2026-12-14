// An owner can rehearse sending, stopping and starting fresh without signing in.
// This factory cannot select or accept a live transport, credentials or past text.
import { CONVERSATION_MESSAGE_MAX_CHARS } from "../contract";
import { ConversationService } from "./service";

type Result =
  | { kind: "closed" | "busy" | "invalid" | "unavailable" }
  | { kind: "reply"; text: string };

export function createFreeTypingRehearsal() {
  const storeId = "typing-rehearsal";
  let closed = false;
  let busy = false;
  let sequence = 0;
  const service = new ConversationService({
    freeTyping: true,
    provider: {
      async generate(request, signal) {
        if (signal.aborted) throw new Error("Stopped");
        await new Promise<void>((resolve, reject) => {
          const cancel = () => {
            clearTimeout(timer);
            reject(new Error("Stopped"));
          };
          const timer = setTimeout(() => {
            signal.removeEventListener("abort", cancel);
            resolve();
          }, 400);
          signal.addEventListener("abort", cancel, { once: true });
        });
        const earlier = request.history.filter((entry) => entry.role === "user").length;
        return {
          text: earlier === 0
            ? "Test receipt. This is your first message."
            : "Test receipt. This includes " + earlier + (earlier === 1 ? " earlier message" : " earlier messages") + " from you.",
          sourceIds: [],
          interpretation: null,
        };
      },
    },
  });
  service.ensureThread(storeId, false);

  function end() {
    if (closed) return;
    closed = true;
    service.clearAll();
  }

  async function send(message: string): Promise<Result> {
    if (closed) return { kind: "closed" };
    if (busy) return { kind: "busy" };
    if (typeof message !== "string" || !message.trim() || message.length > CONVERSATION_MESSAGE_MAX_CHARS) {
      return { kind: "invalid" };
    }
    busy = true;
    try {
      const turn = service.admitUserMessage(storeId, "draft-" + ++sequence, message);
      let receipt = "";
      const result = await service.runTurn(storeId, turn, {
        accept: () => !closed,
        apply(outcome) {
          if (outcome.ok) receipt = outcome.text;
        },
      });
      if (closed) return { kind: "closed" };
      if (result === "committed" && receipt) return { kind: "reply", text: receipt };
    } catch {
      if (closed) return { kind: "closed" };
    } finally {
      busy = false;
    }
    end();
    return { kind: "unavailable" };
  }
  return Object.freeze({ send, end });
}
