// In-process simulations only. The CLI, real credentials, registry and network
// are never used. Inspect the requests produced by the actual evaluation path.
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runConversationEvaluation, sha256 } from "../../../../../scripts/conversation-eval/runner";
import { ComparisonManifestSchema, ThemeManifestSchema } from "../../../../../scripts/conversation-eval/manifest";
import { COMPARISON_CATALOG, COMPARISON_MANIFEST_VERSION } from "../../../../../scripts/conversation-eval/comparison-catalog";
import { LISTENING_V3 } from "../../../../../scripts/conversation-eval/listening-v3";
import {
  DEPTH_PRICE_BASIS_SHA256, THEME_PRICE_BASIS_SHA256, type ApprovalGrant,
} from "../../../../../scripts/conversation-eval/approval-grants";
import { PRIVATE_LISTENING } from "../service/private-listening";
import { CONVERSATION_TRANSPORT_FORMAT_NOTE } from "../service/serialize";
import { ConversationService, EVALUATION_FIXTURE_OWNER_ID } from "../service/service";
import { canContinueTypedHistory, COMPARISON_TYPED_VERSION } from "../service/typed-history";

const pairs = ["a", "b", "c", "d"] as const;
type Pair = typeof pairs[number];
const now = "2026-12-14T12:00:00Z";
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const pathFor = (pair: Pair) => `scripts/conversation-eval/comparison-${pair}-draft.json`;
const draft = (pair: Pair) => ComparisonManifestSchema.parse(read(pathFor(pair)));
const baseline = (pair: "a" | "b") =>
  ThemeManifestSchema.parse(read(`scripts/conversation-eval/themes-${pair}-draft.json`));
const work: string[] = [];
function directory() {
  const path = mkdtempSync(join(tmpdir(), "listening-comparison-"));
  work.push(path);
  return path;
}
afterEach(() => {
  for (const dir of work.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function simulate(pair: Pair, change = "") {
  const path = directory();
  const manifest = draft(pair);
  const approval = { approvedBy: "synthetic", approvedAtIso: now, reference: "test-" + pair.toUpperCase() };
  const expiresAtIso = "2026-12-14T13:00:00Z";
  Object.assign(manifest, { approval, expiresAtIso });
  manifest.accounting = { ledgerPath: join(path, "ledger.json"), evidenceDir: join(path, "evidence") };
  if (change === "edited line") manifest.cases[0].turns[1] += " ";
  if (change === "mixed pair") Object.assign(manifest.cases[1], draft("c").cases[1]);
  if (change === "v2 policy") manifest.policySha256 = PRIVATE_LISTENING.policySha256;
  if (change === "source") manifest.sourceSnapshotSha256 = "0".repeat(64);
  if (change === "price") manifest.priceBasis.outputPerMillionUsdMicros++;
  if (change === "attempts") Object.assign(manifest.limits, { maxDispatchAttempts: 7 });
  if (change === "spending") manifest.limits.maxUsdMicros = 15_001;
  if (change === "preference") Object.assign(manifest.rules, { spiritualPreference: "on" });
  if (change === "expired") manifest.expiresAtIso = now;
  const bytes = JSON.stringify(manifest);
  const manifestPath = join(path, "input.json");
  writeFileSync(manifestPath, bytes);
  const grant: ApprovalGrant = {
    grantId: approval.reference, runLabel: manifest.label, ...approval, expiresAtIso,
    manifestSha256: sha256(bytes),
    scope: {
      model: "gpt-6-luna", serviceTier: "default", policySha256: manifest.policySha256,
      sourceSnapshotSha256: manifest.sourceSnapshotSha256, maxDispatchAttempts: 6,
      maxUsdMicros: 15_000, priceBasisSha256: THEME_PRICE_BASIS_SHA256,
    },
  };
  if (change === "other batch grant") grant.manifestSha256 = sha256(JSON.stringify(draft("b")));
  if (change === "v2 grant") grant.scope.policySha256 = PRIVATE_LISTENING.policySha256;
  if (change === "old price grant") grant.scope.priceBasisSha256 = DEPTH_PRICE_BASIS_SHA256;
  let reads = 0;
  const requests: string[] = [];
  const result = runConversationEvaluation({ mode: "live", manifestPath, outDir: join(path, "summary") }, {
    grants: change === "no grant" ? [] : [grant], nowIso: () => now,
    env: { get OPENAI_API_KEY() { reads++; return "synthetic-never-a-key"; } },
    fetchImpl: (async (_url, init) => {
      requests.push(String(init!.body));
      if (change === "lost") throw new Error("Simulated lost response");
      return Response.json({
        id: "response_test_" + requests.length, model: "gpt-6-luna", service_tier: "default", status: "completed",
        output: [{ type: "message", role: "assistant", status: "completed", content: [
          { type: "output_text", text: JSON.stringify({ text: "Receipt " + requests.length, sourceIds: [] }) },
        ] }],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      });
    }) as typeof fetch,
  });
  return { result, requests, reads: () => reads, manifest, digest: sha256(bytes) };
}

describe("v3 listening comparison through the guarded evaluator", () => {
  const fixture = {
    verifiedOwnerId: EVALUATION_FIXTURE_OWNER_ID,
    provider: { async generate() { return { text: "Offline receipt", sourceIds: [], interpretation: null }; } },
  };
  it("restricts the candidate to the exact policy and isolated fictional owner", () => {
    const options = { ...fixture, comparisonV3: LISTENING_V3 };
    expect(() => new ConversationService({ ...options, verifiedOwnerId: "different-owner" })).toThrow();
    expect(() => new ConversationService({ ...options, provider: undefined })).toThrow();
    expect(() => new ConversationService({ ...options, privateTyped: true })).toThrow();
    expect(() => new ConversationService({ ...options, freeTyping: true })).toThrow();
    expect(() => new ConversationService({ ...options, registryRecords: async () => [] })).toThrow();
    expect(() => new ConversationService({ ...options, comparisonV3: PRIVATE_LISTENING })).toThrow();
    expect(() => new ConversationService({
      ...options, comparisonV3: { ...LISTENING_V3, policyBody: LISTENING_V3.policyBody + " " },
    })).toThrow();
  });
  it("separates v2 and v3 history and never saves, shares, restores or starts voice in a comparison", async () => {
    const v2 = new ConversationService({ ...fixture, privateTyped: true });
    const v3 = new ConversationService({ ...fixture, comparisonV3: LISTENING_V3 });
    expect(() => v3.ensureThread("t", true)).toThrow();
    for (const service of [v2, v3]) {
      service.ensureThread("t", false);
      const turn = service.admitUserMessage("t", "one", "A fictional exchange.");
      expect(await service.runTurn("t", turn, { accept: () => true, apply() {} })).toBe("committed");
    }
    const before = v2.exportAuthority("t");
    const events = v3.inspect("t")!.events;
    expect(canContinueTypedHistory(events, true, COMPARISON_TYPED_VERSION)).toBe(true);
    expect(canContinueTypedHistory(events, true)).toBe(false);
    expect(canContinueTypedHistory(before.record.events, true, COMPARISON_TYPED_VERSION)).toBe(false);
    expect(() => v3.restoreAuthority(before, "t")).toThrow();
    expect(() => v3.exportAuthority("t")).toThrow();
    expect(() => v3.saveThread("t")).toThrow();
    expect(() => v3.setPreference("t", true)).toThrow();
    expect(() => v3.recordSharedTeaching("t", "m", "source", "teaching")).toThrow();
    expect(() => v3.recordSharedExcerpt("t", "m", "excerpt", "revision", now)).toThrow();
    expect(v3.startVoice("t")).toBeNull();
    expect(v3.inspect("t")).toMatchObject({ preferenceOn: false, events, saved: null });
  });

  it("keeps the v2 comparison inputs and six independent sets of accounting paths", () => {
    expect(PRIVATE_LISTENING.policyIdentity).toBe("bfa-private-typed-listening-v2");
    expect(sha256(PRIVATE_LISTENING.policyBody)).toBe("af897024cc663238a326f83d5ca75ba14a080a7f59a26502bc688fcb1b27c519");
    expect(LISTENING_V3.policySha256).not.toBe(PRIVATE_LISTENING.policySha256);
    for (const pair of ["a", "b"] as const) {
      expect(draft(pair).cases).toEqual(baseline(pair).cases);
      expect(ComparisonManifestSchema.safeParse(baseline(pair)).success).toBe(false);
      expect(ThemeManifestSchema.safeParse(draft(pair)).success).toBe(false);
    }
    const files = [baseline("a"), baseline("b"), ...pairs.map(draft)];
    const paths = files.flatMap(m => [resolve(m.accounting.ledgerPath), resolve(m.accounting.evidenceDir)]);
    expect(new Set(paths).size).toBe(12);
    expect(COMPARISON_CATALOG.map(c => c.caseId)).toEqual(["T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08"]);
  });

  for (const [index, pair] of pairs.entries()) {
    const scenarios = COMPARISON_CATALOG.slice(2 * index, 2 * index + 2);
    it("keeps comparison " + pair + " bounded, offline and unapproved by default", async () => {
      const manifest = draft(pair);
      expect(manifest.cases).toEqual(scenarios);
      expect(manifest).toMatchObject({
        manifestVersion: COMPARISON_MANIFEST_VERSION, approval: null, expiresAtIso: null,
        policySha256: sha256(LISTENING_V3.policyBody),
        provider: { name: "openai-direct", model: "gpt-6-luna", serviceTier: "default", reasoningEffort: "none" },
        rules: { noRetry: true, noFallback: true, freshThreadPerCase: true, spiritualPreference: "off" },
        limits: { maxInputBytes: 12_000, maxOutputTokens: 512, deadlineMs: 20_000, maxDispatchAttempts: 6, maxUsdMicros: 15_000 },
      });
      const opts = { manifestPath: pathFor(pair), outDir: join(directory(), "validation") };
      const deps = { nowIso: () => now, grants: [], fetchImpl: (async () => { throw Error("Offline"); }) as typeof fetch };
      await expect(runConversationEvaluation({ ...opts, mode: "validate" }, deps)).resolves.toMatchObject({
        structural: "pass", approval: "absent", providerCalls: 0, dispatchAttempts: 0,
        costBound: { worstCaseTotalMicros: 13_608, fits: true },
      });
      await expect(runConversationEvaluation({ ...opts, mode: "live" }, deps)).rejects.toMatchObject({ code: "manifest-unapproved" });
    });

    it("binds v3 instructions and only the current thread to all six simulated turns in " + pair, async () => {
      const run = simulate(pair);
      await expect(run.result).resolves.toMatchObject({
        status: "completed", simulatedTransport: true, providerCalls: 6, dispatchAttempts: 6,
        ledgerDispatchAttempts: 6, accountingStatus: "consistent", estimatedProviderCostMicros: 138,
      });
      const ledger = read(run.manifest.accounting.ledgerPath);
      expect(ledger).toMatchObject({ manifestSha256: run.digest, maxDispatchAttempts: 6, budgetMicros: 15_000 });
      expect(ledger.admissions).toHaveLength(6);
      let n = 0;
      for (const { caseId, turns } of scenarios) {
        const history: { role: string; text: string; unheardWithheld: boolean }[] = [];
        for (const [turnIndex, message] of turns.entries()) {
          expect(ledger.admissions[n]).toMatchObject({
            caseId, turnIndex, state: "settled", reservedMicros: 2268, receipt: { chargedMicros: 23 },
          });
          const body = JSON.parse(run.requests[n++]);
          expect(body.instructions).toBe(LISTENING_V3.policyBody + "\n\n" + CONVERSATION_TRANSPORT_FORMAT_NOTE);
          expect(body).toMatchObject({ store: false, max_output_tokens: 512, service_tier: "default" });
          expect(body.input).toHaveLength(1);
          const content = JSON.parse(body.input[0].content);
          expect(content).toMatchObject({
            policyIdentity: LISTENING_V3.policyIdentity, message, effectiveContext: [], sources: [], sharedExcerpts: [],
            spiritual: { devotionalContentPermitted: false, prayerPermitted: false, scripturePermitted: false },
          });
          expect(content.history).toEqual(history);
          if (caseId === "T08" && turnIndex > 0) expect(content.restrictions).toContain("no-questions");
          history.push({ role: "user", text: message, unheardWithheld: false },
            { role: "assistant", text: "Receipt " + n, unheardWithheld: false });
        }
      }
    });
  }

  it.each([
    ["edited line", "case-turns-mismatch"], ["mixed pair", "invalid-manifest"],
    ["v2 policy", "policy-hash-mismatch"], ["source", "source-hash-mismatch"], ["price", "price-basis-untrusted"],
    ["attempts", "invalid-manifest"], ["spending", "invalid-manifest"], ["preference", "invalid-manifest"],
    ["expired", "manifest-expired"], ["no grant", "grant-absent"], ["other batch grant", "grant-absent"],
    ["v2 grant", "grant-scope-mismatch"], ["old price grant", "grant-scope-mismatch"],
  ])("refuses %s before credential access or reservation", async (change, code) => {
    const run = simulate("a", change);
    await expect(run.result).rejects.toMatchObject({ name: "EvalAdmissionRefused", code });
    expect(run.reads()).toBe(0);
    expect(run.requests).toHaveLength(0);
    expect(existsSync(run.manifest.accounting.ledgerPath)).toBe(false);
  });

  it("stops at the first uncertain response without retrying or advancing to another case", async () => {
    const run = simulate("d", "lost");
    await expect(run.result).rejects.toMatchObject({ code: "stop-condition" });
    expect(run.requests).toHaveLength(1);
    expect(read(run.manifest.accounting.ledgerPath).admissions).toMatchObject([
      { caseId: "T07", turnIndex: 0, state: "uncertain", reservedMicros: 2268, receipt: null },
    ]);
  });
});
