# Handoff: where the gym web app stands

Read this first when picking the work back up.

## State
- Every basic feature is built: workouts, routines, programs, 267 exercises, history, progress, goals, body measurements and photos, rehab, Fitbit data through Google Health, backup, import.
- **Old app:** `docs`, live on GitHub Pages. Frozen. The owner's real workouts are in the installed copy, so it must never change.
- **New app:** built into `dist` (not in git) and published by Cloudflare from `main`. Not published yet: that needs the owner's name choice, the merge to `main` and their Cloudflare account.
- Tried in a browser against Cloudflare's own local server (`wrangler dev`): opening without internet twice, and moving 14 months of made-up data with photos from the old build to the new one. All 18 tables came out the same.
- Never tried: a real iPhone by us, a real Google account, a real Strong or Hevy export, the real Cloudflare address.

## The plan, one stage at a time
After each stage: stop, explain in plain words, give the owner an iPhone check of 5 minutes or less, and wait for their go.

1. **A safe new home (code done, move not done).** Left: confirm the name (`src/config.ts`, fixed once installed), merge, connect Cloudflare, backup with photos in the old app, install the new one, restore, compare.
2. **Fix what's wrong.** Unsaved edits, own exercise during a workout, assisted and bodyweight suggestions, volume per side, dumbbells per hand, loadable weights, smaller steps, main muscles, rehab limits for reps and copied or changed sets, start time after travelling, heart rate per set, deleting the Google key, 44 px targets, "New version" on Today, logging a past workout.
3. **Train my way.** Rotation with Skip, workouts per week, average sets per rotation, a maximum weight per exercise, starter routines, jumps and sprints with the user's own limits, "Keep it simple".
4. **Data ready for sync.** Last-changed times, deleted marks, all database use in `src/data`, rehab limits as separate records, merge rules, a tested upgrade with a backup first.
5. **Google sign-in and sync** with Supabase. The phone stays the source.
6. **Fitbit without signing in every hour**, through a small function that keeps the key.
7. **Simple supersets.**

## Commands
- `npm run check` (types, lint, tests), `npm run build`, `npm run dev`; in the browser console `await dev.seed({ months: 14, rehab: true })`

## Things not to forget
- The repository is public. Nothing personal in it: no names, no health details in code, commits or notes.
- Never change `name` in `wrangler.jsonc` or `DB_NAME` once the new app is installed: the data would seem gone.
- Never edit a database version that shipped, never remove a table or change its key.
- Every bug fix gets a test that failed before the fix.
- Look at changed screens at 320 px and at laptop width.
- Don't install Playwright again; use the preinstalled one. Stop only processes you started.
