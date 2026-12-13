import { getFirstJourneyDay } from "@/content/first-journey";
import { getPractice } from "@/content/practices";
import type { CheckIn } from "./model";

// This path has no progress, journal, account or provider input. Select existing
// standalone passages, never answer a journey question on the visitor's behalf.
export function writtenVisit({ feeling, preference, showSpiritual }: CheckIn) {
  const beginning = getFirstJourneyDay(1);
  const noticing = getFirstJourneyDay(2);
  const naming = getFirstJourneyDay(3);
  const compassion = getFirstJourneyDay(7);
  if (!beginning || !noticing || !naming || !compassion) return null;

  const named = naming.questions.find((q) => q.id === "carrying")?.echo?.byOption;
  const opening = {
    Anxious: noticing.arrive.purpose,
    Low: beginning.reflection.sections.find((s) => s.id === "care")?.unanswered,
    Lonely: named?.loneliness,
    Tired: noticing.reflection.sections.find((s) => s.from === "load")?.lines?.tiredness,
    Grieving: named?.grief,
    Stuck: getFirstJourneyDay(5)?.arrive.lead,
    "Not sure": beginning.questions.find((q) => q.id === "state")?.echo?.byOption.unsure,
  }[feeling];

  const practices = getFirstJourneyDay(9)?.practise.route?.reflectionByOption;
  const expression = feeling === "Grieving" ? practices?.lament : practices?.unsent;
  // Keep the original limit on what to bring to mind alongside the invitation.
  const limit = expression?.steps[1];
  const invitation = expression?.steps[3];
  const questions = {
    Understanding: getFirstJourneyDay(10)?.questions.find((q) => q.id === "unfinished")?.prompt,
    Steadiness: compassion.questions.find((q) => q.id === "need")?.prompt,
    "Room for a feeling": limit && invitation ? `${limit}\n${invitation}` : undefined,
    "A next step": naming.step.prompt,
  };
  const prompt = preference ? questions[preference] : beginning.practise.reflection.steps[2];
  const next = beginning.reflection.sections.find((s) => s.id === "next")?.lines;
  const closing = {
    Understanding: naming.reflection.closing,
    Steadiness: noticing.arrive.settle?.[2],
    "Room for a feeling": expression?.steps[5],
    "A next step": feeling === "Tired" ? next?.care : next?.return,
  };
  const ending = preference ? closing[preference] : next?.prepare;
  if (!opening || !prompt || !ending) return null;

  const practiceId = preference === "Steadiness" ? "pause-and-ground"
    : preference === "A next step" ? "start-where-you-are"
    : feeling === "Grieving" ? "lament"
    : feeling === "Lonely" ? "reach-toward-safe-connection"
    : null;
  const source = feeling === "Grieving" ? naming : beginning;
  return {
    opening, prompt, ending,
    practice: practiceId ? getPractice(practiceId) : undefined,
    spiritual: showSpiritual === true ? source.practise.spiritual : undefined,
  };
}

// Export only the three visible passages. No form data or optional devotional.
export function writtenVisitText(visit: NonNullable<ReturnType<typeof writtenVisit>>) {
  return ["Beauty from Ashes · Return and Reflect", visit.opening, visit.prompt, visit.ending].join("\n\n");
}
