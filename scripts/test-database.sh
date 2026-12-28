#!/bin/sh
# Sets up an empty database from supabase/schema.sql and tests the rules in it.
#   DATABASE_URL=postgres://... sh scripts/test-database.sh
set -e
cd "$(dirname "$0")/.."
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }
# What Supabase already has in a new project.
run <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
SQL
run -f supabase/schema.sql
for t in supabase/tests/*.sql; do run -f "$t"; done
open=$(run -Atc "SELECT string_agg(relname, ', ') FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity")
[ -z "$open" ] || { echo "No row-level security on: $open"; exit 1; }
echo "Every table has row-level security."
