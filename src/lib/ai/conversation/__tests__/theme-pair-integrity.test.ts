import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const dir = "scripts/conversation-eval";
const draft = (pair: string) => JSON.parse(readFileSync(join(dir, "themes-" + pair.toLowerCase() + "-draft.json"), "utf8"));
function fixture(pair: string) {
  const m = draft(pair);
  m.approval = { reference: "synthetic-" + pair, approvedBy: "fixture", approvedAtIso: "2025-01-01T01:00:00Z" };
  m.expiresAtIso = "2025-01-01T02:00:00Z";
  return JSON.stringify(m, null, 2) + "\n";
}
const a = fixture("A"), b = fixture("B");
const expected = hash(hash(a) + hash(b));
const grouped = expected.match(/.{8}/g)!.join(" ");
function verify(first: string, second: string, input: string[]) {
  const work = mkdtempSync(join(tmpdir(), "pair-check-"));
  try {
    writeFileSync(join(work, "a.json"), first);
    writeFileSync(join(work, "b.json"), second);
    const out = spawnSync(process.execPath,
      [resolve(dir, "verify-theme-pair.mjs"), "a.json", "b.json", ...input],
      { cwd: work, encoding: "utf8", env: {}, timeout: 5000 });
    expect(readdirSync(work).sort()).toEqual(["a.json", "b.json"]);
    expect(readFileSync(join(work, "a.json"), "utf8")).toBe(first);
    expect(readFileSync(join(work, "b.json"), "utf8")).toBe(second);
    return out;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

it.each([expected, grouped])("returns only verified file references and digests from a private cwd (%#)", value => {
  const run = verify(a, b, [value]);
  expect(run.status).toBe(0);
  const priceBasisSha256 = hash(JSON.stringify(draft("A").priceBasis));
  expect(JSON.parse(run.stdout)).toEqual({
    A: { reference: "synthetic-A", manifestSha256: hash(a), priceBasisSha256 },
    B: { reference: "synthetic-B", manifestSha256: hash(b), priceBasisSha256 },
  });
});

const refused: Array<[string, string, string, string[]]> = [
  ["missing", a, b, []], ["extra letter", a, b, [expected[0] + expected]],
  ["changed turn", a.replace("marmalade", "toast"), b, [expected]],
  ["swapped", b, a, [expected]], ["moved LF", a.slice(0, -1), "\n" + b, [expected]],
  ["duplicate", a, a, [hash(hash(a) + hash(a))]],
  ["wrong digest", a, b, ["0".repeat(64)]],
];

it.each(refused)("rejects %s without emitting usable output", (_name, first, second, args) => {
  const run = verify(first, second, [...args]);
  expect(run.status).toBe(1);
  expect(run.stdout).toBe("");
  expect(run.stderr).toContain("Stop before activation");
});
