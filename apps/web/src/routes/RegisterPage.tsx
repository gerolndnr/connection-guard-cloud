import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { CalendarClock, Search, X } from "lucide-react";
import { api, type RegisterEvent } from "../api.ts";
import { Shell } from "../components/Shell.tsx";
import { PageHeader, ScopeSelect } from "../components/Page.tsx";
import { DecisionTable, WhySheet, displayName } from "../components/Register.tsx";
import { usePlayerNames } from "../players.ts";
import { clock, day, num, period } from "../format.ts";
import { track } from "../analytics.ts";

type Filter = "all" | "refused" | "would" | "errors";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "refused", label: "Refused" }, { id: "would", label: "Would refuse" }, { id: "errors", label: "Errors" },
];
const outcomeFor: Record<Filter, string | undefined> = { all: undefined, refused: "DENY", would: "WOULD_REFUSE", errors: "ERROR" };

const PAGE = 100;
const AUTO_PAGES = 5;

export function RegisterPage() {
  const { networkId } = useParams({ from: "/n/$networkId/register" });
  const { server, q: initialQ, from, to } = useSearch({ from: "/n/$networkId/register" });
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>("all");
  const [input, setInput] = useState(initialQ ?? "");
  const [q, setQ] = useState(initialQ ?? "");
  const [selected, setSelected] = useState<RegisterEvent | null>(null);
  useEffect(() => { const t = window.setTimeout(() => setQ(input.trim()), 250); return () => window.clearTimeout(t); }, [input]);
  // Only that a search happened; the search text may identify a player.
  useEffect(() => { if (q) track("decisions_searched", { filter }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  const events = useInfiniteQuery({
    queryKey: ["register", networkId, filter, q, server, from, to],
    queryFn: ({ pageParam }) => api.events(networkId, { outcome: outcomeFor[filter], q, from, before: pageParam ?? to, limit: PAGE, install: server }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.next_before ?? undefined,
    // A past period no longer changes, and a refetch reads every loaded page again.
    refetchInterval: (query) => (to !== undefined && to < Date.now()) || (query.state.data?.pages.length ?? 0) > AUTO_PAGES ? false : 60_000,
  });
  const rows = useMemo(() => events.data?.pages.flatMap((p) => p.events) ?? [], [events.data]);

  // A page can come back short or empty when few decisions match, so keep going until the list has grown by a
  // screenful. A rare match in a long log stops after a few requests and says how far back it looked.
  const { hasNextPage, isFetching, isError, fetchNextPage } = events;
  const list = JSON.stringify([networkId, filter, q, server, from, to]);
  const pages = events.data?.pages.length ?? 0;
  const [goal, setGoal] = useState({ list, rows: PAGE, pages: AUTO_PAGES });
  const want = goal.list === list ? goal : { list, rows: PAGE, pages: AUTO_PAGES };
  const filling = hasNextPage && !isError && rows.length < want.rows && pages < want.pages;
  useEffect(() => { if (filling && !isFetching) void fetchNextPage(); }, [filling, isFetching, fetchNextPage]);
  const loadOlder = () => { setGoal({ list, rows: rows.length + PAGE, pages: pages + AUTO_PAGES }); void fetchNextPage(); };
  const reached = events.data?.pages.at(-1)?.next_before ?? null;

  // Rows that arrive on top with a background refetch get a brief highlight.
  const seen = useRef<{ list: string; newest: number } | null>(null);
  const fresh = useMemo(() => {
    const prev = seen.current;
    const newest = rows[0]?.at;
    if (newest !== undefined) seen.current = { list, newest };
    return prev?.list === list ? new Set(rows.filter((r) => r.at > prev.newest).map((r) => r.id)) : new Set<string>();
  }, [rows, list]);

  const installs = net.data?.installs ?? [];
  // Only decisions without a reported name need a Mojang lookup.
  const players = usePlayerNames(rows.filter((e) => !e.name).map((e) => e.uuid));
  return (
    <>
    <Shell networkId={networkId}>
      <div className={selected ? "lg:mr-[29.5rem]" : ""}>
        <PageHeader title="Decisions" description="Every checked connection, newest first. Select one to see why." actions={<ScopeSelect installs={installs} />} />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Filter" className="segmented">
            {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); track("decisions_filtered", { filter: f.id }); }}>{f.label}</button>)}
          </div>
          <label className="ph-no-capture relative w-full sm:w-80">
            <span className="sr-only">Search by player name, IP, UUID, country code or ISP</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
            <input className="input pl-9" placeholder="Search player, IP, UUID, country code, ISP" maxLength={128} value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
        </div>

        {from !== undefined && to !== undefined && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.8125rem]">
            <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-surface pl-3 pr-1 font-medium">
              <CalendarClock aria-hidden className="size-3.5 text-fg-3" /><span className="num">{period(from, to)}</span>
              <button type="button" aria-label="Show all times" title="Show all times" className="grid size-6 place-items-center rounded-md text-fg-3 transition-colors hover:bg-subtle hover:text-fg"
                onClick={() => navigate({ to: "/n/$networkId/register", params: { networkId }, search: server ? { server } : {} })}><X aria-hidden className="size-3.5" /></button>
            </span>
            {!events.isPending && !events.error && !filling && <span role="status" className="num text-fg-2">{hasNextPage ? `Newest ${num(rows.length)} decisions` : `${num(rows.length)} ${rows.length === 1 ? "decision" : "decisions"}`}</span>}
          </div>
        )}

        <div className="card mt-4 overflow-hidden">
          {events.isPending || (filling && rows.length === 0) ? (
            <div className="space-y-2 p-4">{Array.from({ length: 10 }, (_, k) => <div key={k} className="skeleton h-7" />)}</div>
          ) : events.error ? (
            <p role="alert" className="px-4 py-8 text-center text-danger-text">Decisions could not be loaded. They retry every minute.</p>
          ) : rows.length === 0 ? (
            <div className="px-4 py-12 text-center text-fg-2">
              {hasNextPage && reached !== null ? <>No matches back to {day(reached)}, {clock(reached)}.</>
                : q ? <>No matching decisions. Search by stored player name, IP, UUID, two-letter country code or ISP.</>
                : from !== undefined ? "No matching decisions in this period."
                : filter === "refused" ? "Nothing refused in the last 30 days."
                : filter === "would" ? "Nothing would have been refused."
                : filter === "errors" ? "No errors."
                : "No decisions yet. They appear after the next sync of a linked server, usually within a minute."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <DecisionTable events={rows} narrow={selected !== null} fresh={fresh} installs={installs} players={players} selected={selected?.id ?? null} onSelect={(e) => { setSelected(e); if (e) track("decision_opened", { outcome: e.outcome, reason: e.reason, mode: e.mode }); }} />
            </div>
          )}
        </div>
        {hasNextPage && !(filling && rows.length === 0) && (
          <div className="mt-4 flex justify-center">
            <button type="button" className="btn btn-secondary" disabled={events.isFetchingNextPage || filling} onClick={loadOlder}>
              {events.isFetchingNextPage || filling ? "Loading…" : "Load older"}
            </button>
          </div>
        )}
      </div>
    </Shell>
    {/* Outside <main> so it stays usable while the page behind it is inert. */}
    {selected && <WhySheet event={selected} installs={installs} onClose={() => setSelected(null)} networkId={networkId} canManage={net.data?.role !== "viewer"} playerName={displayName(selected, players)} />}
    </>
  );
}
