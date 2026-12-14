// Only a local simulated transport is used here. No application key or grant.
import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runConversationEvaluation, sha256 } from "../../../../../scripts/conversation-eval/runner";
import {
  DEPTH_PRICE_BASIS_SHA256, PRICE_BASIS_SHA256, type ApprovalGrant,
} from "../../../../../scripts/conversation-eval/approval-grants";
import { DepthManifestSchema } from "../../../../../scripts/conversation-eval/manifest";
import { DEPTH_POLICY_BLOCK, DEPTH_POLICY_SHA256 } from "../service/depth-policy";

const now = "2026-12-14T05:00:00.000Z";
const draftPath = "scripts/conversation-eval/depth-draft.json";
function draft() {
  return DepthManifestSchema.parse(JSON.parse(readFileSync(draftPath, "utf8")));
}

describe("Owner listening review with an isolated offline transport", () => {
  it("pins the new policy and nine messages without approving or contacting a provider", async () => {
    const dir = mkdtempSync(join(tmpdir(), "depth-draft-"));
    try {
      expect(draft().approval).toBeNull();
      expect(draft().expiresAtIso).toBeNull();
      expect(sha256(DEPTH_POLICY_BLOCK)).toBe(DEPTH_POLICY_SHA256);
      const options = { manifestPath: draftPath, outDir: join(dir,"review") };
      expect(await runConversationEvaluation({ ...options, mode: "validate" }, {})).toMatchObject({
        structural: "pass", approval: "absent", providerCalls: 0,
        costBound: { maxDispatchAttempts: 9, worstCaseTotalMicros: 33912 },
      });
      await expect(runConversationEvaluation({ ...options, mode: "live" }, {
        nowIso: () => now, fetchImpl: (async () => { throw Error("Forbidden"); }) as typeof fetch,
      })).rejects.toMatchObject({ code: "manifest-unapproved" });
    } finally { rmSync(dir, { recursive:true, force:true }); }
  });

  for (const scenario of ["complete", "changed text", "different policy", "old price grant", "lost reply"] as const) {
    it("checks both isolated threads and fails closed for changes / " + scenario, async () => {
      const dir = mkdtempSync(join(tmpdir(), "depth-test-"));
      try {
        const manifest = draft();
        const approval = { approvedBy: "synthetic", reference: "test-only", approvedAtIso: now };
        const expiresAtIso = "2026-12-14T06:00:00.000Z";
        Object.assign(manifest, { approval, expiresAtIso });
        manifest.accounting = { ledgerPath: join(dir,"ledger.json"), evidenceDir: join(dir,"records") };
        if (scenario === "changed text") manifest.cases[1].turns[0] += " ";
        if (scenario === "different policy") manifest.policySha256 = "f".repeat(64);
        const bytes = JSON.stringify(manifest);
        const manifestPath = join(dir,"input.json");
        writeFileSync(manifestPath, bytes);
        const grant: ApprovalGrant = {
          grantId: "simulated-only", manifestSha256: sha256(bytes), runLabel: manifest.label, ...approval, expiresAtIso,
          scope: {
            model: "gpt-6-luna", serviceTier: "default", policySha256: manifest.policySha256,
            sourceSnapshotSha256: manifest.sourceSnapshotSha256, maxDispatchAttempts: 9,
            maxUsdMicros: manifest.limits.maxUsdMicros,
            priceBasisSha256: scenario === "old price grant" ? PRICE_BASIS_SHA256 : DEPTH_PRICE_BASIS_SHA256,
          },
        };
        const requests: string[] = [];
        const result = runConversationEvaluation({ mode:"live", manifestPath, outDir:join(dir,"summary") }, {
          grants:[grant], env:{ OPENAI_API_KEY:"synthetic-only-never-valid" }, nowIso: () => now,
          fetchImpl: (async (_url, init) => {
            requests.push(String(init!.body));
            if (scenario === "lost reply") throw new Error("Simulated lost reply");
            return Response.json({
              id: "response_test_" + requests.length, model: "gpt-6-luna", service_tier:"default", status:"completed",
              output: [{ type:"message", role:"assistant", status:"completed", content:[
                { type:"output_text", text: JSON.stringify({ text:"Receipt " + requests.length, sourceIds:[] }) }
              ] }],
              usage: { input_tokens:100, output_tokens:20, total_tokens:120 },
            });
          }) as typeof fetch,
        });
        if (scenario !== "complete") {
          const code = {
            "changed text":"case-turns-mismatch", "different policy":"policy-hash-mismatch",
            "old price grant":"grant-scope-mismatch", "lost reply":"stop-condition",
          }[scenario];
          await expect(result).rejects.toMatchObject({code});
          expect(requests).toHaveLength(scenario === "lost reply" ? 1 : 0);
          return;
        }
        await expect(result).resolves.toMatchObject({
          status:"completed", simulatedTransport:true, providerCalls:9, dispatchAttempts:9, accountingStatus:"consistent",
        });
        let index = 0;
        for (const conversation of manifest.cases) {
          const history: string[] = [];
          for (const message of conversation.turns) {
            const body = JSON.parse(requests[index++]);
            expect(body.instructions.startsWith(DEPTH_POLICY_BLOCK)).toBe(true);
            expect(body.store).toBe(false);
            const content = JSON.parse(body.input[0].content);
            expect(content.message).toBe(message);
            expect(content.history.map((h:{text:string}) => h.text)).toEqual(history);
            expect(content).toMatchObject({
              effectiveContext:[], sources:[], sharedExcerpts:[],
              spiritual:{devotionalContentPermitted:false, prayerPermitted:false, scripturePermitted:false},
            });
            history.push(message, "Receipt " + index);
          }
        }
        const entries = JSON.parse(readFileSync(manifest.accounting.ledgerPath, "utf8")).admissions;
        expect(entries).toHaveLength(9);
        expect(entries.every((row:{state:string}) => row.state === "settled")).toBe(true);
      } finally { rmSync(dir, { recursive:true, force:true }); }
    });
  }
});
