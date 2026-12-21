ALTER TABLE jobs
  ADD COLUMN tenant_id varchar(240) NOT NULL DEFAULT 'default',
  ADD COLUMN review_note text,
  ADD COLUMN review_requested_at timestamptz;

CREATE INDEX jobs_tenant_status_idx ON jobs (tenant_id, status);
