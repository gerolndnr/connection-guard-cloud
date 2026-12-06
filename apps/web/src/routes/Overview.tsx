import { useState, useEffect } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDismissed } from "../dismissed.ts";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Ban, ChevronRight, CircleAlert, Eye, Info, ShieldCheck } from "lucide-react";
import { api, ApiError, type Install, type PluginRelease, type Range, type RegisterEvent } from "../api.ts";
import { Shell } from "../components/Shell.tsx";
import { PageHeader, Panel, ScopeSelect } from "../components/Page.tsx";
import { TallyChart } from "../components/TallyChart.tsx";
import { Attention } from "../components/Attention.tsx";
import { displayName } from "../components/Register.tsx";
import { usePlayerNames } from "../players.ts";
import { StatusDot } from "../components/Badge.tsx";
import { ReviewPrompt } from "../components/ReviewPrompt.tsx";
import { readReviewState, shouldAskForReview } from "../review.ts";
import { notes, providers, providerProblem, type Note, type ProviderRow } from "../health.ts";
import { updateState, urgent } from "../updates.ts";
import { ago, countryName, ms, num, pct, platformName, reasonLabel, reasonText, serverName, verdict } from "../format.ts";
import { track } from "../analytics.ts";
import { sourceLabel } from "../sources.ts";

const RANGES: { id: Range; label: string; long: string }[] = [
  { id: "24h", label: "24h", long: "24 hours" }, { id: "7d", label: "7d", long: "7 days" },
  { id: "30d", label: "30d", long: "30 days" }, { id: "90d", label: "90d", long: "90 days" },
];

/** Change versus the previous period of the same length. "Up" is neither good nor bad by itself. */
function Delta({ now, before, rangeLabel }: { now: number; before: number; rangeLabel: string }) {
  if (before === 0) return now === 0 ? null : <span className="text-[0.75rem] text-fg-3">new</span>;
  const change = (now - before) / before;
  const Icon = change >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="num inline-flex items-center gap-0.5 rounded-full bg-subtle px-1.5 py-px text-[0.75rem] font-medium text-fg-2" title={`Previous ${rangeLabel}: ${num(before)}`}>
      <Icon aria-hidden className="size-3" strokeWidth={2.25} />{change >= 0 ? "+" : ""}{(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%
      <span className="sr-only"> versus the previous {rangeLabel}</span>
    </span>
  );
}

function Kpi({ label, value, sub, tone, delta }: { label: string; value: string; sub?: string | undefined; tone?: "danger" | "warn" | undefined; delta?: React.ReactNode }) {
  return (
    <div className="px-5 py-4">
      <dt className="flex items-center gap-2 text-[0.8125rem] text-fg-2">
        {tone && <span aria-hidden className={`size-1.5 rounded-full ${tone === "danger" ? "bg-danger" : "bg-warn"}`} />}{label}
      </dt>
      <dd className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="num text-[1.75rem] font-semibold leading-none tracking-[-0.03em]">{value}</span>{delta}
      </dd>
      <dd className="mt-2 min-h-[1.125rem] text-[0.75rem] text-fg-3">{sub}</dd>
    </div>
  );
}

function ProviderLine({ p }: { p: ProviderRow }) {
  const ratio = p.daily_budget ? Math.min(1, (p.daily_used ?? 0) / p.daily_budget) : null;
  const health = p.attempts > 0 ? p.successes / p.attempts : null;
  const problem = providerProblem(p);
  const bad = problem !== null;
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="flex min-w-0 items-center gap-2.5">
          <StatusDot tone={bad ? "danger" : health === null ? "idle" : "ok"} />
          <span className="truncate font-medium">{sourceLabel(p.id)}</span>
          <span className="text-[0.75rem] text-fg-3">{p.scope === "GEO" ? "Country" : "VPN"}</span>
        </span>
        <span className={`num text-[0.8125rem] ${bad ? "font-medium text-danger-text" : "text-fg-2"}`}>
          {problem ?? (health === null ? "No lookups yet" : `${pct(health, 0)} answered`)}
        </span>
      </div>
      {ratio !== null && (
        <div className="mt-2 pl-[1.125rem]">
          <div className="h-1 w-full overflow-hidden rounded-full bg-subtle" role="meter" aria-valuemin={0} aria-valuemax={p.daily_budget!} aria-valuenow={Math.min(p.daily_budget!, p.daily_used ?? 0)} aria-label={`${sourceLabel(p.id)} local daily budget`}>
            <div className={`h-full rounded-full ${ratio >= 0.8 ? "bg-danger" : "bg-fg"}`} style={{ width: `${Math.max(2, ratio * 100)}%` }} />
          </div>
          <p className="num mt-1 flex justify-between text-[0.75rem] text-fg-3"><span>Used today</span><span>{num(p.daily_used ?? 0)} / {num(p.daily_budget!)}</span></p>
        </div>
      )}
    </li>
  );
}

function ModeBadge({ mode }: { mode: string | undefined }) {
  if (mode === "ENFORCE") return <span className="badge badge-neutral"><ShieldCheck aria-hidden className="size-3" strokeWidth={2.5} />Enforce</span>;
  if (mode === "OBSERVE") return <span className="badge badge-would"><Eye aria-hidden className="size-3" strokeWidth={2.5} />Observe</span>;
  return null;
}

function ServerLine({ i, release, networkId }: { i: Install; release: PluginRelease | null; networkId: string }) {
  const update = updateState(i, release);
  return (
    <li>
      <Link to="/n/$networkId/settings" params={{ networkId }} search={{ server: i.id }}
        className="group flex items-center gap-3 px-5 py-3 text-fg no-underline transition-colors hover:bg-subtle/70">
        <StatusDot tone={i.online ? "ok" : "danger"} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{serverName(i)}</p>
          <p className="truncate text-[0.75rem] text-fg-3">
            {platformName[i.platform]} · <span className="mono">v{i.plugin_version}</span>
            {update && (
              <span className={update.withdrawn || urgent(update) ? "font-medium text-danger-text" : ""}
                title={update.withdrawn ? `Withdrawn: ${update.withdrawn}` : `${update.version} is out${update.severity === "normal" ? "" : ` (${update.severity})`}`}>
                {update.withdrawn ? " · withdrawn" : ` → ${update.version}`}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <ModeBadge mode={i.status?.mode} />
          <span className="num hidden w-16 text-right text-[0.75rem] sm:inline">
            {i.online ? <span className="text-fg-3">{ago(i.last_seen_at)}</span> : <span className="font-medium text-danger-text">Offline</span>}
          </span>
          <ChevronRight aria-hidden className="size-4 text-fg-3 transition-colors group-hover:text-fg" />
        </div>
      </Link>
    </li>
  );
}

const flagReason: Record<RegisterEvent["flags"][number], string> = { VPN: "VPN or proxy", GEO: "Country not allowed", ACCESS_POLICY: "Access rule", EXTERNAL_POLICY: "Refused by another plugin" };

/** Who was kept out (or would have been) most recently, each line a way into the decision log. */
function Refusals({ events, installs, players, networkId }: { events: RegisterEvent[]; installs: Install[]; players: Map<string, string | null>; networkId: string }) {
  const names = new Map(installs.map((i) => [i.id, serverName(i)]));
  return (
    <ul className="ph-no-capture divide-y divide-line">
      {events.map((e) => {
        const v = verdict(e);
        const who = displayName(e, players);
        return (
          <li key={e.id}>
            <Link to="/n/$networkId/register" params={{ networkId }} search={{ q: e.ip }}
              className="flex items-center gap-3 px-5 py-2.5 text-fg no-underline transition-colors hover:bg-subtle/70">
              <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full ${v === "refused" ? "bg-danger-soft text-danger-text" : "bg-warn-soft text-warn-text"}`}>
                {v === "refused" ? <Ban className="size-3.5" strokeWidth={2.25} /> : <Eye className="size-3.5" strokeWidth={2.25} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-baseline gap-2">
                  {who ? <><bdi className="truncate font-medium">{who}</bdi><span className="mono hidden text-[0.75rem] text-fg-3 sm:inline">{e.ip}</span></>
                    : <span className="mono truncate font-medium">{e.ip}</span>}
                </p>
                <p className="truncate text-[0.75rem] text-fg-3">
                  <span className={v === "refused" ? "text-danger-text" : "text-warn-text"}>{v === "refused" ? "Refused" : "Would refuse"}</span>
                  {" · "}{v === "would-refuse" ? e.flags.map((f) => flagReason[f]).join(", ") : reasonLabel(e)}{installs.length > 1 ? ` · ${names.get(e.install_id) ?? "Server"}` : ""}
                </p>
              </div>
              <span className="num shrink-0 text-[0.75rem] text-fg-3">{ago(e.at)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Bars({ rows, total, label }: { rows: { key: string; name: string; value: number; tone?: string | undefined }[]; total: number; label: string }) {
  return (
    <ul aria-label={label} className="space-y-3 px-5 py-4">
      {rows.map((r) => (
        <li key={r.key} className="text-[0.8125rem]">
          <div className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">{r.tone && <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${r.tone}`} />}<span className="truncate">{r.name}</span></span>
            <span className="num text-fg-2">{num(r.value)}</span>
          </div>
          <div aria-hidden className="mt-1.5 h-1 overflow-hidden rounded-full bg-subtle">
            <div className="h-full rounded-full bg-fg-3/60" style={{ width: `${Math.max(1.5, (r.value / Math.max(1, total)) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const ViewAll = ({ to, networkId, search, children }: { to: string; networkId: string; search?: Record<string, unknown>; children: React.ReactNode }) => (
  <Link to={to as never} params={{ networkId } as never} search={(search ?? {}) as never} className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-fg-2 no-underline transition-colors hover:text-fg">
    {children} <ArrowRight aria-hidden className="size-3.5" />
  </Link>
);

export function Overview() {
  const { networkId } = useParams({ from: "/n/$networkId" });
  const { server, range = "24h" } = useSearch({ from: "/n/$networkId" });
  const navigate = useNavigate();
  const setRange = (r: Range) => navigate({ to: "/n/$networkId", params: { networkId }, replace: true, resetScroll: false,
    search: { ...(server ? { server } : {}), ...(r === "24h" ? {} : { range: r }) } });
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  const stats = useQuery({ queryKey: ["stats", networkId, range, server], queryFn: () => api.stats(networkId, range, server), placeholderData: (prev) => prev });
  const refused = useQuery({ queryKey: ["events", networkId, "refused", server], queryFn: () => api.events(networkId, { outcome: "DENY", limit: 6, install: server }) });
  const would = useQuery({ queryKey: ["events", networkId, "would", server], queryFn: () => api.events(networkId, { outcome: "WOULD_REFUSE", limit: 6, install: server }) });
  // The whole network's last week, for the review request (independent of the chosen range and server).
  const week = useQuery({ queryKey: ["stats", networkId, "7d", undefined], queryFn: () => api.stats(networkId, "7d"), staleTime: 15 * 60_000 });
  const [reviewState] = useState(readReviewState);
  const release = useQuery({ queryKey: ["plugin-release"], queryFn: api.pluginRelease, staleTime: 60 * 60_000 });
  const recent = [...(refused.data?.events ?? []), ...(would.data?.events ?? [])].sort((a, b) => b.at - a.at).slice(0, 6);
  const players = usePlayerNames(recent.filter((e) => !e.name).map((e) => e.uuid));
  // On phones the overview leads with what needs a decision; charts and breakdowns open on request.
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setDesktop(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const [statsOpen, setStatsOpen] = useState(false);
  const showStats = desktop || statsOpen;
  const { isDismissed, dismiss, restoreAll } = useDismissed(networkId);
  const qc = useQueryClient();

  if (net.error) {
    return <Shell networkId={networkId}><PageHeader title="Overview" /><p role="alert" className="text-danger-text">{net.error instanceof ApiError && net.error.status === 404 ? "This network does not exist or you are not a member." : "The overview could not be loaded. It retries every minute."}</p></Shell>;
  }
  const allInstalls = net.data?.installs ?? [];
  const installs = server ? allInstalls.filter((i) => i.id === server) : allInstalls;
  const t = stats.data?.totals;
  const anyObserving = installs.some((i) => i.status?.mode === "OBSERVE");
  const observing = installs.length > 0 && installs.every((i) => i.status?.mode === "OBSERVE");
  const allNotes = notes(installs, Date.now(), release.data?.release ?? null);
  const attention = allNotes.filter((n) => !isDismissed(n));
  const dismissedCount = allNotes.length - attention.length;
  const dismissTracked: typeof dismiss = (n) => { track("issue_dismissed", { kind: n.id.split(":")[0], tone: n.tone }); dismiss(n); };
  const canManage = net.data?.role !== "viewer";
  const removeServer = canManage ? async (installId: string) => { await api.unlink(installId); await qc.invalidateQueries(); } : undefined;
  const settingsLink = (label: string) => (
    <Link to="/n/$networkId/settings" params={{ networkId }} search={server ? { server } : {}} className="inline-flex items-center gap-1 text-[0.8125rem] font-medium no-underline hover:underline">
      {label} <ArrowRight aria-hidden className="size-3.5" />
    </Link>
  );
  const fixLink = canManage ? (fix: NonNullable<Note["fix"]>) => (
    <Link to={(fix.page === "setup" ? "/n/$networkId/setup" : "/n/$networkId/settings") as never} params={{ networkId } as never}
      search={(fix.installId ? { server: fix.installId } : {}) as never} hash={fix.hash}
      className="btn btn-secondary h-7 px-2.5 text-[0.8125rem] no-underline">{fix.label}</Link>
  ) : undefined;
  const actions = attention.filter((n) => n.tone === "action").length;
  const tips = attention.length - actions;
  const lastSeen = installs.reduce((m, i) => Math.max(m, i.last_seen_at), 0);
  const online = installs.filter((i) => i.online).length;
  const enforcing = installs.filter((i) => i.status?.mode === "ENFORCE").length;
  const rangeLong = RANGES.find((r) => r.id === range)!.long;

  // The answer to "is everything working?", right under the title.
  const statusLine = !net.data ? <span className="skeleton inline-block h-4 w-72 align-middle" /> : installs.length === 0
    ? "No servers yet. Start a server with Connection Guard 0.5 or newer and open the link it prints."
    : (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-2 font-medium text-fg">
          <StatusDot tone={online < installs.length || actions > 0 ? "danger" : "ok"} />
          {online < installs.length ? `${installs.length - online} of ${installs.length} ${installs.length === 1 ? "server" : "servers"} offline`
            : actions > 0 ? "Needs attention"
            : "All systems normal"}
        </span>
        <span aria-hidden className="hidden text-line-strong sm:inline">·</span>
        <span>{online} of {installs.length} reporting{installs.length > 1 ? `, ${enforcing} enforcing` : ""}<span aria-hidden className="px-2 text-line-strong">·</span>last report {ago(lastSeen)}</span>
      </span>
    );

  const countryTotal = stats.data?.countries.reduce((n, c) => n + c.value, 0) ?? 0;
  const reasonRows = (stats.data?.reasons ?? []).flatMap((r) => r.key !== "FLAG_ALLOWED" ? [{ key: r.key, name: reasonText[r.key as keyof typeof reasonText] ?? r.key, value: r.value,
      tone: r.key === "VPN_FLAG" || r.key === "GEO_FLAG" ? "bg-danger" : undefined }] : [
    ...(t && t.would_refuse > 0 ? [{ key: "WOULD", name: "Would refuse in ENFORCE", value: t.would_refuse, tone: "bg-warn" }] : []),
    ...(t && t.flagged_let_in > 0 ? [{ key: "FLAG_ALLOWED", name: "Flagged, let in by settings", value: t.flagged_let_in }] : []),
  ]).sort((a, b) => b.value - a.value);
  const providerRows = providers(installs);

  return (
    <Shell networkId={networkId}>
      <PageHeader title="Overview" description={statusLine} actions={<>
        <ScopeSelect installs={allInstalls} />
        <div role="group" aria-label="Period" className="segmented">
          {RANGES.map((r) => <button key={r.id} type="button" aria-pressed={range === r.id} aria-label={r.long} onClick={() => { void setRange(r.id); track("range_changed", { range: r.id }); }}>{r.label}</button>)}
        </div>
      </>} />

      <div className="space-y-4">
        {attention.length > 0 && (
          <Panel id="attention" title={<>
            {actions > 0 ? <CircleAlert aria-hidden className="size-4 text-danger" /> : <Info aria-hidden className="size-4 text-warn" />}
            {actions > 0 ? `${actions} ${actions === 1 ? "thing needs" : "things need"} you` : `${tips} ${tips === 1 ? "tip" : "tips"} for your setup`}
            {actions > 0 && tips > 0 && <span className="font-normal text-fg-3">and {tips} {tips === 1 ? "tip" : "tips"}</span>}
          </>} actions={<>
            {anyObserving && <span className="badge badge-would hidden sm:inline-flex"><Eye aria-hidden className="size-3" strokeWidth={2.5} />{observing ? "Observe mode" : "Some servers observe"}</span>}
            {dismissedCount > 0 && <button type="button" className="hidden underline decoration-line-strong underline-offset-4 hover:text-fg sm:inline" onClick={restoreAll}>{dismissedCount} dismissed</button>}
          </>}>
            <Attention notes={attention} limit={3} onDismiss={dismissTracked} onRemoveServer={removeServer} settingsLink={settingsLink} fixLink={fixLink} />
          </Panel>
        )}

        {net.data && week.data && shouldAskForReview({ role: net.data.role, installs: allInstalls, issues: notes(allInstalls, Date.now(), release.data?.release ?? null).filter((n) => n.tone === "action").length,
          week: week.data.totals, state: reviewState, now: Date.now() }) && (
          <ReviewPrompt checks={week.data.totals.checks} found={week.data.totals.vpn_positive} />
        )}

        <dl className="stat-grid grid-cols-2 lg:grid-cols-4">
          <Kpi label="Checked" value={t ? num(t.checks) : "–"} sub={t ? `${num(t.lookups)} provider lookups` : undefined}
            delta={t && stats.data && <Delta now={t.checks} before={stats.data.previous.checks} rangeLabel={rangeLong} />} />
          <Kpi label="Refused" value={t ? num(t.denied) : "–"} tone={t && t.denied > 0 ? "danger" : undefined} sub={t && t.checks ? `${pct(t.denied / t.checks)} of checks` : undefined}
            delta={t && stats.data && <Delta now={t.denied} before={stats.data.previous.denied} rangeLabel={rangeLong} />} />
          {anyObserving
            ? <Kpi label="Would refuse" value={t ? num(t.would_refuse) : "–"} tone="warn" sub={observing ? "If you switch to ENFORCE" : "On servers that only observe"} />
            : <Kpi label="Errors" value={t ? num(t.errors) : "–"} tone={t && t.errors > 0 ? "danger" : undefined} sub="Checks that failed" />}
          <Kpi label="VPN rate" value={t && t.checks ? pct(t.vpn_positive / t.checks) : "–"} sub={t ? `${num(t.vpn_positive)} VPN or proxy found` : undefined}
            delta={t && stats.data && <Delta now={t.vpn_positive} before={stats.data.previous.vpn_positive} rangeLabel={rangeLong} />} />
        </dl>

        {showStats && (
          <Panel id="chart" title={<>Connections <span className="font-normal text-fg-3">· last {rangeLong}</span></>}>
            <div className="px-5 pb-4 pt-4">{stats.data ? (
              <TallyChart stats={stats.data} keptSince={net.data ? Date.now() - net.data.network.retention_days * 86_400_000 : 0}
                onOpen={(from, to) => { track("chart_bar_opened", { range }); void navigate({ to: "/n/$networkId/register", params: { networkId }, search: { ...(server ? { server } : {}), from, to } }); }} />
            ) : <div className="skeleton h-56" />}</div>
          </Panel>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Panel id="refusals" title="Recent refusals" actions={<ViewAll to="/n/$networkId/register" networkId={networkId} search={server ? { server } : {}}>All decisions</ViewAll>}>
            {recent.length > 0 ? <Refusals events={recent} installs={installs} players={players} networkId={networkId} />
              : refused.isPending || would.isPending ? <div className="space-y-2 p-5">{[0, 1, 2].map((k) => <div key={k} className="skeleton h-8" />)}</div>
              : <p className="px-5 py-8 text-center text-fg-2">Nobody was refused in the last 30 days.{t && t.checks > 0 ? ` ${num(t.checks)} connections were checked in the last ${rangeLong}.` : ""}</p>}
          </Panel>
          <Panel id="servers" title="Servers" actions={<ViewAll to="/n/$networkId/settings" networkId={networkId}>Manage</ViewAll>}>
            <ul className="divide-y divide-line">{installs.map((i) => <ServerLine key={i.id} i={i} release={release.data?.release ?? null} networkId={networkId} />)}</ul>
          </Panel>
        </div>

        {!showStats && (
          <button type="button" className="btn btn-secondary w-full" onClick={() => { setStatsOpen(true); track("overview_stats_opened"); }}>
            Show chart, providers and countries
          </button>
        )}

        {showStats && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Panel id="providers" title="Providers" actions={t ? <span className="num" title="95th percentile of check time, and the share answered from the cache">{ms(t.latency_p95_max)} p95 · {pct(t.cache_hit_rate, 0)} cached</span> : undefined}>
              {providerRows.length > 0 ? <ul className="divide-y divide-line text-[0.875rem]">{providerRows.map((p) => <ProviderLine key={`${p.id}-${p.scope}`} p={p} />)}</ul>
                : <p className="px-5 py-6 text-fg-2">No detection service has reported yet.</p>}
            </Panel>
            <Panel id="reasons" title="Decisions by reason">
              {reasonRows.length > 0 ? <Bars label="Decisions by reason" total={reasonRows[0]!.value} rows={reasonRows.slice(0, 6)} />
                : <p className="px-5 py-6 text-fg-2">No decisions in the last {rangeLong}.</p>}
            </Panel>
            <Panel id="countries" title="Top countries" className="md:col-span-2 xl:col-span-1" footer={countryTotal > 0 ? `${num(countryTotal)} connections with a known country` : undefined}>
              {stats.data && stats.data.countries.length > 0
                ? <Bars label="Connections by country" total={stats.data.countries[0]!.value} rows={stats.data.countries.slice(0, 6).map((c) => ({ key: c.key, name: countryName(c.key), value: c.value }))} />
                : <p className="px-5 py-6 text-fg-2">No countries yet.</p>}
            </Panel>
          </div>
        )}
      </div>
    </Shell>
  );
}
