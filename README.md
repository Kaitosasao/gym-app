# Gym app

A gym log for your own iPhone. No App Store, no ads, no cost. Everything you log is saved on your phone and works without internet. If you want, it also syncs with your laptop through your own free server.

## Put it on your iPhone

1. Open the app's address in **Safari** on your iPhone. It ends in `workers.dev`; Cloudflare shows it after the first publish.
2. Tap **Share → Add to Home Screen → Add**. Do this before you log anything: Safari and the Home Screen app keep separate data.
3. Open it from your Home Screen.

It works without internet after the first time you open it. The page itself is public, but it's an empty app. Nothing you log is uploaded unless you set up syncing and sign in.

### Coming from the old address

The app used to live on GitHub Pages. That copy still works and is left exactly as it was. To move: finish any running workout there, make a backup **with photos switched on**, then choose **I have a backup** in the new app. Compare the number of workouts and photos in both. From then on, log only in the new app, and keep the old one as a safety copy.

## Publish it (once)

In Cloudflare: **Workers & Pages → Create application**, connect this repository, and use `npm run build` as build command and `npx wrangler deploy` as deploy command. The project name has to be `gym-app`, as in `wrangler.jsonc`. Every push to `main` then publishes by itself. Never change that name later: the data on a phone belongs to the address.

## Get your old workouts in

**Settings → Import from another app.** Export a CSV from Strong or Hevy, save it to Files, and choose it there. Nothing is saved until you've seen what's in it.

## Sync your phone and laptop

Optional. `SETUP.md` has every step. Workouts, routines, exercises, goals and settings sync; photos, body, health and rehab only after you switch each one on. Until it's set up, the app doesn't show it.

## Fitbit data

**Body → Health → Connect Fitbit data** shows every step, with copy buttons. It takes about 15 minutes, once, and is easiest on a computer. That way Google asks you to sign in again now and then, because the app only gets access for an hour at a time. With the server from `SETUP.md` you connect once, and the app gets new data by itself when you open it.

## Make backups

Without syncing there's no copy anywhere else: if you delete the app or lose the phone, the data is gone. With syncing you still need backups, because a mistake syncs too. **Settings → Backup** saves one file with everything, photos too; keep it in iCloud Drive. After a restore it shows how many workouts, sets and photos there are, so you can check that nothing is missing. The app reminds you.

## What it can't do

- Alert you when the phone is locked or you're in another app. The rest timer beeps and keeps the screen on while the app is open.
- Beep when the phone is on silent.
- Update by itself in the background. Open it with internet now and then.
- Tell from your heart rate how close to failure you were. No watch can; you type in how many reps you had left.

It doesn't replace a doctor or physiotherapist. The rehab part only keeps to the limits you type in.

## For developers

```
npm install
npm run dev      # then, in the console: await dev.seed({ months: 6, rehab: true })
npm run check    # types, lint, tests
npm run build    # writes dist, which Cloudflare publishes
tests/server/run.sh   # tries the server's rules on a real Postgres
```

`ARCHITECTURE.md` explains how the code is laid out, `DECISIONS.md` why things are the way they are.
