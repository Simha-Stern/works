CREATE TYPE email_processing_status AS ENUM (
  'received',
  'processing',
  'processed',
  'unsupported',
  'failed'
);

CREATE TYPE email_attachment_status AS ENUM (
  'received',
  'processing',
  'processed',
  'rejected',
  'failed'
);

CREATE TABLE email_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  aliases jsonb NOT NULL DEFAULT '[]'::jsonb,
  sender_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES email_sources(id),
  idempotency_key varchar(128) NOT NULL UNIQUE,
  message_id varchar(998) NOT NULL UNIQUE,
  from_address varchar(320),
  forwarded_address varchar(320),
  subject varchar(998),
  received_at timestamptz NOT NULL,
  original_received_at timestamptz,
  thread_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  headers jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_mime_sha256 varchar(64) NOT NULL,
  raw_mime_size integer NOT NULL CHECK (raw_mime_size >= 0),
  raw_mime_storage_key text NOT NULL,
  processing_status email_processing_status NOT NULL DEFAULT 'received',
  processing_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE email_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  file_name varchar(255) NOT NULL,
  mime_type varchar(255),
  detected_mime_type varchar(255),
  size_bytes integer NOT NULL CHECK (size_bytes >= 0),
  sha256 varchar(64) NOT NULL,
  storage_key text NOT NULL,
  status email_attachment_status NOT NULL DEFAULT 'received',
  processing_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX emails_source_id_idx ON emails (source_id);
CREATE INDEX emails_received_at_idx ON emails (received_at DESC);
CREATE INDEX email_attachments_email_id_idx ON email_attachments (email_id);
