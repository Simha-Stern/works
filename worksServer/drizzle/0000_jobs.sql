CREATE TYPE job_status AS ENUM (
  'new',
  'pending_review',
  'needs_correction',
  'approved',
  'published',
  'rejected',
  'closed',
  'expired'
);

CREATE TYPE job_visibility AS ENUM ('public', 'members', 'targeted');

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(240) NOT NULL,
  company_name varchar(240),
  description text,
  role varchar(240),
  original_publication_date date,
  application_deadline date,
  category varchar(160),
  subcategory varchar(160),
  job_type varchar(120),
  seniority varchar(120),
  locations jsonb NOT NULL DEFAULT '[]'::jsonb,
  employment_scope varchar(120),
  working_hours varchar(240),
  working_days jsonb NOT NULL DEFAULT '[]'::jsonb,
  employment_type varchar(120),
  conditions text,
  salary_min double precision,
  salary_max double precision,
  salary_currency varchar(3),
  salary_unit varchar(80),
  salary_original_text varchar(1000),
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  application_methods jsonb NOT NULL DEFAULT '[]'::jsonb,
  responsibilities text,
  employees_needed integer CHECK (employees_needed IS NULL OR employees_needed >= 1),
  start_date date,
  notes text,
  field_sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  audience_group_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  email_distribution_enabled boolean NOT NULL DEFAULT false,
  status job_status NOT NULL DEFAULT 'new',
  visibility job_visibility NOT NULL DEFAULT 'members',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jobs_salary_range CHECK (
    salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max
  ),
  CONSTRAINT jobs_salary_currency_unit CHECK (
    (salary_min IS NULL AND salary_max IS NULL)
    OR (salary_currency IS NOT NULL AND salary_unit IS NOT NULL)
  )
);

CREATE INDEX jobs_status_idx ON jobs (status);
CREATE INDEX jobs_visibility_idx ON jobs (visibility);
CREATE INDEX jobs_created_at_idx ON jobs (created_at DESC);

CREATE TABLE idempotency_keys (
  key varchar(128) PRIMARY KEY,
  request_hash varchar(64) NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
