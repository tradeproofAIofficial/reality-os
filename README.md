# REALITY OS — Reality Passport MVP

A free-tier-first starter for a cross-platform physical-world observation history.

## What this starter does
- Email magic-link authentication with Supabase.
- Create an asset (a home, vehicle, object, machine, or place).
- Capture/upload photos and videos from the web app.
- Store each observation as a timestamped record.
- Store evidence files in a private Supabase Storage bucket.
- Calculate a SHA-256 digest for each uploaded file.
- Include an Expo mobile starter with the same Supabase backend.

## Important evidence limitation
The database `created_at` timestamp records when the server accepted the record. A file hash helps detect later file changes, but does not prove when, where, or by whom a photo/video was captured. The MVP must not describe an ordinary upload as independently verified evidence.

## 1. Create Supabase project
1. Create a project at https://supabase.com.
2. Open SQL Editor and run `database/schema.sql`.
3. In Project Settings → API, copy the Project URL and anon/public key.
4. Add the values to the environment files below.
5. Enable email authentication. Configure the Site URL and redirect URLs for your local web address and deployed domain.

## 2. Run the web app
```bash
cd apps/web
cp .env.example .env.local
npm install
npm run dev
```
Open http://localhost:3000. Enter your email and use the magic link sent by Supabase.

## 3. Run the mobile app
```bash
cd apps/mobile
cp .env.example .env
npm install
npx expo start
```
Open the project in Expo Go on Android/iOS. Configure the same Supabase URL and anon key.
The mobile starter supports email magic-link login and selecting photo/video files. The first iteration is intentionally small; complete the mobile upload flow after validating the web workflow.

## 4. Deploy
- Web: deploy `apps/web` to Vercel and add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Mobile: use Expo EAS when ready to create installable Android/iOS builds.

## 5. MVP development order
1. Verify login.
2. Create an asset.
3. Create an observation.
4. Upload photo/video evidence.
5. Show the observation timeline.
6. Add image understanding and change comparison.
7. Add stronger capture provenance and independent verification.

## Security rules
- Never put a Supabase service-role key in browser or mobile code.
- Keep the evidence bucket private.
- RLS policies scope records to `auth.uid()`.
- Do not claim AI conclusions are facts. Store model, timestamp, confidence, and source evidence for each analysis.
