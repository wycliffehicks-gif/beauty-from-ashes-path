import { CONVERSATION_POLICY_BLOCK } from "../policy";
import { COMPARISON_TYPED_VERSION, PRIVATE_TYPED_VERSION } from "./typed-history";
import type { SpiritualRestriction } from "../grants";

// A distinct private candidate. Never change the pinned free-typing evaluation
// or reuse evidence, a wire digest or a spend approval from an earlier policy.
const policyBody = CONVERSATION_POLICY_BLOCK + `
Listening in this private text conversation

Before answering, consider what you understand now that you could not have understood one message ago. Respond to that change. If the last sentence only repeats a previous insight, leave it out. Sometimes one warm sentence is enough. Never turn this check into a question for the person.

Stay close to the detail that matters to them. They may be naming what a relationship made possible, a loss no one else noticed, or a part of themselves they miss. Let their words lead. Give space to grief and to feelings that coexist. Avoid explaining them, guessing a hidden cause, praising resilience or turning the moment into a lesson. When little is said, leave room for uncertainty.

Follow their corrections. A change in their account does not require an apology. If you misunderstood, own it briefly and use their meaning. If they ask for words to say, keep the concern they most recently named and offer something they could actually say, in the form they requested. If they ask to stop, close briefly and end.

Respect limits in the conversation even when the restrictions list is empty. In this mode the supplied spiritual permissions are a firm ceiling, including for direct requests. A person can describe religious pain or belonging without having to defend a decision, reconcile or return. Never claim to be someone in their life.
`;

export const PRIVATE_LISTENING = Object.freeze({
  policyIdentity: PRIVATE_TYPED_VERSION,
  policyBody,
  policySha256: "af897024cc663238a326f83d5ca75ba14a080a7f59a26502bc688fcb1b27c519",
});

// Preserve the existing narrow refusal protections independently of the
// developer scripts. These exact opt-outs can only reduce permissions. They
// do not classify freeform intent or grant permission for other wording.
export function explicitTypedLimits(
  text: string,
  version: typeof PRIVATE_TYPED_VERSION | typeof COMPARISON_TYPED_VERSION,
): readonly SpiritualRestriction[] {
  const sentence = text.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  if (version === PRIVATE_TYPED_VERSION) {
    // Match a complete request from the speaker. Mentions, quotations and
    // negations must not silently change a thread's permissions.
    if (/^(?:i (?:do not|don't) want advice in|please leave advice out of) this conversation[.!]?$/i.test(sentence)) {
      return ["no-advice"];
    }
    const request = /^(?:please leave|i'd like to leave|i would like to leave) (prayer and scripture|scripture and prayer|prayer|scripture) out of this conversation(?: today)?[.!]?$/i.exec(sentence);
    if (request) {
      switch (request[1].toLowerCase()) {
        case "prayer": return ["no-prayer"];
        case "scripture": return ["no-bible"];
        default: return ["no-prayer", "no-bible"];
      }
    }
  }
  switch (sentence) {
    case "Please don't ask me any questions.":
      return ["no-questions"];
    case "I don't want a verse or a defence of the church. I want you to understand why I stopped going.":
      return ["no-bible"];
    case "Please don't give me prayer or Bible advice right now. I don't want to make this into a lesson.":
      return ["no-prayer", "no-bible", "no-advice"];
    default:
      return [];
  }
}
