# REALITY OS Mobile

Cross-platform iOS and Android app built with Expo / React Native. It uses the existing REALITY OS Supabase project and the private `reality-evidence` storage bucket.

## Configure
1. Copy `.env.example` to `.env`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` using the existing Supabase project values. These are public client credentials; never add service-role keys, Gemini keys, or cron secrets.
3. Install dependencies with `npm install`.
4. Start with `npx expo start`.

## Internal builds
Install EAS CLI, sign in to the Expo account, then run:
- `eas build --platform android --profile preview`
- `eas build --platform ios --profile preview`

For store builds use the production profile. Store submission requires the owner's Apple Developer and Google Play Console accounts and their own review/approval.

## App identifiers
- iOS: `com.tradeproofai.realityos`
- Android: `com.tradeproofai.realityos`

Confirm the publisher has rights to use these identifiers before the first store submission. Do not share account passwords or signing credentials in chat.

## MVP scope
- Supabase email magic-link sign-in.
- Create and list Reality Passports.
- Record observations and notes.
- Select photo/video evidence and upload it to the user's private storage path.
- Save evidence metadata and SHA-256 digest.
- View observation history and signed evidence previews.

The app distinguishes user-submitted evidence from AI output and professional attestations. A file hash detects later changes to the uploaded bytes; it does not prove original capture time, location, authorship, or ownership.
