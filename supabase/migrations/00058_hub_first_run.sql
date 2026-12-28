-- What the owner has already been shown: setup steps and tips. Kept here and
-- not in the browser, so the phone and the computer agree.
CREATE TABLE hub_seen (
  id text PRIMARY KEY CHECK (length(id) <= 60),
  at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hub_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hub_seen FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON hub_seen TO service_role;

-- A hub that already has agents is set up.
INSERT INTO hub_seen (id) SELECT 'setup' WHERE EXISTS (SELECT 1 FROM hub_agents);
