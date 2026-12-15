# Measuring Connection Guard Intel on production logins

From plugin 0.7.1, network signals carry per prefix how Connection Guard Intel's answer compared with the other
detection services asked for the same login (`packages/protocol` `SignalPrefix`, columns `intel_*` in `network_signals`,
migration 0012). Only linked servers with `cloud.contribute-signals` on send them, and only after a sync reply with
`accept_intel_counts: true`. They are kept 7 days with the rest of the row and never published.

| Column | Counted when |
|---|---|
| `intel_vpn` | Intel said VPN. |
| `intel_confirmed` | ...and another voting service said VPN too. |
| `intel_only` | ...and the other voting services asked said clean, none VPN. |
| `intel_allowed_by_rule` | ...and an access rule (not geo-only) let the login in anyway. |
| `intel_missed` | Intel had no entry for the address (current lists), and another voting service said VPN. |
| `intel_missed_known` | Intel knew the address only as hosting or relay, or allowed it by its settings, and another voting service said VPN. |

Logins decided by the Tor exit list before Intel was asked, logins on servers with Intel off, and logins while Intel's
lists were missing or stale are not counted. A login answered from the plugin's cache carries the answers of the lookup that filled it
(up to 24 hours old by default), so an address Intel added since then can still count as missed for a while.

## What it measures

- **Share of VPN logins Intel finds**: `intel_vpn / (intel_vpn + intel_missed + intel_missed_known)`. VPN here means
  "Intel or another service said so", not the truth; the other services can be wrong too.
- **Data gaps vs. policy**: `intel_missed` are addresses Intel did not know; `intel_missed_known` are addresses Intel
  knew but deliberately does not block on its own (hosting, relay).
- **Possible false alarms**: `intel_only / (intel_only + intel_confirmed)`, from servers with parallel voting only. In the
  plugin's default failover order a service is asked only when Intel found nothing, so these two stay near zero there.
  On failover servers `intel_allowed_by_rule / intel_vpn` is the sign: an operator let an Intel VPN login in anyway.

## Query

Last 7 days, all networks, read-only:

```sql
SELECT COUNT(DISTINCT source) AS networks, SUM(intel_vpn) AS intel_vpn, SUM(intel_missed) AS missed,
  SUM(intel_missed_known) AS missed_known, SUM(intel_confirmed) AS confirmed, SUM(intel_only) AS only,
  SUM(intel_allowed_by_rule) AS allowed_by_rule
FROM network_signals
WHERE day >= (strftime('%s', 'now') / 86400 - 7) * 86400000
  AND intel_vpn + intel_missed + intel_missed_known > 0;
```

Group by `source` as well before reading a rate: a single network with a bot wave can dominate a week.
