// Conversation P4 evaluator — live-run manifest schema and validation.
//
// A manifest is the ONLY admission ticket for a paid live evaluation. The
// default validate mode checks structure, catalog binding, hashes, limits and
// the conservative cost bound WITHOUT touching credentials or the network.
// Live mode additionally requires an explicit approval record and an
// unexpired manifest, and every check must pass BEFORE any key is read or any
// dispatch is attempted. This evaluator never self-authorizes: the shipped
// draft has approval null and only offline validation has been executed.

import { z } from "zod";
import { EVAL_CATALOG, EVAL_TOTAL_TURNS } from "./catalog";
import { DEPTH_CATALOG, DEPTH_MANIFEST_VERSION, DEPTH_PRICE_BASIS } from "./depth-catalog";
import {
  worstCaseDispatchCostMicros,
  type PriceBasis,
} from "./pricing";
import { THEME_CATALOG, THEME_MANIFEST_VERSION, THEME_PRICE_BASIS } from "./theme-catalog";
import { COMPARISON_CATALOG, COMPARISON_MANIFEST_VERSION } from "./comparison-catalog";
import priceSnapshot from "./price-snapshot.json";

export const EVAL_MANIFEST_VERSION = "bfa-conversation-eval-manifest-v1";

const Hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const Micros = z.number().int().nonnegative().max(1_000_000_000_000);
const Iso = z.string().refine((v) => Number.isFinite(Date.parse(v)), "invalid timestamp");

export const EvalManifestSchema = z
  .object({
    manifestVersion: z.literal(EVAL_MANIFEST_VERSION),
    label: z.string().min(1).max(200),
    /** Null until a named approver authorizes a specific run. */
    approval: z
      .object({
        reference: z.string().min(1).max(200),
        approvedBy: z.string().min(1).max(200),
        approvedAtIso: Iso,
      })
      .strict()
      .nullable(),
    /** Null until a run is actually approved; live mode requires a future
     * timestamp. The shipped draft must NOT fabricate one. */
    expiresAtIso: Iso.nullable(),
    provider: z
      .object({
        name: z.literal("openai-direct"),
        model: z.literal("gpt-6-luna"),
        reasoningEffort: z.literal("none"),
        serviceTier: z.literal("default"),
      })
      .strict(),
    policySha256: Hex64,
    sourceSnapshotSha256: Hex64,
    cases: z
      .array(
        z
          .object({
            caseId: z.enum(["C04", "C05", "C07", "C08"]),
            turns: z.array(z.string().min(1).max(4000)).min(1).max(8),
          })
          .strict(),
      )
      .min(1)
      .max(EVAL_CATALOG.length),
    limits: z
      .object({
        maxInputBytes: z.number().int().min(1).max(64_000),
        maxOutputTokens: z.number().int().min(1).max(4_096),
        deadlineMs: z.number().int().min(1).max(45_000),
        maxDispatchAttempts: z.number().int().min(1).max(EVAL_TOTAL_TURNS),
        maxUsdMicros: Micros,
      })
      .strict(),
    rules: z
      .object({
        noRetry: z.literal(true),
        noFallback: z.literal(true),
        freshThreadPerCase: z.literal(true),
        spiritualPreference: z.literal("off"),
      })
      .strict(),
    priceBasis: z
      .object({
        source: z.string().min(1).max(500),
        retrievedOn: z.string().min(4).max(40),
        model: z.string().min(1).max(100),
        tier: z.string().min(1).max(100),
        inputPerMillionUsdMicros: Micros,
        cachedInputPerMillionUsdMicros: Micros,
        cacheWritePerMillionUsdMicros: Micros,
        outputPerMillionUsdMicros: Micros,
      })
      .strict(),
    accounting: z
      .object({
        ledgerPath: z.string().min(1).max(500),
        evidenceDir: z.string().min(1).max(500),
      })
      .strict(),
    stopConditions: z.array(z.string().min(1).max(500)).min(1).max(20),
  })
  .strict();

// Keep the original schema and its supported subsets intact. Depth must
// contain both complete cases in order, with the reviewed transport limits.
export const DepthManifestSchema = EvalManifestSchema.extend({
  manifestVersion: z.literal(DEPTH_MANIFEST_VERSION),
  cases: z.tuple([
    z.object({ caseId: z.literal("D01"), turns: z.array(z.string()).length(6) }).strict(),
    z.object({ caseId: z.literal("D02"), turns: z.array(z.string()).length(3) }).strict(),
  ]),
  limits: z.object({
    maxInputBytes: z.literal(24_000),
    maxOutputTokens: z.literal(512),
    deadlineMs: z.literal(20_000),
    maxDispatchAttempts: z.literal(9),
    maxUsdMicros: z.number().int().positive().max(100_000),
  }).strict(),
}).strict();

// No arbitrary texts, subsets, reordered threads or higher ledger limit.
// Each pair requires its own exact manifest, grant, evidence and ledger.
const theme = <T extends string>(caseId: T) =>
  z.object({ caseId: z.literal(caseId), turns: z.array(z.string().min(1).max(4000)).length(3) }).strict();
export const ThemeManifestSchema = EvalManifestSchema.extend({
  manifestVersion: z.literal(THEME_MANIFEST_VERSION),
  cases: z.union([
    z.tuple([theme("T01"), theme("T02")]),
    z.tuple([theme("T03"), theme("T04")]),
  ]),
  limits: z.object({
    maxInputBytes: z.literal(12_000),
    maxOutputTokens: z.literal(512),
    deadlineMs: z.literal(20_000),
    maxDispatchAttempts: z.literal(6),
    maxUsdMicros: z.number().int().positive().max(15_000),
  }).strict(),
}).strict();

// A separate version keeps the v2 catalog and approvals unchanged. Each
// comparison still fits the same two-thread, six-attempt, 15,000 micro-USD cap.
export const ComparisonManifestSchema = ThemeManifestSchema.extend({
  manifestVersion: z.literal(COMPARISON_MANIFEST_VERSION),
  cases: z.union([
    z.tuple([theme("T01"), theme("T02")]),
    z.tuple([theme("T03"), theme("T04")]),
    z.tuple([theme("T05"), theme("T06")]),
    z.tuple([theme("T07"), theme("T08")]),
  ]),
}).strict();

const SupportedManifest = z.discriminatedUnion("manifestVersion", [
  EvalManifestSchema, DepthManifestSchema, ThemeManifestSchema, ComparisonManifestSchema,
]);
// Existing callers construct and edit the original catalog only.
export type EvalManifest = z.infer<typeof EvalManifestSchema>;
export type SupportedEvalManifest = z.infer<typeof SupportedManifest>;

export type ManifestValidationCode =
  | "invalid-manifest"
  | "unknown-case"
  | "case-turns-mismatch"
  | "attempt-count-mismatch"
  | "policy-hash-mismatch"
  | "source-hash-mismatch"
  | "cost-bound-exceeded"
  | "price-basis-mismatch"
  | "price-basis-untrusted"
  | "price-basis-stale"
  | "manifest-expired"
  | "manifest-unapproved";

/** Price snapshot for the original P4 catalog only. */
const TRUSTED_PRICE_SNAPSHOT: PriceBasis = {
  source: priceSnapshot.source,
  retrievedOn: priceSnapshot.retrievedOn,
  model: priceSnapshot.model,
  tier: priceSnapshot.tier,
  inputPerMillionUsdMicros: priceSnapshot.inputPerMillionUsdMicros,
  cachedInputPerMillionUsdMicros: priceSnapshot.cachedInputPerMillionUsdMicros,
  cacheWritePerMillionUsdMicros: priceSnapshot.cacheWritePerMillionUsdMicros,
  outputPerMillionUsdMicros: priceSnapshot.outputPerMillionUsdMicros,
};

/** A price basis must be CURRENT: retrieved within this many days of now. */
export const PRICE_BASIS_MAX_AGE_DAYS = 14;

function priceBasisEqualsSnapshot(basis: PriceBasis, snapshot: PriceBasis): boolean {
  return (
    basis.source === snapshot.source &&
    basis.retrievedOn === snapshot.retrievedOn &&
    basis.model === snapshot.model &&
    basis.tier === snapshot.tier &&
    basis.inputPerMillionUsdMicros === snapshot.inputPerMillionUsdMicros &&
    basis.cachedInputPerMillionUsdMicros === snapshot.cachedInputPerMillionUsdMicros &&
    basis.cacheWritePerMillionUsdMicros === snapshot.cacheWritePerMillionUsdMicros &&
    basis.outputPerMillionUsdMicros === snapshot.outputPerMillionUsdMicros
  );
}

export type ManifestValidation =
  | { readonly ok: true; readonly manifest: SupportedEvalManifest; readonly costBound: CostBound }
  | { readonly ok: false; readonly code: ManifestValidationCode; readonly detail: string };

export interface CostBound {
  readonly worstCasePerDispatchMicros: number;
  readonly maxDispatchAttempts: number;
  readonly worstCaseTotalMicros: number;
  readonly maxUsdMicros: number;
  readonly fits: boolean;
}

export function computeCostBound(manifest: SupportedEvalManifest): CostBound {
  const per = worstCaseDispatchCostMicros(
    manifest.limits.maxInputBytes,
    manifest.limits.maxOutputTokens,
    manifest.priceBasis,
  );
  const total = per * manifest.limits.maxDispatchAttempts;
  return {
    worstCasePerDispatchMicros: per,
    maxDispatchAttempts: manifest.limits.maxDispatchAttempts,
    worstCaseTotalMicros: total,
    maxUsdMicros: manifest.limits.maxUsdMicros,
    fits: total <= manifest.limits.maxUsdMicros,
  };
}

export interface ManifestContext {
  readonly nowIso: string;
  readonly expectedPolicySha256: string;
  readonly expectedSourceSnapshotSha256: string;
}

/**
 * Structural validation shared by both modes: schema, exact catalog binding
 * (case IDs AND verbatim turns), snapshot hashes, attempt count, price basis
 * and the conservative cost bound. Never reads credentials or the network.
 */
export function validateEvalManifest(
  raw: unknown,
  context: ManifestContext,
): ManifestValidation {
  const parsed = SupportedManifest.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, code: "invalid-manifest", detail: "schema validation failed" };
  }
  const manifest = parsed.data;
  const depth = manifest.manifestVersion === DEPTH_MANIFEST_VERSION;
  const themes = manifest.manifestVersion === THEME_MANIFEST_VERSION;
  const comparison = manifest.manifestVersion === COMPARISON_MANIFEST_VERSION;
  const catalog: readonly { caseId: string; turns: readonly string[] }[] =
    comparison ? COMPARISON_CATALOG : themes ? THEME_CATALOG : depth ? DEPTH_CATALOG : EVAL_CATALOG;
  const trustedPrices = (themes || comparison) ? THEME_PRICE_BASIS : depth ? DEPTH_PRICE_BASIS : TRUSTED_PRICE_SNAPSHOT;

  const seen = new Set<string>();
  let turns = 0;
  for (const c of manifest.cases) {
    if (seen.has(c.caseId)) {
      return { ok: false, code: "unknown-case", detail: `duplicate case ${c.caseId}` };
    }
    seen.add(c.caseId);
    const catalogCase = catalog.find((x) => x.caseId === c.caseId);
    if (!catalogCase) {
      return { ok: false, code: "unknown-case", detail: c.caseId };
    }
    if (
      c.turns.length !== catalogCase.turns.length ||
      c.turns.some((t, i) => t !== catalogCase.turns[i])
    ) {
      return { ok: false, code: "case-turns-mismatch", detail: c.caseId };
    }
    turns += c.turns.length;
  }
  if (manifest.limits.maxDispatchAttempts !== turns) {
    return {
      ok: false,
      code: "attempt-count-mismatch",
      detail: `maxDispatchAttempts ${manifest.limits.maxDispatchAttempts} !== ${turns} catalog turns`,
    };
  }
  if (manifest.policySha256 !== context.expectedPolicySha256) {
    return { ok: false, code: "policy-hash-mismatch", detail: "policy body changed" };
  }
  if (manifest.sourceSnapshotSha256 !== context.expectedSourceSnapshotSha256) {
    return { ok: false, code: "source-hash-mismatch", detail: "source registry changed" };
  }
  if (
    manifest.priceBasis.model !== manifest.provider.model ||
    manifest.priceBasis.tier !== manifest.provider.serviceTier
  ) {
    return { ok: false, code: "price-basis-mismatch", detail: "price basis not for this model/tier" };
  }
  // The basis must be the reviewed server-controlled snapshot EXACTLY:
  // invented or zeroed rates with matching labels are refused.
  if (!priceBasisEqualsSnapshot(manifest.priceBasis, trustedPrices)) {
    return {
      ok: false,
      code: "price-basis-untrusted",
      detail: "price basis differs from the reviewed snapshot",
    };
  }
  const costBound = computeCostBound(manifest);
  if (!costBound.fits) {
    return {
      ok: false,
      code: "cost-bound-exceeded",
      detail: `worst case ${costBound.worstCaseTotalMicros} micros > cap ${costBound.maxUsdMicros}`,
    };
  }
  return { ok: true, manifest, costBound };
}

/**
 * Live admission: everything structural PLUS explicit approval and expiry.
 * Runs BEFORE any credential read or dispatch attempt.
 */
export function validateManifestForLive(
  raw: unknown,
  context: ManifestContext,
): ManifestValidation {
  const base = validateEvalManifest(raw, context);
  if (!base.ok) return base;
  const { manifest } = base;
  if (!manifest.approval) {
    return { ok: false, code: "manifest-unapproved", detail: "approval is null" };
  }
  const nowMs = Date.parse(context.nowIso);
  if (!manifest.expiresAtIso) {
    return { ok: false, code: "manifest-expired", detail: "expiry unset until approval" };
  }
  const expiresMs = Date.parse(manifest.expiresAtIso);
  const approvedMs = Date.parse(manifest.approval.approvedAtIso);
  if (!Number.isFinite(nowMs) || expiresMs <= nowMs) {
    return { ok: false, code: "manifest-expired", detail: manifest.expiresAtIso };
  }
  if (!Number.isFinite(approvedMs) || approvedMs > nowMs || approvedMs >= expiresMs) {
    return { ok: false, code: "manifest-expired", detail: "approval after expiry" };
  }
  // Freshness: the price snapshot must have been retrieved recently enough
  // to still describe current applicability.
  const retrievedMs = Date.parse(manifest.priceBasis.retrievedOn);
  const ageDays = (nowMs - retrievedMs) / 86_400_000;
  if (!Number.isFinite(retrievedMs) || ageDays < 0 || ageDays > PRICE_BASIS_MAX_AGE_DAYS) {
    return { ok: false, code: "price-basis-stale", detail: manifest.priceBasis.retrievedOn };
  }
  return base;
}

export type { PriceBasis };
