-- Explicit Data API grants for the Happy Dental CRM.
-- Access is restricted to authenticated users and remains subject to RLS.
-- No anonymous access or delete privileges are granted.

grant usage on schema public to authenticated;
grant usage on type public.staff_role, public.lead_status to authenticated;

grant select on public.branches, public.user_profiles, public.marketing_sources,
  public.campaigns, public.leads, public.lead_events, public.appointments,
  public.visits, public.transactions, public.audit_logs to authenticated;

grant insert on public.leads, public.lead_events, public.appointments,
  public.visits, public.transactions to authenticated;

grant update on public.leads to authenticated;
