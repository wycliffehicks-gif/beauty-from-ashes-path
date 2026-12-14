import { describe, expect, it } from "vitest";
import { feedbackQuestions, previewFeedback } from "../pilot-feedback";

describe("private pilot feedback", () => {
  it("does not offer a draft for untouched, skipped or unrecognised answers", () => {
    expect(previewFeedback({})).toBe(null);
    expect(previewFeedback({ area: "", heard: "", pace: "", choice: "", change: "" })).toBe(null);
    expect(previewFeedback({ area: "About right", pace: "Too fast\r\nBcc: nobody@example.invalid" })).toBe(null);
  });

  it("includes only fixed answers, in question order, in the visible preview and email", () => {
    const choices = {
      change: "Clearer instructions",
      area: "Return and Reflect",
      heard: "",
      pace: "PRIVATE_NOTE",
      email: "private@example.invalid",
      history: ["EARLIER_ANSWER"],
    };
    const draft = previewFeedback(choices)!;
    expect(draft.body).toBe(
      "Which part are you commenting on?\nReturn and Reflect\n\nWhat would have helped most?\nClearer instructions",
    );
    const link = new URL(draft.href);
    expect(link.protocol).toBe("mailto:");
    expect(link.pathname).toBe("wycliffe.hicks@gmail.com");
    expect([...link.searchParams.entries()]).toEqual([
      ["subject", "Beauty from Ashes Pilot Feedback"],
      ["body", draft.body.replaceAll("\n", "\r\n")],
    ]);
    expect(link.hash).toBe("");
  });

  it("allows each option on its own and leaves out every other question", () => {
    for (const { id, prompt, options } of feedbackQuestions) {
      for (const option of options) {
        const draft = previewFeedback({ [id]: option })!;
        expect(draft.body).toBe(`${prompt}\n${option}`);
        expect(new URL(draft.href).searchParams.get("body")).toBe(`${prompt}\r\n${option}`);
      }
    }
  });
});
