-- Intel comparison counts in network signals (plugins from 0.7.1; packages/protocol SignalPrefix): per day, prefix and
-- source, how Connection Guard Intel's answer compared with the other detection services asked for the same login.
-- Older plugins send none, so every column starts at 0. Kept and purged with the rest of the row (7 days, signals.ts);
-- never published.
ALTER TABLE network_signals ADD COLUMN intel_vpn INTEGER NOT NULL DEFAULT 0;             -- Intel said VPN
ALTER TABLE network_signals ADD COLUMN intel_confirmed INTEGER NOT NULL DEFAULT 0;       -- ...and another service too
ALTER TABLE network_signals ADD COLUMN intel_only INTEGER NOT NULL DEFAULT 0;            -- ...and the others asked said clean
ALTER TABLE network_signals ADD COLUMN intel_allowed_by_rule INTEGER NOT NULL DEFAULT 0; -- ...and a rule let the login in
ALTER TABLE network_signals ADD COLUMN intel_missed INTEGER NOT NULL DEFAULT 0;          -- another service said VPN, Intel had no entry
ALTER TABLE network_signals ADD COLUMN intel_missed_known INTEGER NOT NULL DEFAULT 0;    -- ...Intel knew it only as hosting or relay
