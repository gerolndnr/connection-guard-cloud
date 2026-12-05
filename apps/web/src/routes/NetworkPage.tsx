import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, LoaderCircle, Trash2 } from "lucide-react";
import { api, ApiError, type AccessRuleView, type AlertKind, type NetworkView, type Role, type RuleEffect, type RuleScope } from "../api.ts";
import { Shell, useMe } from "../components/Shell.tsx";
import { Row, Switch } from "../components/Form.tsx";
import { Narrow, PageHeader, Panel } from "../components/Page.tsx";
import { ago, describeTarget, num, serverName, until } from "../format.ts";
import { RuleBuilder, type Prefill } from "../components/RuleBuilder.tsx";
import { usePlayerNames } from "../players.ts";
import { track } from "../analytics.ts";

const effectText: Record<RuleEffect, string> = { ALLOW: "Let in", DENY: "Refuse", EXEMPT: "Skip checks" };
const scopeText: Record<RuleScope, string> = { ALL: "all checks", VPN: "VPN checks", GEO: "country checks" };
const stateText = { pending: "waiting for the server", delivered: "sent", applied: "in place", failed: "failed" } as const;

/** The frame of the network's pages: loads the network, then hands its view and the caller's role to the page. */
function NetworkFrame({ networkId, title, description, children }: {
  networkId: string; title: string; description: ReactNode;
  children: (view: NetworkView, role: Role) => ReactNode;
}) {
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  return (
    <Shell networkId={networkId}>
      <Narrow>
        <PageHeader title={title} description={description} />
        {net.isPending ? <div className="skeleton h-64" />
          : !net.data ? <p role="alert" className="text-danger-text">This network does not exist or you are not a member.</p>
          : <div className="space-y-6">{children(net.data, net.data.role)}</div>}
      </Narrow>
    </Shell>
  );
}

export function RulesPage() {
  const { networkId } = useParams({ from: "/n/$networkId/rules" });
  const search = useSearch({ from: "/n/$networkId/rules" });
  return (
    <NetworkFrame networkId={networkId} title="Access rules"
      description="Let in or refuse a player, an address, a provider, a country or a whole connection type such as Tor, on every server of this network, permanently or for a while.">
      {(view, role) => <Rules networkId={networkId} view={view} manage={role !== "viewer"} prefill={search.rule ? { target: search.rule, effect: search.effect } : undefined} />}
    </NetworkFrame>
  );
}

export function TeamPage() {
  const { networkId } = useParams({ from: "/n/$networkId/team" });
  return (
    <NetworkFrame networkId={networkId} title="Team" description="Give moderators their own access with their Discord account. Admins can change settings and rules; viewers can only look.">
      {(_view, role) => <Team networkId={networkId} role={role} />}
    </NetworkFrame>
  );
}

export function AlertsPage() {
  const { networkId } = useParams({ from: "/n/$networkId/alerts" });
  return (
    <NetworkFrame networkId={networkId} title="Alerts" description="Get a message in your Discord when something needs you, so you don't have to check the dashboard.">
      {(_view, role) => role === "viewer" ? <p className="text-fg-2">Owners and admins set up alerts.</p> : <Alerts networkId={networkId} />}
    </NetworkFrame>
  );
}

export function ActivityPage() {
  const { networkId } = useParams({ from: "/n/$networkId/activity" });
  return (
    <NetworkFrame networkId={networkId} title="Activity" description="Who changed what, newest first. Kept as long as the network exists.">
      {(_view, role) => role === "viewer" ? <p className="text-fg-2">Owners and admins can see the activity.</p> : <Activity networkId={networkId} />}
    </NetworkFrame>
  );
}

export function DataPage() {
  const { networkId } = useParams({ from: "/n/$networkId/data" });
  return (
    <NetworkFrame networkId={networkId} title="Data" description="Take everything with you, or delete the network.">
      {(view, role) => <DataSection networkId={networkId} view={view} role={role} />}
    </NetworkFrame>
  );
}

// ---- access rules -----------------------------------------------------------------

function Rules({ networkId, view, manage, prefill }: { networkId: string; view: NetworkView; manage: boolean; prefill?: Prefill | undefined }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["rules", networkId], queryFn: () => api.rules(networkId), refetchInterval: (q) => (q.state.data?.rules.some((r) => r.servers.some((s) => s.state !== "applied" && s.state !== "failed")) ? 5000 : 60_000) });
  const names = usePlayerNames(rules.data?.rules.map((r) => r.target) ?? []);
  const serverNames = new Map(view.installs.map((i) => [i.id, serverName(i)]));
  // Opened from an insight with a suggested rule: bring the builder into view once the page has rendered.
  useEffect(() => { if (prefill?.target) document.getElementById("add-rule")?.scrollIntoView({ block: "start" }); }, [prefill?.target]);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const remove = async (r: AccessRuleView) => {
    setRemoving(r.id); setRemoveError(null);
    try { await api.removeRule(networkId, r.id); }
    // Already gone (a second click, or someone else removed it): the refreshed list shows that.
    catch (err) { if (!(err instanceof ApiError && err.status === 404)) setRemoveError("The rule could not be removed. Try again."); }
    finally { setRemoving(null); }
    await qc.invalidateQueries({ queryKey: ["rules", networkId] });
  };

  return (
    <>
    <Panel id="rules" title="Rules" actions={rules.data && rules.data.rules.length > 0 ? <span className="num">{rules.data.rules.length}</span> : undefined}
      footer="Rules for a player or an address come first, then rules for networks, providers, countries and connection types. Within each, Refuse beats Let in. Refusals from these rules don't run punishment commands or webhooks.">
      {rules.data && rules.data.rules.length > 0 ? (
        <ul className="ph-no-capture divide-y divide-line">
          {rules.data.rules.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0">
                <p className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate font-medium">{describeTarget(r.target, names).text}</span>
                  <span className="shrink-0 text-[0.75rem] text-fg-3">{describeTarget(r.target, names).kind}</span>
                </p>
                <p className="text-[0.8125rem] text-fg-2">
                  <span className={r.effect === "DENY" ? "text-danger-text" : "text-accent-text"}>{effectText[r.effect]}</span> · {scopeText[r.scope]}
                  {r.expires_at ? <span className="text-warn-text"> · ends {until(r.expires_at)}</span> : " · permanent"}
                  {r.note ? ` · ${r.note}` : ""}
                </p>
                <p className="mt-0.5 text-[0.75rem] text-fg-3">
                  {r.servers.length === 0 ? "No servers yet" : r.servers.map((s) => `${serverNames.get(s.install_id) ?? "Server"}: ${stateText[s.state]}${s.message ? ` (${s.message})` : ""}`).join(" · ")}
                  {" · "}added {ago(r.created_at)}{r.created_by_name ? ` by ${r.created_by_name}` : ""}
                </p>
              </div>
              {manage && <button type="button" className="btn btn-ghost size-8 shrink-0 p-0" aria-label="Remove rule" title="Remove rule" disabled={removing === r.id} onClick={() => remove(r)}>{removing === r.id ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <Trash2 className="size-4" />}</button>}
            </li>
          ))}
        </ul>
      ) : <p className="px-5 py-5 text-fg-2">{rules.isPending ? "Loading…" : "No rules yet. Add one below, or open a decision and choose “Was this wrong?”."}</p>}
      {removeError && <p role="alert" className="border-t border-line px-5 py-3 text-[0.8125rem] text-danger-text">{removeError}</p>}
    </Panel>
    {manage && <Panel id="add-rule" title="Add a rule"><RuleBuilder networkId={networkId} view={view} prefill={prefill} /></Panel>}
    </>
  );
}

// ---- team ---------------------------------------------------------------------------

function Team({ networkId, role }: { networkId: string; role: Role }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const members = useQuery({ queryKey: ["members", networkId], queryFn: () => api.members(networkId) });
  const invites = useQuery({ queryKey: ["invites", networkId], queryFn: () => api.invites(networkId), enabled: role !== "viewer" });
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["members", networkId] }), qc.invalidateQueries({ queryKey: ["invites", networkId] })]);

  const invite = async (r: "admin" | "viewer") => {
    setError(null);
    try { const res = await api.createInvite(networkId, r); setCreated(res.url); setCopied(false); await refresh(); }
    catch { setError("The invite could not be created."); }
  };
  const changeRole = async (userId: string, r: Role) => {
    setError(null);
    try { await api.setRole(networkId, userId, r); await refresh(); }
    catch (err) { setError(err instanceof ApiError && err.code === "last_owner" ? "A network needs at least one owner." : "The role could not be changed."); }
  };
  const remove = async (userId: string, self: boolean) => {
    setError(null);
    try {
      await api.removeMember(networkId, userId);
      if (self) { await qc.invalidateQueries({ queryKey: ["me"] }); navigate({ to: "/" }); } else await refresh();
    } catch (err) { setError(err instanceof ApiError && err.code === "last_owner" ? "Make someone else an owner first." : "That did not work."); }
  };

  return (
    <>
    <Panel id="members" title="Members" actions={members.data ? <span className="num">{members.data.members.length}</span> : undefined}>
      <ul className="divide-y divide-line">
        {members.data?.members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-5 py-3">
            {m.avatar ? <img src={m.avatar} alt="" className="ph-no-capture size-8 rounded-full" /> : <span className="grid size-8 place-items-center rounded-full bg-fg text-xs font-semibold text-surface">{m.name.slice(0, 1)}</span>}
            <div className="min-w-0 flex-1">
              <p className="ph-no-capture truncate font-medium">{m.name}{m.you && <span className="font-normal text-fg-3"> (you)</span>}</p>
              <p className="text-[0.75rem] text-fg-3">Joined {ago(m.created_at)}</p>
            </div>
            {role === "owner" && !m.you ? (
              <select className="ph-no-capture input h-8 w-auto text-[0.8125rem]" aria-label={`Role of ${m.name}`} value={m.role} onChange={(e) => changeRole(m.id, e.target.value as Role)}>
                <option value="owner">Owner</option><option value="admin">Admin</option><option value="viewer">Viewer</option>
              </select>
            ) : <span className="badge badge-neutral capitalize">{m.role}</span>}
            {(m.you || role === "owner") && !(m.you && m.role === "owner" && (members.data?.members.filter((x) => x.role === "owner").length ?? 0) < 2) && (
              <button type="button" className="btn btn-ghost h-8 px-2 text-[0.8125rem]" onClick={() => remove(m.id, m.you)}>{m.you ? "Leave" : "Remove"}</button>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="border-t border-line px-5 py-3 text-[0.8125rem] text-danger-text">{error}</p>}
    </Panel>
      {role !== "viewer" && (
        <Panel id="invite" title="Invite someone" description="An invite link works once, for 7 days. The person signs in with Discord.">
        <div className="px-5 py-4">
          <div className="flex flex-wrap gap-2">
            {role === "owner" && <button type="button" className="btn btn-secondary" onClick={() => invite("admin")}>Invite an admin</button>}
            <button type="button" className="btn btn-secondary" onClick={() => invite("viewer")}>Invite a viewer</button>
          </div>
          {created && (
            <div className="mt-3 rounded-lg border border-accent/40 bg-accent-soft px-4 py-3">
              <p className="text-[0.8125rem] font-medium">Send this link to the person. It works once, for 7 days, and is shown only now.</p>
              <div className="mt-2 flex gap-2">
                <input readOnly className="input mono ph-no-capture text-[0.8125rem]" value={created} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn btn-secondary shrink-0" onClick={async () => { await navigator.clipboard.writeText(created); setCopied(true); }}>
                  {copied ? <><Check className="size-4" /> Copied</> : <><Copy className="size-4" /> Copy</>}
                </button>
              </div>
            </div>
          )}
          {invites.data && invites.data.invites.length > 0 && (
            <ul className="mt-4 space-y-1 text-[0.8125rem] text-fg-2">
              {invites.data.invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3">
                  <span>Open invite for a {i.role}, expires {new Date(i.expires_at).toLocaleDateString()}</span>
                  <button type="button" className="underline decoration-line-strong underline-offset-4 hover:text-fg" onClick={async () => { await api.revokeInvite(networkId, i.id); await refresh(); }}>Revoke</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        </Panel>
      )}
    </>
  );
}

// ---- alerts --------------------------------------------------------------------------

const KINDS: { kind: AlertKind; title: string; body: string }[] = [
  { kind: "server_offline", title: "A server stops reporting", body: "After 30 minutes without contact." },
  { kind: "provider_trouble", title: "A detection service fails", body: "Wrong API key, no quota left, or most lookups failing." },
  { kind: "quota_low", title: "Daily quota running low", body: "When a service has used 80% of today's lookups." },
  { kind: "refusal_spike", title: "Unusually many refusals", body: "At least 10 in an hour and three times the usual rate." },
  { kind: "weekly_digest", title: "Weekly summary", body: "Mondays: checks, refusals and VPNs found in the last 7 days." },
];

function Alerts({ networkId }: { networkId: string }) {
  const qc = useQueryClient();
  const alerts = useQuery({ queryKey: ["alerts", networkId], queryFn: () => api.alerts(networkId) });
  const [kinds, setKinds] = useState<AlertKind[] | null>(null);
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const current = kinds ?? alerts.data?.kinds ?? [];
  const dirty = kinds !== null || url.trim() !== "";

  const save = async (webhook?: string | null) => {
    setBusy(true); setStatus(null);
    try {
      const res = await api.saveAlerts(networkId, { kinds: current, ...(webhook !== undefined ? { webhook_url: webhook } : url.trim() ? { webhook_url: url.trim() } : {}) });
      qc.setQueryData(["alerts", networkId], res);
      setKinds(null); setUrl("");
      setStatus({ tone: "ok", text: "Saved." });
    } catch (err) {
      setStatus({ tone: "error", text: err instanceof ApiError && err.code === "invalid_webhook" ? "That is not a Discord webhook URL. In Discord: Server settings → Integrations → Webhooks → Copy URL." : "Could not save." });
    } finally { setBusy(false); }
  };
  const test = async () => {
    setStatus(null);
    try { await api.testAlerts(networkId); setStatus({ tone: "ok", text: "Test message sent. Check your Discord channel." }); }
    catch { setStatus({ tone: "error", text: "Discord did not accept the message. Check the webhook." }); }
  };

  return (
    <Panel id="discord" title="Discord">
      <Row label="Webhook" help={alerts.data?.webhook_set ? `Connected (${alerts.data.webhook_hint}). Paste a new URL to replace it.` : "In Discord: Server settings → Integrations → Webhooks → New webhook → Copy URL."}>
        <div className="flex gap-2">
          <input className="input mono ph-no-capture" type="url" placeholder="https://discord.com/api/webhooks/…" value={url} onChange={(e) => setUrl(e.target.value)} />
          {alerts.data?.webhook_set && <button type="button" className="btn btn-ghost shrink-0" onClick={() => save(null)}>Remove</button>}
        </div>
      </Row>
      <p className="border-t border-line bg-page/50 px-5 py-2 text-[0.75rem] font-medium text-fg-3">Send a message when</p>
      <div className="divide-y divide-line border-t border-line">
        {KINDS.map((k) => (
          <div key={k.kind} className="flex items-start justify-between gap-6 px-5 py-3.5">
            <div><p className="font-medium">{k.title}</p><p className="text-[0.8125rem] text-fg-2">{k.body}</p></div>
            <Switch label={k.title} checked={current.includes(k.kind)} onChange={(on) => setKinds(on ? [...current, k.kind] : current.filter((x) => x !== k.kind))} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-page/50 px-5 py-3">
        <button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={() => save()}>{busy ? "Saving…" : "Save alerts"}</button>
        {alerts.data?.webhook_set && <button type="button" className="btn btn-secondary" onClick={test}>Send a test message</button>}
        {status && <p role="status" className={`text-[0.8125rem] ${status.tone === "ok" ? "text-accent-text" : "text-danger-text"}`}>{status.text}</p>}
      </div>
    </Panel>
  );
}

// ---- activity -------------------------------------------------------------------------

const actionText: Record<string, string> = {
  "install.linked": "linked a server", "install.unlinked": "removed a server", "install.renamed": "renamed a server",
  "config.saved": "changed settings", "config.reset": "reset settings to config.yml", "network_token.created": "created a fleet token",
  "rule.added": "added an access rule", "rule.removed": "removed an access rule", "cache.cleared": "asked to re-check an address",
  "invite.created": "created an invite", "member.joined": "joined", "member.left": "left", "member.removed": "removed a member",
  "member.role": "changed a role", "alerts.saved": "changed Discord alerts",
};

function Activity({ networkId }: { networkId: string }) {
  const q = useQuery({ queryKey: ["activity", networkId], queryFn: () => api.activity(networkId) });
  const [all, setAll] = useState(false);
  const rows = q.data?.activity ?? [];
  return (
    <Panel id="activity">
      {rows.length === 0 ? <p className="px-5 py-5 text-fg-2">{q.isPending ? "Loading…" : "Nothing yet."}</p> : (
        <ul className="divide-y divide-line text-[0.875rem]">
          {rows.slice(0, all ? 100 : 12).map((a, i) => (
            <li key={i} className="flex justify-between gap-4 px-5 py-2.5">
              <span className="min-w-0 truncate"><span className="ph-no-capture font-medium">{a.user_name ?? "Someone"}</span> {actionText[a.action] ?? a.action}</span>
              <span className="shrink-0 text-[0.8125rem] text-fg-3">{ago(a.at)}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 12 && !all && <div className="border-t border-line px-5 py-3"><button type="button" className="text-[0.8125rem] font-medium underline decoration-line-strong underline-offset-4" onClick={() => setAll(true)}>Show all</button></div>}
    </Panel>
  );
}

// ---- data and deletion ---------------------------------------------------------------------

/** Everything the dashboard holds about this network, as one JSON file (Art. 20 GDPR, and the AVV's "return"). */
async function exportNetwork(networkId: string) {
  const [view, rules, members, activity] = await Promise.all([api.network(networkId), api.rules(networkId), api.members(networkId), api.activity(networkId).catch(() => ({ activity: [] }))]);
  const events = [];
  let before: number | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await api.events(networkId, { limit: 200, before });
    events.push(...res.events);
    if (!res.next_before) break;
    before = res.next_before;
  }
  const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), network: view.network, servers: view.installs, members: members.members, rules: rules.rules, activity: activity.activity, decisions: events }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `connection-guard-${view.network.name.replace(/[^A-Za-z0-9_-]+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  return events.length;
}

function DataSection({ networkId, view, role }: { networkId: string; view: NetworkView; role: Role }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<number | null>(null);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setExporting(true);
    try { setExported(await exportNetwork(networkId)); track("network_exported"); } finally { setExporting(false); }
  };
  const del = async () => {
    setDeleting(true); setError(null);
    try {
      await api.deleteNetwork(networkId, confirm);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate({ to: "/" });
    } catch { setError("Deleting failed. Check the name and try again."); setDeleting(false); }
  };
  return (
    <>
    <Panel id="export" title="Export" description="Network, servers, team, rules, activity and the decisions of the last 30 days as one JSON file.">
      <div className="px-5 py-4">
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-secondary" disabled={exporting} onClick={run}>{exporting ? <><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> Exporting…</> : "Download JSON"}</button>
          {exported !== null && <span className="text-[0.8125rem] text-fg-2">Done, {num(exported)} decisions.</span>}
        </div>
      </div>
    </Panel>
      {role === "owner" && (
        <Panel id="delete" className="border-danger/30" title={<span className="text-danger-text">Delete this network</span>}
          description={`Deletes its decisions, rules, team and activity at once. Its ${view.installs.length === 1 ? "server keeps" : "servers keep"} working and can be linked again. Hourly totals stay with the anonymous server for 13 months.`}>
          <div className="px-5 py-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input className="input sm:max-w-sm" aria-label="Network name" placeholder={`Type “${view.network.name}” to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              <button type="button" className="btn btn-danger" disabled={confirm.trim() !== view.network.name || deleting} onClick={del}>{deleting ? "Deleting…" : "Delete network"}</button>
            </div>
            {error && <p role="alert" className="mt-2 text-[0.8125rem] text-danger-text">{error}</p>}
          </div>
        </Panel>
      )}
      {me.data && <p className="text-[0.8125rem] text-fg-3">To delete your whole account, open the account menu → Account and data.</p>}
    </>
  );
}
