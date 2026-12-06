# Afield · Live Replanning MVP (2026-12-06)

This change lives on `feature/live-replanning-mvp`, based on `feature/afield-mobile-shell`. It does **not** change `main` or Cloudflare backend.

## What works
- In the **일정** screen, eligible unvisited/unlocked locations now expose **못 가게 됐어요 · 다시 배치**.
- Tap to open the existing `replan` flow preselected for that specific place.
- Select **빠르게 빈 시간 찾기 · 오프라인 가능** for a deterministic, local candidate in the **remaining dates only**.
- Existing visit records, reservations/anchored items, MUST, linked journal entries and prior days are not rewritten.
- Time slot conflicts are checked by the existing `moveToDate` and `validateEdit`. Calendar preference considers original time, day load and distance in days. This is **not** geo/route optimization.
- User must separately press **이 임시 재배치 적용**; existing `applyManualEdit` rejects stale versions, persists via existing storage and supports Undo in the itinerary.
- The existing network-assisted AI flow remains available for multiple places and more complete replanning.

## Explicit limitations
- No real-time opening hours/booking checks and no verified route times for the offline fallback. It MUST NOT be described as a fully optimized itinerary.
- Not yet implemented: `이번 여행 포기` status/archiving, offline sync across devices, weather-aware replanning, proactive monitoring.
- QA code was added, but full npm typecheck/test/iPhone verification is not established in this change. Run checks before merging.
- Quick fallback chooses ONE place at a time; use existing AI replan for multiple places.

## Local validation on Mac
```bash
cd afield-mobile
npm ci --cache "$PWD/.npm-cache"
npm run typecheck
npm test
npx expo install --check
npm run start -- --clear
```
On Expo Go, open a trip with at least two days and a verified, unvisited, unlocked place. Tap **못 가게 됐어요 · 다시 배치** → **빠르게 빈 시간 찾기** → review → apply → test undo. Test with no network, a MUST, a visited place, no remaining day, and an occupied target day. Never use a real itinerary as first QA without backing up the existing app data.
