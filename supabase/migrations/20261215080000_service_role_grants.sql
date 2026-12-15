-- Edge Functions use the service role. This project does not grant table privileges
-- to Data API roles automatically, so grant them explicitly (service role bypasses RLS).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- Leads inserted by authenticated staff (manual/import) need the code sequence.
grant usage, select on sequence public.lead_code_seq to authenticated;
