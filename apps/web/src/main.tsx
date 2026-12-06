import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRootRoute, createRoute, createRouter, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import { ApiError, type Range } from "./api.ts";
import { Home } from "./routes/Home.tsx";
import { LinkPage } from "./routes/LinkPage.tsx";
import { Overview } from "./routes/Overview.tsx";
import { RegisterPage } from "./routes/RegisterPage.tsx";
import { SettingsPage } from "./routes/SettingsPage.tsx";
import { SetupPage } from "./routes/SetupPage.tsx";
import { NotFound } from "./routes/NotFound.tsx";
import { InsightsPage } from "./routes/InsightsPage.tsx";
import { ActivityPage, AlertsPage, DataPage, RulesPage, TeamPage } from "./routes/NetworkPage.tsx";
import { AccountPage } from "./routes/AccountPage.tsx";
import { InvitePage } from "./routes/InvitePage.tsx";
import { PlayersPage } from "./routes/PlayersPage.tsx";
import { PlayerSettingsPage } from "./routes/PlayerSettingsPage.tsx";
import { parseUuid } from "./intel.ts";
import { useConfig, useMe } from "./components/Shell.tsx";
import { identifyUser, setNetworkGroup, startAnalytics } from "./analytics.ts";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      // Plugins sync every minute or slower; refetching faster would only burn the free tier.
      refetchInterval: 60_000,
      staleTime: 30_000,
    },
  },
});

/** Starts product analytics once the server says it is on, and keeps the account and network attached. */
function Telemetry() {
  const cfg = useConfig();
  const me = useMe();
  const networkId = useRouterState({ select: (s) => (s.matches[s.matches.length - 1]?.params as { networkId?: string } | undefined)?.networkId });
  // Wait until we know who is signed in, so a signed-in account starts with its own ID.
  const userId = me.isFetched ? (me.data?.user.id ?? null) : undefined;
  useEffect(() => {
    if (cfg.data && userId !== undefined) void startAnalytics({ key: cfg.data.posthog_key, host: cfg.data.posthog_host, userId });
  }, [cfg.data, userId]);
  useEffect(() => {
    const m = me.data;
    if (!m) return;
    identifyUser(m.user, {
      networks: m.networks.length,
      servers: m.networks.reduce((n, x) => n + x.servers, 0),
      owner_of: m.networks.filter((x) => x.role === "owner").length,
    });
  }, [me.data]);
  useEffect(() => {
    const n = me.data?.networks.find((x) => x.id === networkId);
    setNetworkGroup(n?.id, n ? { servers: n.servers } : {});
  }, [networkId, me.data]);
  return null;
}

const root = createRootRoute({ component: () => <><Telemetry /><Outlet /></>, notFoundComponent: NotFound });
// ?all keeps the network list open for someone with a single network (the switcher's "All networks").
const home = createRoute({ getParentRoute: () => root, path: "/", component: Home, validateSearch: (s: Record<string, unknown>): { all?: boolean } => (s.all === true || s.all === "true" ? { all: true } : {}) });
// ?src= tells which hint brought the operator here: the console notice, the in-game join message or /cg cloud link.
const LINK_SOURCES = ["console", "join", "command"] as const;
const linkSearch = (s: Record<string, unknown>): { src?: (typeof LINK_SOURCES)[number] } =>
  typeof s.src === "string" && (LINK_SOURCES as readonly string[]).includes(s.src) ? { src: s.src as (typeof LINK_SOURCES)[number] } : {};
const link = createRoute({ getParentRoute: () => root, path: "/link/$code", component: LinkPage, validateSearch: linkSearch });
const serverSearch = (s: Record<string, unknown>): { server?: string } =>
  typeof s.server === "string" && /^ins_[A-Za-z0-9]{20,32}$/.test(s.server) ? { server: s.server } : {};
// ?range= keeps the chosen period, so Back from a bar's decisions returns to the same chart.
const overviewSearch = (s: Record<string, unknown>): { server?: string; range?: Range } => ({
  ...serverSearch(s),
  ...(s.range === "7d" || s.range === "30d" || s.range === "90d" ? { range: s.range } : {}),
});
const overview = createRoute({ getParentRoute: () => root, path: "/n/$networkId", component: Overview, validateSearch: overviewSearch });
// ?q= opens the decision log with a search, e.g. a player's UUID from the insights page.
// ?from=&to= (epoch ms) limits it to a period, e.g. one bar of the overview chart; ?verdict= is the chosen tab.
const registerSearch = (s: Record<string, unknown>): { server?: string; q?: string; from?: number; to?: number; verdict?: "refused" | "would" | "errors" } => ({
  ...serverSearch(s),
  ...(Number.isSafeInteger(s.from) && Number.isSafeInteger(s.to) && (s.from as number) < (s.to as number) ? { from: s.from as number, to: s.to as number } : {}),
  ...(typeof s.q === "string" && s.q.length <= 100 ? { q: s.q } : {}),
  ...(s.verdict === "refused" || s.verdict === "would" || s.verdict === "errors" ? { verdict: s.verdict } : {}),
});
const register = createRoute({ getParentRoute: () => root, path: "/n/$networkId/register", component: RegisterPage, validateSearch: registerSearch });
// ?uuid= opens a player's report, e.g. from a decision.
const playersSearch = (s: Record<string, unknown>): { server?: string; uuid?: string } => {
  const uuid = typeof s.uuid === "string" ? parseUuid(s.uuid) : null;
  return { ...serverSearch(s), ...(uuid ? { uuid } : {}) };
};
const players = createRoute({ getParentRoute: () => root, path: "/n/$networkId/players", component: PlayersPage, validateSearch: playersSearch });
const playerSettings = createRoute({ getParentRoute: () => root, path: "/n/$networkId/players/settings", component: PlayerSettingsPage, validateSearch: serverSearch });
const insights = createRoute({ getParentRoute: () => root, path: "/n/$networkId/insights", component: InsightsPage, validateSearch: serverSearch });

const settings = createRoute({ getParentRoute: () => root, path: "/n/$networkId/settings", component: SettingsPage, validateSearch: serverSearch });

const setup = createRoute({ getParentRoute: () => root, path: "/n/$networkId/setup", component: SetupPage, validateSearch: serverSearch });

// ?rule=<target>&effect=<ALLOW|DENY|EXEMPT> opens the rule builder prefilled (from the insights page).
const networkSearch = (s: Record<string, unknown>): { server?: string; rule?: string; effect?: "ALLOW" | "DENY" | "EXEMPT" } => ({
  ...serverSearch(s),
  ...(typeof s.rule === "string" && s.rule.length <= 80 ? { rule: s.rule } : {}),
  ...(s.effect === "ALLOW" || s.effect === "DENY" || s.effect === "EXEMPT" ? { effect: s.effect } : {}),
});
const rules = createRoute({ getParentRoute: () => root, path: "/n/$networkId/rules", component: RulesPage, validateSearch: networkSearch });
const team = createRoute({ getParentRoute: () => root, path: "/n/$networkId/team", component: TeamPage, validateSearch: serverSearch });
const alerts = createRoute({ getParentRoute: () => root, path: "/n/$networkId/alerts", component: AlertsPage, validateSearch: serverSearch });
const activity = createRoute({ getParentRoute: () => root, path: "/n/$networkId/activity", component: ActivityPage, validateSearch: serverSearch });
const data = createRoute({ getParentRoute: () => root, path: "/n/$networkId/data", component: DataPage, validateSearch: serverSearch });
// The old combined page: links in Discord alerts and bookmarks land on the rules, where it started.
const network = createRoute({
  getParentRoute: () => root, path: "/n/$networkId/network", validateSearch: networkSearch,
  beforeLoad: ({ params, search }) => { throw redirect({ to: "/n/$networkId/rules", params, search, replace: true }); },
});
const account = createRoute({ getParentRoute: () => root, path: "/account", component: AccountPage });
const invite = createRoute({ getParentRoute: () => root, path: "/invite/$token", component: InvitePage });

const router = createRouter({ routeTree: root.addChildren([home, link, overview, register, players, playerSettings, insights, settings, setup, rules, team, alerts, activity, data, network, account, invite]), defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
