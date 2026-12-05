import { Link, Navigate, useSearch } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Shell, useMe } from "../components/Shell.tsx";
import { SignIn } from "../components/SignIn.tsx";
import { AuthLayout, AuthTitle } from "../components/AuthLayout.tsx";
import { ConsoleLine, ProductPreview } from "../components/Onboarding.tsx";

const STEPS = [
  { title: "Start your server", body: "Connection Guard prints a link. Until you open it, only anonymous totals leave your server: no IPs, no player data." },
  { title: "Open the link and sign in", body: "Name your network and accept the data processing terms. Lost the link? Run /cg cloud link." },
  { title: "See every decision", body: "Totals since installation appear right away, individual decisions from the next sync on." },
];

/** First visit after signing in, before any server is linked: the way to the first one. */
function Welcome({ name }: { name: string }) {
  return (
    <AuthLayout width="md" aside={<ProductPreview />}>
      <AuthTitle description="You have no linked servers yet. Start a server with Connection Guard 0.5 or newer and open the link it prints.">Welcome, {name}</AuthTitle>
      <ol className="mt-8 space-y-6">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative flex gap-4">
            {i < STEPS.length - 1 && <span aria-hidden className="absolute -bottom-6 left-3 top-8 w-px bg-line" />}
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-surface text-[0.75rem] font-medium text-fg-2">{i + 1}</span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="font-medium">{s.title}</p>
              <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-fg-2">{s.body}</p>
              {i === 0 && <div className="mt-3"><ConsoleLine /></div>}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-8 border-t border-line pt-5 text-[0.8125rem] leading-relaxed text-fg-3">
        Logins never wait on this dashboard. Turn it off any time with <code className="mono rounded bg-subtle px-1 py-0.5 text-fg-2">cloud.enabled: false</code>.
      </p>
    </AuthLayout>
  );
}

export function Home() {
  const me = useMe();
  const { all } = useSearch({ from: "/" });
  if (me.isPending) return <div className="min-h-dvh bg-surface" data-shell />;
  const data = me.data;
  if (data && data.networks.length === 1 && !all) return <Navigate to="/n/$networkId" params={{ networkId: data.networks[0]!.id }} replace />;

  if (!data) {
    return (
      <AuthLayout aside={<ProductPreview />}>
        <AuthTitle description="Every connection your servers checked, who was refused and why.">Sign in</AuthTitle>
        <div className="mt-8"><SignIn next="/" /></div>
        <section aria-labelledby="linking" className="mt-10 border-t border-line pt-6">
          <h2 id="linking" className="text-sm font-semibold">Linking a server?</h2>
          <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-fg-2">
            Start it with Connection Guard 0.5 or newer. The console prints a link; open it and sign in. Lost the link? Run <code className="mono rounded bg-subtle px-1 py-0.5 text-fg">/cg cloud link</code>.
          </p>
        </section>
      </AuthLayout>
    );
  }
  if (data.networks.length === 0) return <Welcome name={data.user.name} />;

  return (
    <Shell>
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">Your networks</h1>
        <ul className="card mt-6 divide-y divide-line overflow-hidden">
          {data.networks.map((n) => (
            <li key={n.id}>
              <Link to="/n/$networkId" params={{ networkId: n.id }} className="flex items-center justify-between gap-3 px-5 py-4 no-underline transition-colors hover:bg-subtle">
                <div>
                  <p className="font-medium">{n.name}</p>
                  <p className="text-[0.8125rem] text-fg-3">{n.servers} {n.servers === 1 ? "server" : "servers"} · {n.role}</p>
                </div>
                <ChevronRight aria-hidden className="size-4 text-fg-3" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}
