// The frame of the first-run pages: signing in, linking a server, the first welcome.
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LEGAL, useMe } from "./Shell.tsx";
import { Announcement } from "./Announcement.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { AccountButton } from "./Sidebar.tsx";

/**
 * The task on a clean sheet on the left; on wide screens, what it leads to on the right. One focused column on phones.
 * `width` is the task column: "sm" for a sign-in, "md" for a form.
 */
export function AuthLayout({ children, aside, width = "sm" }: { children: ReactNode; aside?: ReactNode; width?: "sm" | "md" }) {
  const me = useMe();
  return (
    <div className={`min-h-dvh bg-surface ${aside ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}`} data-shell>
      <div className="flex min-h-dvh flex-col">
        <Announcement />
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 px-6 sm:px-10">
          <Link to="/" className="whitespace-nowrap text-[0.9375rem] font-semibold tracking-[-0.01em] text-fg no-underline">Connection Guard</Link>
          {me.data ? <AccountButton me={me.data} compact /> : <ThemeToggle />}
        </header>
        <main className="flex flex-1 flex-col justify-center px-6 pb-12 pt-6 sm:px-10 lg:pb-16">
          <div className={`mx-auto w-full ${width === "md" ? "max-w-[30rem]" : "max-w-[23rem]"}`}>{children}</div>
        </main>
        <footer className="flex flex-wrap gap-x-4 gap-y-1 px-6 pb-6 text-[0.75rem] text-fg-3 sm:px-10">
          {LEGAL.map((l) => <a key={l.href} href={l.href} lang={l.lang} className="no-underline transition-colors hover:text-fg">{l.label}</a>)}
        </footer>
      </div>
      {aside && (
        <aside className="hidden border-l border-line bg-page lg:block">
          <div className="sticky top-0 flex h-dvh items-center justify-center overflow-hidden px-10 py-12 xl:px-20">
            <div className="w-full max-w-[30rem]">{aside}</div>
          </div>
        </aside>
      )}
    </div>
  );
}

/** One page heading for the first-run pages: a little larger than inside the dashboard, set tight. */
export function AuthTitle({ children, description }: { children: ReactNode; description?: ReactNode }) {
  return (
    <>
      <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-balance">{children}</h1>
      {description && <p className="mt-2 text-fg-2 text-pretty">{description}</p>}
    </>
  );
}
