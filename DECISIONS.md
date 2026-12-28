# Decisions

**A web app on the Home Screen, not an App Store app.** An installed iPhone app needs a paid Apple account or a new install every 7 days. A web app needs neither. The price: no Apple Health, no alerts while the phone is locked.

**Hosted on Cloudflare, at its own address.** On GitHub Pages every site of one account shares the same storage in the browser, so another site there could reach the workouts. A `workers.dev` address belongs to this app alone. The old address keeps running the last version from `docs`, unchanged, as a safety copy.

**Moving goes through a backup file.** A phone keeps data per address, so the new app starts empty. The file is counted before and after restoring, and the app says so if the numbers differ.

**The phone is the source, the server is optional.** All data is in the browser's own database on the phone, and every screen reads only that. Without a server configured, syncing doesn't exist in the app. Backups stay up to the user, and the app reminds them.

**Sync: one table, whole records, newest wins.** The server keeps every record as JSON with its kind, and a trigger ignores a change that's older than what's there. Two devices that changed the same workout don't get a merge of the two: the last change counts. Settings are merged field by field. Deleted records stay behind as a mark; the app has no right to delete rows. Only a photo's file is really removed, because a deleted photo shouldn't live on.

**A running workout doesn't sync.** It's sent after Finish, so two devices never fight over a set.

**Limits from a clinician: knowing beats not knowing.** Every limit has a version number. A change made by someone who saw the last version counts, stricter or looser, so an OK from the clinician sticks. Only when two devices changed the same version without knowing of each other, the stricter one counts until the user confirms which is right.

**Private parts stay out unless switched on.** Photos, body, health and rehab each have a switch. While one is off, pain and heart rate inside a workout are left out too, and a copy that comes back never erases them on the phone.

**One device, one account.** Signing in with another account is refused until the data on the device is deleted.

**Fitbit data straight from Google Health.** With the server, a small function keeps Google's long-term key where only it can read it, and hands out keys for one hour. The health data itself never passes through it. Without the server, the user signs in per hour with their own client ID. Neither key goes into a backup.

**The recovery card is the app's own comparison.** It shows sleep, HRV and resting heart rate next to the user's last 28 days and says so. It may say that a set less is fine; it never changes a workout. Sleep next to lifting only shows with at least 20 workouts, compares each lift with the user's own average around that time, and says that it proves nothing.

**Supersets are two exercises next to each other.** They share an id, and every change to a list tidies links that lost their other half. The rest starts after the second set, and is the longest of the two. Doing all sets of one exercise first still gives a rest in between. Imports with three or more keep the first two together.

**Estimated one-rep max: Epley, only up to 10 reps.** Above that the estimates drift too far apart to compare.

**Weekly sets: 10 to 20 per muscle as a starting point, editable.** Sets where a muscle only helps count as half. The sources are in `notes/evidence.md`.

**Suggestions never push.** The app suggests the next weight or reps, always says why, and never changes a plan by itself. A lighter week is suggested, not forced. Recovery numbers inform; they don't change workouts.

**Goals are per muscle.** Legs can be on strength while the upper body is on size. Suggestions, rep ranges and progress follow each muscle's own goal.

**Rehab limits come from the clinician only.** The app never invents one. Making a plan stricter is one tap. Allowing more, including pausing or finishing an active plan, needs "my clinician agreed" with a reason, and is kept in a history. Phases never move on by themselves. Left against right is shown without a pass or fail. Warnings stay until the user says they contacted their care team.

**Photos stay as they are.** They're made smaller, turned upright and stripped of hidden details such as location. The app doesn't judge bodies: the user picks what to bring up.

**One axis per chart, a table for every chart.** Colours aren't the only way to tell lines apart.
