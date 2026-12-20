-- Connection-probe records (Velocity plugins from 0.7.1, linked servers with cloud.contribute-probe-records on): the
-- records themselves are gzip JSONL objects in R2 (binding PROBE_RECORDS); this table indexes them, so a retried batch
-- is stored once, a network's records per day stay under the limit, the export finds the objects and deleting a
-- network removes them (probe-records.ts). Numbered 0013 because 0012 is taken by the Intel quality counters (PR #32).
CREATE TABLE probe_record_batches (
  install_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  network_id TEXT NOT NULL,
  day INTEGER NOT NULL,              -- start of the UTC day it arrived, ms
  received_at INTEGER NOT NULL,
  records INTEGER NOT NULL,
  object_key TEXT NOT NULL,
  PRIMARY KEY (install_id, batch_id)
) WITHOUT ROWID;
CREATE INDEX probe_record_batches_day ON probe_record_batches (day, network_id);
CREATE INDEX probe_record_batches_network ON probe_record_batches (network_id);
