-- How each space looks and behaves for the owner: colours, the words on the
-- buttons, what a card shows, reminders and saved messages. The app checks the
-- values and falls back to its defaults for any that are missing.
ALTER TABLE hub_spaces ADD COLUMN prefs jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(prefs) = 'object' AND pg_column_size(prefs) <= 8000);
