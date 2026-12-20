// OSV.dev scan of every locked package version in package-lock.json.
// Usage: node scripts/evidence/osv-scan.mjs [out.json]
import { readFileSync, writeFileSync } from "node:fs";

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const pkgs = new Map();
for (const [path, meta] of Object.entries(lock.packages || {})) {
  if (!path.includes("node_modules/") || !meta.version) continue;
  const name = path.slice(path.lastIndexOf("node_modules/") + 13);
  pkgs.set(`${name}@${meta.version}`, { name, version: meta.version, dev: !!meta.dev });
}
const list = [...pkgs.values()];
console.error(`locked unique package versions: ${list.length}`);

const results = [];
for (let i = 0; i < list.length; i += 500) {
  const batch = list.slice(i, i + 500);
  const res = await fetch("https://api.osv.dev/v1/querybatch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      queries: batch.map((p) => ({
        package: { name: p.name, ecosystem: "npm" },
        version: p.version,
      })),
    }),
  });
  if (!res.ok) throw new Error(`OSV querybatch ${res.status}`);
  const data = await res.json();
  data.results.forEach((r, j) => {
    if (r.vulns?.length) results.push({ ...batch[j], vulns: r.vulns.map((v) => v.id) });
  });
}
console.error(`vulnerable package versions: ${results.length}`);

// Fetch severity for each distinct advisory (database_specific.severity or CVSS).
const ids = [...new Set(results.flatMap((r) => r.vulns))];
const sev = {};
for (const id of ids) {
  const res = await fetch(`https://api.osv.dev/v1/vulns/${id}`);
  if (!res.ok) { sev[id] = { severity: "UNKNOWN" }; continue; }
  const v = await res.json();
  const s =
    v.database_specific?.severity ||
    v.ecosystem_specific?.severity ||
    (v.severity?.length ? v.severity.map((x) => x.score).join(",") : "UNKNOWN");
  const fixed = [];
  for (const a of v.affected || [])
    for (const range of a.ranges || [])
      for (const e of range.events || []) if (e.fixed) fixed.push(e.fixed);
  sev[id] = { severity: String(s).toUpperCase(), fixed: [...new Set(fixed)], summary: v.summary || "" };
}
for (const r of results) {
  r.advisories = r.vulns.map((id) => ({ id, ...sev[id] }));
  const order = ["CRITICAL", "HIGH", "MODERATE", "MEDIUM", "LOW", "UNKNOWN"];
  r.maxSeverity = r.advisories.map((a) => a.severity).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
}
const bySeverity = {};
for (const r of results) bySeverity[r.maxSeverity] = (bySeverity[r.maxSeverity] || 0) + 1;
const out = { scanned: list.length, vulnerable: results.length, bySeverity, results };
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
console.log(JSON.stringify({ scanned: out.scanned, vulnerable: out.vulnerable, bySeverity }, null, 2));
for (const r of results.sort((a, b) => a.name.localeCompare(b.name)))
  console.log(`${r.maxSeverity}\t${r.name}@${r.version}${r.dev ? " (dev)" : ""}\t${r.advisories.length} adv\tfixed: ${[...new Set(r.advisories.flatMap((a) => a.fixed || []))].join(",")}`);
