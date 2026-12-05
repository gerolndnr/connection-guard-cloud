import { Link } from "@tanstack/react-router";
import type { Me } from "../api.ts";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { AccountButton } from "./Sidebar.tsx";

/** The slim bar of pages outside a network: wordmark, then theme (signed out) or the account menu (signed in). */
export function TopNav({ me }: { me?: Me | undefined }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75">
      <div className="page flex h-14 max-w-3xl items-center gap-3">
        <Link to="/" className="whitespace-nowrap text-[0.9375rem] font-semibold tracking-[-0.01em] text-fg no-underline">Connection Guard</Link>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {me ? <AccountButton me={me} compact /> : <ThemeToggle />}
        </div>
      </div>
    </header>
  );
}
