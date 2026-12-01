import { getFirstJourneyDay } from "@/content/first-journey";
import { dayNumberFromId } from "@/content/journey";
import { resolveSavedAiPresentation } from "@/lib/ai/journey-ai-store";
import { presentationAnswers } from "./presentation-answers";
import { answersForDay, type JourneyProgress } from "./progress";
import { resolveReflection } from "./reflection-restore";

export interface ReadingPresentation {
  hydrated: boolean;
  showSpiritual: boolean;
}

/** Resolve a finished day's current reading for display or export without saving or generating. */
export function readCompletedDayReflection(
  progress: JourneyProgress,
  dayId: string,
  presentation: ReadingPresentation,
) {
  if (!progress.completedDays.includes(dayId)) return null;
  const dayNumber = dayNumberFromId(dayId);
  const day = dayNumber ? getFirstJourneyDay(dayNumber) : undefined;
  if (!day) return null;

  const codedAnswers = answersForDay(progress, day);
  const answers = presentationAnswers(day, codedAnswers, presentation);
  const ai = resolveSavedAiPresentation({
    day: day.day,
    answerMeaningVersion: day.answerMeaningVersion,
    answers: codedAnswers,
    spiritual: presentation.showSpiritual,
  }, presentation.hydrated);
  if (ai?.mode === "ai") {
    return { day, answers, reflection: ai.stored?.text ?? "", isAi: true, aiMissing: !ai.stored };
  }

  const { text } = resolveReflection(day, answers, {
    text: progress.reflections[dayId],
    snapshot: progress.reflectionSnapshots?.[dayId],
  });
  return { day, answers, reflection: text, isAi: false, aiMissing: false };
}
