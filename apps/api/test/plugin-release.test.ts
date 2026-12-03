import { describe, expect, it } from "vitest";
import { parseRelease, releaseFromRedirect } from "../src/dashboard.ts";

describe("plugin release", () => {
  it("reads the newest published release", () => {
    expect(parseRelease({ tag_name: "0.6.1", html_url: "https://github.com/gerolndnr/connection-guard/releases/tag/0.6.1", published_at: "2026-10-13T14:00:00Z" }))
      .toEqual({ version: "0.6.1", url: "https://github.com/gerolndnr/connection-guard/releases/tag/0.6.1", published_at: "2026-10-13T14:00:00Z" });
    expect(parseRelease({ tag_name: "v0.7.0", html_url: "https://example.com/x" })!.url).toBe("https://connectionguard.net/download");
  });
  it("ignores drafts, pre-releases and odd tags", () => {
    expect(parseRelease({ tag_name: "0.7.0", draft: true })).toBeNull();
    expect(parseRelease({ tag_name: "0.7.0", prerelease: true })).toBeNull();
    expect(parseRelease({ tag_name: "nightly" })).toBeNull();
    expect(parseRelease(null)).toBeNull();
  });
  it("falls back to the release page's redirect", () => {
    expect(releaseFromRedirect("https://github.com/gerolndnr/connection-guard/releases/tag/0.6.1"))
      .toEqual({ version: "0.6.1", url: "https://github.com/gerolndnr/connection-guard/releases/tag/0.6.1", published_at: "" });
    expect(releaseFromRedirect("https://github.com/gerolndnr/connection-guard/releases")).toBeNull();
    expect(releaseFromRedirect("https://evil.example/releases/tag/9.9.9")).toBeNull();
    expect(releaseFromRedirect(null)).toBeNull();
  });
});

import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import worker from "../src/index.ts";
import { compareVersions, fromReleaseList } from "../src/releases.ts";

const signedList = {
  schema: 1, issued: "2026-12-10T12:00:00Z",
  releases: [
    { version: "0.6.2", channel: "stable", published: "2026-11-28", severity: "recommended", notes: { en: ["Join waves are checked."] } },
    { version: "0.6.3", channel: "stable", published: "2026-12-10", severity: "security", notes: { en: ["Fixes a bypass.", "Faster startup."], de: ["Behebt eine Umgehung."] },
      withdrawn: { reason: { en: "Logins failed on Folia." }, use: "0.6.2" } },
    { version: "0.6.4", channel: "stable", published: "2026-12-12", severity: "normal", notes: { en: ["Fixes Folia logins."] } },
    { version: "0.7.0-beta.1", channel: "beta", published: "2026-12-12", severity: "normal", notes: { en: ["Beta."] } },
  ],
};

/** The Intel Worker as seen through the Service Binding. */
function intelHost(files: Record<string, string | number>) {
  const asked: string[] = [];
  const fetcher = { fetch: async (input: RequestInfo | URL) => {
    const url = String(input); asked.push(url);
    const file = files[new URL(url).pathname.slice(1)];
    return typeof file === "number" ? new Response("busy", { status: file }) : file === undefined ? new Response(null, { status: 404 }) : new Response(file);
  } } as unknown as Fetcher;
  return { fetcher, asked };
}

async function get(path: string, extra: Record<string, unknown>) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`http://localhost:8787${path}`), { ...env, ...extra }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

describe("signed release list", () => {
  it("passes the list and its signature through unchanged for plugins", async () => {
    const list = JSON.stringify(signedList) + "\n";
    const { fetcher, asked } = intelHost({ "releases.json": list, "releases.json.sig": "MEUCIQ==\n" });
    const res = await get("/v1/releases.json", { RELEASE_LISTS: fetcher });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.text()).toBe(list);
    expect(await (await get("/v1/releases.json.sig", { RELEASE_LISTS: fetcher })).text()).toBe("MEUCIQ==\n");
    expect(asked).toEqual(["https://intel.connectionguard.net/releases.json", "https://intel.connectionguard.net/releases.json.sig"]);
  });

  it("says when to ask again while a new list is on its way", async () => {
    const busy = await get("/v1/releases.json", { RELEASE_LISTS: intelHost({ "releases.json": 503 }).fetcher });
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("60");
    expect(await busy.json()).toEqual({ error: "release_list_unavailable", retry_in: 60 });
    expect((await get("/v1/releases.json.sig", { RELEASE_LISTS: intelHost({}).fetcher })).status).toBe(502);
  });

  it("offers the newest stable release that is not withdrawn, with severities and withdrawals", () => {
    const release = fromReleaseList(signedList)!;
    expect(release.version).toBe("0.6.4");
    expect(release.url).toBe("https://github.com/gerolndnr/connection-guard/releases/tag/0.6.4");
    expect(release.published_at).toBe("2026-12-12");
    expect(release.notes).toEqual(["Fixes Folia logins."]);
    expect(release.releases).toEqual([
      { version: "0.6.2", severity: "recommended" },
      { version: "0.6.3", severity: "security", withdrawn: { reason: "Logins failed on Folia.", use: "0.6.2" } },
      { version: "0.6.4", severity: "normal" },
    ]);
    expect(fromReleaseList({ releases: [] })).toBeNull();
    expect(fromReleaseList({ releases: [{ version: "0.6.3", channel: "stable", withdrawn: { reason: { en: "x" } } }] })).toBeNull();
    expect(fromReleaseList(null)).toBeNull();
  });

  it("drops text that would print badly", () => {
    const release = fromReleaseList({ releases: [{ version: "0.6.4", channel: "stable", severity: "loud", notes: { en: ["ok", "§kbad", "\u202eevil"] } }] })!;
    expect(release.notes).toEqual(["ok"]);
    expect(release.severity).toBe("normal");
  });

  it("compares versions by number, ignoring build suffixes", () => {
    expect(compareVersions("0.6.10", "0.6.9")).toBeGreaterThan(0);
    expect(compareVersions("0.6.3-SNAPSHOT", "0.6.3")).toBe(0);
    expect(compareVersions("0.6.2", "0.6.3")).toBeLessThan(0);
  });

  it("the dashboard reads the release from the list", async () => {
    const { fetcher } = intelHost({ "releases.json": JSON.stringify(signedList) });
    const res = await get("/api/plugin-release", { RELEASE_LISTS: fetcher });
    expect(res.status).toBe(200);
    const body = await res.json() as { release: { version: string; severity: string } };
    expect(body.release.version).toBe("0.6.4");
    expect(body.release.severity).toBe("normal");
  });
});
