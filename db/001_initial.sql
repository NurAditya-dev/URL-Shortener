CREATE TABLE IF NOT EXISTS urls (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    short_code varchar(10) COLLATE "C" UNIQUE NOT NULL,
    original_url text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz
);

CREATE TABLE IF NOT EXISTS clicks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id uuid UNIQUE NOT NULL,
    short_code varchar(10) COLLATE "C" NOT NULL REFERENCES urls(short_code),
    clicked_at timestamptz NOT NULL,
    ip_address inet NOT NULL,
    country varchar(50) NOT NULL,
    device_type varchar(20) NOT NULL,
    browser varchar(50) NOT NULL
);

CREATE INDEX IF NOT EXISTS clicks_code_time ON clicks (short_code, clicked_at);
