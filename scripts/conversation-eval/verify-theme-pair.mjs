// Offline cross-check only. No writes, grant creation, credential access or transport.
// From private storage, run the absolute checkout script with A.json B.json and
// the independently supplied digest (one argument, or eight groups of eight).
// It is SHA256 of the UTF-8 concatenation of the two 64-character lowercase
// hex SHA256 file digests, in A,B order. The fixed widths bind both boundaries.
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

function describe(bytes, digest, pair) {
  const manifest = JSON.parse(bytes.toString("utf8"));
  check(bytes.equals(Buffer.from(JSON.stringify(manifest, null, 2) + "\n")), "noncanonical file");
  const orders = { A: "T01,T02", B: "T03,T04" };
  check(manifest.manifestVersion === "bfa-four-themes-eval-manifest-v1" &&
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
  check(args.length === 3, "expected two paths and an independent digest");
  const [first, second, expected] = args;
  check(/^(?:[0-9a-f]{64}|[0-9a-f]{8}(?: [0-9a-f]{8}){7})$/.test(expected), "invalid digest format");
  const a = read(first), b = read(second);
  const ha = hash(a), hb = hash(b);
  check(hash(ha + hb) === expected.replaceAll(" ", ""), "pair digest mismatch");
  return { A: describe(a, ha, "A"), B: describe(b, hb, "B") };
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2))));
} catch {
  console.error("Theme pair verification failed. Stop before activation.");
  process.exitCode = 1;
}
