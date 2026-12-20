// Connection-probe records: one cleaned record per probed login (packages/protocol ProbeRecord), so the traits can be
// analysed per login and per person, not only as counts. No address, UUID, name, skin or language ever reaches this
// code; the account and the /24 arrive as weekly pseudonyms only the sending server could recompute.
// Storage: one gzip JSONL object per batch in R2, indexed in D1 (migration 0013). Kept PROBE_RECORDS_RETENTION, or
// until the network is deleted. docs/PROBE_DATA.md describes the fields and the export.
import type { ProbeRecordsRequest } from "@cg/protocol";
import type { Env } from "./env.ts";
import { DAY } from "./util.ts";

/** 24 months: two full years and several plugin versions to compare (privacy policy 4.8). */
export const PROBE_RECORDS_RETENTION = 730 * DAY;
/** At most this many records per network and UTC day; a busy network sends about 4 windows of up to 4,096. */
export const PROBE_RECORDS_PER_NETWORK_DAY = 50_000;
/** R2 deletes at most 1,000 keys per call. */
const DELETE_CHUNK = 1000;

export type StoreResult = { stored: number; over_limit: boolean };

export const objectKey = (day: number, networkId: string, installId: string, batchId: string) =>
  `v1/${new Date(day).toISOString().slice(0, 10)}/${networkId}/${installId}/${batchId}.jsonl.gz`;

async function gzipLines(records: unknown[]): Promise<Uint8Array> {
  const text = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Stores one batch of a linked server. A retried batch (same install and batch_id) is answered as stored without a
 * second write. The day's limit is reserved in the same statement that indexes the batch, so concurrent batches can
 * never pass it together; the object is written after the reservation and the reservation undone if that fails.
 */
export async function storeProbeRecords(env: Env & { PROBE_RECORDS: R2Bucket }, installId: string, networkId: string,
  req: ProbeRecordsRequest, now: number): Promise<StoreResult> {
  const day = Math.floor(now / DAY) * DAY, n = req.records.length;
  const key = objectKey(day, networkId, installId, req.batch_id);
  const reserved = await env.DB.prepare(
    `INSERT INTO probe_record_batches (install_id, batch_id, network_id, day, received_at, records, object_key)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
     WHERE (SELECT COALESCE(SUM(records), 0) FROM probe_record_batches WHERE day = ?4 AND network_id = ?3) + ?6 <= ?8
     ON CONFLICT(install_id, batch_id) DO NOTHING`,
  ).bind(installId, req.batch_id, networkId, day, now, n, key, PROBE_RECORDS_PER_NETWORK_DAY).run();
  if ((reserved.meta.changes ?? 0) === 0) {
    const earlier = await env.DB.prepare("SELECT records FROM probe_record_batches WHERE install_id = ? AND batch_id = ?")
      .bind(installId, req.batch_id).first<{ records: number }>();
    return earlier ? { stored: earlier.records, over_limit: false } : { stored: 0, over_limit: true };
  }
  try {
    await env.PROBE_RECORDS.put(key, await gzipLines(req.records), {
      httpMetadata: { contentType: "application/x-ndjson", contentEncoding: "gzip" },
      customMetadata: { schema: String(req.schema), records: String(n) },
    });
  } catch (failed) {
    await env.DB.prepare("DELETE FROM probe_record_batches WHERE install_id = ? AND batch_id = ?").bind(installId, req.batch_id).run();
    throw failed;
  }
  return { stored: n, over_limit: false };
}

async function deleteObjects(env: Env, rows: { object_key: string }[]) {
  if (!env.PROBE_RECORDS) return;
  for (let i = 0; i < rows.length; i += DELETE_CHUNK) await env.PROBE_RECORDS.delete(rows.slice(i, i + DELETE_CHUNK).map((r) => r.object_key));
}

/**
 * Daily: deletes batches past the retention, objects first. The bucket's lifecycle rule (docs/DEPLOY.md) deletes them
 * too; this keeps the index and the bucket in step even without it.
 */
export async function purgeProbeRecords(env: Env, now = Date.now()): Promise<void> {
  const before = Math.floor((now - PROBE_RECORDS_RETENTION) / DAY) * DAY;
  for (;;) {
    const rows = (await env.DB.prepare("SELECT install_id, batch_id, object_key FROM probe_record_batches WHERE day < ? LIMIT 1000")
      .bind(before).all<{ install_id: string; batch_id: string; object_key: string }>()).results;
    if (rows.length === 0) return;
    await deleteObjects(env, rows);
    await env.DB.batch(rows.map((r) => env.DB.prepare("DELETE FROM probe_record_batches WHERE install_id = ? AND batch_id = ?").bind(r.install_id, r.batch_id)));
    if (rows.length < 1000) return;
  }
}

/** A deleted network's records go with it: the objects now, the index with the network's other rows. */
export async function forgetProbeRecords(env: Env, networkId: string): Promise<D1PreparedStatement[]> {
  const rows = (await env.DB.prepare("SELECT object_key FROM probe_record_batches WHERE network_id = ?").bind(networkId)
    .all<{ object_key: string }>()).results;
  await deleteObjects(env, rows);
  return [env.DB.prepare("DELETE FROM probe_record_batches WHERE network_id = ?").bind(networkId)];
}
