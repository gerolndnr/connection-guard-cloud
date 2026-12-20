// Plugin protocol v1: POST /v1/installs, POST /v1/sync and POST /v1/probe/records.
// Nothing here is on a Minecraft login path: the plugin calls these from a
// background thread and treats every failure as "try again later".
import { Hono, type Context } from "hono";
import { capture, type ServerEvent } from "./analytics.ts";
import { NAMES_SINCE_DPA, acceptedSince } from "./dpa.ts";
import {
  Command, InstallRequest, MAX_BODY_BYTES, PROBE_RECORDS_MAX_BODY_BYTES, ProbeRecordsRequest, SyncRequest, tolerateProbeRecords, tolerateSync,
  type Counters, type ProbeRecordsResponse, type DesiredConfig, type ErrorReport, type ErrorResponse, type InstallResponse, type SyncResponse,
} from "@cg/protocol";
import { openSecrets } from "./secrets.ts";
import type { AppEnv, Env } from "./env.ts";
import { governorState, nextSyncIn } from "./governor.ts";
import { KV_KEY as SIGNALS_KEY, recordSignals } from "./signals.ts";
import { recordProbe } from "./probe.ts";
import { storeProbeRecords } from "./probe-records.ts";
import {
  DAY, gzipJson, hourStart, mergeCounts, newId, newLinkCode, newSecret, readBody, sha256Hex, timingSafeEqualHex,
} from "./util.ts";

const LINK_CODE_TTL = DAY;
// New, still unlinked installs check in every 15 s for their first half hour: that is when operators
// open the link, and the setup assistant should not wait for the server to notice it was linked.
// About 120 extra requests per new install, negligible against the daily budget.
const ONBOARDING_WINDOW = 30 * 60_000;
// Only touch installs.last_seen_at this often when nothing else changed, to save D1 writes. Below the dashboard's
// 20-minute online window with room for a missed sync: an idle server (300 s) writes every second sync.
const SEEN_WRITE_INTERVAL = 8 * 60_000;

type Ctx = Context<AppEnv>;

function fail(c: Ctx, status: 400 | 401 | 403 | 404 | 413 | 426 | 429 | 500 | 503, error: ErrorResponse["error"], retryIn: number | null = null) {
  const body: ErrorResponse = { error, retry_in: retryIn };
  return c.json(body, status);
}

function linkUrl(env: Env, code: string) { return `${env.APP_ORIGIN}/link/${code}`; }

/** Returns a valid link code for an unclaimed install, rotating it when expired. */
async function ensureLinkCode(env: Env, installId: string, now: number): Promise<string> {
  const existing = await env.DB.prepare("SELECT code, expires_at FROM link_codes WHERE install_id = ?")
    .bind(installId).first<{ code: string; expires_at: number }>();
  // Refresh a little before expiry so the console never shows a code that dies minutes later.
  if (existing && existing.expires_at - now > LINK_CODE_TTL / 4) return existing.code;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newLinkCode();
    try {
      await env.DB.prepare(
        "INSERT INTO link_codes (code, install_id, expires_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(install_id) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at",
      ).bind(code, installId, now + LINK_CODE_TTL).run();
      return code;
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e; // code collision on the primary key: retry
    }
  }
  throw new Error("could not allocate link code");
}

export async function authenticate(env: Env, header: string | undefined) {
  const match = /^Bearer (ins_[A-Za-z0-9]{20,32})\.(cgs_[A-Za-z0-9_-]{40,64})$/.exec(header ?? "");
  if (!match) return null;
  const [, installId, secret] = match;
  const row = await env.DB.prepare(
    "SELECT i.id, i.secret_hash, i.network_id, i.claimed_at, i.last_seq, i.last_seen_at, i.created_at, i.status_json, i.plugin_version, i.platform, " +
    "i.platform_version, i.java_version, n.name AS network_name, COALESCE(n.watched_until, 0) AS watched_until, i.hot_until FROM installs i LEFT JOIN networks n ON n.id = i.network_id WHERE i.id = ?",
  ).bind(installId).first<{
    id: string; secret_hash: string; network_id: string | null; claimed_at: number | null; last_seq: number; last_seen_at: number; created_at: number;
    status_json: string | null; plugin_version: string; platform: string; platform_version: string; java_version: string; network_name: string | null; watched_until: number; hot_until: number;
  }>();
  if (!row) return null;
  if (!timingSafeEqualHex(row.secret_hash, await sha256Hex(secret!))) return null;
  return row;
}

/** "IpQueryVpnProvider.parse:88": the topmost own frame, short enough for a dashboard line. */
const topFrame = (r: ErrorReport) => {
  const f = r.frames[0]!;
  return `${f.class.slice(f.class.lastIndexOf(".") + 1)}.${f.method}${f.line !== null ? `:${f.line}` : ""}`;
};

/**
 * Error reports go to PostHog Error Tracking (also for unlinked servers: they contain no message and no player data)
 * and, for linked servers, into install_errors for the dashboard.
 */
type ErrorSource = { id: string; network_id: string | null; platform: string; java_version: string };

/**
 * Network failures while asking a detection service or syncing (timeouts, DNS, TLS, refused or reset connections) are normal
 * operations, not bugs: the plugin fails over or retries, and /cg doctor shows them. They go to analytics as
 * `cg_network_failure`, counted per service, instead of into Error Tracking, where they buried the real errors.
 */
const NETWORK_FAILURES = new Set([
  "java.net.SocketTimeoutException", "java.io.InterruptedIOException", "java.net.UnknownHostException", "java.net.SocketException",
  "java.net.ConnectException", "java.net.NoRouteToHostException", "java.net.http.HttpTimeoutException",
  // TLS refused on the way (an intercepting proxy or an outdated trust store on the server), not in the plugin.
  "javax.net.ssl.SSLException", "javax.net.ssl.SSLHandshakeException", "javax.net.ssl.SSLPeerUnverifiedException",
  "javax.net.ssl.SSLProtocolException",
]);
/** Exceptions that only carry another one; a network cause inside them is a network failure. A bug that merely saw a
 * timeout (an IllegalStateException caused by one, say) stays in Error Tracking. */
const WRAPPERS = new Set(["java.io.IOException", "java.io.UncheckedIOException", "java.util.concurrent.CompletionException",
  "java.util.concurrent.ExecutionException"]);
export const isNetworkFailure = (r: Pick<ErrorReport, "type" | "cause_type" | "context">) =>
  (r.context === "LOOKUP" || r.context === "SYNC") &&
  (NETWORK_FAILURES.has(r.type) || (WRAPPERS.has(r.type) && r.cause_type !== null && NETWORK_FAILURES.has(r.cause_type)));

/** The service a failed request went to: its provider class ("ZowiVpnProvider"), else the top frame. */
const failedSource = (r: ErrorReport) => {
  const own = r.frames.map((f) => f.class.slice(f.class.lastIndexOf(".") + 1).split("$")[0]!)
    .find((name) => /(Provider|Client|Sync|Downloader)$/.test(name) && name !== "ProviderHttp");
  return own ?? topFrame(r);
};

/** Error Tracking events for a sync's reports, without a person: one `$exception` per fingerprint. Network failures
 * (NETWORK_FAILURES) are not among them: they are counted per day instead (networkFailureRows, cron.reportDaily). */
export function exceptionEvents(install: ErrorSource, req: Pick<SyncRequest, "errors" | "plugin_version">): ServerEvent[] {
  return (req.errors ?? []).filter((r) => !isNetworkFailure(r)).map((r) => ({    event: "$exception", distinct_id: install.id, person: false, groups: { network: install.network_id },
    properties: {
      $exception_list: [{
        type: r.type, value: r.cause_type ? `caused by ${r.cause_type}` : r.type,
        mechanism: { handled: true, synthetic: false },
        stacktrace: { type: "raw", frames: r.frames.map((f) => ({
          platform: "custom", lang: "java", resolved: true, in_app: true,
          module: f.class.slice(0, f.class.lastIndexOf(".")), function: `${f.class.slice(f.class.lastIndexOf(".") + 1)}.${f.method}`,
          filename: `${f.class.slice(f.class.lastIndexOf(".") + 1).split("$")[0]}.java`, lineno: f.line,
        })) },
      }],
      $exception_fingerprint: `cg-${r.fingerprint}`,
      $exception_level: "error",
      fingerprint: r.fingerprint, context: r.context, count: r.count, cause_type: r.cause_type,
      platform: install.platform, plugin_version: req.plugin_version, java_major: javaMajor(install.java_version),
      linked: install.network_id !== null,
    },
  }));
}

/** The day's counters for a sync's network failures: one row per service and exception type. */
export function networkFailureRows(req: Pick<SyncRequest, "errors">, now: number) {
  const day = Math.floor(now / DAY) * DAY;
  const rows = new Map<string, { day: number; source: string; type: string; count: number }>();
  for (const r of (req.errors ?? []).filter(isNetworkFailure)) {
    const source = failedSource(r), key = `${source}|${r.type}`;
    const row = rows.get(key) ?? { day, source, type: r.type, count: 0 };
    row.count += r.count;
    rows.set(key, row);
  }
  return [...rows.values()];
}

async function recordErrors(c: Context<AppEnv>, install: ErrorSource, req: SyncRequest, now: number) {
  const reports = req.errors ?? [];
  capture(c, ...exceptionEvents(install, req));
  const failures = networkFailureRows(req, now);
  if (failures.length) {
    await c.env.DB.batch(failures.map((f) => c.env.DB.prepare(
      `INSERT INTO network_failures (day, source, type, count, installs) VALUES (?1, ?2, ?3, ?4, 1)
       ON CONFLICT(day, source, type) DO UPDATE SET count = count + excluded.count, installs = installs + 1`,
    ).bind(f.day, f.source, f.type, f.count)));
  }
  if (install.network_id === null) return;
  await c.env.DB.batch(reports.map((r) => c.env.DB.prepare(
    `INSERT INTO install_errors (install_id, fingerprint, type, cause_type, context, top_frame, plugin_version, count, first_at, last_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     ON CONFLICT(install_id, fingerprint) DO UPDATE SET count = count + excluded.count, first_at = min(first_at, excluded.first_at),
       last_at = max(last_at, excluded.last_at), plugin_version = excluded.plugin_version, context = excluded.context, top_frame = excluded.top_frame`,
  ).bind(install.id, r.fingerprint, r.type, r.cause_type, r.context, topFrame(r), req.plugin_version, r.count,
    // A plugin clock far ahead must not keep an error "current" for days.
    Math.min(r.first_at, now), Math.min(r.last_at, now))));
}

async function writeRollup(env: Env, installId: string, counters: Counters) {
  if (counters.checks === 0 && counters.lookups === 0) return;
  const hour = hourStart(counters.window_end);
  const existing = await env.DB.prepare(
    "SELECT countries_json, reasons_json FROM rollups_hourly WHERE install_id = ? AND hour = ?",
  ).bind(installId, hour).first<{ countries_json: string; reasons_json: string }>();
  const countries = mergeCounts(existing ? JSON.parse(existing.countries_json) : {}, counters.countries);
  const reasons = mergeCounts(existing ? JSON.parse(existing.reasons_json) : {}, counters.reasons);
  await env.DB.prepare(
    `INSERT INTO rollups_hourly (install_id, hour, checks, allowed, denied, errors, vpn_positive, geo_flagged,
       cache_hits, lookups, latency_p95_max, countries_json, reasons_json)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT(install_id, hour) DO UPDATE SET
       checks = checks + excluded.checks, allowed = allowed + excluded.allowed, denied = denied + excluded.denied,
       errors = errors + excluded.errors, vpn_positive = vpn_positive + excluded.vpn_positive,
       geo_flagged = geo_flagged + excluded.geo_flagged, cache_hits = cache_hits + excluded.cache_hits,
       lookups = lookups + excluded.lookups,
       latency_p95_max = MAX(COALESCE(latency_p95_max, 0), COALESCE(excluded.latency_p95_max, 0)),
       countries_json = excluded.countries_json, reasons_json = excluded.reasons_json`,
  ).bind(installId, hour, counters.checks, counters.allowed, counters.denied, counters.errors, counters.vpn_positive,
    counters.geo_flagged, counters.cache_hits, counters.lookups, counters.latency_ms_p95,
    JSON.stringify(countries), JSON.stringify(reasons)).run();
}

function writeMetrics(env: Env, installId: string, platform: string, pluginVersion: string, counters: Counters, claimed: boolean) {
  // Analytics Engine has no EU jurisdiction: only ids, versions and counts, never personal data.
  try {
    env.METRICS?.writeDataPoint({
      indexes: [installId],
      blobs: [platform, pluginVersion, claimed ? "claimed" : "unclaimed"],
      doubles: [counters.checks, counters.allowed, counters.denied, counters.errors, counters.vpn_positive,
        counters.geo_flagged, counters.cache_hits, counters.lookups, counters.latency_ms_p95 ?? 0],
    });
  } catch { /* metrics are best effort */ }
}

/** "21.0.4" → 21, "1.8.0_402" → 8. */
function javaMajor(v: string): number | null {
  const m = /^(?:1\.)?(\d+)/.exec(v);
  return m ? Number(m[1]) : null;
}

export const plugin = new Hono<AppEnv>();

/** The prefixes several networks reported, for the Intel build (connection-guard-intel). Public: counts per prefix only. */
plugin.get("/v1/intel/signals.json", async (c) => {
  const body = await c.env.PUBLIC.get(SIGNALS_KEY);
  c.header("cache-control", "public, max-age=3600");
  c.header("access-control-allow-origin", "*");
  return c.body(body ?? JSON.stringify({ as_of: null, prefixes: [] }), 200, { "content-type": "application/json" });
});

plugin.post("/v1/installs", async (c) => {
  const env = c.env;
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (env.ENVIRONMENT === "production" && env.INSTALL_LIMITER && !(await env.INSTALL_LIMITER.limit({ key: `install:${ip}` })).success) {
    return fail(c, 429, "rate_limited", 300);
  }
  const raw = await readBody(c.req.raw, 4096);
  if (raw === null) return fail(c, 413, "payload_too_large");
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail(c, 400, "bad_request"); }
  if (typeof json === "object" && json !== null && "protocol" in json && json.protocol !== 1) {
    return fail(c, 426, "unsupported_protocol");
  }
  const parsed = InstallRequest.safeParse(json);
  if (!parsed.success) return fail(c, 400, "bad_request");
  const req = parsed.data;
  const now = Date.now();

  let networkId: string | null = null;
  if (req.network_token) {
    const token = await env.DB.prepare("SELECT network_id FROM network_tokens WHERE token_hash = ? AND revoked_at IS NULL")
      .bind(await sha256Hex(req.network_token)).first<{ network_id: string }>();
    if (!token) return fail(c, 401, "unauthorized");
    networkId = token.network_id;
  }

  const installId = newId("ins");
  const secret = newSecret();
  await env.DB.prepare(
    `INSERT INTO installs (id, secret_hash, network_id, platform, platform_version, plugin_version, java_version,
       created_at, last_seen_at, claimed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(installId, await sha256Hex(secret), networkId, req.platform, req.platform_version, req.plugin_version,
    req.java_version, now, now, networkId ? now : null).run();

  const code = networkId ? null : await ensureLinkCode(env, installId, now);
  const gov = await governorState(env, now);
  const body: InstallResponse = {
    install_id: installId,
    secret,
    link_code: code,
    link_url: code ? linkUrl(env, code) : null,
    claimed: networkId !== null,
    // Onboarding pace from the very first sync (see ONBOARDING_WINDOW).
    next_sync_in: nextSyncIn(gov, { busy: true, live: false, fast: true }),
  };
  capture(c, {
    event: "plugin_installed", distinct_id: installId, person: false, groups: { network: networkId },
    properties: { platform: req.platform, platform_version: req.platform_version, plugin_version: req.plugin_version,
      java_major: javaMajor(req.java_version), via_network_token: networkId !== null },
  });
  return c.json(body, 201);
});

/**
 * Connection-probe records (Velocity plugins from 0.7.1): one batch of cleaned per-login records after a probe window.
 * Linked servers only, as for the signals and counts. 404 tells a plugin this cloud keeps no records (self-hosted
 * without the R2 bucket), so it stops sending them until it restarts.
 */
plugin.post("/v1/probe/records", async (c) => {
  const env = c.env;
  const install = await authenticate(env, c.req.header("authorization"));
  if (!install) return fail(c, 401, "unauthorized");
  if (!env.PROBE_RECORDS) return fail(c, 404, "not_offered");
  if (!install.network_id) return fail(c, 403, "not_linked");
  if (env.ENVIRONMENT === "production" && env.SYNC_LIMITER && !(await env.SYNC_LIMITER.limit({ key: `probe:${install.id}` })).success) {
    return fail(c, 429, "rate_limited", 60);
  }
  const raw = await readBody(c.req.raw, PROBE_RECORDS_MAX_BODY_BYTES);
  if (raw === null) return fail(c, 413, "payload_too_large");
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail(c, 400, "bad_request"); }
  // A newer plugin may add a field or value this version cannot read: lose those records, not the batch.
  const tolerated = tolerateProbeRecords(json);
  const body = tolerated.json as { records?: unknown[] } | null;
  if (tolerated.dropped > 0 && Array.isArray(body?.records) && body.records.length === 0) {
    const none: ProbeRecordsResponse = { stored: 0, dropped: tolerated.dropped, over_limit: false };
    return c.json(none);
  }
  const parsed = ProbeRecordsRequest.safeParse(tolerated.json);
  if (!parsed.success) return fail(c, 400, "bad_request");
  try {
    const result = await storeProbeRecords({ ...env, PROBE_RECORDS: env.PROBE_RECORDS }, install.id, install.network_id, parsed.data, Date.now());
    const reply: ProbeRecordsResponse = { ...result, dropped: tolerated.dropped };
    return c.json(reply);
  } catch {
    return fail(c, 503, "internal", 300);
  }
});

plugin.post("/v1/sync", async (c) => {
  const env = c.env;
  const install = await authenticate(env, c.req.header("authorization"));
  if (!install) return fail(c, 401, "unauthorized");
  if (env.ENVIRONMENT === "production" && env.SYNC_LIMITER && !(await env.SYNC_LIMITER.limit({ key: `sync:${install.id}` })).success) {
    return fail(c, 429, "rate_limited", 60);
  }
  const raw = await readBody(c.req.raw, MAX_BODY_BYTES);
  if (raw === null) return fail(c, 413, "payload_too_large");
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail(c, 400, "bad_request"); }
  if (typeof json === "object" && json !== null && "protocol" in json && json.protocol !== 1) {
    return fail(c, 426, "unsupported_protocol");
  }
  // A newer plugin may send enum values this version does not know yet; lose those events, not the whole sync.
  const tolerated = tolerateSync(json);
  const parsed = SyncRequest.safeParse(tolerated.json);
  if (!parsed.success) return fail(c, 400, "bad_request");
  if (tolerated.dropped_events > 0 || tolerated.dropped_reasons > 0 || tolerated.dropped_errors > 0) {
    // Tells us the dashboard lags behind a plugin release; contains no player data.
    capture(c, {
      event: "sync_partly_unreadable", distinct_id: install.id, person: false,
      properties: { plugin_version: parsed.data.plugin_version, dropped_events: tolerated.dropped_events,
        dropped_reasons: tolerated.dropped_reasons, dropped_errors: tolerated.dropped_errors, issues: tolerated.issues },
    });
  }
  const req = parsed.data;
  const now = Date.now();
  const claimed = install.network_id !== null;
  // A retried request carries the same seq: never count it twice.
  const fresh = req.seq > install.last_seq;

  if (fresh) {
    await writeRollup(env, install.id, req.counters);
    writeMetrics(env, install.id, req.status.mode, req.plugin_version, req.counters, claimed);

    if (install.network_id !== null && req.events.length > 0) {
      // Activation: the first decisions this server ever sent to the dashboard.
      const first = !(await env.DB.prepare("SELECT 1 FROM event_batches WHERE install_id = ? LIMIT 1").bind(install.id).first());
      if (first) {
        capture(c, {
          event: "first_decisions_received", distinct_id: install.id, person: false, groups: { network: install.network_id },
          properties: { platform: install.platform, plugin_version: req.plugin_version, mode: req.status.mode,
            minutes_since_install: Math.round((now - install.created_at) / 60_000), decisions: req.events.length },
        });
      }
      // Names only for networks whose DPA covers them; otherwise they are dropped on arrival, never stored.
      const events = req.events.some((e) => e.name !== undefined) && !(await acceptedSince(env, install.network_id, NAMES_SINCE_DPA))
        ? req.events.map(({ name: _name, ...e }) => e) : req.events;
      const ats = events.map((e) => e.at);
      // A sync in flight must not restore deleted decisions after the server is unlinked.
      await env.DB.prepare(
        `INSERT INTO event_batches (network_id, install_id, received_at, first_at, last_at, event_count, denied_count, payload)
         SELECT network_id, id, ?, ?, ?, ?, ?, ? FROM installs WHERE id = ? AND network_id = ? AND claimed_at IS ?`,
      ).bind(now, Math.min(...ats), Math.max(...ats), events.length, events.filter((e) => e.outcome === "DENY").length,
        await gzipJson(events), install.id, install.network_id, install.claimed_at).run();
    }

    if (req.errors?.length) await recordErrors(c, install, req, now);
    // Only linked servers contribute signals (owner decision, 25 Oct 2026); a network with many servers is one source.
    // The plugin sends none before linking; a body that carries them anyway is stored without them.
    if (req.signals?.prefixes.length && install.network_id) await recordSignals(env, install.network_id, req.signals, now);
    // Connection-probe counts travel with the signals, under the same rule: linked servers only.
    if (req.probe?.counts.length && install.network_id) await recordProbe(env, install.network_id, req.probe, now);

    for (const result of req.command_results) {
      await env.DB.prepare(
        "UPDATE commands SET completed_at = ?, result_ok = ?, result_message = ? WHERE id = ? AND install_id = ? AND completed_at IS NULL",
      ).bind(now, result.ok ? 1 : 0, result.message, result.id, install.id).run();
    }
  }

  const statusJson = JSON.stringify(req.status);
  // Running counters change on every sync on a busy server (uptime, lookups per service, daily budget used, buffered
  // events, the age of the unchecked-VPN window). They alone don't make a status write: they are refreshed with
  // last_seen_at every SEEN_WRITE_INTERVAL, or on every sync while someone has the network open in the dashboard.
  // Before, nearly every sync rewrote the row and its last_seen_at index (51k of 63k D1 rows written on 24 Oct 2026:
  // window_seconds moved on every sync, and the interval was shorter than an idle server's 300 s).
  const stable = (json: string | null) => {
    if (!json) return null;
    const { uptime_seconds: _u, buffered_events: _b, providers, vpn_unchecked_allowed: unchecked, local_address_logins: local, ...rest } =
      JSON.parse(json) as Record<string, unknown>;
    const steady = Array.isArray(providers)
      ? providers.map((p) => {
          const { attempts: _a, successes: _s, daily_used: _d, ...keep } = p as Record<string, unknown>;
          return keep;
        })
      : providers;
    const uncheckedSteady = unchecked && typeof unchecked === "object"
      ? (({ window_seconds: _w, ...keep }) => keep)(unchecked as Record<string, unknown>)
      : unchecked;
    // The dashboard only shows whether private-address logins occur: the first one writes, later ones wait.
    return JSON.stringify({ ...rest, providers: steady, vpn_unchecked_allowed: uncheckedSteady, local_address_logins: Number(local ?? 0) > 0 });
  };
  const changed = stable(statusJson) !== stable(install.status_json) || req.plugin_version !== install.plugin_version
    || req.platform_version !== install.platform_version;
  const watched = install.watched_until > now || install.hot_until > now;
  // last_seq only guards against counting a retried body twice, so a sync that counted nothing needn't store it:
  // the plugin's seq only grows (it is persisted and at least the clock), so the next sync is fresh anyway.
  const counted = req.counters.checks > 0 || req.counters.lookups > 0 || req.events.length > 0
    || (req.errors?.length ?? 0) > 0 || req.command_results.length > 0 || (req.signals?.prefixes.length ?? 0) > 0
    || (req.probe?.counts.length ?? 0) > 0;
  if (fresh && (changed || watched || now - install.last_seen_at > SEEN_WRITE_INTERVAL)) {
    await env.DB.prepare(
      "UPDATE installs SET status_json = ?, plugin_version = ?, platform_version = ?, last_seq = ?, last_seen_at = ? WHERE id = ?",
    ).bind(statusJson, req.plugin_version, req.platform_version, req.seq, now, install.id).run();
  } else if (fresh && counted) {
    await env.DB.prepare("UPDATE installs SET last_seq = ? WHERE id = ?").bind(req.seq, install.id).run();
  }

  let commands: Command[] = [];
  if (claimed) {
    const pending = await env.DB.prepare(
      "SELECT id, payload_json FROM commands WHERE install_id = ? AND completed_at IS NULL ORDER BY created_at LIMIT 32",
    ).bind(install.id).all<{ id: string; payload_json: string }>();
    commands = pending.results.flatMap((row) => {
      const cmd = Command.safeParse({ ...JSON.parse(row.payload_json), id: row.id });
      return cmd.success ? [cmd.data] : [];
    });
    if (commands.length > 0) {
      await env.DB.prepare(
        `UPDATE commands SET delivered_at = ? WHERE install_id = ? AND delivered_at IS NULL AND id IN (${commands.map(() => "?").join(",")})`,
      ).bind(now, install.id, ...commands.map((cmd) => cmd.id)).run();
    }
  }

  // Dashboard-managed configuration: record the plugin's result, deliver a newer desired version.
  let desired: DesiredConfig | null = null;
  let configPending = false;
  if (claimed) {
    const cfg = await env.DB.prepare(
      "SELECT version, reset, values_json, keep_secrets_json, secrets_enc, applied_version, error_version FROM install_configs WHERE install_id = ?",
    ).bind(install.id).first<{ version: number; reset: number; values_json: string; keep_secrets_json: string;
      secrets_enc: ArrayBuffer | number[] | null; applied_version: number; error_version: number | null }>();
    if (cfg) {
      const reported = req.status.config_result;
      const appliedNow = (req.status.config_version ?? 0) >= cfg.version || (reported?.ok === true && reported.version >= cfg.version);
      if (fresh && appliedNow && cfg.applied_version < cfg.version) {
        // Applied: the plugin keeps its own copy of the secrets, so ours are deleted now.
        await env.DB.prepare("UPDATE install_configs SET applied_version = ?, applied_at = ?, secrets_enc = NULL, error_version = NULL, error_message = NULL WHERE install_id = ?")
          .bind(cfg.version, now, install.id).run();
        capture(c, { event: "settings_applied", distinct_id: install.id, person: false, groups: { network: install.network_id },
          properties: { version: cfg.version, reset: cfg.reset === 1, platform: install.platform, plugin_version: req.plugin_version } });
      } else if (fresh && reported && !reported.ok && reported.version === cfg.version && cfg.error_version !== cfg.version) {
        await env.DB.prepare("UPDATE install_configs SET error_version = ?, error_message = ? WHERE install_id = ?")
          .bind(cfg.version, reported.message ?? "The server rejected these settings.", install.id).run();
        capture(c, { event: "settings_rejected", distinct_id: install.id, person: false, groups: { network: install.network_id },
          properties: { version: cfg.version, message: (reported.message ?? "").slice(0, 160), platform: install.platform, plugin_version: req.plugin_version } });
      } else if (!appliedNow && cfg.error_version !== cfg.version && !(reported && !reported.ok && reported.version === cfg.version)) {
        configPending = true;
        const values: Record<string, unknown> = JSON.parse(cfg.values_json);
        if (cfg.secrets_enc) Object.assign(values, await openSecrets(env, cfg.secrets_enc));
        desired = { version: cfg.version, reset: cfg.reset === 1, values, keep_secrets: JSON.parse(cfg.keep_secrets_json) } as DesiredConfig;
      }
    }
  }

  const code = claimed ? null : await ensureLinkCode(env, install.id, now);
  const gov = await governorState(env, now);
  const onboarding = !claimed && now - install.created_at < ONBOARDING_WINDOW;
  // Linked servers keep the base interval even when idle, so a dashboard change is picked up within a minute at worst.
  // The governor's floor already assumes every active install syncs at that interval, so the free-plan budget holds.
  const busy = claimed || req.counters.checks > 0 || req.events.length > 0 || req.status.buffered_events > 0;
  const body: SyncResponse = {
    next_sync_in: nextSyncIn(gov, { busy, live: false, fast: onboarding || configPending || install.watched_until > now,
      hot: claimed && install.hot_until > now }),
    live: false,
    claimed,
    network_name: install.network_name,
    link_code: code,
    link_url: code ? linkUrl(env, code) : null,
    accept_events: claimed,
    commands,
    config: desired,
  };
  return c.json(body);
});
