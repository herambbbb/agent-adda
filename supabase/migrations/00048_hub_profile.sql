-- What every agent should know about the owner: background, goals, limits.
-- Only the owner writes it. Every saved version is kept; the newest is in use.
CREATE TABLE hub_profile (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  body        text NOT NULL CHECK (char_length(body) <= 20000),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE hub_profile ENABLE ROW LEVEL SECURITY;
CREATE POLICY "hub_profile_admin_read" ON hub_profile FOR SELECT USING (public.is_admin());

REVOKE ALL ON hub_profile FROM anon, authenticated;
GRANT SELECT, INSERT ON hub_profile TO service_role;
