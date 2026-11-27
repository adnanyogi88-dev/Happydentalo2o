# Happy Dental CRM

A multi-branch marketing attribution and clinic operations CRM for Happy Dental Clinic.

## Current scope

- Marketing lead tracking with first-touch and last-touch attribution fields
- Lead pipeline: new → contacted → follow-up → booked → checked-in → converted
- Branch-scoped access model
- Booking, visit, transaction and audit-log foundations
- React + TypeScript + Vite frontend
- Supabase Auth/Postgres backend
- Cloudflare Pages deployment target

## Development

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from a dedicated development Supabase project.
3. Install dependencies with `npm install`.
4. Start the app with `npm run dev`.
5. Run a production build with `npm run build`.

Without Supabase environment variables, the dashboard opens in preview mode with local sample data. Demo data is not persisted.

## Database

The initial schema is in `supabase/migrations/202611270001_initial_crm.sql`. Review and apply it only to a dedicated development project. Do not apply it to a production project before security review and testing.

## Cloudflare Pages

Build command: `npm run build`

Build output directory: `dist`

Set the two Vite Supabase environment variables in the Cloudflare Pages project settings. Only the publishable key belongs in frontend environment variables. Never expose a Supabase secret/service-role key in the browser.

## Privacy and security

This CRM is for marketing attribution and operational conversion tracking, not electronic medical records. Do not store diagnoses, clinical notes, treatment plans, or sensitive medical details here. Restrict personal contact data by role and branch, retain consent records, and follow applicable Indonesian personal-data requirements.

## Current implementation status

The initial UI is a frontend preview. Authentication, live database queries, public lead intake, WhatsApp verification, and transaction integrations are not yet enabled.
