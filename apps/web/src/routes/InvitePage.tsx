import { useState } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, UserX } from "lucide-react";
import { api, ApiError, type InvitePreview } from "../api.ts";
import { useConfig, useMe } from "../components/Shell.tsx";
import { SignIn } from "../components/SignIn.tsx";
import { AuthLayout, AuthTitle } from "../components/AuthLayout.tsx";
import { ProductPreview } from "../components/Onboarding.tsx";
import { until } from "../format.ts";
import { track } from "../analytics.ts";

const legalLink = "underline decoration-line-strong underline-offset-4 hover:decoration-fg";

/** "Expires in 23 h and works once." or "Open until 12 Dec and works once." */
function expiry(at: number) {
  const u = until(at);
  return `${u.startsWith("in ") ? `Expires ${u}` : `Open ${u}`} and works once.`;
}

/** The network behind the invitation: who sent it, the role it gives, and how long it is open. */
function InviteCard({ invite }: { invite: InvitePreview }) {
  return (
    <section aria-label="Invitation" className="card overflow-hidden">
      <div className="flex items-start gap-3 px-5 py-4">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-subtle text-[0.9375rem] font-semibold text-fg-2">
          {invite.network_name.trim().charAt(0).toUpperCase() || "N"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="ph-no-capture font-semibold [overflow-wrap:anywhere]">{invite.network_name}</p>
          <p className="truncate text-[0.8125rem] text-fg-2">Invited by <span className="ph-no-capture">{invite.invited_by ?? "someone"}</span></p>
        </div>
        <span className="badge badge-neutral shrink-0">{invite.role === "admin" ? "Admin" : "Viewer"}</span>
      </div>
      <p className="border-t border-line px-5 py-3 text-[0.875rem] text-fg-2">
        {invite.role === "admin" ? "As an admin you can change settings and rules." : "As a viewer you can look, not change."}
      </p>
      <p className="border-t border-line bg-page/60 px-5 py-2.5 text-[0.75rem] text-fg-3">
        {expiry(invite.expires_at)}
      </p>
    </section>
  );
}

/** An invitation that cannot be used: say why, and what to do instead. */
function BadInvite({ error }: { error: unknown }) {
  const gone = error instanceof ApiError && error.code === "unknown_invite";
  return (
    <AuthLayout>
      <span aria-hidden className="grid size-10 place-items-center rounded-lg border border-line bg-subtle"><UserX className="size-5 text-fg-2" /></span>
      <div role="alert" className="mt-5">
        {gone ? (
          <AuthTitle description="It may have expired, been used or revoked. Ask whoever sent it for a new one.">This invite does not exist anymore</AuthTitle>
        ) : (
          <AuthTitle description="Check your connection and reload the page.">This invite could not be read</AuthTitle>
        )}
      </div>
      <Link to="/" className="btn btn-secondary mt-8 no-underline">Go to the dashboard</Link>
    </AuthLayout>
  );
}

export function InvitePage() {
  const { token } = useParams({ from: "/invite/$token" });
  const me = useMe();
  const config = useConfig();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => api.invite(token), enabled: Boolean(me.data), retry: false, refetchInterval: false });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.isPending) return <div className="min-h-dvh bg-surface" data-shell />;
  if (!me.data) {
    return (
      <AuthLayout aside={<ProductPreview />}>
        <AuthTitle description="Sign in with Discord to see the invitation. You come straight back here.">You were invited to a network</AuthTitle>
        <div className="mt-8"><SignIn next={`/invite/${token}`} /></div>
      </AuthLayout>
    );
  }
  if (invite.error) return <BadInvite error={invite.error} />;

  const termsVersion = config.data?.dpa_version;
  const missing = !termsVersion ? "Loading the terms…" : !accepted ? "Accept the terms to continue." : null;
  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsVersion || !accepted || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await api.acceptInvite(token, termsVersion);
      track("invite_joined");
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate({ to: "/n/$networkId", params: { networkId: res.network_id } });
    } catch (err) {
      setError(err instanceof ApiError && err.code === "dpa_outdated" ? "The terms changed. Reload the page." : "Joining failed. The invite may have been used or revoked.");
      setBusy(false);
    }
  };

  return (
    <AuthLayout width="md" aside={<ProductPreview />}>
      <AuthTitle description="See the decisions of its servers with your own Discord account.">You were invited to a network</AuthTitle>
      {invite.isPending && <div className="skeleton mt-8 h-40" />}
      {invite.data && (invite.data.member ? (
        <div className="mt-8 space-y-6">
          <InviteCard invite={invite.data} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-6">
            <Link to="/n/$networkId" params={{ networkId: invite.data.network_id }} className="btn btn-primary h-10 px-5 no-underline">Open the network</Link>
            <p className="text-[0.8125rem] text-fg-3">You're already a member.</p>
          </div>
        </div>
      ) : (
        <form onSubmit={join} className="mt-8 space-y-6">
          <InviteCard invite={invite.data} />
          <label className="flex cursor-pointer items-start gap-3 text-[0.875rem]">
            <input type="checkbox" checked={accepted} disabled={!termsVersion} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" />
            <span>I accept the <a href="https://connectionguard.net/terms" target="_blank" rel="noopener" className={legalLink}>terms of service</a> <span className="whitespace-nowrap">(version {termsVersion})</span>. Player data in this network is processed for its owner under the <a href="https://connectionguard.net/dpa" target="_blank" rel="noopener" className={legalLink}>data processing agreement</a>.</span>
          </label>
          {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-[0.875rem] text-danger-text">{error}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-6">
            <button type="submit" className="btn btn-primary h-10 px-5" disabled={!termsVersion || !accepted || busy}>
              {busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin" /> Joining…</> : "Join network"}
            </button>
            <p role="status" className="text-[0.8125rem] text-fg-3">{busy ? null : missing}</p>
          </div>
        </form>
      ))}
    </AuthLayout>
  );
}
