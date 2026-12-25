-- A password of its own for each service, where Supabase's own file gives one to all. Runs on an empty volume, and again after a restore.
-- the image logs every change of a role as a statement, its password and all
set log_statement = none;
\set rest `echo "$AUTHENTICATOR_PASSWORD"`
\set auth `echo "$AUTH_ADMIN_PASSWORD"`
\set storage `echo "$STORAGE_ADMIN_PASSWORD"`
ALTER USER authenticator WITH PASSWORD :'rest';
ALTER USER supabase_auth_admin WITH PASSWORD :'auth';
ALTER USER supabase_storage_admin WITH PASSWORD :'storage';
-- The image's own start gives the superuser its password after this file, in a session of its own: on a first start no
-- new session logs statements either. install.sh turns that on again once the database is up; a restore says `later`.
\if :{?later}
\else
alter database postgres set log_statement = none;
\endif
