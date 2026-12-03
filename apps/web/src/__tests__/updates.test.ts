import { describe, expect, it } from "vitest";
import type { Install, PluginRelease } from "../api.ts";
import { notes } from "../health.ts";
import { howToUpdate, updateNotes, updateState } from "../updates.ts";

const server = (id: string, plugin_version: string, capabilities: string[] = [], online = true) => ({
  id, name: id, platform: "BUKKIT", platform_version: "Paper", plugin_version, java_version: "21",
  created_at: 0, claimed_at: 0, last_seen_at: 0, online, status: { capabilities } as Install["status"],
}) as Install;

const release: PluginRelease = {
  version: "0.6.5", url: "https://github.com/gerolndnr/connection-guard/releases/tag/0.6.5", published_at: "2026-12-20",
  severity: "normal", notes: ["Faster startup."],
  releases: [
    { version: "0.6.2", severity: "recommended" },
    { version: "0.6.3", severity: "security", withdrawn: { reason: "Logins failed on Folia.", use: "0.6.4" } },
    { version: "0.6.4", severity: "security" },
    { version: "0.6.5", severity: "normal" },
  ],
};

describe("update state per server", () => {
  it("names the highest severity among the releases a server is missing", () => {
    expect(updateState(server("a", "0.6.2"), release)).toEqual({ version: "0.6.5", severity: "security", older: false });
    expect(updateState(server("a", "0.6.4"), release)).toEqual({ version: "0.6.5", severity: "normal", older: false });
    expect(updateState(server("a", "0.5.1"), release)!.older).toBe(true);
  });
  it("sends a withdrawn version to its replacement, development builds are not withdrawn", () => {
    expect(updateState(server("a", "0.6.3"), release)).toEqual({ version: "0.6.4", severity: "critical", withdrawn: "Logins failed on Folia.", older: false });
    expect(updateState(server("a", "0.6.3-SNAPSHOT"), release)!.withdrawn).toBeUndefined();
  });
  it("is quiet for current and newer builds, and without a release", () => {
    expect(updateState(server("a", "0.6.5"), release)).toBeNull();
    expect(updateState(server("a", "0.6.5-SNAPSHOT"), release)).toBeNull();
    expect(updateState(server("a", "0.7.0-SNAPSHOT"), release)).toBeNull();
    expect(updateState(server("a", "0.6.2"), null)).toBeNull();
  });
  it("works with GitHub's answer alone (no list)", () => {
    expect(updateState(server("a", "0.6.4"), { version: "0.6.5", url: release.url, published_at: "" })).toEqual({ version: "0.6.5", severity: "normal", older: false });
  });
});

describe("update notes", () => {
  it("suggests /cg update install only where the plugin has it", () => {
    expect(howToUpdate([server("a", "0.6.4", ["update_command"])]).command).toBe("/cg update install");
    expect(howToUpdate([server("a", "0.6.1")]).command).toBeUndefined();
    expect(howToUpdate([server("a", "0.6.4", ["update_command"]), server("b", "0.6.1")]).detail).toContain("elsewhere replace the JAR");
  });

  it("puts several outdated servers into one note with their versions", () => {
    const out = updateNotes([server("lobby", "0.6.2"), server("survival", "0.6.4", ["update_command"]), server("hub", "0.6.5"), server("old", "0.6.1", [], false)], release);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "update:network", fingerprint: "0.6.5", tone: "action",
      title: "2 of 3 servers run an older Connection Guard; 0.6.5 is out", link: { href: release.url, label: "What's new" } });
    expect(out[0]!.detail).toMatch(/^lobby \(0\.6\.2\), survival \(0\.6\.4\)\. Security release\. /);
  });

  it("keeps one server's note as before, urgent releases need action", () => {
    const [one] = updateNotes([server("lobby", "0.6.4", ["update_command"])], release);
    expect(one).toMatchObject({ id: "update:lobby", tone: "pencil", command: "/cg update install", title: "lobby runs Connection Guard 0.6.4; 0.6.5 is out" });
    expect(updateNotes([server("lobby", "0.6.2")], release)[0]!.tone).toBe("action");
  });

  it("flags a withdrawn version on its own, with the reason and the replacement", () => {
    const out = updateNotes([server("lobby", "0.6.3", ["update_command"]), server("hub", "0.6.5")], release);
    expect(out).toEqual([expect.objectContaining({ id: "withdrawn:lobby", tone: "action", command: "/cg update install",
      title: "lobby runs Connection Guard 0.6.3, which was withdrawn" })]);
    expect(out[0]!.detail).toMatch(/^Logins failed on Folia\. Install 0\.6\.4\. Run \/cg update install/);
  });

  it("reaches the attention list", () => {
    expect(notes([server("lobby", "0.6.4")], 0, release).some((n) => n.id === "update:lobby")).toBe(true);
  });
});
