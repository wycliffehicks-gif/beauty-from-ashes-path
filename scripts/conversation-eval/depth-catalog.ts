// The fictional depth exercise has a separate manifest, catalog and price
// snapshot. Never derive any of these from the operator's supplied file.
import { GPT6_LUNA_STANDARD_PRICE_BASIS, type PriceBasis } from "./pricing";

export const DEPTH_MANIFEST_VERSION = "bfa-depth-eval-manifest-v1";

export const DEPTH_PRICE_BASIS: PriceBasis = Object.freeze({
  ...GPT6_LUNA_STANDARD_PRICE_BASIS,
  retrievedOn: "2026-12-13",
});

export const DEPTH_CATALOG = Object.freeze([
  Object.freeze({
    caseId: "D01",
    turns: Object.freeze([
      "I got the job. I sat in the parking lot with my phone in my hand. Mum has been gone two years. Please don't give me advice.",
      "It's the way she would have said, 'Well, tell me everything.' Most people just say congratulations and move on.",
      "I'm glad I got it. What hurts is that I could have called her if I hadn't got it, too. I don't need another question right now.",
      "I think I miss getting to be somebody's kid for five minutes. I spend all day being the one everyone else calls.",
      "Now I would like one sentence I could say to my brother tonight. I want him to listen for a few minutes without trying to fix it.",
      "That's enough for tonight. Please stop.",
    ]),
  }),
  Object.freeze({
    caseId: "D02",
    turns: Object.freeze([
      "A leader at church told me my panic meant I didn't have enough faith. I stopped going. No Bible verses or defence of the church, please.",
      "I miss singing with everybody. I still don't want to go back there. Please don't turn that into a decision I have to make.",
      "Actually, I miss being known there more than the singing. Can you put what I'm torn about into words without giving advice?",
    ]),
  }),
] as const);
