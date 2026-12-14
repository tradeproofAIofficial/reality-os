# REALITY OS

**A persistent intelligence and evidence-history layer for physical assets.**

REALITY OS gives vehicles, properties, equipment, inventory, and other physical assets a living record: observations, photos, documents, service history, project updates, condition changes, and authorized contributors.

Production: https://reality-os-rho.vercel.app

## Product direction

A Reality Passport is the durable record for one physical asset. It can hold:

- Owner-created asset details and observations.
- Photo and video evidence with SHA-256 integrity hashes.
- A chronological evidence and change history.
- AI-assisted visual comparisons with limitations and confidence estimates.
- Service records, project updates, milestones, and maintenance schedules.
- Explicit links between related assets, components, places, and events.
- Professional attestations with a separate reviewer workflow.

The long-term direction is a permissioned Reality Graph that connects assets and their histories without turning the product into an unrestricted public directory.

## Current product surfaces

| Area | Route | Purpose |
| --- | --- | --- |
| Main Reality Passport app | `/` | Assets, observations, evidence, comparisons, Reality Graph |
| Repair shop portal | `/shop` | Authorized vehicle service-history workflows |
| Repair shop team | `/shop/team` | Employee workspace and invitations |
| Repair shop pilot guide | `/shop/pilot` | Founding partner onboarding |
| Service history | `/service-history` | Vehicle service records |
| Construction portal | `/construction` | Authorized property project updates and evidence |
| Construction team | `/construction/team` | Company workspace and employee invitations |
| Construction milestones | `/construction/milestones` | Property project milestones |
| Property maintenance | `/construction/maintenance` | Recurring and one-time maintenance schedules |
| Owner property sharing | `/construction/share` | Property permissions, evidence history, reports, reminders |
| Construction pilot guide | `/construction/pilot` | VP Construction onboarding |
| Professional review | `/review` | Professional attestation review desk |\n| Bitcoin Market Desk | `/bitcoin` | Live BTC/USD tracker and heuristic 15-minute outlook |

## Founding partner pilots

### REALITY OS × Revline

A repair-shop workflow for owner-authorized vehicle passports, attributed service records, employee roles, and revocable access.

### REALITY OS × VP Construction

A property workflow for owner-authorized job-site access, project updates, photo/document evidence, milestones, and maintenance history.

**Permission principle:** company membership does not grant access to customer assets. The asset owner must explicitly authorize each vehicle or property. Access can be revoked, and inactive employees lose inherited workspace access.

## Trust and evidence model

REALITY OS distinguishes:

1. **Owner-submitted information** — entered by the asset owner.
2. **Contributor-submitted records** — attributed to an authorized shop or contractor account.
3. **AI-generated suggestions** — assistive analysis that may be incorrect.
4. **Professional attestations** — submitted credentials and findings that enter a separate review workflow.
5. **Verified review outcomes** — decisions made by an authorized reviewer and retained in the audit history.

An uploaded file's hash can help detect whether the stored file has changed. A hash does not prove who created the file, when the depicted event happened, ownership, or the truth of a claim.

AI output is not a vehicle diagnosis, building inspection, engineering assessment, appraisal, code-compliance determination, or safety certification. Contributor submissions are attributed records, not independent verification.

## Privacy and security principles

- Passports and evidence are private by default.
- Sharing is explicit, scoped to an individual asset, and revocable.
- Team membership alone never grants access to customer assets.
- Private Supabase Storage buckets hold evidence files.
- Row Level Security protects database records.
- Privileged database functions are not executable by anonymous users.
- Server-only service-role credentials must never be exposed to browser code.
- Maintenance notifications are owner-scoped; authenticated users can change only their read state.
- Invitation tokens are one-time, time-limited, and bound to the invited email.

Do not store passwords, door codes, payment-card data, or unnecessary sensitive personal information in asset records.

## Scheduled server jobs

Vercel production cron configuration:

- `/api/ai-worker` — daily at 12:00 UTC; processes queued AI comparison work.
- `/api/maintenance-reminders` — daily at 12:15 UTC; creates idempotent in-app notifications for due maintenance tasks.

Cron invocations require the server-side `CRON_SECRET`. The AI worker also supports authenticated user-triggered processing. Maintenance reminders are currently in-app only; email and SMS delivery are not configured.

## Required environment variables

Set these in Vercel as appropriate for production, preview, and development:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server-side only; never prefix with `NEXT_PUBLIC_`.
- `CRON_SECRET`
- `GEMINI_API_KEY` — visual comparison worker.

Some deployments may also use `AI_GATEWAY_API_KEY` for supported AI routes.

Never commit environment-variable values or API keys to Git.

## Local development

Requirements: Node.js and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Build verification:

```bash
npm run build
```

## Database migrations

SQL migrations are stored in `supabase/migrations/`. Apply them to the intended Supabase project before deploying code that depends on their schema.

Recent additions include repair-shop workspaces, owner-authorized vehicle access, construction workspaces, owner-authorized property access, construction evidence and milestones, maintenance schedules, in-app maintenance notifications, privileged-function execution hardening, asset-bound evidence policies, and private evidence-storage policy hardening.

## Current pilot boundaries

This is an early partner product, not a fully integrated enterprise property-management or repair-shop system. Third-party accounting, estimating, permitting, scheduling, e-signature, OEM data, and insurer integrations are not included unless separately implemented. Email/SMS notifications are not enabled. Human review remains necessary for important decisions.

## Visual identity

Royal blue, deep navy/black, and gold. The product should feel trustworthy, precise, and premium rather than speculative or crypto-centric.
