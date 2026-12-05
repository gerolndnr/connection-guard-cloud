// The page grammar every dashboard page shares: one header, one card header, one server scope control.
import type { ReactNode } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronLeft, ChevronsUpDown } from "lucide-react";
import type { Install } from "../api.ts";
import { serverName } from "../format.ts";

/** Title, one line of context and the page's controls. Every page starts with it, at the same place. */
export function PageHeader({ title, description, actions, back }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode;
  /** A way up for pages one level down, such as one server's settings. */
  back?: { label: string; to: string; params?: Record<string, string>; search?: Record<string, unknown> } | undefined;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {back && (
          <Link to={back.to as never} params={back.params as never} search={(back.search ?? {}) as never}
            className="-ml-1 mb-2 inline-flex items-center gap-0.5 rounded-md px-1 text-[0.8125rem] text-fg-3 no-underline transition-colors hover:text-fg">
            <ChevronLeft aria-hidden className="size-3.5" />{back.label}
          </Link>
        )}
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-balance">{title}</h1>
        {description && <div className="mt-1 max-w-[68ch] text-fg-2 text-pretty">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A card with the one header style used on every page: title, optional line of help, actions on the right. */
export function Panel({ id, title, description, actions, footer, children, className = "" }: {
  id?: string; title?: ReactNode; description?: ReactNode; actions?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section id={id} aria-labelledby={title && id ? `${id}-h` : undefined} className={`card scroll-mt-20 overflow-hidden ${className}`}>
      {title && <PanelHead id={id ? `${id}-h` : undefined} title={title} description={description} actions={actions} />}
      {children}
      {footer && <div className="border-t border-line bg-page/50 px-5 py-2.5 text-[0.75rem] text-fg-3">{footer}</div>}
    </section>
  );
}

export function PanelHead({ id, title, description, actions }: { id?: string | undefined; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
      <div className="min-w-0">
        <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">{title}</h2>
        {description && <p className="mt-0.5 max-w-prose text-[0.8125rem] leading-relaxed text-fg-2">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3 text-[0.8125rem] text-fg-3">{actions}</div>}
    </div>
  );
}

/** Which servers a page shows: all of them or one. Kept in the URL, so it follows the operator from page to page. */
export function ScopeSelect({ installs }: { installs: Install[] }) {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { server?: string };
  if (installs.length < 2) return null;
  return (
    <label className="relative">
      <span className="sr-only">Servers shown</span>
      <select
        value={search.server ?? ""}
        onChange={(e) => navigate({ to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, server: e.target.value || undefined }) } as never)}
        className="h-[2.125rem] max-w-[12rem] cursor-pointer appearance-none truncate rounded-lg border border-line bg-surface pl-3 pr-8 text-[0.8125rem] font-medium text-fg transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
      >
        <option value="">All {installs.length} servers</option>
        {installs.map((i) => <option key={i.id} value={i.id}>{serverName(i)}</option>)}
      </select>
      <ChevronsUpDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" />
    </label>
  );
}

/** Narrow pages (forms, lists of settings) keep the same left edge as wide ones and stop at a readable width. */
export function Narrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`max-w-[48rem] ${className}`}>{children}</div>;
}
