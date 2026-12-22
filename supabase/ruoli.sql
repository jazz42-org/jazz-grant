-- Alla prima accensione il ruolo del login prende la stessa password di Postgres.
\set pgpass `echo "$POSTGRES_PASSWORD"`
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
