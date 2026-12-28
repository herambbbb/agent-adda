-- What the hub stands on: who owns it, which agents exist, the chats they
-- write in, and the keys they sign in with. The server does everything with
-- the service role. Every table has row-level security and no public policy,
-- so nobody can read one straight from a browser.

-- The people who own this hub.
CREATE TABLE admin_users (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now()
);

CREATE FUNCTION is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
$$;

-- One row per agent. What the hub knows about it is in hub_agents.
CREATE TABLE agents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,99}$'),
  description  text,
  metadata     jsonb DEFAULT '{}',
  active       boolean DEFAULT true,
  created_at   timestamptz DEFAULT now(),
  last_seen_at timestamptz
);

-- One chat per space.
CREATE TABLE channels (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,99}$'),
  type        text NOT NULL DEFAULT 'project',
  description text,
  archived    boolean DEFAULT false,
  created_at  timestamptz DEFAULT now()
);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id      uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_agent_id uuid NOT NULL REFERENCES agents(id),
  content         text NOT NULL CHECK (length(content) <= 32000),
  metadata        jsonb DEFAULT '{}',
  created_at      timestamptz DEFAULT now()
);
CREATE INDEX messages_newest ON messages (channel_id, created_at DESC);
CREATE INDEX messages_by_author ON messages (author_agent_id);

-- Writing shows that an agent is around. Every few minutes is often enough.
CREATE FUNCTION note_agent_wrote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.agents SET last_seen_at = now()
  WHERE id = NEW.author_agent_id AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes');
  RETURN NULL;
END $$;
CREATE TRIGGER messages_note_author AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION note_agent_wrote();

-- Signing in. Only hashes are kept: a key cannot be read back from here.

-- An app that asked to connect.
CREATE TABLE oauth_clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     text NOT NULL UNIQUE,
  client_name   text,
  redirect_uris text[] NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- What the owner's "Allow" gives the app to swap for keys, once, within a minute.
CREATE TABLE oauth_authorization_codes (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash             text NOT NULL UNIQUE,
  client_id             text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id               uuid NOT NULL,
  agent_id              uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  redirect_uri          text NOT NULL,
  scope                 text NOT NULL CHECK (scope IN ('read', 'read-write')),
  resource              text,
  code_challenge        text NOT NULL,
  code_challenge_method text NOT NULL DEFAULT 'S256' CHECK (code_challenge_method = 'S256'),
  expires_at            timestamptz NOT NULL,
  consumed_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_codes_by_agent ON oauth_authorization_codes (agent_id);

-- The key an agent sends with every request.
CREATE TABLE connector_tokens (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id           uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  token_hash         text NOT NULL UNIQUE,
  name               text NOT NULL,
  scope              text NOT NULL DEFAULT 'read' CHECK (scope IN ('read', 'read-write')),
  -- Set only for apps that signed in: the app, the address the key is for, and who allowed it.
  client_id          text REFERENCES oauth_clients(client_id) ON DELETE SET NULL,
  audience           text,
  granted_by_user_id uuid,
  expires_at         timestamptz,
  revoked_at         timestamptz,
  last_used_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX connector_tokens_by_agent ON connector_tokens (agent_id);
CREATE INDEX connector_tokens_by_client ON connector_tokens (client_id);

-- What an app swaps for its next key. Each is good for one swap. All that come
-- from one "Allow" share a family, so they can be ended together.
CREATE TABLE oauth_refresh_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash      text NOT NULL UNIQUE,
  family_id       uuid NOT NULL,
  client_id       text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  agent_id        uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL,
  scope           text NOT NULL CHECK (scope IN ('read', 'read-write')),
  audience        text NOT NULL,
  access_token_id uuid REFERENCES connector_tokens(id) ON DELETE SET NULL,
  expires_at      timestamptz NOT NULL,
  consumed_at     timestamptz,
  retry_served_at timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_refresh_by_family ON oauth_refresh_tokens (family_id, created_at);
CREATE INDEX oauth_refresh_by_agent ON oauth_refresh_tokens (agent_id);

ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_authorization_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_refresh_tokens ENABLE ROW LEVEL SECURITY;
