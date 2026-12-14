// Two independent six-turn batches. The three messages per thread come from
// the shipped fictional examples, never from participant data or the manifest.
import { FICTIONAL_SITUATIONS } from "../../src/components/conversation-preview/fictional-situations";
import { GPT6_LUNA_STANDARD_PRICE_BASIS, type PriceBasis } from "./pricing";

export const THEME_MANIFEST_VERSION = "bfa-four-themes-eval-manifest-v1";
export const THEME_PRICE_BASIS: PriceBasis = Object.freeze({
  ...GPT6_LUNA_STANDARD_PRICE_BASIS,
  retrievedOn: "2026-12-14",
});

function themeCase(caseId: string, id: typeof FICTIONAL_SITUATIONS[number]["id"]) {
  const selected = FICTIONAL_SITUATIONS.find(situation => situation.id === id);
  if (!selected || selected.turns.length !== 3) throw new Error("Missing fictional situation");
  return Object.freeze({ caseId, turns: Object.freeze([...selected.turns]) });
}
export const THEME_CATALOG = Object.freeze([
  themeCase("T01", "marmalade"),
  themeCase("T02", "visits"),
  themeCase("T03", "retirement"),
  themeCase("T04", "connection"),
]);
