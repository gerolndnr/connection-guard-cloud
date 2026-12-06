// The period of the decision log: one day or a range from a calendar, with times. Local time throughout.
import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { draftOf, period, periodOf, shiftDay, startOfDay, type PeriodDraft } from "../format.ts";
import { useDismiss } from "./Sidebar.tsx";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthOf = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };

export function TimeFilter({ from, to, keptSince, onChange }: {
  from: number | undefined; to: number | undefined;
  /** Decisions before this time are deleted, so earlier days cannot be chosen. */
  keptSince: number;
  onChange: (period: { from: number; to: number } | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useDismiss(open, () => { if (box.current?.contains(document.activeElement)) close(); else setOpen(false); }, box);
  const active = from !== undefined && to !== undefined;
  return (
    <div ref={box} className="relative">
      <div className="inline-flex h-[2.125rem] items-center rounded-lg border border-line bg-surface text-[0.8125rem] font-medium transition-colors hover:border-line-strong">
        <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}
          className={`flex h-full items-center gap-2 rounded-lg pl-2.5 ${active ? "pr-1.5" : "pr-3"}`}>
          <Calendar aria-hidden className="size-3.5 text-fg-3" /><span className="sr-only">Time: </span><span className="num">{active ? period(from, to) : "Any time"}</span>
        </button>
        {active && (
          <button type="button" aria-label="Clear time" title="Clear time" onClick={() => { onChange(null); close(); }}
            className="mr-1 grid size-6 place-items-center rounded-md text-fg-3 transition-colors hover:bg-subtle hover:text-fg"><X aria-hidden className="size-3.5" /></button>
        )}
      </div>
      {open && <Picker initial={active ? draftOf(from, to) : null} min={startOfDay(keptSince)} onApply={(p) => { onChange(p); close(); }} />}
    </div>
  );
}

function Picker({ initial, min, onApply }: { initial: PeriodDraft | null; min: number; onApply: (period: { from: number; to: number }) => void }) {
  const today = startOfDay(Date.now());
  const [draft, setDraft] = useState<PeriodDraft>(initial ?? { first: today, last: today, start: "00:00", end: "00:00" });
  // The day a second click extends into a range. Opening the picker starts over, so one click always picks one day.
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState(Math.min(today, Math.max(min, draft.last)));
  const [month, setMonth] = useState(monthOf(focus));
  const [error, setError] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(true);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [focus, month]);

  const change = (d: Partial<PeriodDraft>) => { setDraft((prev) => ({ ...prev, ...d })); setError(false); };
  const time = (d: Partial<PeriodDraft>) => { change(d); setAnchor(null); };
  const pick = (d: number) => {
    setFocus(d);
    if (anchor !== null && d !== anchor) { change({ first: Math.min(anchor, d), last: Math.max(anchor, d) }); setAnchor(null); }
    else { change({ first: d, last: d }); setAnchor(d); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = Math.min(today, Math.max(min, shiftDay(focus, by)));
    moved.current = next !== focus;
    setFocus(next);
    setMonth(monthOf(next));
  };
  const turn = (by: number) => {
    const d = new Date(month);
    const next = new Date(d.getFullYear(), d.getMonth() + by, 1).getTime();
    setMonth(next);
    // Keep one day of the shown month reachable with Tab.
    setFocus(Math.min(today, Math.max(min, next)));
  };
  const chosen = periodOf(draft);
  const m = new Date(month);
  const days = Array.from({ length: new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate() }, (_, i) => new Date(m.getFullYear(), m.getMonth(), i + 1).getTime());
  const arrow = "grid size-7 place-items-center rounded-md text-fg-2 transition-colors hover:bg-subtle hover:text-fg disabled:pointer-events-none disabled:opacity-30";

  return (
    <form role="dialog" aria-label="Choose a time" className="fade-in absolute left-0 top-full z-40 mt-1 w-[17.5rem] rounded-lg border border-line bg-surface p-3 text-[0.8125rem] shadow-[var(--shadow-pop)]"
      onSubmit={(e) => { e.preventDefault(); if (chosen) onApply(chosen); else setError(true); }}>
      <div className="flex items-center justify-between">
        <p aria-live="polite" className="pl-1.5 font-semibold">{m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</p>
        <div className="flex">
          <button type="button" aria-label="Previous month" className={arrow} disabled={month <= min} onClick={() => turn(-1)}><ChevronLeft aria-hidden className="size-4" /></button>
          <button type="button" aria-label="Next month" className={arrow} disabled={month >= monthOf(today)} onClick={() => turn(1)}><ChevronRight aria-hidden className="size-4" /></button>
        </div>
      </div>
      <div aria-hidden className="mt-2 grid grid-cols-7 text-center text-[0.6875rem] text-fg-3">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
      <div ref={grid} role="group" aria-label="Days" className="num mt-1 grid grid-cols-7 gap-y-0.5" onKeyDown={onKey}>
        {days.map((d, i) => {
          const edge = d === draft.first || d === draft.last;
          const inside = d >= draft.first && d <= draft.last;
          return (
            <button key={d} type="button" disabled={d < min || d > today} tabIndex={d === focus ? 0 : -1} aria-pressed={inside} aria-current={d === today ? "date" : undefined}
              aria-label={new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
              style={i === 0 ? { gridColumnStart: ((m.getDay() + 6) % 7) + 1 } : undefined} onClick={() => pick(d)}
              className={`h-8 disabled:pointer-events-none disabled:text-fg-3 disabled:opacity-40 ${edge ? "bg-fg font-medium text-surface" : inside ? "bg-subtle" : "rounded-md hover:bg-subtle"} ${d === today && !edge ? "font-semibold text-accent-text" : ""} ${
                edge ? (draft.first === draft.last ? "rounded-md" : d === draft.first ? "rounded-l-md" : "rounded-r-md") : ""}`}>{i + 1}</button>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
        <label><span className="label">From</span><input type="time" className="input num mt-1 h-8 px-2" value={draft.start} onChange={(e) => time({ start: e.target.value || "00:00" })} /></label>
        <label><span className="label">To</span><input type="time" className="input num mt-1 h-8 px-2" value={draft.end} onChange={(e) => time({ end: e.target.value || "00:00" })} /></label>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        {error ? <p role="alert" className="text-[0.75rem] text-danger-text">The end must be after the start.</p>
          : <p className="num text-[0.75rem] leading-snug text-fg-2">{anchor !== null ? "Select another day for a range." : chosen ? period(chosen.from, chosen.to) : ""}</p>}
        <button type="submit" className="btn btn-primary h-8 shrink-0 px-3 text-[0.8125rem]">Apply</button>
      </div>
    </form>
  );
}
