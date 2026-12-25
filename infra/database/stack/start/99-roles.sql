-- A password of its own for each service, where Supabase's own file gives one to all. Runs once, on an empty volume.
\set rest `echo "$AUTHENTICATOR_PASSWORD"`
\set auth `echo "$AUTH_ADMIN_PASSWORD"`
\set storage `echo "$STORAGE_ADMIN_PASSWORD"`
ALTER USER authenticator WITH PASSWORD :'rest';
ALTER USER supabase_auth_admin WITH PASSWORD :'auth';
ALTER USER supabase_storage_admin WITH PASSWORD :'storage';
