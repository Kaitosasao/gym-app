# Handoff: where the gym web app stands

Read this first when picking the work back up.

## State
All seven stages of the owner's plan are built. What's left needs the owner's accounts and iPhone.

- **Old app:** `docs`, live on GitHub Pages. Frozen. The owner's real workouts are in the installed copy, so it must never change.
- **New app:** built into `dist` (not in git) and published by Cloudflare from `main`, once the owner connects it.
- **Server:** `supabase/` has the tables, rules and the Fitbit function. Nothing is installed anywhere yet. Without `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` at build time the app doesn't show syncing.

**Tried here:** opening offline and moving 14 months of made-up data from the old build to the new one; syncing between a phone and a laptop with a stand-in server (`tools/fakeSupabase.ts`), including a pause, another account and the private groups; the server's rules and trigger on a real Postgres with a second user; the upgrade from database version 1; all changed screens at 320 and 1280 px.

**Never tried:** a real iPhone by us, the real Cloudflare address, a real Supabase project, a real Google sign-in or Fitbit account, a real Strong or Hevy export.

## What's next
1. Owner: connect Cloudflare, backup with photos in the old app, install the new one, restore, compare (README).
2. Owner: syncing and Fitbit (SETUP.md).
3. Fix what turns up on the real phone. Likely places: Google's sign-in opening Safari instead of the installed app, and Google Health's real answers.

## Commands
- `tests/server/run.sh`: the server's rules on a real Postgres. `node tools/fakeSupabase.ts 5799`: a stand-in server to try syncing
- `npm run check` (types, lint, tests), `npm run build`, `npm run dev`; in the browser console `await dev.seed({ months: 14, rehab: true })`

## Things not to forget
- The repository is public. Nothing personal in it: no names, no health details in code, commits or notes.
- Never change `name` in `wrangler.jsonc` or `DB_NAME` once the new app is installed: the data would seem gone.
- Never edit a database version that shipped (1 and 2), never remove a table or change its key.
- Every bug fix gets a test that failed before the fix.
- Look at changed screens at 320 px and at laptop width.
- Don't install Playwright again; use the preinstalled one. Stop only processes you started.
