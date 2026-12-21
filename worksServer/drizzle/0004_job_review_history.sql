CREATE TYPE job_history_action AS ENUM (
  'created',
  'updated',
  'status_changed',
  'deleted'
);

CREATE TABLE job_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  action job_history_action NOT NULL,
  actor_id varchar(240) NOT NULL,
  request_id varchar(128) NOT NULL,
  old_status job_status,
  new_status job_status,
  changes jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id varchar(240) NOT NULL,
  action varchar(120) NOT NULL,
  entity_type varchar(120) NOT NULL,
  entity_id varchar(240) NOT NULL,
  request_id varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX job_history_job_id_created_at_idx
  ON job_history (job_id, created_at DESC);
CREATE INDEX audit_logs_created_at_idx
  ON audit_logs (created_at DESC);
