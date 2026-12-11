// Flip to true on the day plugin 0.5 is published (with the cloud link), then build and deploy the site.
// Until then, every dashboard mention carries a "0.5" chip and future tense; afterwards the chips go,
// the copy turns present tense and the navigation links to the dashboard.
export const DASHBOARD_RELEASED = true;
/** Plugin version the guides were last checked against; update it when a guide is re-verified. */
export const GUIDES_VERIFIED_FOR = "0.7.0";
export const DASHBOARD_URL = "https://app.connectionguard.net";

/**
 * What the current release passed before publication, from its release record (runtime checks and startup smokes).
 * The download page and the platform pages build their tested-version sentences from this; update it with each release.
 * `upgrade`: an upgrade from `upgradeFrom` was among that platform's checks.
 */
export const RELEASE_CHECKS = {
  version: "0.7.0",
  upgradeFrom: "0.6.2",
  /** Newest Minecraft version the release's Modrinth and Hangar listings name. */
  listingsReach: "26.4",
  platforms: {
    paper: { runtimes: "Paper 1.21.11, 26.3 and 26.4 (alpha)", upgrade: true },
    folia: { runtimes: "Folia 26.3", upgrade: false },
    velocity: { runtimes: "Velocity 3.4.0 and 4.3.1", upgrade: true },
    bungeecord: { runtimes: "BungeeCord", upgrade: true },
  },
} as const;
type CheckedPlatform = keyof typeof RELEASE_CHECKS.platforms;

const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** "Before release, 0.7.0 passed … checks on <platforms>, as a new install[ and as an upgrade from 0.6.2]." */
export function testedSentence(platforms: CheckedPlatform[] = Object.keys(RELEASE_CHECKS.platforms) as CheckedPlatform[]): string {
  const checked = platforms.map((p) => RELEASE_CHECKS.platforms[p]);
  const upgrade = checked.some((c) => c.upgrade) ? ` and as an upgrade from ${RELEASE_CHECKS.upgradeFrom}` : "";
  return `Before release, ${RELEASE_CHECKS.version} passed startup, help, reload and shutdown checks on ${list(checked.map((c) => c.runtimes))}, as a new install${upgrade}.`;
}
export const TESTED_CAVEAT = "These checks do not prove every server version or authenticated-account scenario.";

/**
 * Download funnel test. "test": each page load shows one of two flows at random (no storage, so a visitor may see
 * both): "page" sends the download button to /download, "direct" downloads the JAR from Modrinth's CDN right away and
 * offers "Other download options". Events carry download_flow; see docs/ANALYTICS.md. Set "page" or "direct" to end it.
 */
export const DOWNLOAD_FLOW: "test" | "page" | "direct" = "test";

/**
 * Benchmark page (/benchmark), homepage section and links. Off until a published run (3 rounds, full dataset) is in
 * src/data/benchmark.json and mc-antivpn-bench is public: claims about named plugins must be checkable. While off,
 * /benchmark is built with noindex and nothing links to it; `astro dev` shows everything for review.
 */
export const BENCHMARK_LIVE = true;
export const BENCHMARK_REPO = "https://github.com/gerolndnr/mc-antivpn-bench";
