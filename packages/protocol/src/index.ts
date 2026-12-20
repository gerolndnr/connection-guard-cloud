// Connection Guard Cloud plugin protocol, version 1.
// Wire format is JSON with snake_case keys. The Java plugin mirrors these
// shapes; contract fixtures in fixtures/ are generated from this file.
import { z } from "zod";
import { ConfigResult, ConfigSnapshot, DesiredConfig, isConfigPath } from "./config.ts";

export * from "./config.ts";

export const PROTOCOL_VERSION = 1;
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_EVENTS_PER_SYNC = 500;
export const MAX_ERRORS_PER_SYNC = 10;

const shortText = (max: number) => z.string().min(1).max(max);
const count = z.number().int().min(0).max(1_000_000_000);

export const Platform = z.enum(["BUKKIT", "BUNGEE", "VELOCITY"]);
export const Phase = z.enum(["PRE_AUTHENTICATION", "LOGIN"]);
export const Mode = z.enum(["OBSERVE", "ENFORCE"]);
export const IdentityTrust = z.enum(["UNTRUSTED", "AUTHENTICATED", "FORWARDED", "PLATFORM_ONLINE", "FLOODGATE", "VERIFIED_FORWARDING"]);
export const Outcome = z.enum(["ALLOW", "DENY", "ERROR"]);
export const DecisionReason = z.enum(["CHECKS_COMPLETE", "FLAG_ALLOWED", "UNKNOWN_ALLOWED", "ACCESS_RULE", "LOOKUP_UNAVAILABLE",
  "OVERLOAD", "VPN_FLAG", "GEO_FLAG", "INTERNAL_ERROR", "IDENTITY_UNAVAILABLE",
  // An admission hook of another plugin (see the plugin's docs/ADMISSION_API.md) refused, or could not answer.
  "EXTERNAL_POLICY", "EXTERNAL_UNAVAILABLE"]);
export const Check = z.enum(["NOT_CHECKED", "EXEMPT", "POSITIVE", "NEGATIVE", "KNOWN", "UNKNOWN"]);
export const Flag = z.enum(["ACCESS_POLICY", "VPN", "GEO", "EXTERNAL_POLICY"]);
export const Scope = z.enum(["VPN", "GEO", "ALL"]);
export const Effect = z.enum(["DENY", "ALLOW", "EXEMPT"]);
export const Match = z.enum(["MATCH", "MISS", "UNKNOWN", "CONFLICT"]);
export const DetectionStatus = z.enum(["POSITIVE", "NEGATIVE", "UNKNOWN"]);
export const DetectionReason = z.enum(["NONE", "TIMEOUT", "RATE_LIMIT", "HTTP_ERROR", "AUTHENTICATION", "INVALID_RESPONSE",
  "NETWORK", "OVERLOADED", "CIRCUIT_OPEN", "BUDGET_EXHAUSTED", "NO_PROVIDER", "CACHE_ERROR", "CANCELLED", "NO_EVIDENCE", "STALE_DATA"]);

const SourceId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

/**
 * Features a plugin understands beyond protocol 1. The dashboard only uses a feature with servers that report it,
 * because older plugins ignore unknown fields: a time-limited rule would otherwise become permanent.
 */
export const CAPABILITY = {
  /** `access_rule.add` honours `expires_at` and removes the rule by itself when it expires. */
  RULE_EXPIRY: "rule_expiry",
  /** `/cg update install` downloads, verifies and prepares a release, so the dashboard can suggest it. */
  UPDATE_COMMAND: "update_command",
} as const;
export const Capability = z.string().regex(/^[a-z][a-z0-9_.-]{0,31}$/);
const CountryCode = z.string().regex(/^[A-Z]{2}$/);
const Ip = z.string().min(2).max(45).regex(/^[0-9a-fA-F:.]+$/);
// Any Java UUID string, not only RFC 4122 ones: Floodgate (Bedrock) players have version-0 UUIDs such as
// 00000000-0000-0000-0009-01f64f65c7c3, which z.uuid() rejects.
const JavaUuid = z.string().regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);

// ---- install ---------------------------------------------------------------

export const InstallRequest = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  platform: Platform,
  platform_version: shortText(128),
  plugin_version: shortText(32),
  java_version: shortText(32),
  network_token: z.string().regex(/^cgn_[A-Za-z0-9_-]{32,64}$/).optional(),
}).strict();
export type InstallRequest = z.infer<typeof InstallRequest>;

export const InstallResponse = z.object({
  install_id: z.string().regex(/^ins_[A-Za-z0-9]{20,32}$/),
  secret: z.string().regex(/^cgs_[A-Za-z0-9_-]{40,64}$/),
  link_code: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/).nullable(),
  link_url: z.string().url().nullable(),
  claimed: z.boolean(),
  next_sync_in: z.number().int().min(5).max(3600),
}).strict();
export type InstallResponse = z.infer<typeof InstallResponse>;

// ---- sync ------------------------------------------------------------------

export const ProviderStatus = z.object({
  id: SourceId,
  scope: Scope,
  attempts: count,
  successes: count,
  last_reason: DetectionReason.nullable(),
  paused: z.boolean(),
  daily_used: count.nullable(),
  daily_budget: count.nullable(),
}).strict();

// Which configured source left which kind of hint on an unchecked admission, e.g. "zowi.hosting",
// "blackbox.no_evidence", "proxycheck.failed", plus "other" past the cap. The source part has no dots, so an
// address can never pass as a key.
export const UncheckedSignals = z.record(z.string().regex(/^(?:[a-z0-9_-]{1,48}\.(?:hosting|no_evidence|failed)|other)$/), count)
  .refine((v) => Object.keys(v).length <= 32, "too many signals");
export const AddressFamilies = z.partialRecord(z.enum(["ipv4", "ipv6"]), count);

// Cumulative plugin-lifetime counts, never a delta to add again on each heartbeat.
// Deliberate exemptions and CG-denied connections are excluded. No player data.
export const VpnUncheckedAllowed = z.object({
  total: count,
  since_summary: count,
  window_seconds: count,
  reasons: z.partialRecord(DetectionReason, count),
  // Absent on plugins before 0.6.2.
  signals: UncheckedSignals.optional(),
  families: AddressFamilies.optional(),
}).strict().refine((v) => v.since_summary <= v.total, "window exceeds lifetime total");
export type VpnUncheckedAllowed = z.infer<typeof VpnUncheckedAllowed>;

export const Status = z.object({
  mode: Mode,
  uptime_seconds: count,
  providers: z.array(ProviderStatus).max(32),
  warnings: z.array(z.string().regex(/^[a-z0-9_.-]{1,64}$/)).max(32),
  config_version: z.number().int().min(0).nullable(),
  cache_type: z.enum(["NONE", "SQLITE", "REDIS"]),
  buffered_events: count,
  dropped_events: count,
  vpn_unchecked_allowed: VpnUncheckedAllowed.optional(),
  // Lifetime count of logins from loopback/private/CGNAT/link-local addresses, which skip VPN and country checks.
  // Usually a backend behind a proxy without IP forwarding. Absent on plugins before 0.6.2.
  local_address_logins: count.optional(),
  // Only once linked: effective values of the dashboard-configurable settings, and which come from the dashboard.
  config: ConfigSnapshot.nullable(),
  managed: z.array(z.string()).max(64),
  config_result: ConfigResult.nullable(),
  // Absent on plugins that predate capabilities; treat as none.
  capabilities: z.array(Capability).max(16).optional(),
}).strict();
export type Status = z.infer<typeof Status>;

// Aggregate counters since the previous successful sync. Contain no personal data.
export const Counters = z.object({
  window_start: z.number().int(),
  window_end: z.number().int(),
  checks: count,
  allowed: count,
  denied: count,
  errors: count,
  vpn_positive: count,
  geo_flagged: count,
  cache_hits: count,
  lookups: count,
  latency_ms_p50: z.number().int().min(0).max(600_000).nullable(),
  latency_ms_p95: z.number().int().min(0).max(600_000).nullable(),
  countries: z.record(CountryCode, count).refine((r) => Object.keys(r).length <= 64, "too many countries"),
  reasons: z.partialRecord(DecisionReason, count),
}).strict();
export type Counters = z.infer<typeof Counters>;

/** What a source said the address is (Intel: the lists it appears on; APIs: their type fields). */
export const SourceType = z.enum(["VPN", "PROXY", "TOR", "RELAY", "HOSTING"]);

export const EventSource = z.object({
  id: SourceId,
  scope: Scope,
  status: DetectionStatus,
  reason: DetectionReason,
  duration_ms: z.number().int().min(0).max(600_000),
  voting: z.boolean(),
  from_cache: z.boolean(),
  country: CountryCode.nullable(),
  asn: z.number().int().min(0).max(4_294_967_295).nullable(),
  isp: z.string().max(128).nullable(),
  risk: z.number().int().min(0).max(100).nullable(),
  // Plugins from 0.5.2; absent when unknown.
  types: z.array(SourceType).max(5).optional(),
  data_as_of: z.number().int().nullable().optional(),
}).strict();

export const EventRule = z.object({
  id: z.string().min(1).max(64),
  scope: Scope,
  effect: Effect,
  match: Match,
  selected: z.boolean(),
}).strict();

// The name the player reported at login (plugins from 0.6.2). Not authentication proof: identity_trust says how far
// the entry is verified, and offline-mode, Floodgate and pre-authentication entries have a name but no verified UUID.
export const PlayerName = z.string().min(1).max(32).regex(/^[^\p{Cc}\p{Cf}\p{Cs}]+$/u);

// One login decision. Only sent once the install is linked to a network.
export const DecisionEvent = z.object({
  id: JavaUuid,
  at: z.number().int(),
  platform: Platform,
  phase: Phase,
  mode: Mode,
  outcome: Outcome,
  reason: DecisionReason,
  identity_trust: IdentityTrust,
  uuid: JavaUuid.nullable(),
  name: PlayerName.optional(),
  ip: Ip,
  vpn: Check,
  geo: Check,
  flags: z.array(Flag).max(4),
  duration_ms: z.number().int().min(0).max(600_000),
  sources: z.array(EventSource).max(16),
  rules: z.array(EventRule).max(16),
}).strict();
export type DecisionEvent = z.infer<typeof DecisionEvent>;

// ---- error reports -----------------------------------------------------------

/**
 * Connection Guard's own exceptions, aggregated by the plugin (see the plugin's cloud.error-reports switch). Never a
 * message text: only class names, the plugin's own stack frames and counts. Sent by unlinked servers too, so nothing
 * here may identify a player, an operator or a machine.
 */
export const ErrorContext = z.enum(["STARTUP", "RELOAD", "LOOKUP", "CACHE", "SYNC", "COMMAND", "OTHER"]);
/** Frames from the plugin's own (and shaded) classes; anything else, such as a path or another plugin, is not one. */
export const OWN_CLASS = /^com\.github\.gerolndnr\.connectionguard\.[A-Za-z0-9_$]+(?:\.[A-Za-z0-9_$]+){0,30}$/;
const JavaClass = z.string().max(200).regex(/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*){0,30}$/);
export const ErrorFrame = z.object({
  class: z.string().max(200).regex(OWN_CLASS),
  method: z.string().regex(/^[A-Za-z_$<][A-Za-z0-9_$<>]{0,127}$/),
  line: z.number().int().min(0).max(1_000_000).nullable(),
}).strict();
export const ErrorReport = z.object({
  /** 16 hex characters of SHA-256 over type and the top five own frames: the same bug has the same fingerprint everywhere. */
  fingerprint: z.string().regex(/^[0-9a-f]{16}$/),
  type: JavaClass,
  cause_type: JavaClass.nullable(),
  frames: z.array(ErrorFrame).min(1).max(12),
  context: ErrorContext,
  count: z.number().int().min(1).max(1_000_000_000),
  first_at: z.number().int(),
  last_at: z.number().int(),
}).strict().refine((r) => r.first_at <= r.last_at, "first_at after last_at");
export type ErrorReport = z.infer<typeof ErrorReport>;

/**
 * Network signals for Connection Guard Intel (plugins from 0.6.2): per IPv4 /24 or IPv6 /48 prefix seen in a six-hour
 * window, counts only. Never an address, account, name or rule. Prefixes are written as the plugin's
 * NetworkSignals.prefix writes them; private, loopback, CGNAT and link-local ranges are never valid.
 */
export const MAX_SIGNAL_PREFIXES = 512;
const V4_PREFIX = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.0\/24$/;
const V6_PREFIX = /^([0-9a-f]{1,4}):([0-9a-f]{1,4}):([0-9a-f]{1,4})::\/48$/;
export function isPublicSignalPrefix(p: string): boolean {
  const v4 = V4_PREFIX.exec(p);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168));
  }
  const v6 = V6_PREFIX.exec(p);
  if (!v6) return false;
  const first = parseInt(v6[1]!, 16);
  // Only global unicast (2000::/3) is a player's address.
  return first >= 0x2000 && first < 0x4000;
}
export const SignalPrefix = z.object({
  p: z.string().max(48).refine(isPublicSignalPrefix),
  logins: count,
  accounts: count,
  vpn: count,
  denied: count,
  banned: count,
  allowed_by_rule: count,
}).strict();
export const NetworkSignals = z.object({
  prefixes: z.array(SignalPrefix).max(MAX_SIGNAL_PREFIXES),
  overflow: count,
}).strict();
export type NetworkSignals = z.infer<typeof NetworkSignals>;

/**
 * Connection-probe counts (Velocity plugins from 0.6.3, linked servers that contribute signals): per six-hour window, how
 * often each measured connection trait value occurred on logins the plugin judged VPN, hosting or clean or could not
 * judge. Signal names and values are short closed tokens (a bucket such as "<40", a class such as "wireguard"); never a
 * record, address, prefix, account, name, skin or locale. The plugin holds back windows with fewer than five logins.
 * Signal "joint" counts combinations of seven coarse traits (a seven-character code), each only once at least three
 * logins had it; "_other" holds a signal's rarest values and "_suppressed" combinations that never reached three.
 * `schema` versions the plugin's definitions (ProbeCounts.SCHEMA); totals are kept per schema. Meaning of every
 * signal and code: docs/PROBE_DATA.md.
 */
export const MAX_PROBE_COUNTS = 1000;
export const ProbeLabel = z.enum(["vpn", "hosting", "clean", "unlabelled"]);
export const ProbeCount = z.object({
  s: z.string().regex(/^[a-z0-9_]{1,40}$/),
  // Never an address, even one that would fit the token rules.
  v: z.string().regex(/^[a-z0-9_<>=.-]{1,24}$/).refine((v) => !/^\d+\.\d+\.\d+\.\d+$/.test(v), "address-shaped value"),
  l: ProbeLabel,
  n: count,
}).strict();
export const ProbeCounts = z.object({
  // Absent: definitions before the first release (stored as 0).
  schema: z.number().int().min(0).max(1000).optional(),
  logins: z.number().int().min(5).max(1_000_000_000),
  overflow: count,
  counts: z.array(ProbeCount).max(MAX_PROBE_COUNTS),
}).strict();
export type ProbeCounts = z.infer<typeof ProbeCounts>;

/**
 * Connection-probe records (Velocity plugins from 0.7.1, linked servers with cloud.contribute-probe-records on): one
 * cleaned record per probed login, sent after the six-hour window in batches to POST /v1/probe/records, never with the
 * sync. A record carries no IP address, prefix, UUID, name, skin, language or typed server address. The account and
 * the /24 or /48 appear only as weekly pseudonyms the server derives with its own key (the cloud cannot reverse them or
 * link them across weeks), the time only as the UTC hour. Meaning of every field: docs/PROBE_DATA.md.
 */
export const PROBE_RECORDS_SCHEMA = 1;
export const MAX_PROBE_RECORDS_PER_BATCH = 1000;
export const PROBE_RECORDS_MAX_BODY_BYTES = 2 * 1024 * 1024;
const pseudonym = z.string().regex(/^[0-9a-f]{16}$/);
const millis = z.number().min(0).max(600_000);
/** An enum name from the plugin (a decision reason, outcome, provider status): tolerant of values added later. */
const enumToken = z.string().regex(/^[A-Z0-9_]{1,40}$/);
export const ProbeRecord = z.object({
  hour: z.number().int().min(0).refine((v) => v % 3600 === 0, "not a whole hour"),
  label: ProbeLabel,
  joined: z.boolean(),
  complete: z.boolean(),
  days_running: z.number().int().min(0).max(100_000),
  acct: pseudonym.optional(),
  new_acct: z.boolean().optional(),
  net: pseudonym,
  net_accounts: z.number().int().min(0).max(100_000).optional(),
  net_new_share: z.number().min(0).max(1).optional(),
  net_ping_spread_ms: millis.optional(),
  family: z.union([z.literal(4), z.literal(6)]),
  behind_tcp_proxy: z.boolean().optional(),
  tcp: z.object({
    peer_mss: z.number().int().min(0).max(65_535),
    mss_class: z.string().regex(/^[a-z_]{1,16}$/),
    timestamps: z.boolean(),
    sack: z.boolean(),
    peer_wscale: z.number().int().min(-1).max(14),
    login_rtt_ms: millis.optional(),
    rtt_ms: millis.optional(),
    rttvar_ms: millis.optional(),
  }).strict().optional(),
  ping: z.object({
    n: z.number().int().min(0).max(64),
    min_ms: millis.optional(),
    median_ms: millis.optional(),
    gap_ms: z.number().min(-600_000).max(600_000).optional(),
    proxy_suspected: z.boolean().optional(),
  }).strict().optional(),
  ptr: z.string().regex(/^[a-z]{1,16}$/).optional(),
  client: z.object({
    protocol: z.number().int().min(0).max(1_000_000_000).optional(),
    vhost: z.enum(["name", "ip"]).optional(),
    brand: z.string().regex(/^[a-z]{1,16}$/).optional(),
    bedrock_os: z.string().regex(/^[a-z0-9_]{1,24}$/).optional(),
    handshake_to_login_ms: millis.optional(),
    login_to_join_ms: millis.optional(),
    locale_country_match: z.boolean().optional(),
    skin_shared_3plus: z.boolean().optional(),
  }).strict().optional(),
  verdict: z.object({
    phase: enumToken.optional(),
    outcome: enumToken.optional(),
    reason: enumToken.optional(),
    vpn: enumToken.optional(),
    geo: enumToken.optional(),
    flags: z.array(enumToken).max(16).optional(),
    sources: z.array(z.object({
      id: z.string().regex(/^[a-z0-9_.-]{1,40}$/),
      status: enumToken,
      types: z.array(enumToken).max(16).optional(),
    }).strict()).max(16).optional(),
    asn: z.number().int().min(0).max(4_294_967_295).optional(),
    country: z.string().regex(/^[A-Z]{2}$/).optional(),
  }).strict().optional(),
}).strict();
export type ProbeRecord = z.infer<typeof ProbeRecord>;
export const ProbeRecordsRequest = z.object({
  schema: z.literal(PROBE_RECORDS_SCHEMA),
  // The same id on a retry, so a batch is stored once.
  batch_id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  records: z.array(ProbeRecord).min(1).max(MAX_PROBE_RECORDS_PER_BATCH),
}).strict();
export type ProbeRecordsRequest = z.infer<typeof ProbeRecordsRequest>;
export const ProbeRecordsResponse = z.object({
  stored: z.number().int().min(0),
  // Records this cloud could not read (a newer plugin), left out on their own.
  dropped: z.number().int().min(0),
  // The network's records for the day reached the limit; the plugin drops the rest of the window.
  over_limit: z.boolean(),
}).strict();
export type ProbeRecordsResponse = z.infer<typeof ProbeRecordsResponse>;

/** Drops records this version cannot read one by one, so a newer plugin never loses a whole batch. */
export function tolerateProbeRecords(json: unknown): { json: unknown; dropped: number } {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return { json, dropped: 0 };
  const body = { ...(json as Record<string, unknown>) };
  if (!Array.isArray(body.records) || body.records.length > MAX_PROBE_RECORDS_PER_BATCH) return { json: body, dropped: 0 };
  const kept = body.records.filter((r) => ProbeRecord.safeParse(r).success);
  const dropped = body.records.length - kept.length;
  body.records = kept;
  return { json: body, dropped };
}

export const CommandResult = z.object({
  id: z.string().regex(/^cmd_[A-Za-z0-9]{12,32}$/),
  ok: z.boolean(),
  message: z.string().max(512).nullable(),
}).strict();

export const SyncRequest = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  seq: z.number().int().min(0),
  plugin_version: shortText(32),
  platform_version: shortText(128),
  status: Status,
  counters: Counters,
  events: z.array(DecisionEvent).max(MAX_EVENTS_PER_SYNC),
  command_results: z.array(CommandResult).max(64),
  // Plugins from 0.5.2; older ones never send it.
  errors: z.array(ErrorReport).max(MAX_ERRORS_PER_SYNC).optional(),
  // Plugins from 0.6.2, once per six-hour window.
  signals: NetworkSignals.optional(),
  // Velocity plugins from 0.6.2, with the signal window.
  probe: ProbeCounts.optional(),
}).strict();
export type SyncRequest = z.infer<typeof SyncRequest>;

/**
 * Makes a sync from a newer plugin parse against this protocol version. A plugin that adds an enum value (a new
 * decision reason, flag or provider status) would otherwise fail the strict schema and lose the whole sync,
 * counters and command results included. Instead, events this version cannot read are dropped one by one and
 * unknown reason keys leave the counters; both are counted so the dashboard can say so. Everything else stays
 * strict.
 */
/** Where a dropped event failed, as "sources[].types[]:invalid_value": field path and zod code, never a value. */
function issueKeys(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.map((p) => (typeof p === "number" ? "[]" : String(p))).join(".").replace(/\.\[\]/g, "[]")}:${i.code}`);
}

export function tolerateSync(json: unknown): { json: unknown; dropped_events: number; dropped_reasons: number; dropped_errors: number; issues: string[] } {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return { json, dropped_events: 0, dropped_reasons: 0, dropped_errors: 0, issues: [] };
  const body = { ...(json as Record<string, unknown>) };
  let droppedEvents = 0;
  let droppedReasons = 0;
  let droppedErrors = 0;
  const issues = new Set<string>();
  // Error reports are optional diagnostics: a frame that is not the plugin's own is removed, a report that is still
  // unreadable is dropped on its own, and more than the limit are cut. They never cost the sync.
  if (Array.isArray(body.errors)) {
    const kept = body.errors.slice(0, MAX_ERRORS_PER_SYNC).map((r) => {
      if (typeof r !== "object" || r === null || !Array.isArray((r as { frames?: unknown }).frames)) return r;
      const frames = (r as { frames: unknown[] }).frames.filter((f) => ErrorFrame.safeParse(f).success);
      return { ...r, frames };
    }).filter((r) => ErrorReport.safeParse(r).success);
    droppedErrors = body.errors.length - kept.length;
    body.errors = kept;
  } else if ("errors" in body && body.errors !== undefined) {
    droppedErrors = 1;
    delete body.errors;
  }
  if (Array.isArray(body.events) && body.events.length <= MAX_EVENTS_PER_SYNC) {
    // An unreadable reported name costs only the name, never the decision.
    const events = body.events.map((e) => {
      if (typeof e !== "object" || e === null || !("name" in e) || PlayerName.safeParse((e as { name: unknown }).name).success) return e;
      issues.add("name");
      const { name: _name, ...rest } = e as Record<string, unknown>;
      return rest;
    });
    const kept = events.filter((e) => {
      const r = DecisionEvent.safeParse(e);
      if (!r.success) for (const key of issueKeys(r.error)) issues.add(key);
      return r.success;
    });
    droppedEvents = body.events.length - kept.length;
    body.events = kept;
  }
  // Network signals are optional: an unreadable prefix is dropped on its own, an unreadable block as a whole.
  if (typeof body.signals === "object" && body.signals !== null && !Array.isArray(body.signals)) {
    const sig = { ...(body.signals as Record<string, unknown>) };
    if (Array.isArray(sig.prefixes)) sig.prefixes = sig.prefixes.slice(0, MAX_SIGNAL_PREFIXES).filter((x) => SignalPrefix.safeParse(x).success);
    body.signals = NetworkSignals.safeParse(sig).success ? sig : undefined;
    if (body.signals === undefined) delete body.signals;
  } else if ("signals" in body) {
    delete body.signals;
  }
  // Probe counts likewise: a count this version cannot read is dropped on its own, an unreadable block as a whole.
  if (typeof body.probe === "object" && body.probe !== null && !Array.isArray(body.probe)) {
    const probe = { ...(body.probe as Record<string, unknown>) };
    if (Array.isArray(probe.counts)) probe.counts = probe.counts.slice(0, MAX_PROBE_COUNTS).filter((x) => ProbeCount.safeParse(x).success);
    body.probe = ProbeCounts.safeParse(probe).success ? probe : undefined;
    if (body.probe === undefined) delete body.probe;
  } else if ("probe" in body) {
    delete body.probe;
  }
  const status = body.status;
  if (typeof status === "object" && status !== null && !Array.isArray(status)) {
    const s = { ...(status as Record<string, unknown>) };
    // A newer plugin's settings snapshot may list paths this version does not offer yet; they are simply not shown.
    if (typeof s.config === "object" && s.config !== null && !Array.isArray(s.config)) {
      s.config = Object.fromEntries(Object.entries(s.config).filter(([path]) => isConfigPath(path)));
    }
    // Unchecked-admission counts are optional diagnostics: a newer reason is left out, and a block this version
    // still cannot read is dropped on its own rather than costing the sync.
    if (typeof s.vpn_unchecked_allowed === "object" && s.vpn_unchecked_allowed !== null && !Array.isArray(s.vpn_unchecked_allowed)) {
      const v = { ...(s.vpn_unchecked_allowed as Record<string, unknown>) };
      if (typeof v.reasons === "object" && v.reasons !== null && !Array.isArray(v.reasons)) {
        v.reasons = Object.fromEntries(Object.entries(v.reasons).filter(([key]) => DetectionReason.safeParse(key).success));
      }
      if ("signals" in v && !UncheckedSignals.safeParse(v.signals).success) delete v.signals;
      if ("families" in v && !AddressFamilies.safeParse(v.families).success) delete v.families;
      s.vpn_unchecked_allowed = v;
    }
    if ("local_address_logins" in s && !count.safeParse(s.local_address_logins).success) delete s.local_address_logins;
    if ("vpn_unchecked_allowed" in s && !VpnUncheckedAllowed.safeParse(s.vpn_unchecked_allowed).success) delete s.vpn_unchecked_allowed;
    // A new failure reason on a provider reads as "no reason given" rather than losing the status.
    if (Array.isArray(s.providers)) {
      s.providers = s.providers.map((p) => (typeof p === "object" && p !== null && "last_reason" in p
        && !DetectionReason.safeParse((p as { last_reason: unknown }).last_reason).success && (p as { last_reason: unknown }).last_reason !== null
        ? { ...p, last_reason: null } : p));
    }
    body.status = s;
  }
  const counters = body.counters;
  if (typeof counters === "object" && counters !== null && !Array.isArray(counters)) {
    const reasons = (counters as Record<string, unknown>).reasons;
    if (typeof reasons === "object" && reasons !== null && !Array.isArray(reasons)) {
      const known = Object.entries(reasons).filter(([key]) => DecisionReason.safeParse(key).success);
      droppedReasons = Object.keys(reasons).length - known.length;
      body.counters = { ...counters, reasons: Object.fromEntries(known) };
    }
  }
  return { json: body, dropped_events: droppedEvents, dropped_reasons: droppedReasons, dropped_errors: droppedErrors,
    issues: [...issues].sort().slice(0, 10) };
}

// Commands the dashboard queues for one install. The plugin only executes
// the closed set below; anything else is rejected client side.
export const Command = z.discriminatedUnion("type", [
  // `target` is canonical (rules.ts): addresses as the plugin's IpNetwork stores them ("203.0.113.5/32"), UUIDs in
  // lower case, or a 0.5.0 selector (ASN:3320, isp:…, operator:…, country:DE, type:TOR). access_rule.remove sends
  // the same string, because the plugin removes on an exact, case-insensitive match.
  z.object({ id: CommandResult.shape.id, type: z.literal("access_rule.add"), effect: Effect, scope: Scope,
    target: z.string().min(1).max(64), note: z.string().max(128).nullable(),
    // Epoch milliseconds (UTC) after which the plugin removes the rule. Null or absent: permanent. Only sent to
    // servers that report CAPABILITY.RULE_EXPIRY; a plugin must ignore a rule whose expires_at is already past.
    expires_at: z.number().int().positive().nullable().optional() }).strict(),
  z.object({ id: CommandResult.shape.id, type: z.literal("access_rule.remove"), effect: Effect,
    target: z.string().min(1).max(64) }).strict(),
  z.object({ id: CommandResult.shape.id, type: z.literal("cache.clear"), ip: Ip.nullable() }).strict(),
  z.object({ id: CommandResult.shape.id, type: z.literal("unlink") }).strict(),
]);
export type Command = z.infer<typeof Command>;

export const SyncResponse = z.object({
  next_sync_in: z.number().int().min(5).max(3600),
  live: z.boolean(),
  claimed: z.boolean(),
  network_name: z.string().max(64).nullable(),
  link_code: InstallResponse.shape.link_code,
  link_url: InstallResponse.shape.link_url,
  accept_events: z.boolean(),
  commands: z.array(Command).max(32),
  config: DesiredConfig.nullable(),
}).strict();
export type SyncResponse = z.infer<typeof SyncResponse>;

export const ErrorResponse = z.object({
  error: z.enum(["bad_request", "unauthorized", "unsupported_protocol", "rate_limited", "payload_too_large", "internal",
    // POST /v1/probe/records only.
    "not_linked", "not_offered"]),
  retry_in: z.number().int().min(5).max(86_400).nullable(),
}).strict();
export type ErrorResponse = z.infer<typeof ErrorResponse>;
