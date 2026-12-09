# REALITY OS — Architecture and Product Roadmap

**Vision:** A universal, permission-based intelligence layer for the physical world. REALITY OS gives physical assets persistent identities, records evidence-backed events over time, connects related objects and places, and lets people and software ask questions about documented reality.

**Business objective:** Ship a useful product that individuals and small businesses will pay for early, while keeping the data model and APIs capable of growing into a cross-organization network.

## Product principles

1. **Evidence before claims.** Preserve original evidence and distinguish user statements, AI suggestions, professional inspections, and independently verified records.
2. **History is append-only.** Observations and evidence are not silently overwritten. Corrections and disputes become new events.
3. **Portable identity.** An asset identity must not depend on a particular manufacturer, app, or owner.
4. **Permission by default.** Private passports remain private. Sharing is explicit, scoped, revocable, and auditable.
5. **AI is an assistant, not an authority.** AI findings include evidence references, uncertainty, model/version, and limitations. Humans can confirm, reject, or dispute them.
6. **No false proof.** A file hash verifies that a stored file has not changed since hashing; it does not prove when, where, or by whom it was captured, ownership, or the cause of a change.
7. **Build in layers.** Do not introduce blockchain, global surveillance, or complex infrastructure before a real customer need justifies them.

## System architecture

### Current MVP foundation

- Next.js 15 app deployed on Vercel.
- Supabase Auth for user sign-in.
- Supabase Postgres with row-level security.
- Private Supabase Storage bucket for photo/video evidence.
- Assets, observations, evidence_files, and change_events tables.
- SHA-256 file digests and server receipt timestamps.
- Gemini vision comparison through a server-side Next.js route.
- Automatic comparison currently initiated by the client after an observation upload.

### Target logical modules

1. **Identity & Passport Service**
   - Create and resolve universal asset IDs.
   - Maintain asset type, labels, aliases, and identifiers such as QR/NFC tags, serial numbers, VINs, or model numbers when supplied.
   - Keep REALITY OS IDs stable when an asset changes owner.

2. **Capture & Evidence Service**
   - Accept photos, videos, documents, receipts, inspection reports, and structured observations.
   - Store original files privately, calculate content digests, and record server receipt time.
   - Keep capture time/location as user/device-provided metadata with an explicit trust level; never imply it is independently verified by default.

3. **Event & History Service**
   - Record observations, maintenance, repairs, transfers, inspections, condition changes, disputes, and other lifecycle events.
   - Use append-only event records and correction/supersession links rather than silently rewriting history.

4. **AI Intelligence Service**
   - Run visual comparisons, document extraction, summarization, question answering, and eventually risk forecasts.
   - Save each AI run with model name/version, prompt/template version, input evidence IDs, output, limitations, and status.
   - Keep AI findings separate from human-confirmed facts.
   - Require human review for consequential claims and recommendations.

5. **Reality Graph Service**
   - Connect assets, components, locations, organizations, people/roles, service events, and evidence.
   - Store typed, permission-controlled relationships (for example: component-of, installed-at, serviced-by, located-at, transferred-to).
   - Start with relational Postgres tables; add graph infrastructure only when query scale or complexity proves it is necessary.

6. **Trust & Sharing Service**
   - Provide private-by-default passports, time-limited share links, role-based access, revocation, and audit logs.
   - Represent source/provenance classes: owner-submitted, contributor-submitted, professional-attested, organization-imported, and independently verified.
   - A verification badge must state exactly what was checked and by whom.

7. **Agent & Notification Service**
   - Monitor opted-in assets for new observations, due maintenance, incomplete records, and review requests.
   - Deliver alerts only from explicit rules and user permissions.
   - Agents cannot independently assert facts or modify evidence.

8. **Developer Platform**
   - Versioned API, webhooks, scoped API keys, integration permissions, rate limits, and audit trails.
   - Enable businesses and third-party apps to create observations and retrieve authorized passport history.

## Recommended deployment architecture

### Now: keep the stack simple

- **Frontend:** existing Next.js app on Vercel.
- **API:** Next.js Route Handlers for authenticated synchronous operations.
- **Identity/database/storage:** existing Supabase services and RLS.
- **AI:** Gemini accessed only from server routes; never expose the API key in browser code.
- **Background work:** initially a database-backed job table plus a server-side worker/cron processor if available in the current plan. Move to durable queues/workflows when retries, volume, and long-running jobs justify it.
- **Observability:** structured job states, safe error messages, request IDs, usage/cost counters, and no secret or private image logging.

### Later, when usage justifies it

- Durable queue/workflow for AI analysis and document extraction.
- Separate services only where scaling or independent deployment requires them.
- Vector search for semantic retrieval over user-authorized documents and event summaries.
- Analytics warehouse for aggregate business insights, with privacy protections.
- Public API and webhooks for partner integrations.

## Data model evolution

Keep existing tables and add these incrementally:

| Table | Purpose |
| --- | --- |
| organizations | Business accounts and workspaces |
| organization_members | Memberships and roles |
| asset_identifiers | QR/NFC codes, serials, external identifiers |
| asset_relationships | Typed links between assets, components, places, and organizations |
| asset_events | General append-only lifecycle event stream |
| documents | Document metadata linked to assets/events |
| document_extractions | AI-extracted fields with source page/region and confidence |
| ai_analysis_jobs | Queued, retryable AI work and job state |
| ai_findings | Individual AI findings linked to evidence and analysis run |
| evidence_attestations | Who attested to what, their role, and verification method |
| passport_shares | Scoped, expiring, revocable sharing grants |
| audit_events | Access, sharing, transfer, and administrative audit trail |
| maintenance_tasks | Reminders, schedules, and follow-up actions |
| api_keys / webhook_endpoints | Future developer and partner access |

Use UUID primary keys, created_at, explicit owner_id or organization scope, foreign keys, indexes, and RLS. Do not add every table in one migration. Introduce them only with the feature that needs them.

## Critical next engineering milestone: reliable automatic intelligence

The current automatic AI comparison is initiated in the browser after an upload. This is suitable for a prototype but can fail if the browser closes, the network drops, or the model quota is exhausted.

Replace it with a durable job flow:

1. Save the observation and all evidence metadata.
2. Create an ai_analysis_jobs row for the new observation and its prior comparable observation.
3. Return success to the user immediately; show the job as queued.
4. A server-side worker claims the job and calls the Gemini endpoint.
5. Save the complete model output and evidence references.
6. Mark the job completed, failed, or awaiting retry; use idempotency to prevent duplicate reports.
7. Notify/refresh the passport UI.
8. Let the user review, confirm, reject, or dispute each finding.

If the worker cannot be deployed reliably on the current free-tier setup, retain a manual “Run AI review” fallback and clearly show job status rather than pretending a background job ran.

## Product roadmap: build for revenue and the long-term network

### Phase 1 — Reliable Reality Passport (next)
- Make automatic AI review durable and retryable.
- Add an AI assistant that answers questions using only the selected passport's authorized records.
- Add evidence-linked citations inside answers (observation date, file, and record).
- Add clear confidence, limitations, and human review controls.
- Fix schema consistency: allowed change_events.status values must include actual application statuses or, preferably, store AI analysis in dedicated tables.
- Add basic usage limits and error/usage tracking.

### Phase 2 — Documents and useful workflows
- Upload receipts, invoices, warranties, service records, manuals, and inspection reports.
- Extract structured dates, vendors, costs, parts, and recommendations.
- Link extracted facts to their exact source document and page.
- Generate a downloadable/shareable asset history report.
- Add maintenance reminders and follow-up tasks.

### Phase 3 — QR identity and sharing
- Generate a unique QR code for each passport.
- Scan to open a controlled passport view or submit a contribution request.
- Add time-limited read-only share links and owner-controlled contributor invitations.
- Add ownership transfer with explicit acceptance; preserve historical records and show who contributed each event.

### Phase 4 — Small-business product
- Organization workspaces, member roles, asset assignment, bulk import, and activity feed.
- Start with one vertical where the product solves an expensive problem: remodeling/construction equipment and property condition records are a practical pilot.
- Offer team subscriptions, report packages, and paid storage/AI usage tiers.
- Measure repeat usage and willingness to pay before expanding verticals.

### Phase 5 — Reality Graph and partner network
- Connect assets to components, places, service providers, and lifecycle events.
- Publish versioned APIs and webhooks with strict scopes.
- Let partner organizations contribute signed/attested records.
- Support cross-owner continuity through consent-based transfer and contribution requests.
- Add aggregate insights only with explicit privacy controls and appropriate consent.

### Phase 6 — Predictive and autonomous intelligence
- Build risk indicators from longitudinal evidence, maintenance history, and validated outcomes.
- Present predictions as risk estimates with rationale and uncertainty, not guaranteed forecasts.
- Allow users to opt into monitoring agents and define exactly what they may inspect or alert on.
- Validate performance against real outcomes before marketing predictive capabilities.

## Early revenue model

- **Free:** a small number of personal passports, limited evidence storage, basic history.
- **Plus:** more passports/storage, advanced AI reviews, document extraction, reports, and reminders.
- **Business:** per-seat or per-asset workspace pricing, team permissions, bulk tools, audit trail, and branded reports.
- **API/Partner:** usage-based access for approved integrations after the API and permission model are mature.

Avoid charging for a feature before its cost and customer value are measured. Track AI calls, file storage, bandwidth, and support burden from the beginning.

## First 30-day execution plan

1. Audit and stabilize current production build and database schema.
2. Move automatic AI analysis into a retryable server-side job flow.
3. Add the Reality Assistant for questions about one passport, with links back to source records.
4. Add a basic document upload and extraction workflow.
5. Build a clean shareable passport report.
6. Test with real assets and one small-business workflow; interview potential paying users and measure repeat usage.

## Product boundaries and risks

- Do not claim the platform can prove ownership, capture time, location, causation, or authenticity from a hash or AI result.
- Do not silently merge conflicting contributor records. Preserve source, timestamp, and dispute state.
- Do not expose private passports in search or public graphs.
- Do not build a token/blockchain into the MVP. Revisit only if multiple independent organizations need shared governance or tamper-evident cross-organization attestations that a conventional signed audit log cannot adequately provide.
- Do not market AI outputs as professional inspections, safety certifications, insurance determinations, or appraisals.

## Definition of success

The next milestone is successful when a user can add an observation, close the app, return later, see a completed AI review, ask a question about the passport, and trace the answer to the exact evidence and event records that support it. A small business should then be able to use the same workflow across multiple assets and pay for the time and recordkeeping value it creates.
