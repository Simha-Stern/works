ALTER TABLE jobs
  ADD COLUMN hide_company_name boolean NOT NULL DEFAULT false,
  ADD COLUMN published_at timestamptz;

CREATE TABLE job_publication_idempotency (
  key varchar(128) PRIMARY KEY,
  request_hash varchar(64) NOT NULL,
  job_id uuid NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
