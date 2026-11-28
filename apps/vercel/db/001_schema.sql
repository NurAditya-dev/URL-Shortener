BEGIN;
CREATE SCHEMA IF NOT EXISTS pintas_web;
CREATE TABLE IF NOT EXISTS pintas_web.urls (
  short_code varchar(10) COLLATE "C" PRIMARY KEY CHECK (short_code ~ '^[A-Za-z0-9]{1,10}$'),
  original_url text NOT NULL CHECK (length(original_url) <= 2048 AND original_url ~ '^https?://'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);
CREATE TABLE IF NOT EXISTS pintas_web.clicks (
  event_id uuid PRIMARY KEY,
  short_code varchar(10) COLLATE "C" NOT NULL REFERENCES pintas_web.urls(short_code),
  clicked_at timestamptz NOT NULL,
  ip_hash text CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  country varchar(7) NOT NULL,
  device_type varchar(20) NOT NULL,
  browser varchar(50) NOT NULL
);
CREATE INDEX IF NOT EXISTS clicks_link_time ON pintas_web.clicks (short_code, clicked_at);
COMMIT;
