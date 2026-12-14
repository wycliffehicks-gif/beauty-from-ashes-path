// Offline cross-check only. No writes, grant creation, credential access or transport.
// From private storage, run the absolute checkout script with A.json B.json for v2
// or A.json B.json C.json D.json for v3. End either command with
// the independently supplied digest (one argument, or eight groups of eight).
// It is SHA256 of the UTF-8 concatenation of the ordered 64-character lowercase
// hex SHA256 file digests, in alphabetical batch order. The fixed widths bind both boundaries.
// Only verified individual file digests go into the separate operator grants.
// The runner still checks the grant, time window, scope, catalog and ledger.

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const check = (ok, message) => { if (!ok) throw new Error(message); };

function read(path) {
  const stat = statSync(path);
  check(stat.isFile() && stat.size > 0 && stat.size <= 65536, "manifest size");
  return readFileSync(path);
}

function describe(bytes, digest, pair, version) {
  const manifest = JSON.parse(bytes.toString("utf8"));
  check(bytes.equals(Buffer.from(JSON.stringify(manifest, null, 2) + "\n")), "noncanonical file");
  const orders = { A: "T01,T02", B: "T03,T04", C: "T05,T06", D: "T07,T08" };
  check(manifest.manifestVersion === version &&
    manifest.cases.map(item => item.caseId).join(",") === orders[pair], "wrong case order");
  check(manifest.approval?.reference?.endsWith("-" + pair) &&
    manifest.approval.approvedAtIso && manifest.approval.approvedBy &&
    manifest.expiresAtIso, "missing approval fields");
  return {
    reference: manifest.approval.reference,
    manifestSha256: digest,
    priceBasisSha256: hash(JSON.stringify(manifest.priceBasis)),
  };
}

function main(args) {
  check(args.length === 3 || args.length === 5, "expected all paths and an independent digest");
  const expected = args.at(-1);
  const comparison = args.length === 5;
  const version = comparison ? "bfa-listening-v3-eval-manifest-v1" : "bfa-four-themes-eval-manifest-v1";
  check(/^(?:[0-9a-f]{64}|[0-9a-f]{8}(?: [0-9a-f]{8}){7})$/.test(expected), "invalid digest format");
  const files = args.slice(0, -1).map(read);
  const digests = files.map(hash);
  check(hash(digests.join("")) === expected.replaceAll(" ", ""), "ordered digest mismatch");
  const result = files.map((bytes, i) => {
    const letter = "ABCD"[i];
    return [letter, describe(bytes, digests[i], letter, version)];
  });
  if (comparison) {
    const fields = files.map(bytes => JSON.parse(bytes.toString("utf8")));
    const attempt = manifest => JSON.stringify([
      manifest.approval.reference.slice(0, -2), manifest.approval.approvedBy,
      manifest.approval.approvedAtIso, manifest.expiresAtIso, manifest.policySha256,
      manifest.sourceSnapshotSha256, manifest.provider, manifest.priceBasis,
    ]);
    check(new Set(fields.map(attempt)).size === 1, "inconsistent run");
    const paths = fields.flatMap(m => [m.accounting.ledgerPath, m.accounting.evidenceDir]);
    check(new Set(paths).size === 8, "shared evidence paths");
  }
  return Object.fromEntries(result);
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2))));
} catch {
  console.error("Theme pair verification failed. Stop before activation.");
  process.exitCode = 1;
}
