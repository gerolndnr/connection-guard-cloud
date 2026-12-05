---
version: 1
slug: "apps-web"
primary_target: "apps/web"
related_targets: []
---

# Surface: Connection Guard Cloud dashboard (apps/web)

Mode: Operate. Audience: hobby admin of a small Minecraft server (see PRODUCT.md). Job: link a server in under two minutes; on every visit answer "is everything OK?" and then "who was refused, and why?".

Surfaces: `/` (sign-in, first welcome, network list), `/link/:code`, `/account`; sign-in, linking, joining by invitation and the first welcome share the split first-run frame (task left, product preview or server summary right); inside a network: `/n/:id` overview, `/register` decisions with filters and the "why" sheet, `/insights`, `/players`, `/settings` (servers list and one server's settings), `/setup`, `/rules` (access rules), `/team`, `/alerts`, `/activity`, `/data`. The old `/n/:id/network` page redirects to `/rules`.

## Direction contract

THESIS: The category standard, played straight at Vercel's craft level: a calm, precise, monochrome product with one emerald accent, where status reads before numbers. Replaces the rejected "Gate Register" ledger world entirely.

OWN-WORLD: Neutral grayscale on white (light) and #0a0a0a (dark); 1px hairline borders, 8px card radius, 6px controls. Emerald is the only brand color (primary actions, focus, "admitted" marks, healthy status). Status: red for refused, amber for would-refuse/attention, all with icon and label. Geist Sans for UI, Geist Mono for IPs, UUIDs, numbers in tables. No logo; wordmark only.

STORY: Open overview, read the status line ("All systems normal" or what needs attention), scan the four KPI cards and the chart, check the latest decisions, open one to see why. The OBSERVE→ENFORCE step is a clear, quiet callout.

FIRST VIEWPORT (since the December 2026 sidebar rework): fixed left sidebar with wordmark, network switcher, grouped navigation (Overview, Decisions, Insights · Protection: Servers, Access rules · Network: Team, Alerts, Activity, Data) and the account button. Page header with title, status line, server scope select and range segmented control. One needs-attention card (also carrying first-run setup: "not set up yet" with Start setup, missing API key), a four-up KPI strip (Checked, Refused, Would refuse or Errors, VPN rate), the full-width chart, then Recent refusals beside Servers, then Providers, Decisions by reason and Top countries.

FORM: Canon (standing exit taken in plain words by the owner on 2026-10-03), reference product Vercel. No seed key.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
