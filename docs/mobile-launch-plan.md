# REALITY OS Mobile Launch Plan (iOS + Android)

## Decision
Launch on both the Apple App Store and Google Play Store from one React Native + Expo mobile codebase. Keep the existing Next.js web application as the primary web experience and shared backend.

## Current architecture
- Web: Next.js 15, React 19, TypeScript.
- Backend: Supabase Auth, Postgres, Row Level Security, private Storage.
- AI: existing server-side comparison and AI worker routes; secrets remain server-side.
- Production web hosting: Vercel.
- Mobile app must use the existing authenticated Supabase backend and existing data model. Do not duplicate passport, evidence, or review records in a separate mobile database.

## Proposed repository layout
- `apps/mobile/` — Expo / React Native application.
- Existing Next.js application remains at repository root.
- Shared contracts/types can be extracted into `packages/shared/` only when useful; avoid premature restructuring.
- Native app calls existing secure backend APIs and Supabase with a public client key. Never embed Supabase service-role keys, Gemini keys, or cron secrets in the app.

## Release 1 — mobile MVP
1. Secure sign-in and session persistence using Supabase Auth.
2. Passport dashboard and search/list.
3. Create and edit a Reality Passport.
4. Capture photos/video from the device camera or choose existing media.
5. Upload evidence to the existing private Supabase Storage bucket with the same owner-scoped paths and metadata rules.
6. Observation timeline and evidence detail view.
7. AI condition comparison using the existing server-side API/worker; show pending, complete, and failed states clearly.
8. Reality Graph read/review experience where current backend support permits.
9. Privacy, sharing permissions, sign-out, and in-app account deletion.
10. Help, support contact, privacy policy, terms, and clear AI/professional-verification disclaimers.

## Native experience and trust requirements
- Build real mobile navigation and screens; do not submit a thin website wrapper.
- Use native camera/photo picker, upload progress, retry handling, and clear permission prompts.
- Private by default. Ask before sharing; show who can access shared records.
- Label user-submitted evidence, AI-generated observations, and professional attestations separately.
- Never describe AI output as an appraisal, inspection, safety certification, or proof of ownership.
- Preserve evidence integrity metadata and server-side authorization.
- Provide account deletion inside the app and document retention/deletion effects.
- Add crash/error monitoring and privacy-conscious analytics only after review of data collection disclosures.

## Subscriptions and payments
- Do not block the first technical prototype on billing.
- Finalize plans, entitlements, usage caps, and cost controls before charging customers.
- If digital subscription features are sold inside iOS/Android apps, implement the applicable Apple In-App Purchase and Google Play Billing requirements. Web checkout availability and permitted linking must be reviewed against each store's current rules.
- Keep entitlements enforced by the backend, not merely hidden in the UI.

## Build, test, and release
### Phase A — foundation
- Confirm legal publisher name, app name, support email, privacy policy URL, terms URL, and app identifiers.
- Confirm Apple Developer Program and Google Play Console account ownership/registration.
- Create Expo app under `apps/mobile/`; configure iOS bundle identifier and Android application ID.
- Configure development, preview/internal testing, and production build profiles.
- Connect Supabase auth, storage, and existing APIs without exposing server secrets.

### Phase B — MVP implementation
- Implement authentication and core passport/evidence flows.
- Add camera/media capture, upload retry/progress, timeline, and AI report status.
- Add in-app account deletion and privacy controls.
- Add accessible loading, empty, offline, and error states.

### Phase C — quality and security
- Test on real iPhone and Android devices, including camera permissions, large uploads, interrupted networks, expired sessions, and account deletion.
- Verify RLS and Storage policies using multiple test accounts.
- Confirm one user's passport/evidence cannot be accessed by another user.
- Verify AI worker/API authorization and rate limits.
- Prepare reviewer demo account or demo mode and complete review notes.

### Phase D — store submissions
- Build signed iOS and Android binaries with Expo cloud builds.
- Submit iOS to App Store Connect/TestFlight and Android to Google Play internal testing.
- Complete store descriptions, screenshots, privacy/data safety disclosures, age/content ratings, support details, and release notes.
- Resolve reviewer feedback; release both platforms when each is approved.
- Monitor crashes, support requests, retention, and subscription conversion after launch.

## Current store-policy checkpoints (recheck at submission)
- Apple requires complete, functional submissions, reviewer access to account-based features, and meaningful app functionality beyond a repackaged website. Apps supporting account creation must provide in-app account deletion.
- Google Play target API requirements change over time. As of the current published schedule, new apps and updates submitted from August 31, 2026 must target Android 16 / API 36 or higher.
- New personal Google Play developer accounts created after November 13, 2023 have a required testing process before production access.

## Explicit dependencies / owner actions
- The owner must enroll in or provide access to the Apple Developer Program and Google Play Console accounts. Do not ask the owner to share passwords or private signing keys in chat.
- The owner must confirm the legal publisher identity, support contact, public privacy/terms pages, and final app display name.
- Store approval and timing cannot be guaranteed.
- Developer account fees, applicable taxes, billing rules, and current policy details must be confirmed in the official portals before submission.

## First implementation milestone
Create the Expo project in `apps/mobile/`, establish Supabase authentication and session handling, and deliver a working internal Android/iOS build before implementing the complete feature set.
