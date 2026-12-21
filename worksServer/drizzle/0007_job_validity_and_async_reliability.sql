CREATE TYPE async_task_type AS ENUM (
  'email_ingestion',
  'email_extraction',
  'job_publication',
  'job_expiry',
  'email_delivery',
  'retention_purge'
);

CREATE TYPE async_task_status AS ENUM (
  'pending',
  'running',
  'completed',
  'failed',
  'dead_letter'
);

ALTER TABLE jobs
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN expiry_policy varchar(80) NOT NULL DEFAULT 'application_deadline',
  ADD COLUMN expiry_notification_at timestamptz;

CREATE TABLE async_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type async_task_type NOT NULL,
  idempotency_key varchar(128) NOT NULL UNIQUE,
  priority integer NOT NULL DEFAULT 100,
  status async_task_status NOT NULL DEFAULT 'pending',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  available_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX async_tasks_ready_idx
  ON async_tasks(status, priority ASC, available_at ASC);

CREATE TABLE job_expiry_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  decision varchar(40) NOT NULL,
  reason text NOT NULL,
  expires_at timestamptz NOT NULL,
  actor_id varchar(240) NOT NULL,
  request_id varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE retention_policies (
  id varchar(80) PRIMARY KEY,
  retention_days integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX jobs_expires_at_idx ON jobs(expires_at);
