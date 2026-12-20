import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { probeRecordsRequest } from "@cg/protocol/examples";
import type { InstallResponse, ProbeRecordsRequest, ProbeRecordsResponse } from "@cg/protocol";
import { ORIGIN, api, claim, install, login } from "./helpers.ts";
import { PROBE_RECORDS_PER_NETWORK_DAY, PROBE_RECORDS_RETENTION, purgeProbeRecords } from "../src/probe-records.ts";
import { DAY } from "../src/util.ts";

const post = (ins: InstallResponse, body: unknown) => SELF.fetch(`${ORIGIN}/v1/probe/records`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${ins.install_id}.${ins.secret}` },
  body: JSON.stringify(body),
});
const linked = async () => {
  const cookie = await login();
  const ins = await install();
  const { network_id } = await (await claim(cookie, ins.link_code!, `Probe ${Math.random()}`)).json<{ network_id: string }>();
  return { ins, network_id, cookie };
};
const batch = (batch_id: string, records = probeRecordsRequest.records): ProbeRecordsRequest => ({ ...probeRecordsRequest, batch_id, records });
const rows = (networkId: string) => env.DB.prepare("SELECT * FROM probe_record_batches WHERE network_id = ?").bind(networkId)
  .all<{ object_key: string; records: number; day: number }>().then((r) => r.results);
async function lines(key: string): Promise<Record<string, unknown>[]> {
  const object = await env.PROBE_RECORDS!.get(key);
  const text = await new Response(object!.body.pipeThrough(new DecompressionStream("gzip"))).text();
  return text.trim().split("\n").map((l) => JSON.parse(l));
}

describe("connection-probe records", () => {
  it("stores a linked server's batch once as gzip JSONL, also when it is retried", async () => {
    const { ins, network_id } = await linked();
    for (let i = 0; i < 2; i++) {
      const res = await post(ins, batch("batch-retry-1"));
      expect(res.status).toBe(200);
      expect(await res.json<ProbeRecordsResponse>()).toEqual({ stored: 2, dropped: 0, over_limit: false });
    }
    const stored = await rows(network_id);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.object_key).toMatch(new RegExp(`^v1/\\d{4}-\\d{2}-\\d{2}/${network_id}/${ins.install_id}/batch-retry-1\\.jsonl\\.gz$`));
    expect(await lines(stored[0]!.object_key)).toEqual(probeRecordsRequest.records);
  });

  it("refuses unlinked servers and unknown credentials", async () => {
    const unlinked = await install();
    expect((await post(unlinked, batch("batch-unlinked"))).status).toBe(403);
    expect((await post({ ...unlinked, secret: `cgs_${"x".repeat(43)}` }, batch("batch-bad-auth"))).status).toBe(401);
  });

  it("drops a record that carries anything else, such as an address, on its own", async () => {
    const { ins, network_id } = await linked();
    const [vpn, clean] = probeRecordsRequest.records;
    const withAddress = { ...clean, ip: "203.0.113.7" };
    const withPrefix = { ...vpn, net: "203.0.113.0/24" };
    const res = await post(ins, { ...batch("batch-mixed"), records: [vpn, withAddress, withPrefix] });
    expect(await res.json<ProbeRecordsResponse>()).toEqual({ stored: 1, dropped: 2, over_limit: false });
    const [row] = await rows(network_id);
    const text = JSON.stringify(await lines(row!.object_key));
    expect(text).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    // A batch whose records are all unreadable stores nothing, and is no error.
    const none = await post(ins, { ...batch("batch-none"), records: [withAddress] });
    expect(await none.json<ProbeRecordsResponse>()).toEqual({ stored: 0, dropped: 1, over_limit: false });
    expect(await rows(network_id)).toHaveLength(1);
  });

  it("refuses a malformed batch", async () => {
    const { ins } = await linked();
    expect((await post(ins, { ...batch("batch-schema"), schema: 2 })).status).toBe(400);
    expect((await post(ins, { ...batch("bad id!") })).status).toBe(400);
  });

  it("stops at the network's daily limit", async () => {
    const { ins, network_id } = await linked();
    const day = Math.floor(Date.now() / DAY) * DAY;
    await env.DB.prepare("INSERT INTO probe_record_batches VALUES (?, 'filler', ?, ?, ?, ?, 'v1/filler')")
      .bind(ins.install_id, network_id, day, Date.now(), PROBE_RECORDS_PER_NETWORK_DAY - 1).run();
    const res = await post(ins, batch("batch-over"));
    expect(await res.json<ProbeRecordsResponse>()).toEqual({ stored: 0, dropped: 0, over_limit: true });
    expect(await env.PROBE_RECORDS!.head(`v1/${new Date(day).toISOString().slice(0, 10)}/${network_id}/${ins.install_id}/batch-over.jsonl.gz`)).toBeNull();
  });

  it("deletes a network's records with the network", async () => {
    const { ins, network_id, cookie } = await linked();
    await post(ins, batch("batch-delete"));
    const [row] = await rows(network_id);
    expect(await env.PROBE_RECORDS!.head(row!.object_key)).not.toBeNull();
    const name = (await env.DB.prepare("SELECT name FROM networks WHERE id = ?").bind(network_id).first<string>("name"))!;
    expect((await api(cookie, `/networks/${network_id}`, { method: "DELETE", json: { confirm: name } })).status).toBe(200);
    expect(await rows(network_id)).toHaveLength(0);
    expect(await env.PROBE_RECORDS!.head(row!.object_key)).toBeNull();
  });

  it("purges batches past the retention, objects included", async () => {
    const { ins, network_id } = await linked();
    await post(ins, batch("batch-old"));
    await post(ins, batch("batch-new"));
    const [old] = (await rows(network_id)).filter((r) => r.object_key.includes("batch-old"));
    await env.DB.prepare("UPDATE probe_record_batches SET day = day - ? WHERE object_key = ?").bind(PROBE_RECORDS_RETENTION + DAY, old!.object_key).run();
    await purgeProbeRecords(env);
    const left = await rows(network_id);
    expect(left.map((r) => r.object_key.split("/").pop())).toEqual(["batch-new.jsonl.gz"]);
    expect(await env.PROBE_RECORDS!.head(old!.object_key)).toBeNull();
  });
});
