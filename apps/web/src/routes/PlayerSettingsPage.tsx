// Player Intelligence settings, one level below Players: what this network shares, keys for its own tools, and sources.
import { useState } from "react";
import { useParams } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import type { ContributionKind } from "@cg/protocol/intel";
import { api, ApiError, type IntelSettings } from "../api.ts";
import { Shell } from "../components/Shell.tsx";
import { Narrow, PageHeader } from "../components/Page.tsx";
import { Row, Section, Switch } from "../components/Form.tsx";
import { ago } from "../format.ts";
import { useIntel } from "../intel.ts";
import { track } from "../analytics.ts";

const kindText: Record<ContributionKind, string> = {
  login_observation: "Logins: name, Mojang-signed skin, a keyed hash of home addresses",
  punishment: "Bans, mutes, warnings and kicks from your ban plugin (category only, never the reason or staff)",
  punishment_revoked: "Punishments lifted early",
  anticheat: "Anti-cheat confirmations (daily totals per check category)",
  bot: "Bots your anti-bot plugin confirmed",
  chat_violation: "Chat moderation (category only, never the message)",
  playtime: "Playtime from Plan Player Analytics",
};

export function PlayerSettingsPage() {
  const { networkId } = useParams({ from: "/n/$networkId/players/settings" });
  const intel = useIntel(networkId);
  const s = intel.data;
  return (
    <Shell networkId={networkId}>
      <Narrow className="space-y-6">
        <PageHeader title="Sharing and API keys" back={{ label: "Players", to: "/n/$networkId/players", params: { networkId } }}
          description="What this network shares with others, keys for your own tools, and where reports come from." />
        {intel.isPending ? <div className="skeleton h-40" /> : !s ? (
          <p role="alert" className="text-danger-text">{intel.error instanceof ApiError && intel.error.status === 404 ? "This network does not exist or you are not a member." : "Could not load Player Intelligence. Try again."}</p>
        ) : !(s.available && s.offered) ? (
          <p className="card px-5 py-5 text-[0.875rem] text-fg-2">Player Intelligence is not available on this network right now, so there is nothing to set here.</p>
        ) : (
          <>
            <Sharing networkId={networkId} settings={s} />
            {s.can_manage && <Keys networkId={networkId} settings={s} />}
            <Sources settings={s} />
          </>
        )}
      </Narrow>
    </Shell>
  );
}

function Sharing({ networkId, settings: s }: { networkId: string; settings: IntelSettings }) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(contribute: boolean) {
    setSaving(true); setError(null);
    qc.setQueryData<IntelSettings>(["intel", networkId], (old) => (old ? { ...old, contribute } : old));
    try {
      await api.setIntelContribute(networkId, contribute);
      track("intel_contribute_changed", { contribute });
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setSaving(false);
      await qc.invalidateQueries({ queryKey: ["intel", networkId] });
    }
  }
  return (
    <Section title="Sharing with other networks" description="Reports are only as good as what linked networks share. Other networks see counts, never your network's name, your staff or reasons.">
      <Row label="Share from this network" error={error ?? undefined} help={
        <>On: what your linked servers report below counts for other networks. Off: nothing new is taken; what was shared runs out on its usual schedule. Unlinking a server removes the punishments it shared; deleting the network removes everything.
          {!s.can_manage && " Owners and admins can change this."}</>
      }>
        <Switch checked={s.contribute} onChange={change} label="Share from this network" disabled={!s.can_manage || saving} />
      </Row>
      <Row label="Taken right now" help="Parts are switched on as they are ready; your servers follow without an update.">
        <ul className="space-y-1 text-[0.8125rem]">
          {s.accept_kinds.map((k) => <li key={k} className="flex gap-2"><Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-accent-text" />{kindText[k as ContributionKind] ?? k}</li>)}
        </ul>
      </Row>
    </Section>
  );
}

function Keys({ networkId, settings: s }: { networkId: string; settings: IntelSettings }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // The new key, shown until the page closes or the key is revoked.
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = s.keys.filter((k) => !k.revoked);
  const refresh = () => qc.invalidateQueries({ queryKey: ["intel", networkId] });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setCopied(false);
    try {
      const res = await api.createIntelKey(networkId, name.trim());
      setCreated(res); setName("");
      track("intel_key_created");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError && err.code === "too_many_keys" ? "A network can have 10 active keys. Revoke one first." : "Could not create the key. Try again.");
    } finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setError(null);
    if (created?.id === id) setCreated(null);
    try { await api.revokeIntelKey(networkId, id); }
    catch (err) { if (!(err instanceof ApiError && err.status === 404)) setError("Could not revoke the key. Try again."); }
    await refresh();
  }

  return (
    <Section title="API keys" description={
      <>Let your own tools, such as a Discord bot or a staff panel, fetch player reports from Intel Cloud. A key belongs to this network and sees what the Players page sees.{" "}
        <a href="https://intel-cloud.connectionguard.net/openapi.json" target="_blank" rel="noopener" className="underline underline-offset-4">API reference</a></>
    }>
      {s.keys.length > 0 && (
        <ul className="divide-y divide-line">
          {s.keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="flex items-baseline gap-2"><span className="truncate font-medium">{k.name}</span><span className="mono shrink-0 text-[0.75rem] text-fg-3">cgk_…{k.hint}</span></p>
                <p className="text-[0.75rem] text-fg-3">Created {ago(k.created_at)}{k.created_by_name ? ` by ${k.created_by_name}` : ""}{k.revoked_at ? ` · revoked ${ago(k.revoked_at)}` : ""}</p>
              </div>
              {k.revoked ? <span className="badge badge-neutral">Revoked</span> : <button type="button" className="btn btn-ghost h-8 px-2 text-[0.8125rem]" onClick={() => revoke(k.id)}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
      <div className="px-5 py-5">
        <form onSubmit={create} className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Key name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={48} placeholder="What it is for, e.g. Discord bot" />
          </label>
          <button type="submit" className="btn btn-secondary shrink-0" disabled={busy || !name.trim() || active.length >= 10}>{busy ? "Creating…" : "Create key"}</button>
        </form>
        {active.length >= 10 && <p className="mt-2 text-[0.8125rem] text-fg-3">A network can have 10 active keys. Revoke one to create another.</p>}
        {created && (
          <div className="mt-3 rounded-lg border border-accent/40 bg-accent-soft px-4 py-3">
            <p className="text-[0.8125rem] font-medium">Copy the key now. It is shown only once; store it like a password.</p>
            <div className="mt-2 flex gap-2">
              <input readOnly className="input mono ph-no-capture text-[0.8125rem]" value={created.key} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="btn btn-secondary shrink-0" onClick={async () => { await navigator.clipboard.writeText(created.key); setCopied(true); }}>
                {copied ? <><Check className="size-4" /> Copied</> : <><Copy className="size-4" /> Copy</>}
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-2 text-[0.8125rem] text-danger-text">{error}</p>}
      </div>
    </Section>
  );
}

function Sources({ settings: s }: { settings: IntelSettings }) {
  return (
    <Section title="Sources" description="Where reports come from besides linked networks. Answers are cached, so a report is quick even when a source is slow.">
      <ul className="divide-y divide-line">
        {s.sources.map((src) => (
          <li key={src.id} className="flex items-center justify-between gap-4 px-5 py-3 text-[0.875rem]">
            <span>{src.name}</span>
            <span className={`badge ${src.available ? "badge-admitted" : "badge-neutral"}`}>{src.available ? "Connected" : "Not connected yet"}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
