// Which linked servers run an older, urgent or withdrawn Connection Guard, from the signed release list the API passes on
// (or GitHub's newest release when the list cannot be had). Informs only: updating stays on the server, by
// `/cg update install` where the plugin has it, else by replacing the JAR.
import type { Install, PluginRelease } from "./api.ts";
import { serverName, versionAtLeast } from "./format.ts";

export type Severity = NonNullable<PluginRelease["severity"]>;
const RANK: Record<Severity, number> = { normal: 0, recommended: 1, security: 2, critical: 3 };

export interface UpdateState {
  /** The release to install: the newest, or the replacement named for a withdrawn version. */
  version: string;
  /** The highest severity among the releases this server is missing. */
  severity: Severity;
  /** Why the version this server runs was withdrawn. */
  withdrawn?: string;
  /** More than a bug-fix release behind ("0.5.1" against "0.6.1"). */
  older: boolean;
}

const minor = (v: string) => (v.match(/\d+/g) ?? []).slice(0, 2).join(".");
/** The plugin reports protocol capability "update_command" when `/cg update install` can prepare a verified release. */
export const updatesItself = (i: Pick<Install, "status">) => Boolean(i.status?.capabilities?.includes("update_command"));

export function updateState(i: Pick<Install, "plugin_version">, release: PluginRelease | null): UpdateState | null {
  if (!release) return null;
  const listed = release.releases ?? [];
  // Exact match: a development build of a withdrawn version was never published as that version.
  const mine = listed.find((r) => r.version === i.plugin_version)?.withdrawn;
  if (mine) {
    const use = mine.use && listed.some((r) => r.version === mine.use && !r.withdrawn) ? mine.use : release.version;
    if (use !== i.plugin_version) return { version: use, severity: "critical", withdrawn: mine.reason, older: minor(i.plugin_version) !== minor(use) };
  }
  // Development builds of the newest version or later count as current.
  if (versionAtLeast(i.plugin_version, release.version)) return null;
  let severity: Severity = release.severity ?? "normal";
  for (const r of listed) {
    if (!versionAtLeast(i.plugin_version, r.version) && versionAtLeast(release.version, r.version) && RANK[r.severity] > RANK[severity]) severity = r.severity;
  }
  return { version: release.version, severity, older: minor(i.plugin_version) !== minor(release.version) };
}

export const urgent = (s: UpdateState) => Boolean(s.withdrawn) || RANK[s.severity] >= RANK.security;

const LEAD: Record<Severity, string> = { normal: "", recommended: "Recommended update. ", security: "Security release. ", critical: "Critical fix. " };

/** How to update these servers, in one sentence, and the command to copy when all of them have it. */
export function howToUpdate(servers: Pick<Install, "status">[]): { detail: string; command?: string } {
  const itself = servers.filter(updatesItself).length, one = servers.length === 1;
  if (itself === servers.length) {
    return { detail: `Run /cg update install on ${one ? "the server" : "each of them"}, then restart. The download is checked against the signed release list before it is used; config.yml and data are kept.`,
      command: "/cg update install" };
  }
  if (itself === 0) return { detail: `Replace the JAR in ${one ? "the" : "each"} plugins folder and restart${one ? " the server" : ""}. Your config.yml and data are kept.` };
  return { detail: "Where the server knows /cg update, run /cg update install and restart; elsewhere replace the JAR and restart. config.yml and data are kept." };
}

export interface UpdateNote {
  id: string; fingerprint: string; tone: "action" | "pencil"; title: string; detail: string; command?: string;
  link: { href: string; label: string };
}

/** One note per server on a withdrawn version; the other outdated servers share one note (one server: named). */
export function updateNotes(installs: Install[], release: PluginRelease | null): UpdateNote[] {
  if (!release) return [];
  const online = installs.filter((i) => i.online);
  const behind = online.map((i) => ({ i, s: updateState(i, release) })).filter((x): x is { i: Install; s: UpdateState } => x.s !== null);
  const link = { href: release.url, label: "What's new" };
  const out: UpdateNote[] = [];
  for (const { i, s } of behind.filter((x) => x.s.withdrawn !== undefined)) {
    const how = howToUpdate([i]);
    out.push({ id: `withdrawn:${i.id}`, fingerprint: `${i.plugin_version}:${s.version}`, tone: "action",
      title: `${serverName(i)} runs Connection Guard ${i.plugin_version}, which was withdrawn`,
      detail: `${s.withdrawn ? `${s.withdrawn} ` : ""}Install ${s.version}. ${how.detail}`, ...(how.command ? { command: how.command } : {}), link });
  }
  const rest = behind.filter((x) => x.s.withdrawn === undefined);
  if (rest.length === 0) return out;
  const severity = rest.reduce<Severity>((top, x) => RANK[x.s.severity] > RANK[top] ? x.s.severity : top, "normal");
  const tone = rest.some((x) => x.s.older || urgent(x.s)) ? "action" : "pencil";
  const how = howToUpdate(rest.map((x) => x.i));
  if (rest.length === 1) {
    const { i, s } = rest[0]!;
    out.push({ id: `update:${i.id}`, fingerprint: release.version, tone,
      title: `${serverName(i)} runs Connection Guard ${i.plugin_version}; ${release.version} is out`,
      detail: `${LEAD[severity]}${how.detail}${s.older ? " This version is more than a bug-fix release behind." : ""}`,
      ...(how.command ? { command: how.command } : {}), link });
    return out;
  }
  const names = rest.slice(0, 5).map((x) => `${serverName(x.i)} (${x.i.plugin_version})`).join(", ") + (rest.length > 5 ? ` and ${rest.length - 5} more` : "");
  out.push({ id: "update:network", fingerprint: release.version, tone,
    title: `${rest.length} of ${online.length} servers run an older Connection Guard; ${release.version} is out`,
    detail: `${names}. ${LEAD[severity]}${how.detail}`, ...(how.command ? { command: how.command } : {}), link });
  return out;
}
