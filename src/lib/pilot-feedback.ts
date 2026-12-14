export const feedbackRecipient = "wycliffe.hicks@gmail.com";
export const feedbackSubject = "Beauty from Ashes Pilot Feedback";

export const feedbackQuestions = [
  {
    id: "area",
    prompt: "Which part are you commenting on?",
    options: ["The ten-day journey", "A practice", "Return and Reflect", "The whole app"],
  },
  {
    id: "heard",
    prompt: "Did the words help you feel heard?",
    options: ["Yes", "In part", "No", "Not sure"],
  },
  {
    id: "pace",
    prompt: "How did the pace feel?",
    options: ["Too slow", "About right", "Too fast"],
  },
  {
    id: "choice",
    prompt: "Did you feel free to pause, skip a question or stop?",
    options: ["I did", "Sometimes", "I felt pressured", "I couldn’t tell"],
  },
  {
    id: "change",
    prompt: "What would have helped most?",
    options: ["Clearer instructions", "Easier navigation", "More choice", "Clearer privacy information", "A technical fix"],
  },
] as const;

export type FeedbackChoices = Partial<Record<(typeof feedbackQuestions)[number]["id"], string>>;

// Use the fixed options themselves, never interpolate values from the caller.
export function previewFeedback(choices: FeedbackChoices) {
  const lines: string[] = [];
  for (const question of feedbackQuestions) {
    const answer = question.options.find((option) => option === choices[question.id]);
    if (answer) lines.push(`${question.prompt}\n${answer}`);
  }
  if (!lines.length) return null;
  const body = lines.join("\n\n");
  const href = `mailto:${feedbackRecipient}?subject=${encodeURIComponent(feedbackSubject)}&body=${encodeURIComponent(body.replaceAll("\n", "\r\n"))}`;
  return { body, href };
}
