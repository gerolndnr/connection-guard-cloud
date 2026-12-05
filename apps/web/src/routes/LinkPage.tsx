import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2Off, LoaderCircle, Server } from "lucide-react";
import { api, ApiError, type LinkPreview } from "../api.ts";
import { useConfig, useMe } from "../components/Shell.tsx";
import { SignIn } from "../components/SignIn.tsx";
import { Turnstile } from "../components/Turnstile.tsx";
import { AuthLayout, AuthTitle } from "../components/AuthLayout.tsx";
import { ConsoleLine, CopyCommand, Flow, LINK_FLOW } from "../components/Onboarding.tsx";
import { ago, num, platformName } from "../format.ts";
import { track } from "../analytics.ts";

const errorText: Record<string, string> = {
  unknown_code: "This link is no longer valid. Links last 24 hours and work once. Run /cg cloud link on your server for a fresh one.",
  invalid_code: "That does not look like a link code. Codes look like 7KQM-4P2X.",
  turnstile_failed: "The browser check did not pass. Reload the page and try again.",
  dpa_outdated: "The terms or the data processing agreement changed while this page was open. Reload to read the current version.",
  forbidden: "You need to be an owner or admin of that network to add servers to it.",
};

const AGREEMENT = [
  "After linking, the plugin sends check results, IP addresses and verified UUIDs where available. From 0.6.2 it can also send the reported player name, which is stored only under the updated agreement.",
  "Decisions are deleted after 30 days. Hourly totals stay for about 13 months. The decisions database is in the EU.",
  "You are the controller for your players' data; Connection Guard processes it only to show you this dashboard.",
  "Unlinking a server deletes its decisions at once.",
];

/** A network to add the server to. The selected one opens for what it needs, such as a name. */
function Choice({ checked, onChange, title, sub, children }: { checked: boolean; onChange: () => void; title: React.ReactNode; sub?: string; children?: React.ReactNode }) {
  return (
    <div className={`rounded-lg border transition-colors duration-150 ${checked ? "border-accent bg-accent-soft/50" : "border-line hover:border-line-strong"}`}>
      <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
        <input type="radio" name="network" checked={checked} onChange={onChange} className="size-4 shrink-0 accent-[var(--accent)]" />
        <span className="min-w-0">
          <span className="block truncate font-medium">{title}</span>
          {sub && <span className="block text-[0.8125rem] text-fg-3">{sub}</span>}
        </span>
      </label>
      {checked && children && <div className="px-4 pb-4 pl-11">{children}</div>}
    </div>
  );
}

function Privacy() {
  return (
    <p className="text-[0.8125rem] leading-relaxed text-fg-3">
      Nothing changes on your server: players are checked exactly as configured, and logins never wait for this dashboard.
      To stop sending anything, set <code className="mono rounded bg-subtle px-1 text-fg-2">cloud.enabled: false</code> or run <code className="mono rounded bg-subtle px-1 text-fg-2">/cg cloud disable</code>.
    </p>
  );
}

/** The server that asked to be linked, as the plugin described it, with what it counted before anything was shared. */
function ServerCard({ preview }: { preview: LinkPreview }) {
  const { install, since_install: since } = preview;
  return (
    <section aria-label="Server to link" className="card overflow-hidden">
      <div className="flex items-start gap-3 px-5 py-4">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-subtle"><Server className="size-5 text-fg-2" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{platformName[install.platform]}</p>
          <p className="truncate text-[0.8125rem] text-fg-2" title={install.platform_version}>{install.platform_version}</p>
        </div>
        <span className="mono shrink-0 rounded-md border border-line bg-page px-2 py-0.5 text-[0.75rem] text-fg-2" title="Link code">{preview.code}</span>
      </div>
      <dl className="grid grid-cols-3 divide-x divide-line border-t border-line">
        {([["Checked", since.checks], ["VPN found", since.vpn_positive], ["Refused", since.denied]] as const).map(([label, value]) => (
          <div key={label} className="px-5 py-3">
            <dt className="text-[0.75rem] text-fg-3">{label}</dt>
            <dd className="num mt-0.5 text-lg font-semibold tracking-[-0.01em]">{num(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-line bg-page/60 px-5 py-2.5 text-[0.75rem] text-fg-3">
        Connection Guard <span className="mono">v{install.plugin_version}</span> · installed {ago(install.created_at)} · totals since installation
      </p>
    </section>
  );
}

/** Beside the task on wide screens: the server (once known), where this step sits, and what linking leaves alone. */
function LinkAside({ preview, step }: { preview?: LinkPreview | undefined; step: number }) {
  return (
    <div className="space-y-10">
      {preview && <ServerCard preview={preview} />}
      <section aria-labelledby="flow-h">
        <h2 id="flow-h" className="mb-4 text-sm font-semibold">From install to first decisions</h2>
        <Flow steps={LINK_FLOW} current={step} />
      </section>
      <div className="border-t border-line pt-6"><Privacy /></div>
    </div>
  );
}

/** A link that cannot be used: say why, and how to get a fresh one. */
function BadLink({ code, error, signedIn }: { code: string; error: unknown; signedIn: boolean }) {
  const kind = error instanceof ApiError ? error.code : null;
  const title = kind === "unknown_code" ? "This link is no longer valid" : kind === "invalid_code" ? "That is not a link code" : "This link could not be read";
  const body = kind === "unknown_code" ? "Links last 24 hours and work once. Run this on your server for a fresh one:"
    : kind === "invalid_code" ? `“${code}” does not look like a link code. Codes look like 7KQM-4P2X. Run this on your server to print yours:`
    : "Check your connection and reload. If it keeps failing, print a fresh link on your server:";
  return (
    <AuthLayout aside={<ConsoleLine caption="Your server prints the new link like this. Open it in this browser." />}>
      <span aria-hidden className="grid size-10 place-items-center rounded-lg border border-line bg-subtle"><Link2Off className="size-5 text-fg-2" /></span>
      <div role="alert" className="mt-5"><AuthTitle description={body}>{title}</AuthTitle></div>
      <div className="mt-5"><CopyCommand command="/cg cloud link" /></div>
      {signedIn && <Link to="/" className="btn btn-secondary mt-8 no-underline">Go to the dashboard</Link>}
    </AuthLayout>
  );
}

export function LinkPage() {
  const { code } = useParams({ from: "/link/$code" });
  const { src } = useSearch({ from: "/link/$code" });
  const me = useMe();
  const config = useConfig();
  const preview = useQuery({ queryKey: ["link", code], queryFn: () => api.linkPreview(code), enabled: Boolean(me.data), retry: false, refetchInterval: false });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const previewPlatform = preview.data?.install.platform;
  useEffect(() => { if (previewPlatform) track("link_page_viewed", { platform: previewPlatform, source: src ?? "unknown" }); }, [previewPlatform]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (preview.isError) track("link_page_invalid"); }, [preview.isError]);

  const networks = me.data?.networks.filter((n) => n.role !== "viewer") ?? [];
  const [target, setTarget] = useState<string>("new");
  const [networkName, setNetworkName] = useState("");
  const [serverName, setServerName] = useState("");
  const [acceptance, setAcceptance] = useState<{ version: string; target: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const onToken = useCallback((t: string | null) => setToken(t), []);
  // Turnstile is optional per deployment; without a site key there is no browser check to pass.
  const turnstileOn = Boolean(config.data?.turnstile_site_key);
  // With exactly one network, adding to it is the likely intent.
  const onlyNetwork = networks.length === 1 ? networks[0]!.id : null;
  useEffect(() => { if (onlyNetwork) setTarget((t) => (t === "new" ? onlyNetwork : t)); }, [onlyNetwork]);

  if (me.isPending) return <div className="min-h-dvh bg-surface" data-shell />;
  if (!me.data) {
    return (
      <AuthLayout aside={<LinkAside step={0} />}>
        <AuthTitle description={<>Sign in first. You come straight back to link <span className="mono text-fg">{code}</span>.</>}>Link your server</AuthTitle>
        <div className="mt-8"><SignIn next={`/link/${code}${src ? `?src=${src}` : ""}`} /></div>
        <div className="mt-10 border-t border-line pt-6 lg:hidden"><Privacy /></div>
      </AuthLayout>
    );
  }
  if (preview.error) return <BadLink code={code} error={preview.error} signedIn />;

  const dpaVersion = config.data?.dpa_version;
  const accepted = acceptance?.version === dpaVersion && acceptance?.target === target;
  const named = target !== "new" || networkName.trim().length > 0;
  const ready = Boolean(dpaVersion) && accepted && (Boolean(token) || !turnstileOn) && named && !busy;
  // Says what is still missing, so a disabled button is never a riddle.
  const missing = !named ? "Name the network to continue." : !dpaVersion ? "Loading the agreement…" : !accepted ? "Accept the agreement to continue."
    : turnstileOn && !token ? "Waiting for the browser check…" : null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !dpaVersion) return;
    setBusy(true); setError(null);
    try {
      const res = await api.claim(code, {
        ...(target === "new" ? { network_name: networkName.trim() } : { network_id: target }),
        ...(serverName.trim() ? { server_name: serverName.trim() } : {}),
        accept_dpa: true, dpa_version: dpaVersion, turnstile_token: token ?? "not-configured",
      });
      setLinked(true);
      track("link_claimed", { install_id: res.install_id, source: src ?? "unknown", new_network: target === "new", server_named: Boolean(serverName.trim()), platform: preview.data?.install.platform });
      await qc.invalidateQueries({ queryKey: ["me"] });
      // Straight into the setup assistant; it steps aside on its own if the server is already configured.
      window.setTimeout(() => navigate({ to: "/n/$networkId/setup", params: { networkId: res.network_id }, search: { server: res.install_id } }), 900);
    } catch (err) {
      track("link_claim_failed", { error: err instanceof ApiError ? err.code : "network" });
      setError(err instanceof ApiError ? errorText[err.code] ?? "Linking failed. Try again in a moment." : "Linking failed. Check your connection.");
      setBusy(false);
    }
  };

  return (
    <AuthLayout width="md" aside={<LinkAside preview={preview.data} step={1} />}>
      <AuthTitle description="Add this server to a network to see its decisions.">Link your server</AuthTitle>
      {preview.isPending && <div className="skeleton mt-8 h-40" />}
      {preview.data && (
        <form onSubmit={submit} className="mt-8 space-y-8">
          <div className="lg:hidden"><ServerCard preview={preview.data} /></div>

          <fieldset>
            <legend className="text-sm font-semibold">Network</legend>
            <div className="mt-3 space-y-2">
              {networks.map((n) => (
                <Choice key={n.id} checked={target === n.id} onChange={() => setTarget(n.id)} title={n.name} sub={`${n.servers} ${n.servers === 1 ? "server" : "servers"}`} />
              ))}
              <Choice checked={target === "new"} onChange={() => setTarget("new")} title="Create a new network">
                <label className="block">
                  <span className="sr-only">Network name</span>
                  <input className="input" placeholder="Network name, e.g. Blockhaven" maxLength={64} value={networkName} onChange={(e) => setNetworkName(e.target.value)} autoFocus={networks.length > 0} />
                </label>
              </Choice>
            </div>
          </fieldset>

          <label className="block">
            <span className="text-sm font-semibold">Server name <span className="font-normal text-fg-3">(optional)</span></span>
            <input className="input mt-3" placeholder="e.g. Lobby, Survival, Proxy" maxLength={64} value={serverName} onChange={(e) => setServerName(e.target.value)} />
          </label>

          <fieldset>
            <legend className="text-sm font-semibold">Data processing</legend>
            <ul className="mt-3 space-y-2.5 rounded-lg border border-line bg-page/60 p-4 text-[0.8125rem] leading-relaxed text-fg-2">
              {AGREEMENT.map((t) => <li key={t} className="flex gap-2.5"><Check aria-hidden className="mt-1 size-3.5 shrink-0 text-fg-3" />{t}</li>)}
            </ul>
            <label className="mt-4 flex cursor-pointer items-start gap-3 text-[0.875rem]">
              <input type="checkbox" checked={accepted} disabled={!dpaVersion}
                onChange={(e) => setAcceptance(e.target.checked && dpaVersion ? { version: dpaVersion, target } : null)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" />
              <span>
                I am authorised to accept the <a href="https://connectionguard.net/terms" target="_blank" rel="noopener" className="underline decoration-line-strong underline-offset-4 hover:decoration-fg">terms of service</a> and
                the <a href="https://connectionguard.net/dpa" target="_blank" rel="noopener" className="underline decoration-line-strong underline-offset-4 hover:decoration-fg">data processing agreement</a> {dpaVersion && <><span className="whitespace-nowrap">(version {dpaVersion})</span>{" "}</>}for this network, and I accept them.
                <span className="mt-1 block text-[0.75rem] text-fg-3">Binding German versions: <a href="https://connectionguard.net/nutzungsbedingungen" target="_blank" rel="noopener" lang="de" className="underline decoration-line-strong underline-offset-4">Nutzungsbedingungen</a>, <a href="https://connectionguard.net/avv" target="_blank" rel="noopener" lang="de" className="underline decoration-line-strong underline-offset-4">AVV</a></span>
              </span>
            </label>
          </fieldset>

          {config.data && turnstileOn && <Turnstile siteKey={config.data.turnstile_site_key} onToken={onToken} />}
          {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-[0.875rem] text-danger-text">{error}</p>}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-6">
            {/* Once linked the button stays in its colour: a success, not something unavailable. */}
            <button type="submit" className={`btn btn-primary h-10 px-5 ${linked ? "pointer-events-none" : ""}`} disabled={!linked && !ready} aria-disabled={linked || undefined}>
              {linked ? <><Check aria-hidden className="size-4" /> Linked</> : busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin" /> Linking…</> : "Link server"}
            </button>
            <p role="status" className="text-[0.8125rem] text-fg-3">{linked ? "Opening the setup…" : busy ? null : missing}</p>
          </div>
          <div className="lg:hidden"><Privacy /></div>
        </form>
      )}
    </AuthLayout>
  );
}
