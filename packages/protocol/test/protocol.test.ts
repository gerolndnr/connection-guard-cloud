import { describe, expect, it } from "vitest";
import { Command, GATED_PATHS, GATED_VALUES, InstallRequest, SyncRequest, SyncResponse, isConfigPath, isPublicSignalPrefix, supportsPath, supportsValue, tolerateSync } from "../src/index.ts";
import { installRequest, syncRequest, syncRequestWithErrors, syncRequestWithProbe, syncRequestWithSignals, syncResponse } from "../src/examples.ts";

describe("protocol v1", () => {
  it("accepts the canonical examples", () => {
    expect(InstallRequest.parse(installRequest)).toEqual(installRequest);
    expect(SyncRequest.parse(syncRequest)).toEqual(syncRequest);
    expect(SyncResponse.parse(syncResponse)).toEqual(syncResponse);
  });

  it("accepts bounded anonymous VPN coverage while older plugins may omit it", () => {
    const coverage = { total: 52, since_summary: 52, window_seconds: 300, reasons: { BUDGET_EXHAUSTED: 52 } };
    const body = { ...syncRequest, status: { ...syncRequest.status, vpn_unchecked_allowed: coverage } };
    expect(SyncRequest.parse(body).status.vpn_unchecked_allowed).toEqual(coverage);
    expect(SyncRequest.safeParse(syncRequest).success).toBe(true);
    for (const invalid of [
      { ...coverage, total: -1 }, { ...coverage, total: 1.5 }, { ...coverage, total: 1_000_000_001 },
      { ...coverage, since_summary: 53 }, { ...coverage, reasons: { "192.0.2.1": 1 } },
      { ...coverage, ip: "192.0.2.1" }, { ...coverage, reasons: { BUDGET_EXHAUSTED: "52" } },
    ]) expect(SyncRequest.safeParse({ ...body, status: { ...body.status, vpn_unchecked_allowed: invalid } }).success).toBe(false);
  });

  it("keeps the sync when the unchecked-admission block is newer or unreadable", () => {
    const coverage = { total: 3, since_summary: 1, window_seconds: 300, reasons: { BUDGET_EXHAUSTED: 2, SOMETHING_NEW: 1 } };
    const parsed = SyncRequest.parse(tolerateSync({ ...syncRequest, status: { ...syncRequest.status, vpn_unchecked_allowed: coverage } }).json);
    expect(parsed.status.vpn_unchecked_allowed).toEqual({ ...coverage, reasons: { BUDGET_EXHAUSTED: 2 } });
    const broken = SyncRequest.parse(tolerateSync({ ...syncRequest, status: { ...syncRequest.status, vpn_unchecked_allowed: { total: "x" } } }).json);
    expect(broken.status).not.toHaveProperty("vpn_unchecked_allowed");
  });

  it("accepts grey-zone hints and the local-address count, keyed by source and never by address", () => {
    const coverage = { total: 4, since_summary: 1, window_seconds: 300, reasons: { NO_EVIDENCE: 4 },
      signals: { "zowi.hosting": 3, "blackbox.no_evidence": 1, "connectionguard-intel.no_evidence": 4, other: 1 }, families: { ipv4: 3, ipv6: 1 } };
    const body = { ...syncRequest, status: { ...syncRequest.status, vpn_unchecked_allowed: coverage, local_address_logins: 7 } };
    const parsed = SyncRequest.parse(body).status;
    expect(parsed.vpn_unchecked_allowed).toEqual(coverage);
    expect(parsed.local_address_logins).toBe(7);
    for (const signals of [{ "192.0.2.1": 1 }, { "2001:db8::1.failed": 1 }, { "192.0.2.1.failed": 1 }, { "zowi.vpn": 1 },
      { "zowi.hosting": -1 }, Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`s${i}.failed`, 1]))])
      expect(SyncRequest.safeParse({ ...body, status: { ...body.status, vpn_unchecked_allowed: { ...coverage, signals } } }).success).toBe(false);
    expect(SyncRequest.safeParse({ ...body, status: { ...body.status, vpn_unchecked_allowed: { ...coverage, families: { ipv5: 1 } } } }).success).toBe(false);
    expect(SyncRequest.safeParse({ ...body, status: { ...body.status, local_address_logins: -1 } }).success).toBe(false);
  });

  it("drops unreadable hints on their own and keeps the coverage counts", () => {
    const coverage = { total: 2, since_summary: 0, window_seconds: 300, reasons: { NO_EVIDENCE: 2 }, signals: { "192.0.2.1": 2 }, families: { ipv4: 2 } };
    const parsed = SyncRequest.parse(tolerateSync({ ...syncRequest,
      status: { ...syncRequest.status, vpn_unchecked_allowed: coverage, local_address_logins: "many" } }).json).status;
    expect(parsed.vpn_unchecked_allowed).toEqual({ total: 2, since_summary: 0, window_seconds: 300, reasons: { NO_EVIDENCE: 2 }, families: { ipv4: 2 } });
    expect(parsed).not.toHaveProperty("local_address_logins");
  });

  it("accepts network signals as public /24 and /48 prefixes with counts only", () => {
    expect(SyncRequest.parse(syncRequestWithSignals)).toEqual(syncRequestWithSignals);
    for (const p of ["198.51.100.0/24", "8.8.8.0/24", "2a01:4f8:c0c::/48", "2001:db8:0::/48"]) expect(isPublicSignalPrefix(p), p).toBe(true);
    for (const p of ["10.1.2.0/24", "192.168.0.0/24", "127.0.0.0/24", "100.64.3.0/24", "172.16.9.0/24", "169.254.1.0/24", "224.0.0.0/24",
      "203.0.113.5/32", "203.0.113.0/23", "256.1.1.0/24", "fd00:1:2::/48", "fe80:0:0::/48", "2001:db8:1:2::/64", "2001:DB8:1::/48"])
      expect(isPublicSignalPrefix(p), p).toBe(false);
    const withAccount = { ...syncRequestWithSignals, signals: { overflow: 0, prefixes: [{ ...syncRequestWithSignals.signals!.prefixes[0], uuid: "x" }] } };
    expect(SyncRequest.safeParse(withAccount).success).toBe(false);
  });

  it("drops unreadable signal prefixes on their own and an unreadable signal block as a whole", () => {
    const good = syncRequestWithSignals.signals!.prefixes[0]!;
    const mixed = tolerateSync({ ...syncRequest, signals: { overflow: 2, prefixes: [good, { ...good, p: "10.0.0.0/24" }, { ...good, logins: -1 }] } }).json;
    expect(SyncRequest.parse(mixed).signals).toEqual({ overflow: 2, prefixes: [good] });
    expect(SyncRequest.parse(tolerateSync({ ...syncRequest, signals: { prefixes: "all" } }).json)).not.toHaveProperty("signals");
    expect(SyncRequest.parse(tolerateSync({ ...syncRequest, signals: 3 }).json)).not.toHaveProperty("signals");
  });

  it("accepts connection-probe counts as closed tokens per verdict only", () => {
    expect(SyncRequest.parse(syncRequestWithProbe)).toEqual(syncRequestWithProbe);
    const probe = syncRequestWithProbe.probe!, good = probe.counts[2]!;
    for (const bad of [{ ...good, v: "203.0.113.24" }, { ...good, v: "x".repeat(25) }, { ...good, v: "Steve" }, { ...good, s: "skin url" }, { ...good, l: "player" }, { ...good, n: -1 }, { ...good, ip: "x" }])
      expect(SyncRequest.safeParse({ ...syncRequest, probe: { ...probe, counts: [bad] } }).success, JSON.stringify(bad)).toBe(false);
    // Fewer than five logins say too much about each one: the plugin waits, the API refuses.
    expect(SyncRequest.safeParse({ ...syncRequest, probe: { ...probe, logins: 4 } }).success).toBe(false);
  });

  it("drops unreadable probe counts on their own and an unreadable probe block as a whole", () => {
    const probe = syncRequestWithProbe.probe!, good = probe.counts[2]!;
    const mixed = tolerateSync({ ...syncRequest, probe: { ...probe, counts: [good, { ...good, v: "Steve" }, { ...good, l: "new" }] } }).json;
    expect(SyncRequest.parse(mixed).probe).toEqual({ ...probe, counts: [good] });
    expect(SyncRequest.parse(tolerateSync({ ...syncRequest, probe: { ...probe, logins: 2 } }).json)).not.toHaveProperty("probe");
    expect(SyncRequest.parse(tolerateSync({ ...syncRequest, probe: [] }).json)).not.toHaveProperty("probe");
  });

  it("rejects unknown fields so the plugin cannot leak extra data", () => {
    expect(SyncRequest.safeParse({ ...syncRequest, player_names: ["x"] }).success).toBe(false);
    expect(SyncRequest.safeParse({ ...syncRequest, events: [{ ...syncRequest.events[0], email: "x@example.com" }] }).success).toBe(false);
  });

  it("accepts the reported player name (0.6.2) and keeps a decision whose name is unreadable", () => {
    expect(SyncRequest.safeParse({ ...syncRequest, events: [{ ...syncRequest.events[0], name: "Notch" }] }).success).toBe(true);
    const tolerated = tolerateSync({ ...syncRequest, events: [{ ...syncRequest.events[0], name: "bad\u202ename" }] });
    expect(tolerated.dropped_events).toBe(0);
    expect(tolerated.issues).toContain("name");
    expect((tolerated.json as { events: object[] }).events[0]).not.toHaveProperty("name");
  });

  it("accepts time-limited rules and capabilities", () => {
    const add = { id: "cmd_abcdefghijkl", type: "access_rule.add", effect: "ALLOW", scope: "ALL", target: "203.0.113.1", note: null };
    expect(Command.safeParse({ ...add, expires_at: 1791129600000 }).success).toBe(true);
    expect(Command.safeParse({ ...add, expires_at: null }).success).toBe(true);
    expect(Command.safeParse(add).success).toBe(true);
    expect(Command.safeParse({ ...add, expires_at: -1 }).success).toBe(false);
    expect(Command.safeParse({ ...add, expires_at: "1h" }).success).toBe(false);
  });

  it("accepts decisions from admission hooks of other plugins", () => {
    const event = { ...syncRequest.events[0]!, outcome: "DENY", reason: "EXTERNAL_POLICY", flags: ["EXTERNAL_POLICY"] };
    const counters = { ...syncRequest.counters, reasons: { EXTERNAL_POLICY: 2, EXTERNAL_UNAVAILABLE: 1 } };
    expect(SyncRequest.safeParse({ ...syncRequest, events: [event], counters }).success).toBe(true);
  });

  it("keeps a sync from a newer plugin, dropping only what this version cannot read", () => {
    const future = { ...syncRequest.events[0]!, reason: "SOMETHING_NEW" };
    const body = { ...syncRequest, events: [syncRequest.events[0], future],
      counters: { ...syncRequest.counters, reasons: { VPN_FLAG: 3, SOMETHING_NEW: 1 } } };
    expect(SyncRequest.safeParse(body).success).toBe(false);
    const tolerated = tolerateSync(body);
    expect(tolerated.dropped_events).toBe(1);
    expect(tolerated.dropped_reasons).toBe(1);
    const parsed = SyncRequest.parse(tolerated.json);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.counters.reasons).toEqual({ VPN_FLAG: 3 });
  });

  it("keeps a newer plugin's status: unknown settings paths and provider reasons are dropped, not fatal", () => {
    const status = {
      ...syncRequest.status,
      config: { ...syncRequest.status.config, "provider.some-future-switch": true },
      providers: [{ ...syncRequest.status.providers[0]!, last_reason: "SOMETHING_NEW" }],
    };
    const body = { ...syncRequest, status };
    expect(SyncRequest.safeParse(body).success).toBe(false);
    const parsed = SyncRequest.parse(tolerateSync(body).json);
    expect(parsed.status.config).not.toHaveProperty("provider.some-future-switch");
    expect(parsed.status.config).toHaveProperty("operation.mode");
    expect(parsed.status.providers[0]!.last_reason).toBeNull();
  });

  it("offers a release's settings by version until the server has reported its snapshot", () => {
    expect(supportsPath(null, "provider.vpn.blackbox.enabled", "0.6.0")).toBe(true);
    expect(supportsPath(null, "provider.local.connectionguard-intel.enabled", "0.6.1-SNAPSHOT")).toBe(true);
    expect(supportsPath(null, "provider.vpn.blackbox.enabled", "0.5.1")).toBe(false);
    expect(supportsPath(null, "provider.vpn-failover.order", "0.6.0")).toBe(false);
    expect(supportsPath(null, "provider.vpn-failover.order", "0.6.1")).toBe(true);
    expect(supportsPath(null, "provider.vpn.ipqualityscore.api-key", "0.6.1")).toBe(true);
    expect(supportsPath({ "operation.mode": "ENFORCE" }, "provider.vpn-failover.order", "0.6.1")).toBe(false); // the snapshot decides
    // Once reported, the snapshot decides, whatever the version says.
    expect(supportsPath({ "operation.mode": "ENFORCE" }, "provider.vpn.blackbox.enabled", "0.6.0")).toBe(false);
  });

  it("offers gated settings only to servers that report them", () => {
    expect(supportsPath({ "operation.mode": "OBSERVE" }, "operation.mode")).toBe(true);
    expect(supportsPath({ "operation.mode": "OBSERVE" }, "provider.vpn-failover.enabled")).toBe(false);
    expect(supportsPath({ "provider.vpn-failover.enabled": true }, "provider.vpn-failover.enabled")).toBe(true);
    expect(supportsPath(null, "provider.vpn.ipquery.enabled")).toBe(false);
    expect(GATED_PATHS.every((p) => isConfigPath(p))).toBe(true);
  });

  it("offers IP2Location.io country lookups only to plugins that know its key", () => {
    const older = { "provider.geo.service": "IP-API" };
    const newer = { "provider.geo.service": "IP-API", "provider.geo.ip2location.api-key": { set: false, hint: null } };
    expect(supportsValue(older, "provider.geo.service", "IP2Location")).toBe(false);
    expect(supportsValue(older, "provider.geo.service", "ProxyCheck")).toBe(true);
    expect(supportsValue(newer, "provider.geo.service", "IP2Location")).toBe(true);
    // No release is known to carry it yet, so a server that has not reported its settings is not offered it.
    expect(supportsValue(null, "provider.geo.service", "IP2Location", "0.7.0")).toBe(false);
    expect(GATED_VALUES.every((g) => isConfigPath(g.path) && GATED_PATHS.includes(g.requires))).toBe(true);
  });

  it("accepts error reports, and older syncs without them", () => {
    expect(SyncRequest.safeParse(syncRequestWithErrors).success).toBe(true);
    expect(SyncRequest.safeParse(syncRequest).success).toBe(true);
  });

  it("keeps only the plugin's own frames and drops unreadable reports one by one", () => {
    const report = syncRequestWithErrors.errors![0]!;
    const foreign = { ...report, fingerprint: "aaaaaaaaaaaaaaaa", frames: [...report.frames, { class: "org.bukkit.plugin.Foo", method: "run", line: 1 }, { class: "/home/alice/x", method: "y", line: 2 }] };
    const onlyForeign = { ...report, fingerprint: "bbbbbbbbbbbbbbbb", frames: [{ class: "net.other.Plugin", method: "run", line: 1 }] };
    const withMessage = { ...report, fingerprint: "cccccccccccccccc", message: "lookup failed for 203.0.113.9" };
    const tooMany = Array.from({ length: 12 }, (_, i) => ({ ...report, fingerprint: i.toString(16).padStart(16, "0") }));
    const t = tolerateSync({ ...syncRequest, errors: [foreign, onlyForeign, withMessage, ...tooMany] });
    const parsed = SyncRequest.parse(t.json);
    // The first ten are read: the foreign-frame report survives trimmed, the other two are dropped, then seven more.
    expect(parsed.errors!.length).toBe(8);
    expect(parsed.errors![0]!.frames.map((f) => f.class).every((c) => c.startsWith("com.github.gerolndnr.connectionguard."))).toBe(true);
    expect(JSON.stringify(parsed.errors)).not.toContain("203.0.113.9");
    expect(t.dropped_errors).toBe(15 - 8);
    expect(SyncRequest.parse(tolerateSync({ ...syncRequest, errors: "nope" }).json).errors).toBeUndefined();
  });

  it("accepts source categories and data dates from Intel and other providers", () => {
    const src = { ...syncRequest.events[0]!.sources[0]!, id: "connectionguard-intel", types: ["RELAY" as const], data_as_of: 1_791_100_000_000 };
    const event = { ...syncRequest.events[0]!, sources: [src] };
    expect(SyncRequest.safeParse({ ...syncRequest, events: [event] }).success).toBe(true);
    const bad = { ...event, sources: [{ ...src, types: ["SOMETHING"] }] };
    expect(tolerateSync({ ...syncRequest, events: [bad] }).dropped_events).toBe(1);
  });

  it("accepts Floodgate (Bedrock) player UUIDs, which are not RFC 4122", () => {
    const event = { ...syncRequest.events[0]!, identity_trust: "FLOODGATE" as const, uuid: "00000000-0000-0000-0009-01f64f65c7c3" };
    expect(SyncRequest.safeParse({ ...syncRequest, events: [event] }).success).toBe(true);
    expect(tolerateSync({ ...syncRequest, events: [event] }).dropped_events).toBe(0);
    expect(SyncRequest.safeParse({ ...syncRequest, events: [{ ...event, uuid: "not-a-uuid" }] }).success).toBe(false);
  });

  it("names where a dropped event failed, without its values", () => {
    const src = syncRequest.events[0]!.sources[0]!;
    const bad = { ...syncRequest.events[0]!, ip: "fe80::1%eth0", sources: [{ ...src, types: ["SOMETHING"] }] };
    const t = tolerateSync({ ...syncRequest, events: [bad] });
    expect(t.dropped_events).toBe(1);
    expect(t.issues).toEqual(["ip:invalid_format", "sources[].types[]:invalid_value"]);
    expect(JSON.stringify(t.issues)).not.toContain("fe80");
  });

  it("still rejects unknown top-level and status fields after tolerating", () => {
    expect(SyncRequest.safeParse(tolerateSync({ ...syncRequest, player_names: ["x"] }).json).success).toBe(false);
    expect(SyncRequest.safeParse(tolerateSync({ ...syncRequest, status: { ...syncRequest.status, extra: 1 } }).json).success).toBe(false);
    expect(tolerateSync(null).json).toBe(null);
  });

  it("only knows a closed set of commands", () => {
    expect(Command.safeParse({ id: "cmd_abcdefghijkl", type: "console.execute", command: "op x" }).success).toBe(false);
  });

  it("caps events per sync", () => {
    const events = Array.from({ length: 501 }, () => syncRequest.events[0]!);
    expect(SyncRequest.safeParse({ ...syncRequest, events }).success).toBe(false);
  });

  it("rejects unsupported protocol versions", () => {
    expect(InstallRequest.safeParse({ ...installRequest, protocol: 2 }).success).toBe(false);
  });
});

import { ConfigValues, DesiredConfig, SECRET_PATHS } from "../src/config.ts";

describe("dashboard config", () => {
  it("never allows console commands or connection settings", () => {
    for (const path of ["behavior.vpn.execute-command.enabled", "behavior.vpn.execute-command.command", "provider.cache.type",
      "provider.cache.redis.hostname", "identity.trust-forwarded-uuid", "cloud.enabled", "cloud.endpoint"]) {
      expect(ConfigValues.safeParse({ [path]: true }).success, path).toBe(false);
    }
  });

  it("validates each field by type", () => {
    expect(ConfigValues.safeParse({ "operation.mode": "ENFORCE", "behavior.geo.list": ["CN", "RU"], "required-positive-flags": 2 }).success).toBe(true);
    expect(ConfigValues.safeParse({ "operation.mode": "BLOCK" }).success).toBe(false);
    expect(ConfigValues.safeParse({ "behavior.geo.list": ["cn"] }).success).toBe(false);
    expect(ConfigValues.safeParse({ "required-positive-flags": 0 }).success).toBe(false);
    expect(ConfigValues.safeParse({ "behavior.vpn.send-webhook.url": "http://insecure.example" }).success).toBe(false);
    expect(ConfigValues.safeParse({ "provider.vpn.iphub.api-key": "key with spaces" }).success).toBe(false);
  });

  it("keeps only secret paths", () => {
    expect(SECRET_PATHS).toContain("provider.vpn.proxycheck.api-key");
    expect(DesiredConfig.safeParse({ version: 1, reset: false, values: {}, keep_secrets: ["operation.mode"] }).success).toBe(false);
  });
});
