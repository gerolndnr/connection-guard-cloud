// The network's navigation: a fixed sidebar from `lg`, a top bar with a drawer below it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, Check, ChevronsUpDown, Database, History, LayoutGrid, Lightbulb, ListChecks, LogOut, Menu, Monitor, Moon,
  Server, ShieldBan, Sun, UserRound, Users, X,
} from "lucide-react";
import { api, type Me } from "../api.ts";
import { useIntel } from "../intel.ts";
import { resetAnalytics, track } from "../analytics.ts";
import { useTheme, type Theme } from "./ThemeToggle.tsx";

type Item = { to: string; label: string; Icon: typeof Bell; match: (path: string) => boolean; count?: number | undefined };

function useItems(networkId: string) {
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  // Players appears once Player Intelligence is offered; until then there is nothing to use on it.
  const intel = useIntel(networkId);
  const showPlayers = Boolean(intel.data?.available && intel.data.offered);
  const manage = net.data ? net.data.role !== "viewer" : false;
  const base = `/n/${networkId}`;
  const at = (suffix: string) => (p: string) => p === base + suffix || p.startsWith(`${base}${suffix}/`);
  const groups: { label?: string; items: Item[] }[] = [
    { items: [
      { to: "/n/$networkId", label: "Overview", Icon: LayoutGrid, match: (p) => p === base || p === `${base}/` },
      { to: "/n/$networkId/register", label: "Decisions", Icon: ListChecks, match: at("/register") },
      { to: "/n/$networkId/insights", label: "Insights", Icon: Lightbulb, match: at("/insights") },
      ...(showPlayers ? [{ to: "/n/$networkId/players", label: "Players", Icon: UserRound, match: at("/players") }] : []),
    ] },
    { label: "Protection", items: [
      { to: "/n/$networkId/settings", label: "Servers", Icon: Server, match: (p) => at("/settings")(p) || at("/setup")(p), count: net.data?.installs.length },
      { to: "/n/$networkId/rules", label: "Access rules", Icon: ShieldBan, match: at("/rules") },
    ] },
    { label: "Network", items: [
      { to: "/n/$networkId/team", label: "Team", Icon: Users, match: at("/team") },
      ...(manage ? [
        { to: "/n/$networkId/alerts", label: "Alerts", Icon: Bell, match: at("/alerts") },
        { to: "/n/$networkId/activity", label: "Activity", Icon: History, match: at("/activity") },
      ] : []),
      { to: "/n/$networkId/data", label: "Data", Icon: Database, match: at("/data") },
    ] },
  ];
  return { groups, network: net.data };
}

function Nav({ networkId, onNavigate }: { networkId: string; onNavigate?: () => void }) {
  const { groups } = useItems(networkId);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const search = useSearch({ strict: false }) as { server?: string };
  // The chosen server travels along, so the operator stays on the server they were looking at.
  const keep = search.server ? { server: search.server } : {};
  return (
    <nav aria-label="Network" className="flex flex-col">
      {groups.map((g, gi) => (
        <div key={gi}>
          {g.label && <p className="nav-group">{g.label}</p>}
          <ul className="space-y-0.5">
            {g.items.map((it) => (
              <li key={it.to}>
                <Link to={it.to as never} params={{ networkId } as never} search={keep as never} onClick={onNavigate}
                  activeOptions={{ exact: true, includeSearch: false }} activeProps={{ className: "" }}
                  className="nav-item" aria-current={it.match(path) ? "page" : undefined}>
                  <it.Icon aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{it.label}</span>
                  {it.count !== undefined && it.count > 0 && <span className="num text-[0.75rem] text-fg-3">{it.count}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Closes a popover on Escape or a click outside it. */
export function useDismiss(open: boolean, close: () => void, box: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close, box]);
}

const ROLE: Record<string, string> = { owner: "Owner", admin: "Admin", viewer: "Viewer" };

function NetworkSwitcher({ me, networkId }: { me: Me | undefined; networkId: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), box);
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  const current = me?.networks.find((n) => n.id === networkId);
  const name = current?.name ?? net.data?.network.name;
  const servers = net.data?.installs.length ?? current?.servers;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-subtle">
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md bg-fg text-[0.75rem] font-semibold text-surface">{(name ?? "?").slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0 flex-1">
          <span className="ph-no-capture block truncate text-[0.875rem] font-semibold leading-tight">{name ?? " "}</span>
          <span className="block truncate text-[0.75rem] leading-tight text-fg-3">
            {servers !== undefined ? `${servers} ${servers === 1 ? "server" : "servers"}` : " "}{current ? ` · ${ROLE[current.role] ?? current.role}` : ""}
          </span>
        </span>
        <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-fg-3" />
      </button>
      {open && (
        <div role="menu" className="fade-in absolute inset-x-0 top-full z-40 mt-1 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-pop)]">
          <p className="px-2.5 pb-1 pt-1.5 text-[0.75rem] font-medium text-fg-3">Networks</p>
          {(me?.networks ?? []).map((n) => (
            <Link key={n.id} role="menuitem" to="/n/$networkId" params={{ networkId: n.id }} onClick={() => setOpen(false)}
              className="ph-no-capture flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[0.8125rem] no-underline hover:bg-subtle">
              <span className="min-w-0 flex-1 truncate">{n.name}</span>
              {n.id === networkId && <Check aria-hidden className="size-3.5 text-fg" />}
            </Link>
          ))}
          <div className="my-1 border-t border-line" />
          <Link role="menuitem" to="/" search={{ all: true } as never} onClick={() => setOpen(false)}
            className="block rounded-md px-2.5 py-1.5 text-[0.8125rem] text-fg-2 no-underline hover:bg-subtle hover:text-fg">All networks</Link>
        </div>
      )}
    </div>
  );
}

const THEMES: { id: Theme; label: string; Icon: typeof Sun }[] = [
  { id: "system", label: "System", Icon: Monitor }, { id: "light", label: "Light", Icon: Sun }, { id: "dark", label: "Dark", Icon: Moon },
];

/** The signed-in person: account page, theme and sign out, in one menu that opens upwards. */
export function AccountButton({ me, compact = false }: { me: Me; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), box);
  const [theme, setTheme] = useTheme();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const signOut = async () => {
    await api.logout().catch(() => {});
    resetAnalytics();
    // setQueryData notifies mounted components (clear() alone does not), so the UI signs out
    // immediately even when we are already on "/" and no route remount happens.
    qc.setQueryData(["me"], null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
    navigate({ to: "/" });
  };
  const avatar = me.user.avatar
    ? <img src={me.user.avatar} alt="" className="size-7 shrink-0 rounded-full" />
    : <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-subtle text-xs font-semibold text-fg ring-1 ring-line-strong">{me.user.name.slice(0, 1).toUpperCase()}</span>;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label="Account" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={compact ? "grid size-9 place-items-center rounded-full transition-shadow hover:ring-2 hover:ring-line-strong"
          : "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-subtle"}>
        {avatar}
        {!compact && <span className="ph-no-capture min-w-0 flex-1 truncate text-[0.875rem] font-medium">{me.user.name}</span>}
      </button>
      {open && (
        <div role="menu" className={`fade-in absolute z-40 w-64 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-pop)] ${compact ? "right-0 top-full mt-1" : "bottom-full left-0 mb-1"}`}>
          <p className="ph-no-capture truncate px-2.5 pb-1.5 pt-1.5 text-[0.8125rem] font-medium">{me.user.name}</p>
          <Link to="/account" role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[0.8125rem] text-fg-2 no-underline hover:bg-subtle hover:text-fg">
            <UserRound aria-hidden className="size-4" /> Account and data
          </Link>
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[0.8125rem] text-fg-2">
            Theme
            <div role="group" aria-label="Theme" className="flex rounded-full border border-line p-0.5">
              {THEMES.map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-label={`${label} theme`} title={label} aria-pressed={theme === id}
                  onClick={() => { setTheme(id); track("theme_changed", { theme: id }); }}
                  className={`grid size-6 place-items-center rounded-full transition-colors ${theme === id ? "bg-subtle text-fg" : "text-fg-3 hover:text-fg"}`}>
                  <Icon className="size-3.5" />
                </button>
              ))}
            </div>
          </div>
          <div className="my-1 border-t border-line" />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); void signOut(); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] text-fg-2 hover:bg-subtle hover:text-fg">
            <LogOut aria-hidden className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function SidebarBody({ me, networkId, onNavigate, header }: { me: Me | undefined; networkId: string; onNavigate?: () => void; header?: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-3">
        {header}
        <NetworkSwitcher me={me} networkId={networkId} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-3 [scrollbar-width:thin]">
        <Nav networkId={networkId} onNavigate={onNavigate} />
      </div>
      <div className="border-t border-line px-3 py-2.5">
        {me && <AccountButton me={me} />}
      </div>
    </div>
  );
}

/** Desktop: a fixed column. Phones and tablets: a top bar whose menu opens the same navigation as a drawer. */
export function Sidebar({ me, networkId }: { me: Me | undefined; networkId: string }) {
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const net = useQuery({ queryKey: ["network", networkId], queryFn: () => api.network(networkId) });
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLElement>("a,button")?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);

  return (
    <>
      <aside aria-label="Sidebar" className="fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-line bg-page lg:block">
        <SidebarBody me={me} networkId={networkId} header={
          <Link to="/" className="mb-3 flex h-8 items-center px-2 text-[0.9375rem] font-semibold tracking-[-0.01em] text-fg no-underline">Connection Guard</Link>
        } />
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/85 px-2 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75 sm:px-4 lg:hidden">
        <button type="button" className="btn btn-ghost size-9 p-0" aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(true)}>
          <Menu className="size-5" />
        </button>
        <Link to="/" className="whitespace-nowrap text-[0.9375rem] font-semibold tracking-[-0.01em] text-fg no-underline">Connection Guard</Link>
        {net.data && <span className="ph-no-capture hidden min-w-0 truncate text-sm text-fg-3 sm:inline">/ {net.data.network.name}</span>}
        <div className="ml-auto">{me && <AccountButton me={me} compact />}</div>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="fade-in absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div ref={drawer} role="dialog" aria-modal="true" aria-label="Navigation"
            className="drawer-in absolute inset-y-0 left-0 flex w-[17rem] max-w-[85vw] flex-col border-r border-line bg-page shadow-[var(--shadow-pop)]">
            <SidebarBody me={me} networkId={networkId} onNavigate={() => setOpen(false)} header={
              <div className="mb-3 flex h-8 items-center justify-between pl-2">
                <span className="text-[0.9375rem] font-semibold tracking-[-0.01em]">Connection Guard</span>
                <button type="button" className="btn btn-ghost size-8 p-0" aria-label="Close navigation" onClick={() => setOpen(false)}><X className="size-4" /></button>
              </div>
            } />
          </div>
        </div>
      )}
    </>
  );
}
