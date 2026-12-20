// Canonical example payloads. Used by the backend tests and written to
// fixtures/ for the Java plugin's contract tests.
import type { DecisionEvent, ErrorReport, InstallRequest, ProbeRecordsRequest, SyncRequest, SyncResponse } from "./index.ts";

export const installRequest: InstallRequest = {
  protocol: 1,
  platform: "VELOCITY",
  platform_version: "Velocity 3.4.0-SNAPSHOT",
  plugin_version: "0.5.0",
  java_version: "21.0.4",
};

export const decisionEvent: DecisionEvent = {
  id: "6f1b6f3e-8d2a-4b8e-9c55-3f0d7c3c2a11",
  at: 1_791_100_000_000,
  platform: "VELOCITY",
  phase: "LOGIN",
  mode: "OBSERVE",
  outcome: "ALLOW",
  reason: "FLAG_ALLOWED",
  identity_trust: "AUTHENTICATED",
  uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5",
  ip: "203.0.113.24",
  vpn: "POSITIVE",
  geo: "KNOWN",
  flags: ["VPN"],
  duration_ms: 182,
  sources: [{
    id: "proxycheck", scope: "VPN", status: "POSITIVE", reason: "NONE", duration_ms: 171, voting: true,
    from_cache: false, country: "NL", asn: 64500, isp: "Example Hosting B.V.", risk: 88,
  }],
  rules: [],
};

export const syncRequest: SyncRequest = {
  protocol: 1,
  seq: 7,
  plugin_version: "0.5.0",
  platform_version: "Velocity 3.4.0-SNAPSHOT",
  status: {
    mode: "OBSERVE",
    uptime_seconds: 3600,
    providers: [{ id: "proxycheck", scope: "VPN", attempts: 40, successes: 39, last_reason: "TIMEOUT", paused: false,
      daily_used: 40, daily_budget: 1000 }],
    warnings: ["mode.observe"],
    capabilities: ["rule_expiry"],
    config_version: null,
    cache_type: "SQLITE",
    buffered_events: 0,
    dropped_events: 0,
    config: {
      "operation.mode": "OBSERVE",
      "provider.vpn.proxycheck.enabled": true,
      "provider.vpn.proxycheck.api-key": { set: true, hint: "a1b2" },
      "behavior.geo.list": ["CN"],
    },
    managed: ["behavior.geo.list"],
    config_result: { version: 1, ok: true, message: null },
  },
  counters: {
    window_start: 1_791_099_940_000,
    window_end: 1_791_100_000_000,
    checks: 3, allowed: 3, denied: 0, errors: 0, vpn_positive: 1, geo_flagged: 0, cache_hits: 1, lookups: 2,
    latency_ms_p50: 95, latency_ms_p95: 182,
    countries: { DE: 2, NL: 1 },
    reasons: { CHECKS_COMPLETE: 2, FLAG_ALLOWED: 1 },
  },
  events: [decisionEvent],
  command_results: [],
};

export const syncResponse: SyncResponse = {
  next_sync_in: 60,
  live: false,
  claimed: true,
  network_name: "Example Network",
  link_code: null,
  link_url: null,
  accept_events: true,
  commands: [
    { id: "cmd_abcdefghijkl", type: "access_rule.add", effect: "ALLOW", scope: "VPN", target: "203.0.113.24", note: "dashboard" },
    // Time-limited: let a verified player in for one hour (2026-10-04 16:00 UTC).
    { id: "cmd_mnopqrstuvwx", type: "access_rule.add", effect: "ALLOW", scope: "ALL", target: "069a79f4-44e9-4726-a5be-fca90e38aaf5",
      note: "dashboard: from decision", expires_at: 1791129600000 },
  ],
  config: {
    version: 2,
    reset: false,
    values: { "operation.mode": "ENFORCE", "behavior.geo.list": ["CN", "RU"], "provider.vpn.iphub.api-key": "testkey123" },
    keep_secrets: ["provider.vpn.proxycheck.api-key"],
  },
};

/** One aggregated error report, as a 0.5.2 plugin sends it with a sync. No message text, only own frames. */
export const errorReport: ErrorReport = {
  fingerprint: "3f9c0a1b2d4e5f60",
  type: "java.lang.IllegalStateException",
  cause_type: "java.net.SocketTimeoutException",
  frames: [
    { class: "com.github.gerolndnr.connectionguard.core.vpn.IpQueryVpnProvider", method: "parse", line: 88 },
    { class: "com.github.gerolndnr.connectionguard.core.ConnectionGuard", method: "lambda$lookupVpn$4", line: 301 },
  ],
  context: "LOOKUP",
  count: 37,
  first_at: 1_791_099_000_000,
  last_at: 1_791_099_990_000,
};
export const syncRequestWithErrors: SyncRequest = { ...syncRequest, seq: 8, plugin_version: "0.5.2", errors: [errorReport] };

/** A 0.6.2 sync that closes a six-hour signal window: prefixes and counts, no addresses or accounts. */
export const syncRequestWithSignals: SyncRequest = {
  ...syncRequest, seq: 9, plugin_version: "0.6.2",
  signals: {
    prefixes: [
      { p: "203.0.113.0/24", logins: 3, accounts: 2, vpn: 1, denied: 0, banned: 0, allowed_by_rule: 0 },
      { p: "2001:db8:1::/48", logins: 1, accounts: 1, vpn: 0, denied: 0, banned: 0, allowed_by_rule: 0 },
    ],
    overflow: 0,
  },
};

/** A 0.6.3 Velocity sync with connection-probe counts for the same window: values per verdict, never a login. */
export const syncRequestWithProbe: SyncRequest = {
  ...syncRequestWithSignals, seq: 10,
  probe: {
    schema: 1,
    logins: 6,
    overflow: 0,
    counts: [
      { s: "all", v: "all", l: "vpn", n: 2 },
      { s: "all", v: "all", l: "clean", n: 4 },
      { s: "mss_class", v: "wireguard", l: "vpn", n: 2 },
      { s: "mss_class", v: "standard", l: "clean", n: 4 },
      { s: "ping_gap", v: "<10", l: "clean", n: 4 },
      { s: "protocol", v: "_other", l: "clean", n: 1 },
      { s: "joint", v: "s0mvnnj", l: "clean", n: 3 },
      { s: "joint", v: "_suppressed", l: "vpn", n: 1 },
    ],
  },
};

/**
 * A 0.7.1 Velocity batch of connection-probe records: one cleaned record per login, weekly pseudonyms instead of the
 * account and the /24, the UTC hour instead of the time, never an address, name, skin or language.
 */
export const probeRecordsRequest: ProbeRecordsRequest = {
  schema: 1,
  batch_id: "w1797724800000-3f2a9c1d-0",
  records: [
    {
      hour: 1797746400, label: "vpn", joined: false, complete: false, days_running: 9, net: "5b1e0c7a9d2f4e18",
      net_accounts: 1, family: 4, behind_tcp_proxy: false,
      tcp: { peer_mss: 1380, mss_class: "wireguard", timestamps: true, sack: true, peer_wscale: 7, login_rtt_ms: 41, rtt_ms: 43, rttvar_ms: 31 },
      ping: { n: 0 },
      client: { protocol: 774, vhost: "name", handshake_to_login_ms: 30 },
      verdict: { phase: "PRE_AUTHENTICATION", outcome: "DENY", reason: "VPN_FLAG", vpn: "POSITIVE", geo: "NOT_CHECKED", flags: ["VPN"],
        sources: [{ id: "connectionguard-intel", status: "POSITIVE", types: ["VPN"] }], asn: 9009, country: "NL" },
    },
    {
      hour: 1797746400, label: "clean", joined: true, complete: true, days_running: 9, acct: "a91f03c2b7e45d60", new_acct: false,
      net: "0d4c2e9b71a3f586", net_accounts: 6, net_new_share: 0.17, net_ping_spread_ms: 4, family: 4, behind_tcp_proxy: false,
      tcp: { peer_mss: 1452, mss_class: "pppoe", timestamps: false, sack: true, peer_wscale: 8, login_rtt_ms: 18, rtt_ms: 19, rttvar_ms: 4 },
      ping: { n: 12, min_ms: 21, median_ms: 24, gap_ms: 2, proxy_suspected: false },
      ptr: "residential",
      client: { protocol: 774, vhost: "name", brand: "vanilla", bedrock_os: "google", handshake_to_login_ms: 30, login_to_join_ms: 420,
        locale_country_match: true, skin_shared_3plus: false },
      verdict: { phase: "PRE_AUTHENTICATION", outcome: "ALLOW", reason: "CHECKS_COMPLETE", vpn: "NEGATIVE", geo: "NOT_CHECKED", flags: [],
        sources: [{ id: "connectionguard-intel", status: "NEGATIVE" }], asn: 3320, country: "DE" },
    },
  ],
};
