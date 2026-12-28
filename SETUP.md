# Set up syncing and Fitbit

Do this on a computer, after the app itself is on your phone and your old workouts are in it. The app works fine without any of it. It's free. Budget about 45 minutes, once. The websites change their pages now and then, so a button may have a slightly different name.

**Keep secrets out of chats, notes and this repository.** The steps say where each one goes, and it goes nowhere else.

You need the address of your app. In this guide it's `https://gym-app.NAME.workers.dev`.

## Part 1: the server (Supabase)

1. On **supabase.com**, make a free account and a **new project** only for this app. Pick a region close to you. Let it make a database password, and keep that in your password manager.
2. Open **SQL Editor**. Open the file `supabase/migrations/0001_sync.sql` on GitHub, copy all of it, paste it and press **Run**. Then do the same with `0002_fitbit.sql`.
3. Open **Authentication → URL Configuration**. Put your app's address with a `/` at the end in **Site URL**, and also under **Redirect URLs**.
4. Open **Authentication → Sign In / Providers → Google**. Leave this page open: it shows a **Callback URL** that you need in part 2.

## Part 2: Google

Use the Google account your Fitbit data is in.

1. On **console.cloud.google.com**, make a **new project**. Any name.
2. **APIs & Services → Library**: search for **Google Health API** and press **Enable**.
3. **Google Auth Platform → Get started**: fill in a name and your email, and choose **External**.
4. **Data Access → Add or remove scopes**: paste the scopes. In the app you can copy them under **Body → Health → Connect Fitbit data**, step 4.
5. **Audience**: press **Publish app**, so it says **In production**. If it stays on *Testing*, Google ends the Fitbit connection after 7 days. You don't have to ask Google to check the app. It then shows a warning when you connect Fitbit, which is right: the app is yours, and Google hasn't looked at it.
6. **Clients → Create client → Web application**, name it `Sign in`. Under **Authorised redirect URIs**, paste the **Callback URL** from Supabase. Press **Create**. Copy the client ID and the client secret straight into the Google page in Supabase, switch Google on there, and save.
7. **Create client** again, **Web application**, name it `Fitbit`. Under **Authorised redirect URIs**, paste your app's address with the `/` at the end. Press **Create** and leave the window open for part 3.

## Part 3: the function that keeps the Fitbit key

1. In Supabase, open **Edge Functions → Secrets** and add three:
   - `FITBIT_CLIENT_ID`: the client ID of `Fitbit`
   - `FITBIT_CLIENT_SECRET`: the client secret of `Fitbit`
   - `APP_ORIGIN`: your app's address **without** the `/` at the end
2. **Edge Functions → Deploy a new function → Via Editor**. Name it exactly `fitbit`. Replace everything in the editor with the contents of `supabase/functions/fitbit/index.ts` from GitHub, and press **Deploy**.
3. In the settings of that function, switch **Verify JWT** off. The function checks for itself who is asking.

## Part 4: tell the app

1. In Supabase, open **Project Settings → API Keys** and find the **publishable** key. This one is made to be public. Never use the *secret* key here.
2. In Cloudflare, open your app, then **Settings → Build → Build variables and secrets**, and add two:
   - `VITE_SUPABASE_URL`: the project's address, `https://….supabase.co`
   - `VITE_SUPABASE_KEY`: the publishable key
3. Start a new build, under **Deployments** or with **Retry build**.
4. Open the app on your phone, tap **Update** when it offers the new version.

## Part 5: try it

1. **On your phone first**, because your workouts are there: **Settings → Sync → Sign in with Google → Start syncing**. It should say "The same on both sides", with your number of workouts.
2. Switch on photos, body, health and rehab only if you want those on the server too.
3. On your laptop, open the app's address and choose **My data is in my account**.
4. On your phone, **Body → Health**, tap **Connect**. Tick every box at Google.

Good to know: your phone has to sign in for each place separately, so an installed app and Safari are two devices. Anyone who knows the address can make an account of their own there, but can't see yours. When your friends have theirs, you can switch off new sign-ups in Supabase under **Authentication**.

## If something's wrong

| What you see | What to do |
|---|---|
| "Syncing is waiting" and the server isn't answering | Free projects pause when nobody uses them for a week. Open the project on supabase.com and restore it. Your workouts are safe on the phone, and sync by themselves afterwards. |
| Google says `redirect_uri_mismatch` | An address in part 2 isn't exactly the same. Check `https`, and the `/` at the end. |
| After signing in you're in Safari, not in the app | Copy the whole address from Safari and paste it under **Settings → Sync**. |
| Fitbit stops after 7 days | Google still has the project on *Testing*. See part 2, step 5. |
| "Doesn't know this address of the app" | `APP_ORIGIN` isn't right. No `/` at the end. |
