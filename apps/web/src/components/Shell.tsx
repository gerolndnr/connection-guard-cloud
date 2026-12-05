import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../api.ts";
import { TopNav } from "./TopNav.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Announcement } from "./Announcement.tsx";
import { DpaUpdate } from "./DpaUpdate.tsx";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try { return await api.me(); } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; }
    },
    refetchInterval: false,
  });
}

export function useConfig() {
  return useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: Infinity, refetchInterval: false });
}

export const LEGAL = [
  { href: "https://connectionguard.net/impressum", label: "Impressum", lang: "de" },
  { href: "https://connectionguard.net/legal-notice", label: "Legal notice" },
  { href: "https://connectionguard.net/privacy", label: "Privacy" },
  { href: "https://connectionguard.net/datenschutz", label: "Datenschutz", lang: "de" },
  { href: "https://connectionguard.net/terms", label: "Terms" },
  { href: "https://connectionguard.net/dpa", label: "DPA" },
];

function Footer({ narrow = false }: { narrow?: boolean }) {
  return (
    <footer className={`page ${narrow ? "max-w-3xl" : ""}`}>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line py-5 text-[0.75rem] text-fg-3">
        {LEGAL.map((l) => <a key={l.href} href={l.href} lang={l.lang} className="no-underline transition-colors hover:text-fg">{l.label}</a>)}
      </div>
    </footer>
  );
}

/**
 * Pages inside a network get the sidebar; everything else (sign-in, linking, invitations, the account) is a focused
 * task with a slim top bar. Both put the content in the same `.page` column.
 */
export function Shell({ networkId, children }: { networkId?: string; children: ReactNode }) {
  const me = useMe();
  if (networkId) {
    return (
      <div className="min-h-dvh" data-shell>
        <Sidebar me={me.data ?? undefined} networkId={networkId} />
        <div className="flex min-h-dvh flex-col lg:pl-60">
          <Announcement />
          <DpaUpdate networkId={networkId} />
          <main className="page flex-1 pb-20 pt-6 sm:pt-8 lg:pt-10">{children}</main>
          <Footer />
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col" data-shell>
      <TopNav me={me.data ?? undefined} />
      <Announcement />
      <main className="page max-w-3xl flex-1 pb-24 pt-8">{children}</main>
      <Footer narrow />
    </div>
  );
}
