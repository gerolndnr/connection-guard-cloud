import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Copy, ExternalLink, LoaderCircle, RefreshCw, Search, Settings2 } from "lucide-react";
import type { PlayerFlag, SectionStatus, SourceRef } from "@cg/protocol/intel";
import { api, ApiError, type IntelSettings, type PlayerReport, type RegisterEvent } from "../api.ts";
import { Shell, useConfig } from "../components/Shell.tsx";
import { Narrow, PageHeader, Panel } from "../components/Page.tsx";
import { Section } from "../components/Form.tsx";
import { VerdictBadge } from "../components/Badge.tsx";
import { ago, num, serverName, verdict } from "../format.ts";
import { intelReady, parseUuid, useIntel, VERIFIED_IDENTITIES } from "../intel.ts";
import { usePlayerNames } from "../players.ts";
import { track } from "../analytics.ts";

const date = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
const span = (a: number, b: number) => (date(a) === date(b) ? date(a) : `${date(a)} – ${date(b)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
/** "a", "a and b", "a, b and c" */
const and = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

export function PlayersPage() {
  const { networkId } = useParams({ from: "/n/$networkId/players" });
  const { uuid } = useSearch({ from: "/n/$networkId/players" });
  const intel = useIntel(networkId);
  const s = intel.data;
  const ready = intelReady(s);
  return (
    <Shell networkId={networkId}>
      <Narrow className="space-y-6">
        <PageHeader title="Players"
          description={<span className="block max-w-[30rem]">What other networks and public sources know about an account. It helps staff decide whether to look closer; it never refuses anyone.</span>}
          actions={s?.available && s.offered ? (
            <Link to="/n/$networkId/players/settings" params={{ networkId }} className="btn btn-secondary no-underline">
              <Settings2 aria-hidden className="size-4" />Sharing and API keys
            </Link>
          ) : undefined} />
        {intel.isPending ? <div className="skeleton h-40" /> : !s ? (
          <p role="alert" className="text-danger-text">{intel.error instanceof ApiError && intel.error.status === 404 ? "This network does not exist or you are not a member." : "Could not load Player Intelligence. Try again."}</p>
        ) : (
          <>
            <Availability networkId={networkId} settings={s} />
            {ready && <Lookup networkId={networkId} />}
            {ready && (uuid ? <Report key={uuid} networkId={networkId} uuid={uuid} settings={s} /> : <Recent networkId={networkId} />)}
          </>
        )}
      </Narrow>
    </Shell>
  );
}

// ---- availability -------------------------------------------------------------------

function Availability({ networkId, settings: s }: { networkId: string; settings: IntelSettings }) {
  const config = useConfig();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (intelReady(s)) return null;

  let title: string;
  let body: ReactNode;
  // The current agreement covers Player Intelligence once its version is the one Intel Cloud asks for, or newer.
  const current = config.data?.dpa_version ?? null;
  const canAccept = s.can_manage && s.agreement_version !== null && current !== null && current >= s.agreement_version;
  if (!s.available) {
    title = "Not available right now";
    body = "Player Intelligence runs on Connection Guard's own cloud and did not answer. A self-hosted cloud endpoint does not have it.";
  } else if (!s.offered) {
    title = "Coming soon";
    body = "Player Intelligence starts with the next version of the data processing agreement. Owners and admins will be asked to accept it here; until then nothing about players is shared or looked up.";
  } else {
    title = "Accept the updated agreement";
    body = s.can_manage
      ? `Player Intelligence is covered by the data processing agreement from version ${s.agreement_version}. Accept it for this network to look up players and share with other networks.`
      : "An owner or admin of this network needs to accept the updated data processing agreement first.";
  }

  async function accept() {
    if (!current) return;
    setBusy(true); setError(null);
    try {
      await api.acceptDpa(networkId, current);
      track("intel_agreement_accepted");
      await Promise.all([qc.invalidateQueries({ queryKey: ["network", networkId] }), qc.invalidateQueries({ queryKey: ["intel", networkId] })]);
    } catch (err) {
      setError(err instanceof ApiError && err.code === "dpa_outdated" ? "The agreement changed while this page was open. Reload to read the current version." : "Could not save. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="card px-5 py-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 max-w-prose text-[0.8125rem] leading-relaxed text-fg-2">{body}</p>
      {s.available && s.offered && (
        <p className="mt-2 text-[0.8125rem] text-fg-2">
          <a href="https://connectionguard.net/avv" target="_blank" rel="noopener" className="underline underline-offset-4">Read the binding German agreement</a>
          {" · "}<a href="https://connectionguard.net/dpa" target="_blank" rel="noopener" className="underline underline-offset-4">English translation</a>
        </p>
      )}
      {canAccept && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={accept}>{busy ? "Saving…" : `Accept version ${current} for this network`}</button>
          <span className="text-[0.8125rem] text-fg-2">You confirm you can enter into it for the server operator.</span>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-[0.8125rem] text-danger-text">{error}</p>}
    </div>
  );
}

// ---- lookup and recent players ----------------------------------------------------------

function Lookup({ networkId }: { networkId: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (uuid: string) => navigate({ to: "/n/$networkId/players", params: { networkId }, search: { uuid } });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const input = q.trim();
    const uuid = parseUuid(input);
    if (uuid) { open(uuid); return; }
    if (!/^[A-Za-z0-9_]{1,16}$/.test(input)) { setError("Enter a Minecraft name or UUID."); return; }
    // Names are matched against the decision log: the dashboard cannot ask Mojang directly.
    setBusy(true);
    try {
      let hit: RegisterEvent | undefined;
      let before: number | undefined;
      do {
        const res = await api.events(networkId, { q: input, limit: 200, before });
        hit = res.events.find((ev) => ev.uuid && ev.name?.toLowerCase() === input.toLowerCase());
        before = res.next_before ?? undefined;
      } while (!hit && before !== undefined);
      if (hit?.uuid) open(hit.uuid);
      else setError(`Nobody called ${input} is in this network's decision log. Enter their UUID instead.`);
    } catch {
      setError("Could not search the decision log. Try again, or enter the UUID.");
    } finally { setBusy(false); }
  }

  return (
    <section aria-label="Look up a player">
      <form onSubmit={submit} className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Name or UUID</span>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
          <input className="ph-no-capture input h-10 pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or UUID" autoComplete="off" spellCheck={false} />
        </label>
        <button type="submit" className="btn btn-primary h-10 shrink-0 px-4" disabled={busy || !q.trim()}>{busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : "Look up"}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-[0.8125rem] text-danger-text">{error}</p>}
    </section>
  );
}

/** A UUID in full where there is room, shortened to its ends on phones (the middle rarely tells two apart). */
function Uuid({ value, className = "" }: { value: string; className?: string }) {
  return (
    <span className={`mono ${className}`}>
      <span className="hidden sm:inline">{value}</span>
      <span className="sm:hidden" title={value}>{value.slice(0, 8)}…{value.slice(-4)}</span>
    </span>
  );
}

/** Who joined lately with a verified account, from the decision log: one click instead of copying a UUID. */
function Recent({ networkId }: { networkId: string }) {
  const recent = useQuery({ queryKey: ["recent-players", networkId], queryFn: () => api.events(networkId, { limit: 100 }), staleTime: 60_000 });
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  const rows = new Map<string, RegisterEvent>();
  for (const e of recent.data?.events ?? []) if (e.uuid && VERIFIED_IDENTITIES.has(e.identity_trust) && !rows.has(e.uuid) && rows.size < 8) rows.set(e.uuid, e);
  const names = usePlayerNames([...rows.keys()]);
  return (
    <Panel title="Recent players" description="The last accounts your servers verified at login. Open one to see its report.">
      {recent.isPending ? (
        <div className="space-y-3 px-5 py-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-9" />)}</div>
      ) : recent.isError ? (
        <p role="alert" className="px-5 py-5 text-[0.875rem] text-danger-text">Could not load the decision log. Look up a player by name or UUID above.</p>
      ) : rows.size === 0 ? (
        <p className="px-5 py-5 text-[0.875rem] text-fg-2">No verified logins yet. Accounts appear here once a server has verified them at login.</p>
      ) : (
        <ul className="ph-no-capture divide-y divide-line">
          {[...rows.values()].map((e) => {
            const name = e.name ?? names.get(e.uuid!) ?? null;
            const install = net.data?.installs.find((i) => i.id === e.install_id);
            return (
              <li key={e.uuid}>
                <Link to="/n/$networkId/players" params={{ networkId }} search={{ uuid: e.uuid! }}
                  className="group flex items-center gap-3 px-5 py-3 text-fg no-underline transition-colors duration-150 hover:bg-subtle">
                  <span className="min-w-0 flex-1">
                    {name ? <span className="block truncate font-medium">{name}</span> : <Uuid value={e.uuid!} className="block text-[0.8125rem] font-medium" />}
                    <span className="block truncate text-[0.75rem] text-fg-3">
                      {name ? <Uuid value={e.uuid!} /> : <span className="hidden sm:inline">Name unknown</span>}
                      {/* Phones have no room for the server and time column: the time moves here. */}
                      <span className="sm:hidden">{name ? " · " : ""}{ago(e.at)}</span>
                    </span>
                  </span>
                  <span className="hidden shrink-0 text-right text-[0.8125rem] text-fg-3 sm:block">{install ? `${serverName(install)} · ` : ""}{ago(e.at)}</span>
                  <span className="w-24 shrink-0 text-right"><VerdictBadge verdict={verdict(e)} /></span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-3 transition-colors group-hover:text-fg" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// ---- report -------------------------------------------------------------------------

const errorText: Record<string, string> = {
  agreement_required: "An owner or admin needs to accept the updated data processing agreement first.",
  intel_unavailable: "Player Intelligence did not answer. Try again in a minute.",
  rate_limited: "Too many lookups at once. Try again in a minute.",
  bad_request: "That is not a valid Minecraft UUID.",
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" aria-label={copied ? "Copied" : label} title={label}
      className="btn btn-ghost size-7 shrink-0 p-0 text-fg-3 hover:text-fg"
      onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* no clipboard */ } }}>
      {copied ? <Check aria-hidden className="size-3.5 text-accent-text" /> : <Copy aria-hidden className="size-3.5" />}
    </button>
  );
}

function Report({ networkId, uuid, settings }: { networkId: string; uuid: string; settings: IntelSettings }) {
  const report = useQuery({
    queryKey: ["player-intel", networkId, uuid],
    queryFn: () => api.playerIntel(networkId, uuid),
    // Sources still being asked: come back when Intel Cloud says they are worth asking again.
    refetchInterval: (q) => { const r = q.state.data?.retry_in; return r ? Math.max(5, r) * 1000 : false; },
    staleTime: 60_000,
  });
  const names = usePlayerNames([uuid]);
  const r = report.data?.players[0];
  const sourceName = (id: string) => settings.sources.find((s) => s.id === id)?.name ?? (id === "crowd" ? "Linked networks" : id);

  if (report.isPending) return <div className="skeleton h-72" />;
  if (!r) {
    const code = report.error instanceof ApiError ? report.error.code : "";
    return (
      <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-[0.875rem] text-danger-text">{errorText[code] ?? "Could not load the report. Try again."}</p>
        {code !== "bad_request" && code !== "agreement_required" && (
          <button type="button" className="btn btn-secondary h-8" disabled={report.isFetching} onClick={() => report.refetch()}>Try again</button>
        )}
      </div>
    );
  }
  const name = r.sections.account?.names?.[0]?.name ?? names.get(uuid) ?? null;
  const pending = report.data?.retry_in != null;
  const p = r.sections.punishments, a = r.sections.alts, acc = r.sections.account, sv = r.sections.servers;

  return (
    <div className="space-y-6">
      <section aria-label="Summary" className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-4">
          <div className="ph-no-capture min-w-0">
            <h2 className={`text-xl font-semibold tracking-[-0.02em] ${name ? "" : "text-fg-2"}`}>{name ?? "Unknown name"}</h2>
            <p className="mt-0.5 flex items-center gap-1"><span className="mono min-w-0 break-all text-[0.8125rem] text-fg-2">{uuid}</span><CopyButton value={uuid} label="Copy UUID" /></p>
          </div>
          <div className="flex items-center gap-1 text-[0.8125rem] text-fg-3">
            {pending ? <span className="flex items-center gap-1.5"><LoaderCircle aria-hidden className="size-3.5 animate-spin" /> Still asking sources</span> : <span>Updated {ago(r.generated_at)}</span>}
            <button type="button" className="btn btn-ghost size-8 p-0" aria-label="Refresh" title="Refresh" disabled={report.isFetching} onClick={() => report.refetch()}>
              <RefreshCw aria-hidden className={`size-4 ${report.isFetching ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
        <div className="border-t border-line">
          {r.flags.length > 0 ? (
            <ul className="divide-y divide-line">{r.flags.map((f) => <FlagRow key={f.code} flag={f} />)}</ul>
          ) : (
            <p className="flex items-start gap-3 px-5 py-3.5 text-[0.875rem] text-fg-2">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-3" />
              Nothing stands out. No source knows anything about this account that staff should check.
            </p>
          )}
        </div>
        <dl className="ph-no-capture grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-4">
          {p && <KeyFact label="In force" value={inForce(p)} />}
          {p && <KeyFact label="Punished elsewhere" value={p.networks > 0 ? plural(p.networks, "network") : null} />}
          {a && <KeyFact label="Same home address" value={a.shared_address ? plural(a.shared_address.accounts, "account") : null} />}
          {acc && <KeyFact label="First seen" value={acc.first_seen ? date(acc.first_seen) : null} empty="Not yet" />}
        </dl>
        <p className="border-t border-line bg-page/50 px-5 py-3 text-[0.75rem] leading-relaxed text-fg-3">
          Reports inform staff and are not proof; accounts change hands and sources make mistakes. Do not punish anyone on a report alone.{" "}
          <Link to="/n/$networkId/register" params={{ networkId }} search={{ q: uuid }} className="underline underline-offset-4 hover:text-fg">This player's decisions</Link>
        </p>
      </section>
      {p && <Punishments s={p} sourceName={sourceName} />}
      {a && <Alts s={a} sourceName={sourceName} />}
      {acc && <Account s={acc} sourceName={sourceName} />}
      {sv && <Servers s={sv} />}
      {r.sections.gameplay && <Gameplay s={r.sections.gameplay} />}
    </div>
  );
}

function KeyFact({ label, value, empty = "None" }: { label: string; value: string | null; empty?: string }) {
  return (
    <div className="bg-surface px-5 py-3">
      <dt className="text-[0.75rem] text-fg-3">{label}</dt>
      <dd className={`num mt-0.5 font-semibold tracking-[-0.01em] ${value ? "text-fg" : "font-normal text-fg-3"}`}>{value ?? empty}</dd>
    </div>
  );
}

const severityStyle = { warning: "badge-would", notice: "badge-neutral", info: "badge-neutral" } as const;
const severityText = { warning: "Check", notice: "Notice", info: "Info" } as const;

function FlagRow({ flag }: { flag: PlayerFlag }) {
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <span className={`badge ${severityStyle[flag.severity]} mt-px h-5 w-16 shrink-0 justify-center text-[0.6875rem]`}>{severityText[flag.severity]}</span>
      <span className="text-[0.875rem]">{flag.text}</span>
    </li>
  );
}

const statusText: Record<SectionStatus, string | null> = { ok: null, partial: "Some sources did not answer", pending: "Still asking sources", unavailable: "No source could answer" };

type FactSpec = { label: string; help?: string; value: ReactNode };
type Maybe<T> = T | false | null | undefined | 0 | "";

/**
 * A report section: title, where it came from and how complete it is, then only the facts that say something.
 * What was checked and came back empty is one quiet line at the bottom instead of a row of zeros each.
 */
function Part({ title, status, sources, facts, nothing, empty }: {
  title: string; status: SectionStatus; sources: SourceRef[]; facts: Maybe<FactSpec>[]; nothing: string; empty: Maybe<string>[];
}) {
  const note = statusText[status];
  const shown = facts.filter(Boolean) as FactSpec[];
  const none = empty.filter(Boolean) as string[];
  return (
    <Section title={title} description={
      <>
        {sources.length > 0 ? <>From {sources.map((s, i) => (
          <span key={s.id}>{i > 0 && ", "}{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-4">{s.name}<ExternalLink aria-hidden className="size-3" /></a> : s.name}</span>
        ))}</> : "No source knows this account yet"}
        {note && <span className={status === "pending" ? "text-fg-3" : "text-warn-text"}> · {note}</span>}
      </>
    }>
      {shown.length > 0 ? (
        <dl className="ph-no-capture divide-y divide-line">{shown.map((f) => <Fact key={f.label} label={f.label} help={f.help}>{f.value}</Fact>)}</dl>
      ) : status === "pending" ? (
        <p className="flex items-center gap-2 px-5 py-4 text-[0.875rem] text-fg-2"><LoaderCircle aria-hidden className="size-4 animate-spin text-fg-3" />Still asking sources…</p>
      ) : (
        <p className="px-5 py-4 text-[0.875rem] text-fg-2">{status === "unavailable" ? "No source could answer right now." : nothing}</p>
      )}
      {none.length > 0 && status !== "pending" && status !== "unavailable" && (
        <p className="bg-page/50 px-5 py-2.5 text-[0.75rem] leading-relaxed text-fg-3">Checked, nothing found: {and(none)}.</p>
      )}
    </Section>
  );
}

function Fact({ label, children, help }: { label: string; children: ReactNode; help?: string | undefined }) {
  return (
    <div className="grid gap-1 px-5 py-3 text-[0.875rem] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-6">
      <dt className="text-fg-2">{label}{help && <span className="mt-0.5 block text-[0.75rem] leading-relaxed text-fg-3">{help}</span>}</dt>
      <dd className="num min-w-0">{children}</dd>
    </div>
  );
}

function List({ items }: { items: ReactNode[] }) {
  return <ul className="space-y-1">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>;
}

type S<K extends keyof PlayerReport["sections"]> = NonNullable<PlayerReport["sections"][K]>;
const severityLevel = { none: "None", low: "Low", medium: "Medium", high: "High" } as const;
const typeText = { ban: "Ban", mute: "Mute", warn: "Warning", kick: "Kick" } as const;

const inForce = (s: S<"punishments">) => [s.in_force.bans && plural(s.in_force.bans, "ban"), s.in_force.mutes && plural(s.in_force.mutes, "mute")].filter(Boolean).join(", ") || null;

function Punishments({ s, sourceName }: { s: S<"punishments">; sourceName: (id: string) => string }) {
  const t = s.totals;
  const total = t.bans + t.mutes + t.warns + t.kicks;
  const kinds = ([[t.bans, "ban"], [t.mutes, "mute"], [t.warns, "warning"], [t.kicks, "kick"]] as const).filter(([n]) => n > 0).map(([n, w]) => plural(n, w));
  const { anticheat_networks: ac, chat_networks: chat } = s.detections;
  return (
    <Part title="Punishments" status={s.status} sources={s.sources} nothing="No punishments known."
      facts={[
        inForce(s) && { label: "In force", value: inForce(s) },
        s.severity !== "none" && { label: "Severity", help: "From type, length, category and how many networks.", value: severityLevel[s.severity] },
        total > 0 && { label: "All time", value: kinds.join(" · ") },
        total > 0 && { label: "Last 30 days · 365 days", value: `${num(s.last_30d)} · ${num(s.last_365d)}` },
        s.revoked_early > 0 && { label: "Lifted early", help: "Sources do not say why; not necessarily an appeal.", value: num(s.revoked_early) },
        s.networks > 0 && { label: "Other networks", help: "Linked networks that punished this player, never yours. Their names are never shown.", value: num(s.networks) },
        s.categories.length > 0 && { label: "Reasons", value: s.categories.map((c) => `${c.category} ${num(c.count)}`).join(" · ") },
        (ac > 0 || chat > 0) && { label: "Confirmed, last 90 days", help: "By other networks' anti-cheat and chat moderation.",
          value: [ac > 0 && `anti-cheat on ${plural(ac, "network")}`, chat > 0 && `chat moderation on ${plural(chat, "network")}`].filter(Boolean).join(" · ") },
        s.entries && s.entries.length > 0 && { label: "Entries", value: (
          <List items={s.entries.map((e) => (
            <>
              <span className="font-medium">{typeText[e.type]}</span> for {e.category} · {e.origin === "crowd" ? "a linked network" : e.list_name ?? sourceName(e.source)} · {date(e.issued_at)}
              <span className="text-fg-2"> · {e.revoked_at ? `lifted ${date(e.revoked_at)}` : e.active ? (e.expires_at ? `until ${date(e.expires_at)}` : "permanent") : `ended ${date(e.expires_at)}`}</span>
            </>
          ))} />
        ) },
      ]}
      empty={[
        total > 0 && s.revoked_early === 0 && "punishments lifted early",
        ac === 0 && "anti-cheat confirmations",
        chat === 0 && "chat moderation confirmations",
      ]} />
  );
}

const listCategory = { alt: "alt", bot: "bot", pool: "account pool", evasion: "ban evasion" } as const;

function Alts({ s, sourceName }: { s: S<"alts">; sourceName: (id: string) => string }) {
  return (
    <Part title="Alt accounts" status={s.status} sources={s.sources} nothing="No signs of alt accounts."
      facts={[
        s.listed.length > 0 && { label: "On public lists", value: <List items={s.listed.map((l) => `${sourceName(l.list)} (${listCategory[l.category]})`)} /> },
        s.evasion_networks > 0 && { label: "Ban evasion confirmed", help: "By other networks.", value: plural(s.evasion_networks, "network") },
        s.bot_networks > 0 && { label: "Bot confirmed", help: "By other networks' anti-bot plugins.", value: plural(s.bot_networks, "network") },
        s.pool_suspected && { label: "Account pool suspected", help: "Many networks, name changes, a long break and punishments together.", value: "Yes" },
        s.shared_address && { label: "Same home address", help: "Other accounts seen from it in 30 days. Counts only: which accounts is never shown. VPN, mobile and shared addresses never count.",
          value: plural(s.shared_address.accounts, "other account") },
      ]}
      empty={[
        s.listed.length === 0 && "public alt lists",
        s.evasion_networks === 0 && "confirmed ban evasion",
        s.bot_networks === 0 && "confirmed bots",
        !s.pool_suspected && "signs of an account pool",
        !s.shared_address && "other accounts from the same home address",
      ]} />
  );
}

function Account({ s, sourceName }: { s: S<"account">; sourceName: (id: string) => string }) {
  return (
    <Part title="Account history" status={s.status} sources={s.sources} nothing="No source has seen this account yet."
      facts={[
        s.first_seen && { label: "First seen", value: date(s.first_seen) },
        s.estimated_age.at_least_since && { label: "Exists since at least", help: "A lower bound: the earliest date any source saw it.", value: (
          <>{date(s.estimated_age.at_least_since)}{s.estimated_age.evidence.length > 0 && <span className="text-fg-2"> ({s.estimated_age.evidence.map((e) => sourceName(e.source)).join(", ")})</span>}</>
        ) },
        s.name_changes !== null && s.name_changes > 0 && { label: "Name changes", value: num(s.name_changes) },
        s.reactivated && { label: "Back after a break", value: `${date(s.reactivated.at)}, after ${plural(s.reactivated.gap_days, "day")} unseen` },
        s.names && s.names.length > 0 && { label: s.names.length === 1 ? "Name" : "Names", value: <List items={s.names.map((n) => <><span className="font-medium">{n.name}</span> <span className="text-fg-2">{span(n.first_seen, n.last_seen)}</span></>)} /> },
        s.skins && s.skins.length > 0 && { label: "Skins", value: (
          <List items={s.skins.map((k) => (
            <><a href={`https://textures.minecraft.net/texture/${k.hash}`} target="_blank" rel="noopener noreferrer" className="mono underline underline-offset-4">{k.hash.slice(0, 12)}…</a> <span className="text-fg-2">{span(k.first_seen, k.last_seen)}</span></>
          ))} />
        ) },
        s.capes && s.capes.length > 0 && { label: "Capes", value: <List items={s.capes.map((k) => <>{k.name ?? <span className="mono">{k.hash.slice(0, 12)}…</span>} <span className="text-fg-2">{span(k.first_seen, k.last_seen)}</span></>)} /> },
      ]}
      empty={[
        s.first_seen !== null && s.name_changes === 0 && "name changes",
        s.first_seen !== null && !s.reactivated && "a return after a long break",
      ]} />
  );
}

function Servers({ s }: { s: S<"servers"> }) {
  return (
    <Part title="Where it plays" status={s.status} sources={s.sources} nothing="Not seen on a linked network or a public server yet."
      facts={[
        s.first_observed && { label: "First observed", value: date(s.first_observed) },
        s.known_days > 0 && { label: "Days seen", value: `${num(s.known_days)} in all · ${num(s.active_days_30d)} in 30 days · ${num(s.active_days_365d)} in 365 days` },
        s.networks > 0 && { label: "Linked networks", help: "Including yours. Counts only.", value: num(s.networks) },
        s.public_servers > 0 && { label: "Public servers", help: "Servers whose public player list showed this account.", value: num(s.public_servers) },
        s.public_samples && s.public_samples.length > 0 && { label: "Seen on", value: <List items={s.public_samples.map((p) => <><span className="mono">{p.server}</span> <span className="text-fg-2">{span(p.first_seen, p.last_seen)}</span></>)} /> },
      ]}
      empty={[s.known_days > 0 && s.public_servers === 0 && "public server player lists"]} />
  );
}

const ratio = (n: number | null) => (n === null ? "–" : n.toFixed(2));
const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${num(Math.round(minutes / 60))} h`);

function Gameplay({ s }: { s: S<"gameplay"> }) {
  const h = s.hypixel;
  const w = s.wynncraft;
  const answered = (id: string) => s.sources.some((src) => src.id === id);
  return (
    <Part title="Gameplay" status={s.status} sources={s.sources} nothing="No gameplay data."
      facts={[
        h && { label: "Hypixel", value: (
          <List items={[
            <>First login {date(h.first_login)} · level {h.level === null ? "–" : h.level.toFixed(1)}{h.achievement_points !== null && ` · ${num(h.achievement_points)} achievement points`}</>,
            ...(h.bedwars ? [<>BedWars: {plural(h.bedwars.games, "game")} · FKDR {ratio(h.bedwars.fkdr)} · WLR {ratio(h.bedwars.wlr)}</>] : []),
            ...(h.skywars ? [<>SkyWars: {plural(h.skywars.games, "game")} · KDR {ratio(h.skywars.kdr)} · WLR {ratio(h.skywars.wlr)}</>] : []),
          ]} />
        ) },
        w && { label: "Wynncraft", value: <>First join {date(w.first_join)}{w.playtime_hours !== null && ` · ${num(Math.round(w.playtime_hours))} h played`}{w.total_level !== null && ` · total level ${num(w.total_level)}`}</> },
        s.crowd_playtime_30d !== null && { label: "On linked networks, 30 days", help: "Playtime from Plan Player Analytics.", value: hours(s.crowd_playtime_30d) },
        s.anomalies.length > 0 && { label: "Unusual", value: <List items={s.anomalies.map((a) => a.text)} /> },
      ]}
      // Only sources that answered can have found nothing; one without a key or still asked is not "checked".
      empty={[!h && answered("hypixel") && "Hypixel", !w && answered("wynncraft") && "Wynncraft", s.crowd_playtime_30d === null && "playtime on linked networks"]} />
  );
}
