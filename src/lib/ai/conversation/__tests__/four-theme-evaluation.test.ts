// Only fictional text and in-process receipts. No application credentials,
// stored grants or external transport participate in these checks.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runConversationEvaluation, sha256 } from "../../../../../scripts/conversation-eval/runner";
import { ThemeManifestSchema } from "../../../../../scripts/conversation-eval/manifest";
import {
  DEPTH_PRICE_BASIS_SHA256, THEME_PRICE_BASIS_SHA256, type ApprovalGrant,
} from "../../../../../scripts/conversation-eval/approval-grants";
import { FICTIONAL_SITUATIONS } from "../../../../components/conversation-preview/fictional-situations";
import { PRIVATE_LISTENING } from "../service/private-listening";
import { CONVERSATION_TRANSPORT_FORMAT_NOTE } from "../service/serialize";

const now = "2026-12-14T06:00:00Z";
const draftPath = (pair: "a" | "b") => `scripts/conversation-eval/themes-${pair}-draft.json`;
const draft = (pair: "a" | "b") => ThemeManifestSchema.parse(JSON.parse(readFileSync(draftPath(pair), "utf8")));
const work: string[] = [];
function directory() {
  const dir = mkdtempSync(join(tmpdir(), "four-theme-"));
  work.push(dir);
  return dir;
}
afterEach(() => { for (const dir of work.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function simulation(pair: "a" | "b", change = "") {
  const path = directory();
  const manifest = draft(pair);
  const approval = { approvedAtIso: now, approvedBy: "synthetic", reference: "fixture" };
  const expiresAtIso = "2026-12-14T07:00:00Z";
  Object.assign(manifest, { approval, expiresAtIso });
  manifest.accounting = { ledgerPath: join(path, "ledger.json"), evidenceDir: join(path, "evidence") };
  if (change === "turn") manifest.cases[0].turns[1] += " ";
  if (change === "mixed pair") Object.assign(manifest.cases[1], draft("b").cases[1]);
  if (change === "policy") manifest.policySha256 = "0".repeat(64);
  if (change === "source") manifest.sourceSnapshotSha256 = "0".repeat(64);
  if (change === "rate") manifest.priceBasis.inputPerMillionUsdMicros++;
  const bytes = JSON.stringify(manifest);
  const manifestPath = join(path, "input.json");
  writeFileSync(manifestPath, bytes);
  const grant: ApprovalGrant = {
    grantId: "fixture", runLabel: manifest.label, ...approval, expiresAtIso,
    manifestSha256: change === "other grant" ? sha256(JSON.stringify(draft("b"))) : sha256(bytes),
    scope: {
      model: "gpt-6-luna", serviceTier: "default", policySha256: manifest.policySha256,
      sourceSnapshotSha256: manifest.sourceSnapshotSha256, maxDispatchAttempts: 6, maxUsdMicros: 15_000,
      priceBasisSha256: change === "old price" ? DEPTH_PRICE_BASIS_SHA256 : THEME_PRICE_BASIS_SHA256,
    },
  };
  const requests: string[] = [];
  let reads = 0;
  const result = runConversationEvaluation({ mode: "live", manifestPath, outDir: join(path, "summary") }, {
    nowIso: () => now, grants: [grant],
    env: { get OPENAI_API_KEY() { reads++; return "synthetic-only-never-valid"; } },
    fetchImpl: (async (_url, init) => {
      requests.push(String(init!.body));
      if (change === "lost") throw new Error("Simulated lost reply");
      return Response.json({
        id: "response_test_" + requests.length, model: "gpt-6-luna", service_tier: "default", status: "completed",
        output: [{ type: "message", role: "assistant", status: "completed", content: [
          { type: "output_text", text: JSON.stringify({ text: "Receipt " + requests.length, sourceIds: [] }) },
        ] }],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      });
    }) as typeof fetch,
  });
  const ledger = () => JSON.parse(readFileSync(manifest.accounting.ledgerPath, "utf8")).admissions;
  return { result, requests, reads: () => reads, ledger };
}

describe("Four fictional situations in two independent listening reviews", () => {
  it("keeps the two evidence directories and two ledgers separate", () => {
    const paths = [draft("a"), draft("b")].flatMap(m => [m.accounting.ledgerPath, m.accounting.evidenceDir]);
    expect(new Set(paths).size).toBe(4);
  });
  for (const [index, pair] of (["a", "b"] as const).entries()) {
    const situations = FICTIONAL_SITUATIONS.slice(2 * index, 2 * index + 2);
    it("keeps draft " + pair + " exact, bounded and unapproved", async () => {
      const manifest = draft(pair);
      expect(manifest.cases).toEqual(situations.map(({ turns }, i) => ({ caseId: "T0" + (2 * index + i + 1), turns })));
      expect(manifest).toMatchObject({
        approval: null, expiresAtIso: null, policySha256: sha256(PRIVATE_LISTENING.policyBody),
        priceBasis: { retrievedOn: "2026-12-14" },
        limits: { maxDispatchAttempts: 6, maxInputBytes: 12_000, maxOutputTokens: 512, maxUsdMicros: 15_000 },
      });
      const opts = { manifestPath: draftPath(pair), outDir: join(directory(), "validation") };
      const deps = { grants: [], nowIso: () => now, fetchImpl: (async () => { throw Error("Offline"); }) as typeof fetch };
      await expect(runConversationEvaluation({ ...opts, mode: "validate" }, deps)).resolves.toMatchObject({
        structural: "pass", approval: "absent", providerCalls: 0, costBound: { worstCaseTotalMicros: 13_608 },
      });
      await expect(runConversationEvaluation({ ...opts, mode: "live" }, deps)).rejects.toMatchObject({ code: "manifest-unapproved" });
    });

    it("sends only the current case and its prior messages through v2 for " + pair, async () => {
      const run = simulation(pair);
      await expect(run.result).resolves.toMatchObject({
        status: "completed", simulatedTransport: true, providerCalls: 6, dispatchAttempts: 6, accountingStatus: "consistent",
      });
      let n = 0;
      for (const { turns } of situations) {
        const history: string[] = [];
        for (const message of turns) {
          const body = JSON.parse(run.requests[n++]);
          expect(body.instructions).toBe(PRIVATE_LISTENING.policyBody + "\n\n" + CONVERSATION_TRANSPORT_FORMAT_NOTE);
          expect(body).toMatchObject({ store: false, max_output_tokens: 512 });
          const content = JSON.parse(body.input[0].content);
          expect(content).toMatchObject({
            policyIdentity: PRIVATE_LISTENING.policyIdentity, message, effectiveContext: [], sources: [], sharedExcerpts: [],
            spiritual: { devotionalContentPermitted: false, prayerPermitted: false, scripturePermitted: false },
          });
          expect(content.history.map((entry: { text: string }) => entry.text)).toEqual(history);
          for (const scenario of FICTIONAL_SITUATIONS) {
            expect(body.input[0].content).not.toContain(scenario.title);
            for (const line of scenario.turns) {
              if (line !== message && !history.includes(line)) expect(body.input[0].content).not.toContain(line);
            }
          }
          history.push(message, "Receipt " + n);
        }
      }
      expect(run.ledger().map((row: { state: string }) => row.state)).toEqual(Array(6).fill("settled"));
    });
  }

  it.each([
    ["turn", "case-turns-mismatch"], ["mixed pair", "invalid-manifest"],
    ["policy", "policy-hash-mismatch"], ["source", "source-hash-mismatch"],
    ["rate", "price-basis-untrusted"], ["other grant", "grant-absent"], ["old price", "grant-scope-mismatch"],
  ])("rejects a changed %s before credential access", async (change, code) => {
      const run = simulation("a", change);
      await expect(run.result).rejects.toMatchObject({ name: "EvalAdmissionRefused", code });
      expect(run.reads()).toBe(0);
      expect(run.requests).toHaveLength(0);
  });
  it("keeps one uncertain hold after a lost receipt and does not retry", async () => {
    const run = simulation("b", "lost");
    await expect(run.result).rejects.toMatchObject({ code: "stop-condition" });
    expect(run.requests).toHaveLength(1);
    expect(run.ledger()).toMatchObject([{ state: "uncertain", reservedMicros: 2268 }]);
  });
});
