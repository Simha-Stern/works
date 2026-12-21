CREATE TYPE subscriber_status AS ENUM ('pending', 'active', 'unsubscribed');
CREATE TYPE delivery_frequency AS ENUM ('immediate', 'daily', 'weekly');
CREATE TYPE subscription_event_type AS ENUM (
  'consent_granted',
  'consent_revoked',
  'verification_sent',
  'verified',
  'preferences_updated',
  'unsubscribed'
);

CREATE TABLE subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(320) NOT NULL UNIQUE,
  status subscriber_status NOT NULL DEFAULT 'pending',
  consent_granted boolean NOT NULL DEFAULT false,
  consent_text_version varchar(80),
  consented_at timestamptz,
  verification_token_hash varchar(64),
  verification_sent_at timestamptz,
  verified_at timestamptz,
  manage_token_hash varchar(64) NOT NULL,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id uuid NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  event_type subscription_event_type NOT NULL,
  consent_text_version varchar(80),
  source_ip_hash varchar(64),
  user_agent varchar(500),
  request_id varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
