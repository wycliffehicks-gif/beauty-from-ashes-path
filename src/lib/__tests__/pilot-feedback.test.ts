import { describe, expect, it } from "vitest";
import { feedbackQuestions, previewFeedback } from "../pilot-feedback";

describe("private pilot feedback", () => {
  it("does not create a preview for untouched, skipped or unrecognised answers", () => {
    expect(previewFeedback({})).toBe(null);
    expect(previewFeedback({ area: "", heard: "", pace: "", choice: "", change: "" })).toBe(null);
    expect(previewFeedback({ area: "About right", pace: "Too fast\r\nBcc: nobody@example.invalid" })).toBe(null);
  });

  it("includes only fixed answers, in question order, in the visible preview", () => {
    const choices = {
      change: "Clearer instructions",
      area: "Return and Reflect",
      heard: "",
      pace: "PRIVATE_NOTE",
      email: "private@example.invalid",
      history: ["EARLIER_ANSWER"],
    };
    const preview = previewFeedback(choices);
    expect(preview).toBe(
      "Which part are you commenting on?\nReturn and Reflect\n\nWhat would have helped most?\nClearer instructions",
    );
  });

  it("allows each option on its own and leaves out every other question", () => {
    for (const { id, prompt, options } of feedbackQuestions) {
      for (const option of options) {
        const preview = previewFeedback({ [id]: option });
        expect(preview).toBe(`${prompt}\n${option}`);
      }
    }
  });
});
