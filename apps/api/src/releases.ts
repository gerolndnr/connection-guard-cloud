import { Hono } from "hono";
import type { AppEnv, Env } from "./env.ts";

// Connection Guard's signed release list: built and signed in the plugin repository (release-index/releases.json and
// the workflow release-index.yml), served by intel.connectionguard.net, which only passes on a list and signature that
// belong together. Plugins linked to this Cloud but without Intel ask here for update notices, so no new host is
// contacted; they verify the signature themselves. The dashboard reads the same list to say which servers run an older,
// urgent or withdrawn version. Nothing about the asking server is stored.
export const RELEASE_HOST = "https://intel.connectionguard.net/";
const FILES: Record<string, string> = { "releases.json": "application/json", "releases.json.sig": "text/plain; charset=utf-8" };
const MAX_BYTES = 262144; // ReleaseIndex.MAX_BYTES in the plugin

async function upstream(env: Env, file: string): Promise<Response> {
  const url = RELEASE_HOST + file;
  // The Service Binding reaches the Intel Worker directly; without it (development, self-hosted) the public host.
  return env.RELEASE_LISTS ? env.RELEASE_LISTS.fetch(url) : fetch(url);
}

export const releases = new Hono<AppEnv>();

for (const [file, type] of Object.entries(FILES)) {
  releases.get(`/v1/${file}`, async (c) => {
    let res: Response;
    try { res = await upstream(c.env, file); } catch { res = new Response(null, { status: 502 }); }
    const body = res.ok ? await res.arrayBuffer() : null;
    if (!body || body.byteLength === 0 || body.byteLength > MAX_BYTES) {
      // 503 from the Intel host means a new list is on its way: ask again in a minute.
      return c.json({ error: "release_list_unavailable", retry_in: 60 }, res.status === 503 ? 503 : 502, { "retry-after": "60" });
    }
    return c.body(body, 200, { "content-type": type, "cache-control": "public, max-age=60" });
  });
}

export type Severity = "normal" | "recommended" | "security" | "critical";
const SEVERITIES: readonly Severity[] = ["normal", "recommended", "security", "critical"];
/** One stable release as the dashboard needs it. */
export interface ListedRelease { version: string; severity: Severity; withdrawn?: { reason: string; use: string | null } }
/** The newest stable release with what the dashboard shows about it. */
export interface PluginRelease {
  version: string; url: string; published_at: string;
  /** From the signed release list; absent when only GitHub answered. */
  severity?: Severity;
  notes?: string[];
  releases?: ListedRelease[];
}

const VERSION = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const text = (value: unknown, max: number) => typeof value === "string" && value.length > 0 && value.length <= max
  // Shown as plain text; the plugin refuses the whole list for these characters, so they never reach here.
  && !/[\u0000-\u001f\u007f-\u009f\u00a7\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(value) ? value : null;

/** Compares MAJOR.MINOR.PATCH; anything after a hyphen (development or pre-release builds) is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (v.split("-")[0]!.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** The newest stable release that is not withdrawn, from the release list; null when the list is unusable. */
export function fromReleaseList(json: unknown): PluginRelease | null {
  const list = json as { releases?: unknown } | null;
  if (!list || !Array.isArray(list.releases)) return null;
  const listed: ListedRelease[] = [];
  let newest: { version: string; published: string; severity: Severity; notes: string[] } | null = null;
  for (const raw of list.releases as unknown[]) {
    const r = raw as { version?: unknown; channel?: unknown; published?: unknown; severity?: unknown; notes?: { en?: unknown };
      withdrawn?: { reason?: { en?: unknown }; use?: unknown } } | null;
    if (!r || r.channel !== "stable" || typeof r.version !== "string" || !VERSION.test(r.version)) continue;
    const severity = SEVERITIES.includes(r.severity as Severity) ? r.severity as Severity : "normal";
    const entry: ListedRelease = { version: r.version, severity };
    if (r.withdrawn) {
      const use = typeof r.withdrawn.use === "string" && VERSION.test(r.withdrawn.use) ? r.withdrawn.use : null;
      entry.withdrawn = { reason: text(r.withdrawn.reason?.en, 240) ?? "", use };
    }
    listed.push(entry);
    if (!entry.withdrawn && (!newest || compareVersions(r.version, newest.version) > 0)) {
      const notes = Array.isArray(r.notes?.en) ? (r.notes!.en as unknown[]).map((line) => text(line, 200)).filter((l): l is string => l !== null).slice(0, 6) : [];
      newest = { version: r.version, published: typeof r.published === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.published) ? r.published : "", severity, notes };
    }
  }
  if (!newest) return null;
  listed.sort((a, b) => compareVersions(a.version, b.version));
  return {
    version: newest.version, url: `https://github.com/gerolndnr/connection-guard/releases/tag/${newest.version}`,
    published_at: newest.published, severity: newest.severity, notes: newest.notes, releases: listed,
  };
}

/** The newest release per the release list, or null when the list cannot be had right now. */
export async function listedRelease(env: Env): Promise<PluginRelease | null> {
  try {
    const res = await upstream(env, "releases.json");
    if (!res.ok) return null;
    const body = await res.text();
    return body.length <= MAX_BYTES ? fromReleaseList(JSON.parse(body)) : null;
  } catch {
    return null;
  }
}
