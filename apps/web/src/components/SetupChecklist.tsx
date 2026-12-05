import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, X } from "lucide-react";
import type { Install, Role } from "../api.ts";
import { num, serverName } from "../format.ts";
import { hasQuotaKey, isConfigured, switchToEnforce } from "../setup.ts";

const dismissKey = (networkId: string) => `cg-checklist-dismissed:${networkId}`;
const readDismissed = (networkId: string) => { try { return localStorage.getItem(dismissKey(networkId)) === "1"; } catch { return false; } };

/** Whether the checklist is on screen: the overview then leaves the "only observing" note to it. */
export function checklistShown(networkId: string, installs: Install[], role: Role, hasDecisions: boolean) {
  if (readDismissed(networkId) || role === "viewer" || installs.length === 0) return false;
  const reporting = installs.filter((i) => i.status?.config);
  const done = [true, reporting.length > 0 && !reporting.some((i) => !isConfigured(i.status?.config, i.status?.managed)),
    reporting.length > 0 && !reporting.some((i) => !hasQuotaKey(i.status?.config)), hasDecisions,
    installs.every((i) => i.status?.mode !== "OBSERVE")];
  return done.some((d) => !d);
}

/** First-run checklist on the overview. Every item is derived from what the servers report, never from clicks alone. */
export function SetupChecklist({ networkId, installs, role, hasDecisions, wouldRefuse }: {
  networkId: string; installs: Install[]; role: Role; hasDecisions: boolean; wouldRefuse: number;
}) {
  const qc = useQueryClient();
  const [dismissed, setDismissed] = useState(() => readDismissed(networkId));
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const reporting = installs.filter((i) => i.status?.config);
  if (dismissed || role === "viewer" || installs.length === 0) return null;

  const unconfigured = reporting.find((i) => !isConfigured(i.status?.config, i.status?.managed));
  const missingKey = reporting.find((i) => !hasQuotaKey(i.status?.config));
  const observing = installs.filter((i) => i.status?.mode === "OBSERVE");
  const items = [
    { id: "link", title: "Link your server", done: true, body: null as React.ReactNode, action: null as React.ReactNode },
    {
      id: "setup", title: "Choose what to keep out", done: reporting.length > 0 && !unconfigured,
      body: "VPNs, countries, and how strict to start. Takes a minute.",
      action: unconfigured ? <Link to="/n/$networkId/setup" params={{ networkId }} search={{ server: unconfigured.id }} className="btn btn-primary h-8 no-underline">Start setup</Link> : null,
    },
    {
      id: "key", title: "Add a free API key", done: reporting.length > 0 && !missingKey,
      body: missingKey ? `${serverName(missingKey)} has 100 lookups a day without a key. When they run out, players get in unchecked.` : null,
      action: missingKey ? <Link to="/n/$networkId/settings" params={{ networkId }} search={{ server: missingKey.id }} hash="vpn" className="btn btn-secondary h-8 no-underline">Add key</Link> : null,
    },
    {
      id: "first", title: "See your first decision", done: hasDecisions,
      body: "Join your server once. Your own login shows up under Decisions with the reason.", action: null,
    },
    {
      id: "enforce", title: "Switch to Enforce", done: installs.length > 0 && observing.length === 0,
      body: observing.length === 0 ? null : wouldRefuse > 0
        ? <>{num(wouldRefuse)} {wouldRefuse === 1 ? "connection" : "connections"} would have been refused in the last 24 hours. <Link to="/n/$networkId/register" params={{ networkId }} className="font-medium text-fg">Review them</Link>, then switch.</>
        : "Watch for a few days. When the would-refuse entries look right, start refusing.",
      action: observing.length > 0 && hasDecisions ? (
        <button type="button" className="btn btn-secondary h-8" disabled={switching} onClick={async () => {
          setSwitching(true); setSwitchError(null);
          try { for (const i of observing) await switchToEnforce(i.id); await qc.invalidateQueries(); }
          catch { setSwitchError("Could not switch. Try again from Settings."); }
          finally { setSwitching(false); }
        }}>{switching ? "Switching…" : observing.length > 1 ? `Enforce on ${observing.length} servers` : "Switch to Enforce"}</button>
      ) : null,
    },
  ];
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const next = items.find((i) => !i.done);

  const hide = () => { setDismissed(true); try { localStorage.setItem(dismissKey(networkId), "1"); } catch { /* private mode */ } };

  return (
    <section aria-labelledby="checklist-h" className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3.5 pl-5 pr-3">
        <div className="w-36 shrink-0">
          <h2 id="checklist-h" className="text-sm font-semibold">Finish setting up</h2>
          <div className="mt-2 flex items-center gap-2" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done} aria-label="Setup progress">
            <div aria-hidden className="flex gap-1">
              {items.map((it) => <span key={it.id} className={`h-1.5 w-4 rounded-full ${it.done ? "bg-accent" : it === next ? "bg-fg-3" : "bg-line-strong"}`} />)}
            </div>
            <span className="num text-[0.75rem] text-fg-3">{done}/{items.length}</span>
          </div>
        </div>
        {next && (
          <div className="min-w-[14rem] flex-1">
            <p className="font-medium"><span className="text-fg-3">Next:</span> {next.title}</p>
            {next.body && <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-fg-2">{next.body}</p>}
            {next.id === "enforce" && switchError && <p role="alert" className="mt-1 text-[0.8125rem] text-danger-text">{switchError}</p>}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {next?.action && <div className="mr-1">{next.action}</div>}
          <button type="button" className="btn btn-ghost h-8 gap-1 px-2 text-[0.8125rem]" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
            All steps <ChevronDown aria-hidden className={`size-3.5 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`} />
          </button>
          <button type="button" className="btn btn-ghost size-8 p-0" aria-label="Hide checklist" title="Hide checklist" onClick={hide}>
            <X className="size-4" />
          </button>
        </div>
      </div>
      {expanded && (
        <ol className="fade-in divide-y divide-line border-t border-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-5 py-2.5">
              <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full border ${item.done ? "border-accent bg-accent text-white dark:text-[var(--accent-fg)]" : item === next ? "border-fg" : "border-line-strong"}`}>
                {item.done && <Check className="size-3" strokeWidth={3} />}
              </span>
              <p className={`min-w-0 flex-1 ${item.done ? "text-fg-3" : "font-medium"}`}>{item.title}<span className="sr-only">{item.done ? " (done)" : ""}</span></p>
              {!item.done && item !== next && item.action && <div className="hidden shrink-0 sm:block">{item.action}</div>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
