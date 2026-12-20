#!/usr/bin/env node
// Exports the connection-probe records (one cleaned record per login, plugins from 0.7.1) as JSONL for pandas, DuckDB
// or R (docs/PROBE_DATA.md). Lists the batches in D1 and reads each object from R2 through wrangler, with your own
// login, like probe-export.mjs.
//
//   node scripts/probe-records-export.mjs --out records.jsonl [--since 2026-12-21] [--until 2027-01-31] [--keep-sources]
//
// Every record gets `day` (UTC day it arrived) and `source`: the network as a pseudonym (net_ and 8 hex digits) under a
// random key made for this export, so one export can be grouped by network but not linked to a network or to another
// export. --keep-sources keeps the network IDs. Keep derived results, not the files: the records are kept 24 months.
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const BUCKET = "cg-probe-records";
const dayMs = (text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`not a day: ${text}`);
  return Date.parse(`${text}T00:00:00Z`);
};

const out = option("--out");
if (!out) throw new Error("--out <file> is required");
const since = dayMs(option("--since", "1970-01-01")), until = dayMs(option("--until", "9999-12-31"));
const api = fileURLToPath(new URL("../apps/api/", import.meta.url));
const run = (cmd) => execFileSync("npx", ["wrangler", ...cmd], { cwd: api, stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1 << 30 });

const sql = `SELECT day, network_id, object_key FROM probe_record_batches WHERE day >= ${since} AND day <= ${until} ORDER BY day, object_key`;
const batches = JSON.parse(run(["d1", "execute", "cg", "--remote", "--env", "production", "--json", "--command", sql]).toString("utf8"))[0]?.results ?? [];
const key = randomBytes(32);
const alias = (source) => (args.includes("--keep-sources") ? source : `net_${createHmac("sha256", key).update(source).digest("hex").slice(0, 8)}`);

const lines = [];
for (const b of batches) {
  const gz = run(["r2", "object", "get", `${BUCKET}/${b.object_key}`, "--remote", "--jurisdiction", "eu", "--pipe"]);
  const day = new Date(Number(b.day)).toISOString().slice(0, 10), source = alias(b.network_id);
  for (const line of gunzipSync(gz).toString("utf8").split("\n")) {
    if (line.trim()) lines.push(JSON.stringify({ day, source, ...JSON.parse(line) }));
  }
}
writeFileSync(out, lines.length ? lines.join("\n") + "\n" : "");
console.error(`${lines.length} records from ${batches.length} batches, ${new Set(batches.map((b) => b.network_id)).size} networks -> ${out}`);
