import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConfig } from "./Shell.tsx";
import { api } from "../api.ts";
import { track } from "../analytics.ts";

function DiscordMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-current">
      <path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.6 19.6 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.8 19.8 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14.1 14.1 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.5-5.1-.8-9.5-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.4 8 10.4s2.2 1.1 2.2 2.5-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.5 2.2-2.5 2.2 1.1 2.2 2.5-1 2.4-2.2 2.4Z" />
    </svg>
  );
}

const legalLink = "underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg";

/** Discord is the only way in. Local development servers add a name-only sign-in below it. */
export function SignIn({ next }: { next: string }) {
  const config = useConfig();
  const qc = useQueryClient();
  const [name, setName] = useState("Dev Operator");
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState(false);
  // Coming back from Discord with the browser's back button restores this page as it was left.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => { if (e.persisted) setGoing(false); };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const off = config.data?.discord_enabled === false;
  const href = `/api/auth/discord/start?next=${encodeURIComponent(next)}`;
  return (
    <div>
      {off ? (
        <span aria-disabled="true" className="btn h-11 w-full cursor-not-allowed border-line bg-subtle text-[0.9375rem] text-fg-3">
          <DiscordMark /> Sign in with Discord
        </span>
      ) : (
        <a href={href} onClick={() => { setGoing(true); track("sign_in_clicked", { method: "discord" }); }}
          className="btn btn-discord h-11 w-full text-[0.9375rem] no-underline">
          <DiscordMark /> {going ? "Opening Discord…" : "Sign in with Discord"}
        </a>
      )}
      {off ? (
        <p className="mt-3 text-[0.8125rem] text-fg-3">Discord sign-in is not configured on this instance yet.</p>
      ) : (
        <div className="mt-4 space-y-1.5 text-[0.8125rem] leading-relaxed text-fg-3">
          <p>We only read your Discord name and avatar. No email, no servers, no messages.</p>
          <p>By signing in you agree to the <a href="https://connectionguard.net/terms" className={legalLink}>terms of service</a>. <a href="https://connectionguard.net/privacy" className={legalLink}>Privacy policy</a></p>
        </div>
      )}
      {config.data?.dev_login && (
        <form className="mt-6 border-t border-dashed border-line-strong pt-5"
          onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api.devLogin(name); await qc.invalidateQueries(); } finally { setBusy(false); } }}>
          <label htmlFor="dev-name" className="text-[0.8125rem] font-medium text-fg-2">Local development only</label>
          <div className="mt-2 flex gap-2">
            <input id="dev-name" className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-secondary" disabled={busy}>{busy ? "Signing in…" : "Dev sign-in"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
