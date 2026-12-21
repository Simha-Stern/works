CREATE TYPE extraction_status AS ENUM (
  'pending',
  'processed',
  'unsupported',
  'failed'
);

CREATE TABLE extraction_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  provider varchar(160) NOT NULL,
  model_version varchar(160) NOT NULL,
  prompt_version varchar(80) NOT NULL,
  status extraction_status NOT NULL DEFAULT 'pending',
  input_language varchar(16),
  result_json jsonb,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_ms integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE extracted_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES extraction_attempts(id) ON DELETE CASCADE,
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  title varchar(240),
  company_name varchar(240),
  role varchar(240),
  description text,
  category varchar(160),
  subcategory varchar(160),
  job_type varchar(120),
  employment_scope varchar(120),
  locations jsonb NOT NULL DEFAULT '[]'::jsonb,
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  application_methods jsonb NOT NULL DEFAULT '[]'::jsonb,
  salary_min integer,
  salary_max integer,
  salary_currency varchar(3),
  salary_unit varchar(80),
  original_publication_date timestamptz,
  application_deadline timestamptz,
  field_sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  duplicate_of_id uuid REFERENCES extracted_jobs(id),
  duplicate_confidence integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX extraction_attempts_email_id_idx ON extraction_attempts(email_id);
CREATE INDEX extraction_attempts_started_at_idx ON extraction_attempts(started_at DESC);
CREATE INDEX extracted_jobs_attempt_id_idx ON extracted_jobs(attempt_id);
CREATE INDEX extracted_jobs_email_id_idx ON extracted_jobs(email_id);
