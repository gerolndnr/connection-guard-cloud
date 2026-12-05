import { useState } from "react";
import { ChevronDown, CircleAlert, ExternalLink, Info, X } from "lucide-react";
import type { Note } from "../health.ts";

/**
 * Needs-attention list: one line per note, red when the operator must act, amber when it is good to know. A line
 * opens in place to show what happened and what to do; each note can be dismissed.
 */
export function Attention({ notes, onDismiss, onRemoveServer, settingsLink, fixLink, limit }: {
  notes: Note[]; onDismiss?: (n: Note) => void; onRemoveServer?: ((installId: string) => Promise<void>) | undefined;
  /** Renders a link to the server settings with the given label (the router link lives with the caller). */
  settingsLink?: (label: string) => React.ReactNode;
  /** Renders a note's fix as a small button (the router link lives with the caller); none for people who cannot act. */
  fixLink?: ((fix: NonNullable<Note["fix"]>) => React.ReactNode) | undefined;
  /** Show this many lines first; the rest behind "Show more". */
  limit?: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const shown = limit && !all ? notes.slice(0, limit) : notes;
  return (
    <>
      <ul className="divide-y divide-line">
        {shown.map((n) => {
          const expanded = open === n.id;
          const more = Boolean(n.detail || n.command || n.link || (n.settingsLink && settingsLink) || (n.installId && onRemoveServer));
          return (
            <li key={n.id}>
              <div className="flex items-start gap-3 py-1 pl-5 pr-3">
                {n.tone === "action"
                  ? <CircleAlert aria-label="Needs action" className="mt-[0.6875rem] size-4 shrink-0 text-danger" />
                  : <Info aria-label="Note" className="mt-[0.6875rem] size-4 shrink-0 text-warn" />}
                <button type="button" disabled={!more} aria-expanded={more ? expanded : undefined} onClick={() => setOpen(expanded ? null : n.id)}
                  className="group flex min-w-0 flex-1 items-start gap-2 rounded-md py-2 text-left disabled:cursor-default">
                  <span className="min-w-0 flex-1 font-medium">{n.title}</span>
                  {more && <ChevronDown aria-hidden className={`mt-0.5 size-4 shrink-0 text-fg-3 transition-transform duration-150 group-hover:text-fg ${expanded ? "rotate-180" : ""}`} />}
                </button>
                {n.fix && fixLink && <div className="mt-1 shrink-0">{fixLink(n.fix)}</div>}
                {onDismiss && (
                  <button type="button" className="btn btn-ghost mt-1 size-8 shrink-0 p-0" aria-label={`Dismiss: ${n.title}`} title="Dismiss" onClick={() => onDismiss(n)}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              {expanded && (
                <div className="fade-in pb-4 pl-12 pr-5">
                  {n.detail && <p className="max-w-prose text-[0.8125rem] leading-relaxed text-fg-2">{n.detail}</p>}
                  {n.command && <pre className="mono mt-2 inline-block max-w-full overflow-x-auto rounded-md border border-line bg-subtle px-3 py-1.5 text-[0.75rem]">{n.command}</pre>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {n.settingsLink && settingsLink && settingsLink(n.settingsLink)}
                    {n.link && <a href={n.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium no-underline hover:underline">{n.link.label} <ExternalLink aria-hidden className="size-3" /></a>}
                    {n.installId && onRemoveServer && confirming !== n.id && (
                      <button type="button" className="text-[0.8125rem] text-fg-2 underline decoration-line-strong underline-offset-4 hover:text-fg" onClick={() => setConfirming(n.id)}>
                        Server is gone for good? Remove it
                      </button>
                    )}
                  </div>
                  {n.installId && onRemoveServer && confirming === n.id && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.8125rem]">
                      <span className="text-fg-2">Remove it from this network? Its decisions are deleted.</span>
                      <button type="button" className="btn btn-danger h-7 px-2.5 text-[0.8125rem]" disabled={removing}
                        onClick={async () => { setRemoving(true); try { await onRemoveServer(n.installId!); } finally { setRemoving(false); setConfirming(null); } }}>
                        {removing ? "Removing…" : "Remove"}
                      </button>
                      <button type="button" className="btn btn-ghost h-7 px-2.5 text-[0.8125rem]" onClick={() => setConfirming(null)}>Cancel</button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {limit !== undefined && notes.length > limit && (
        <button type="button" onClick={() => setAll((a) => !a)}
          className="flex w-full items-center gap-1.5 border-t border-line px-5 py-2.5 text-left text-[0.8125rem] font-medium text-fg-2 transition-colors hover:bg-subtle hover:text-fg">
          {all ? "Show fewer" : `Show ${notes.length - limit} more`}
          <ChevronDown aria-hidden className={`size-3.5 transition-transform duration-150 ${all ? "rotate-180" : ""}`} />
        </button>
      )}
    </>
  );
}
