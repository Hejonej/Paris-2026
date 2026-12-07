# Afield · Universal Share Inbox MVP

Branch: `feature/universal-share-inbox-mvp` (based on `feature/live-replanning-mvp`).
Does **not** modify `main` or the Cloudflare web app.

## Implemented source-first capture

- Chapters → **내 보관함**, available even without a trip.
- Paste a URL or note; item is stored independently in AsyncStorage key `afield:share-inbox:v1`.
- If a native share intent arrives, bridge it into the same inbox; avoid duplicates by exact normalized URL.
- View original URL, assign to one of the existing trips or leave unassigned, delete with confirmation.
- No trip itinerary, saved place, MUST, existing trip AsyncStorage key or AI plan is mutated.
- Shared URL does NOT mean we can scrape an Instagram/Xiaohongshu post, read a Reel, or identify/verify addresses.
- Shared attachments are **not copied into persistent app storage**: the inbox warns that their original bytes were not preserved. This build intentionally accepts text/URL only from OS share sheet.
- Max 1,000 items, no network upload, failed reads stop writes and errors are shown.

## Native build integration status

We wired `expo-share-intent` (SDK 54 compatibility series v5) and `expo-linking` in `package.json`, added plugin configuration to `app.json`, and bridged incoming text/URLs in `src/shareBridge.tsx`.

**This PR is a draft integration, not a working signed iPhone binary.**
- Expo Go does NOT install share-extension native code. Use a custom development build.
- The existing `package-lock.json` has NOT been regenerated for the two new native dependencies, because npm registry access was unavailable. **Do not run `npm ci` for this branch** until the lockfile is regenerated and committed.
- On a Mac with npm internet access: run `npm install` from `afield-mobile` (not `npm ci`) and commit the generated `package-lock.json`.
- SDK 54 `expo-share-intent` 5.x may require the upstream `xcode+3.0.1.patch` and `patch-package` postinstall step. Follow upstream installation instructions and verify native prebuild before treating the iOS target as functional. Avoid blind patches to other package versions.
- The provisional bundle identifiers `com.hejonej.afield.dev` are **not** final release credentials. Confirm with the account owner before production provisioning.
- Run `npx expo prebuild --clean` only on a clean development checkout after preserving local changes. Test via `npx expo run:ios` / a signed development build; Android requires its own native build.
- Sharing through the native target opens the Afield main app rather than a custom panel inside the originating social app. Returning to the original social app is not implemented.
- The iPhone's share menu may expose Afield depending on the app-provided payload and native extension activation rules. Verify with Instagram, Xiaohongshu and Safari separately.

## Validation checklist
1. `npm install` (regenerate lockfile), resolve patch according to upstream docs.
2. `npm run typecheck && npm test`.
3. `npx expo install --check` and iOS/Android native build.
4. Launch installed native app, check Chapters → 내 보관함 and paste a URL.
5. Share Safari URL to Afield and verify item appears once; share same URL twice.
6. Share from Instagram/Xiaohongshu. If the platform sends only a URL, it should be saved as URL **without inventing extracted places**.
7. Assign to a trip, reopen app, confirm persistence. Verify unrelated trip itinerary and Live Replanning unchanged.
8. Cancel/defer, offline mode, invalid URL, persistence failure, large input, and cold-start share.
9. Share image/video: because media receipt is out of scope, ensure source files are not falsely shown as imported.

## Follow-up P1
- Reliable image/video copy into app document storage with file limits, consent and cleanup.
- OCR/transcription and multi-place extraction from user-provided media.
- Source review queue: captured post → candidate locations → location confirmation → optional trip wishlist; never push straight into itinerary.
- Native share save-and-dismiss experience and optional multi-device sync.

References:
- https://github.com/achorein/expo-share-intent (SDK54 v5 installation / Expo Go limitations)
- https://docs.expo.dev/versions/latest/sdk/sharing/
