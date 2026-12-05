// Pieces the first-run pages share: what the console prints, what the dashboard shows, where the operator is.
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Verdict } from "../format.ts";
import { StatusDot, VerdictBadge } from "./Badge.tsx";

/** What the server console prints, so people know what to look for. The link in it is an example. */
export function ConsoleLine({ caption = "Example console output. Your link is different and lasts 24 hours." }: { caption?: string }) {
  return (
    <figure className="m-0">
      <pre className="mono whitespace-pre-wrap rounded-lg border border-line bg-[#0a0a0a] px-4 py-3 text-[0.75rem] leading-relaxed text-[#a1a1a1] [overflow-wrap:anywhere] dark:border-line-strong">
        <span className="text-[#6b6b6b]">[12:04:51 INFO] </span>Link this server to your Connection Guard dashboard:{"\n"}
        <span className="text-[#6b6b6b]">[12:04:51 INFO] </span><span className="text-[#34d399]">https://app.connectionguard.net/link/7KQM-4P2X</span>
      </pre>
      <figcaption className="mt-2 text-[0.75rem] text-fg-3">{caption}</figcaption>
    </figure>
  );
}

/** A console command with a copy button. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-page py-1.5 pl-3.5 pr-1.5">
      <code className="mono text-[0.8125rem] text-fg">{command}</code>
      <button type="button" className="btn btn-ghost h-7 gap-1.5 px-2 text-[0.75rem]"
        onClick={async () => { try { await navigator.clipboard.writeText(command); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* no clipboard */ } }}>
        {copied ? <><Check aria-hidden className="size-3.5 text-accent" />Copied</> : <><Copy aria-hidden className="size-3.5" />Copy</>}
      </button>
    </div>
  );
}

/** Where the operator is on the way from a fresh install to the first decisions. */
export function Flow({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="relative space-y-4">
      <span aria-hidden className="absolute bottom-2.5 left-[0.6875rem] top-2.5 w-px bg-line-strong" />
      {steps.map((s, i) => {
        const done = i < current, now = i === current;
        return (
          <li key={s} className="relative flex items-center gap-3" aria-current={now ? "step" : undefined}>
            <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full border text-[0.75rem] font-medium ${done ? "border-accent bg-accent text-white dark:text-[var(--accent-fg)]" : now ? "border-fg bg-surface text-fg" : "border-line-strong bg-page text-fg-3"}`}>
              {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={now ? "font-medium text-fg" : done ? "text-fg-2" : "text-fg-3"}>{s}<span className="sr-only">{done ? " (done)" : now ? " (current step)" : ""}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

export const LINK_FLOW = ["Sign in with Discord", "Link the server", "Choose what to keep out", "See every decision"];

const ROWS: { ip: string; server: string; verdict: Verdict; reason: string; at: string }[] = [
  { ip: "198.51.100.7", server: "Lobby", verdict: "admitted", reason: "All checks passed", at: "1 min ago" },
  { ip: "203.0.113.42", server: "Survival", verdict: "refused", reason: "VPN or proxy", at: "2 min ago" },
  { ip: "192.0.2.88", server: "Survival", verdict: "would-refuse", reason: "Country not allowed", at: "4 min ago" },
  { ip: "198.51.100.23", server: "Proxy", verdict: "admitted", reason: "All checks passed", at: "6 min ago" },
  { ip: "203.0.113.9", server: "Lobby", verdict: "admitted", reason: "All checks passed", at: "9 min ago" },
];

/**
 * What the dashboard is for, drawn with its own parts: the decision log and the reason behind one decision.
 * Example data only, from documentation address ranges.
 */
export function ProductPreview() {
  return (
    <figure className="m-0">
      <div aria-hidden className="relative select-none">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <p className="text-sm font-semibold">Decisions</p>
            <span className="inline-flex items-center gap-2 text-[0.75rem] text-fg-3"><StatusDot tone="ok" />Live</span>
          </div>
          <ul className="divide-y divide-line">
            {ROWS.map((r) => (
              <li key={r.ip} className={`flex h-11 items-center gap-3 px-5 ${r.verdict === "refused" ? "bg-subtle" : ""}`}>
                <span className="mono w-[7.25rem] shrink-0 text-[0.8125rem] font-medium">{r.ip}</span>
                <span className="w-24 shrink-0"><VerdictBadge verdict={r.verdict} /></span>
                <span className={`min-w-0 flex-1 truncate text-[0.8125rem] ${r.verdict === "refused" ? "text-danger-text" : "text-fg-2"}`}>{r.reason}</span>
                <span className="num shrink-0 text-[0.75rem] text-fg-3">{r.at}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative z-10 -mt-8 ml-12 mr-[-1.25rem] rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-pop)]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="mono text-[0.9375rem] font-semibold">203.0.113.42</p>
              <p className="text-[0.75rem] text-fg-3">Survival · 2 min ago</p>
            </div>
            <VerdictBadge verdict="refused" />
          </div>
          <p className="mt-3 rounded-lg bg-subtle px-3 py-2.5 text-[0.8125rem] leading-relaxed">Refused: ProxyCheck listed the address as a VPN in Germany.</p>
        </div>
      </div>
      <figcaption className="mt-10">
        <p className="text-lg font-semibold tracking-[-0.015em]">Every connection, with its reason</p>
        <p className="mt-1.5 max-w-[34ch] text-[0.875rem] leading-relaxed text-fg-2">Who your servers let in, who they refused, and why. Example data.</p>
      </figcaption>
    </figure>
  );
}
