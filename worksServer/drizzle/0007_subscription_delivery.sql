ALTER TYPE subscription_event_type ADD VALUE IF NOT EXISTS 'delivery_sent';
ALTER TYPE subscription_event_type ADD VALUE IF NOT EXISTS 'delivery_failed';
ALTER TYPE subscription_event_type ADD VALUE IF NOT EXISTS 'bounce';
ALTER TYPE subscription_event_type ADD VALUE IF NOT EXISTS 'complaint';
ALTER TYPE subscription_event_type ADD VALUE IF NOT EXISTS 'suppression_added';

CREATE TYPE delivery_status AS ENUM ('queued', 'sent', 'failed', 'suppressed');
CREATE TYPE suppression_reason AS ENUM ('unsubscribe', 'bounce', 'complaint', 'manual');

CREATE TABLE audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audience_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience_id uuid NOT NULL REFERENCES audiences(id) ON DELETE CASCADE,
  subscriber_id uuid NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (audience_id, subscriber_id)
);

CREATE TABLE suppressions (
  email_hash varchar(64) PRIMARY KEY,
  reason suppression_reason NOT NULL,
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id uuid NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  idempotency_key varchar(128) NOT NULL UNIQUE,
  frequency delivery_frequency NOT NULL,
  job_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  status delivery_status NOT NULL DEFAULT 'queued',
  provider_message_id varchar(240),
  attempt_count integer NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
