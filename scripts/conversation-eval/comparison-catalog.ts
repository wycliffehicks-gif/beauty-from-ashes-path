// Two pairs use the original v2 messages verbatim. The other two pairs
// exercise the same listening skills in new settings. No titles or future
// messages are included in the model input.
import { THEME_CATALOG } from "./theme-catalog";

export const COMPARISON_MANIFEST_VERSION = "bfa-listening-v3-eval-manifest-v1";

export const ADDITIONAL_STORIES = [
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
] as const;

export const COMPARISON_CATALOG = Object.freeze([
  ...THEME_CATALOG,
  ...ADDITIONAL_STORIES.map((story, index) => Object.freeze({
    caseId: "T0" + (index + 5), turns: Object.freeze([...story.turns]),
  })),
]);
