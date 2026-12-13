import { describe, expect, it } from "vitest";
import { PRACTICES, presentPractice } from "@/content/practices";
import { feelings, preferences } from "../model";
import { writtenVisit, writtenVisitText } from "../written-visit";

describe("written check-ins for the invited pilot", () => {
  for (const feeling of feelings) {
    it(`offers all four kinds of support and no preference for ${feeling}`, () => {
      const prompts = new Set<string>();
      for (const preference of [...preferences, null]) {
        const input = { feeling, preference };
        const off = writtenVisit({ ...input, showSpiritual: false })!;
        const on = writtenVisit({ ...input, showSpiritual: true })!;
        for (const passage of [off.opening, off.prompt, off.ending]) {
          expect(passage.trim().length).toBeGreaterThan(10);
        }
        prompts.add(off.prompt);
        expect(off.spiritual).toBeUndefined();
        expect(JSON.stringify(off)).not.toMatch(/\b(god|prayer|psalm|yahweh|christian|scripture)\b/i);
        expect(on.spiritual?.scripture?.reference).toContain("World English Bible");
        expect(writtenVisitText(on)).toBe(writtenVisitText(off));
        const extra = { ...on, reply: "PRIVATE", earlierAnswers: ["OTHER"] };
        expect(writtenVisitText(extra).split("\n\n").slice(1)).toEqual([off.opening, off.prompt, off.ending]);
      }
      expect(prompts.size).toBe(5);
    });
  }

  it("leaves room for grief without asking the reader to find a hopeful ending", () => {
    const result = writtenVisit({ feeling: "Grieving", preference: "Room for a feeling", showSpiritual: true })!;
    expect(result.opening).toContain("many kinds of loss");
    expect(result.prompt).toMatch(/^Stay with one manageable edge .*Do not enter.*\n.*I am grieving/);
    expect(result.prompt).toContain("I am grieving");
    expect(result.ending).toContain("Do not search for a lesson");
    expect(result.practice?.id).toBe("lament");
    expect(result.spiritual?.scripture?.reference).toContain("Psalm 13");
  });

  it("accepts uncertainty without inventing a feeling", () => {
    const result = writtenVisit({ feeling: "Not sure", preference: null, showSpiritual: false })!;
    expect(result.opening).toContain("Not being able to tell");
    expect(result.prompt).toContain("Right now");
    expect(result.ending).toContain("Nothing outward is required");
    expect(result.practice).toBeUndefined();
  });
});

describe("standalone practice presentation", () => {
  for (const source of PRACTICES) {
    it(`keeps ${source.id} usable before and after opt-in without changing the source`, () => {
      const original = structuredClone(source);
      for (const view of [presentPractice(source), presentPractice(source, false)]) {
        expect(view.id).toBe(source.id);
        expect(view.steps).toHaveLength(source.steps.length);
        expect(view.cautions).toEqual(source.cautions);
        expect(JSON.stringify({ ...view, id: null })).not.toMatch(/\b(God|Sacred|Scripture|Christian)\b/i);
      }
      expect(presentPractice(source, true)).toEqual(original);
      if (source.id === "sacred-reframing") {
        expect(presentPractice(source).title).toBe("Holding Two Truths");
        expect(presentPractice(source, true).steps[1].body).toContain("about God");
      }
      expect(source).toEqual(original);
    });
  }
});
