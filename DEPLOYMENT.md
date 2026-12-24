# Deploying eyelevel

eyelevel is an Expo Router app. The web build consists of:

- **Pre-rendered pages + client bundle** (`npm run build:web` → `dist/client`, `dist/server`; it runs `npx expo export -p web` and writes the pages' Content-Security-Policy)
- **API routes** (`app/api/*+api.ts`) — the server-side TMDB proxy. They run on the server only and are where the TMDB key lives.
- **Firebase Auth + Cloud Firestore** for accounts and data (project `eyelevel-2025`). Access control is enforced by `firestore.rules`.

Any host that can run the Expo server output works. The repo ships ready-to-use configuration for **Vercel** (recommended, free tier, deploys on every git push) and a **Dockerfile** for container hosts (Render, Fly.io, Railway, Google Cloud Run, a VPS…).

---

## 1. Prerequisites (one-time)

| You need | Where to get it |
| --- | --- |
| Firebase project with Auth + Firestore | <https://console.firebase.google.com> (the repo is linked to `eyelevel-2025` in `.firebaserc`) |
| TMDB API key (v3) **or** API Read Access Token (v4) | <https://www.themoviedb.org/settings/api> |
| A host | Vercel account connected to GitHub, or any Docker/Node host |

### 1.1 Firebase console

1. **Authentication → Sign-in method** → enable **Email/Password** and **Google**. The web app shows "Continue with Google" by default; GitHub and Facebook need the extra setup in [1.5](#15-turn-on-github-and-facebook-sign-in). `EXPO_PUBLIC_SIGN_IN_PROVIDERS` chooses which of the three the site offers.
   Enable **Anonymous** too: it lets people join a round of Swipe together with just a first name. The rules keep those guests to rounds. Without it, joining or starting a round without an account asks people to sign in.
2. **Firestore Database** → create the database in **production mode** if it doesn't exist yet.
3. **Project settings → General → Your apps** → add a **Web app** if there is none, and copy its config values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
4. **Authentication → Settings → Authorized domains** → add your production domain (e.g. `eyelevel.vercel.app`). Required for Google, GitHub and Facebook sign-in and for password-reset links that return to the app.
5. Restrict the API key, and optionally turn on App Check: see [1.3](#13-restrict-the-firebase-api-key-and-enable-app-check).

### 1.2 Publish Firestore security rules and indexes

GitHub Actions publishes `firestore.rules` and `firestore.indexes.json` for you (`.github/workflows/firestore-rules.yml`, *Publish Firestore rules*). Whenever either file changes on `master`, or when you choose **Run workflow** on the Actions tab, it runs the rules tests, shows what changed and waits for your approval. Once you approve, it signs in to Google without a stored key and publishes both files.

**Approving.** GitHub notifies you by email, and in the GitHub app if you use it. Open the run and read the summary (the rules diff for a push), then choose **Review deployments**, tick *firestore-rules* and choose **Approve and deploy**. If you reject it, the live rules stay as they are.

#### One-time setup

1. **Google's side**, in [Google Cloud Shell](https://shell.cloud.google.com/?show=terminal), signed in with the Google account that owns the Firebase project. There's nothing to install:

   ```bash
   git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
   bash eyelevel/scripts/setup-rules-deploy.sh
   ```

   (If you've cloned it before, the first line brings that copy up to date instead.)

   The script creates a service account, `github-firestore-rules`, that can change Firestore rules and indexes and nothing else: it can't read or write any data. It lets GitHub jobs act as that account only if they run in this repository's *firestore-rules* environment, on `master`. No key is created. At the end it prints your project number. It's safe to run again.

2. **GitHub's side.** Go to Settings → [Environments](https://github.com/JonathanJiWu/eyelevel/settings/environments) → *New environment* and name it `firestore-rules`. Then set:
   - **Required reviewers**: add yourself. Leave *Prevent self-review* off, or you couldn't approve your own changes.
   - **Deployment branches and tags**: choose *Selected branches and tags* and add `master`.
   - **Environment variables**: add `GCP_PROJECT_NUMBER`, set to the number the script printed.

3. On the Actions tab, choose *Publish Firestore rules* → **Run workflow** (on `master`), then approve the run. That publishes whatever is waiting.

New permissions can take a few minutes to reach Google's servers. If the first run fails with a permission error, run it again five minutes later. A fork changes the project and repository names at the top of the workflow and of the script.

#### Publishing by hand

The workflow runs the same command you can run yourself, from any machine where you can log in to Firebase (Cloud Shell included):

```bash
npx firebase-tools@15.37.0 login
```

```bash
npm run deploy:firestore -- --project eyelevel-2025
```

For the rules alone, you can also paste `firestore.rules` into the Firebase console (*Firestore Database* → *Rules* → *Publish*).

#### What gets published

This publishes `firestore.rules` and `firestore.indexes.json`: composite indexes for people search, for friends reading a diary (logs marked *Friends*, newest first) and for the comments on your logs; one for finding a person's comments across diaries (used when deleting an account); and indexing exemptions for the shared-index maps, friends' activity, review text and likes. **Rules are the authorization layer — deploy them before (or together with) the app.** Index builds can take a few minutes; until they finish, people search, friends' diaries and *Likes & comments* return an error.

Swipe together needs them as well, for the `swipes` rounds. Until they're published, starting or joining a round says swiping together isn't switched on yet. Closed rounds are deleted by a job every night (see [1.6](#16-delete-closed-rounds-every-night)), not by Firestore's own TTL deletion, which only works on projects with billing turned on.

Send a list needs them too, for `sends`, their `pickers` and `removed` people, the `collection` marker on lists and `users/{uid}/dismissed`; the indexes are a collection-group index on `pickers` (`sendOwner` + `done`, for the sender's finished picks) and field exemptions on `pickers.uid` and `pickers.expiresAt` (a person's own picks, for account deletion, and the nightly clean-up). The website deploys when this merges, before the rules are published, and publishing waits for your approval of the *Publish Firestore rules* run ([1.2](#12-publish-firestore-security-rules-and-indexes)). Until then, *Send* says "Sending lists is coming soon" instead of failing, and nothing else changes. Expired picks and closed sends are deleted by the nightly job too (see [1.6](#16-delete-closed-rounds-every-night)).

**Publish Send a list's indexes first, and let them build, before the rules.** The run publishes both at once, and while the `pickers` indexes build, their queries fail: a sender's app that's open stops listening for finished picks until eyelevel is opened again, so their collections wait, and an account deleted meanwhile leaves its picks in others' sends until they expire (30 or 90 days). So before approving the run that brings Send a list, publish the indexes on their own, from a machine logged in to Firebase ([Publishing by hand](#publishing-by-hand)):

```bash
npx firebase-tools@15.37.0 deploy --only firestore:indexes --project eyelevel-2025
```

Then wait until the Firebase console (*Firestore Database* → *Indexes*, both the *Composite* and the *Single field* tabs) shows the `pickers` index and exemptions as *Enabled*, and only then approve the run. Publishing the indexes again with it changes nothing.

**Known issue: Android 1.2.2 after the publish.** The 1.2.2 app knows nothing of collections: it shows them as plain lists, which count toward its 50-list limit, and deleting one there writes no `dismissed` note, so a sender's copy deleted in 1.2.2 can come back (made again by 1.2.3 or the website from the finished pick, which lasts 90 days). Updating to 1.2.3 is the fix; there's no code change for it.

The app checks whether the published rules include the diary. If they don't yet, it keeps everything else working and says the diary, friends' activity and importing aren't available yet.

Finding friends you know (Friends → *Add friends* → *Email or contacts*, or *GitHub*) needs the rules too: the `findBy` lookup entries and the *Let friends find me* setting. Until they're published, the Friends tab doesn't ask whether people want to be found and says looking up friends isn't available yet (invite links still work); the profile switch says the same. Signing up works either way: it doesn't ask, and the Friends tab asks the first time it's opened.

> Existing data is safe: the rules only *restrict* access. Legacy v1 documents (`users/{uid}` with `watchlist`, `name`, `friends`) are kept as-is and migrated on the user's next sign-in (see [Data migration](#data-migration)).

### 1.3 Restrict the Firebase API key and enable App Check

The Firebase web config, API key included, ships in every browser bundle and is in this repository's early git history. That is expected (a Firebase web API key identifies the project; it isn't a password, and data access is enforced by `firestore.rules`), but an **unrestricted** key can be used from anywhere to call every API enabled in the project, for example to create accounts in bulk or burn quota. Restricting the key is the fix. Rewriting git history would not help: the key has been public, and clones keep it.

**Restrict the key** (Google Cloud console, a few minutes):

1. Open <https://console.cloud.google.com/apis/credentials?project=eyelevel-2025> and select the key whose value equals `EXPO_PUBLIC_FIREBASE_API_KEY` (usually "Browser key (auto created by Firebase)").
2. **Application restrictions → Websites**, add:
   - `https://<your-domain>/*` (each production domain)
   - `https://eyelevel-2025.firebaseapp.com/*` (Firebase's sign-in handler, used by Google, GitHub and Facebook sign-in)
   - optional: `https://*.vercel.app/*` for preview deployments, `http://localhost:8081/*` for local development
3. **API restrictions → Restrict key**, select: *Identity Toolkit API*, *Token Service API* and *Cloud Firestore API*, plus *Firebase App Check API* if you use App Check.
4. **Save.** Restrictions take up to ~5 minutes to apply. Then check sign-in, search and saving a movie on the live site.

Native builds: the JS SDK on iOS/Android sends no browser referrer, so a website-restricted key rejects their requests. Create a second key with API restrictions only (step 3) for native builds, and use it there: in the EAS build environment, or as the `EXPO_PUBLIC_FIREBASE_API_KEY` secret for [Android releases on GitHub](#android-releases-on-github). An *Android apps* restriction doesn't work either: the JS SDK doesn't identify the app to Google.

To **rotate** the key instead (optional): create a new browser key, restrict it as above, set `EXPO_PUBLIC_FIREBASE_API_KEY` to it, redeploy, check the site, then delete the old key.

**App Check (optional, web):** proves requests come from your site, not a script reusing the key.

1. Create a reCAPTCHA v3 key at <https://www.google.com/recaptcha/admin> (type *Score based (v3)*, domains: your production domains).
2. Firebase console → **App Check → Apps** → your web app → **reCAPTCHA** → paste the reCAPTCHA *secret* key → Save.
3. Set `EXPO_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` to the reCAPTCHA *site* key and redeploy (the build adds reCAPTCHA's origins to the Content-Security-Policy automatically).
4. Watch **App Check → APIs** for a few days. When almost all requests are verified, press **Enforce** for Cloud Firestore and Authentication. Enforcement also blocks clients without App Check: the native apps (they have no attestation provider yet) and local development without a debug token (`EXPO_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN`, registered under *App Check → Manage debug tokens*).

### 1.4 Make yourself an editor (Editor's Choice)

Editor's Choice lists are written and published on the site, at `/editor`, by accounts listed in the `editors` collection. No one can add themselves from the app. The site owner adds editors in the Firebase console:

1. Publish the current rules first (section 1.2). Older rules know nothing about Editor's Choice: the shelf stays empty and the editor's desk can't check access.
2. Sign in to the live site with the account that should become an editor, and open `/editor`. The page shows **This account's ID**. Copy it.
3. Firebase console → **Firestore Database → Data** → **Start collection** → Collection ID `editors`.
4. **Document ID**: paste the account's ID. Add one field, for example `name` (string) with the editor's name, and **Save**.
5. Back on `/editor`, the editor's desk opens by itself. Choose **Create draft** on *World War II in Cinema* or *The Coming-of-Age Canon*, or start a **New list**. Review it and **Publish**: the list appears at the top of Discover and in the Editor's Choice tab for everyone.

To remove an editor, delete their document in `editors`. Their access ends at once; the lists they published stay up.

### 1.5 Turn on GitHub and Facebook sign-in

The sign-in and sign-up pages offer **Continue with GitHub** and **Continue with Facebook** once two things are true: the provider is enabled in Firebase, and it is listed in `EXPO_PUBLIC_SIGN_IN_PROVIDERS`. Do them in that order. A button for a provider Firebase doesn't know yet shows an error.

Both sites ask for Firebase's callback URL. You can copy it from the Firebase console when you add the provider (**Authentication → Sign-in method → Add new provider**); for this project it is:

```text
https://eyelevel-2025.firebaseapp.com/__/auth/handler
```

**GitHub**

1. Open <https://github.com/settings/applications/new> (GitHub → Settings → Developer settings → OAuth Apps → New OAuth App).
2. **Application name** `eyelevel`, **Homepage URL** your site (e.g. `https://eyelevel-pi.vercel.app`), **Authorization callback URL** the Firebase callback URL above. **Register application.**
3. Copy the **Client ID**, then **Generate a new client secret** and copy it. Keep the secret out of the repository and chat; it goes only into Firebase.
4. Firebase console → **Authentication → Sign-in method → Add new provider → GitHub** → **Enable**, paste the Client ID and Client secret → **Save**.

**Facebook**

1. Open <https://developers.facebook.com/apps> → **Create app**. Choose the use case for **Facebook Login** (authenticate users and request their data), and name the app `eyelevel`.
2. **App settings → Basic**: copy the **App ID** and **App secret**. Set **Privacy Policy URL** and **User data deletion → Data deletion instructions URL** to `https://<your-domain>/privacy` (the site's privacy page explains how to delete an account), add a contact email, an app icon and a category, and **Save changes**.
3. In the Facebook Login settings (under **Use cases → Customize**, or **Facebook Login → Settings**), add the Firebase callback URL to **Valid OAuth Redirect URIs** and save. Check that the **email** permission is included next to **public_profile**.
4. Firebase console → **Authentication → Sign-in method → Add new provider → Facebook** → **Enable**, paste the App ID and App secret → **Save**.
5. Back in the Meta dashboard, publish the app (switch it from **Development** to **Live**). Until then, only people with a role on the app can sign in with Facebook.

**Then** set `EXPO_PUBLIC_SIGN_IN_PROVIDERS` to `google,github,facebook` in Vercel (**Settings → Environment Variables**, Production) and redeploy. The app and its Content-Security-Policy both read it at build time.

With GitHub on, the website also offers Friends → *Add friends* → *GitHub*, the people you follow there: it connects GitHub to the member's account (a GitHub sign-in window) and reads who they follow from `api.github.com` in their browser, which the Content-Security-Policy then allows. Follows are public, so the OAuth app needs no extra permissions. Members who let friends find them can also be found by their connected GitHub account.

**Accounts that share an email address.** Keep **Authentication → Settings → User account linking** on *Link accounts that use the same email* (the default). Someone who signs in with GitHub or Facebook using an email that already has an eyelevel account is asked to sign in the way they did before; the app then connects GitHub or Facebook to that account, and either works from then on.

---

### 1.6 Delete closed rounds every night

A round of Swipe together closes a day after it starts. GitHub Actions deletes closed rounds, with everyone's swipes in them, every night (`.github/workflows/rounds-cleanup.yml`, *Delete closed rounds*, which runs `scripts/cleanup-rounds.js`). The same run deletes People nearby beacons left behind (someone closed the page instead of stopping: any not refreshed for ten minutes); its query needs the `beacons.updatedAt` index in `firestore.indexes.json`, so until rules publishing has published that, the run leaves a warning about them and carries on. The same run deletes sent lists' leftovers: picks past their expiry (30 days from starting, or 90 from finishing), then sends that are closed (past their 30 days, or stopped) with no picks left, each after the people the sender removed from it. Its queries need the `pickers.expiresAt` field exemption and the `sends` fields' automatic indexes, so until the indexes are published it leaves a warning and carries on. It works on Firebase's free plan; Firestore's own TTL deletion would need billing. Like rules publishing, it signs in to Google without a stored key, as a service account of its own that can read and delete documents but not create or change them, through a workload identity pool of its own, so it can't act as the rules publisher.

One-time setup:

1. **Google's side**, in [Google Cloud Shell](https://shell.cloud.google.com/?show=terminal), signed in with the Google account that owns the Firebase project:

   ```bash
   git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
   bash eyelevel/scripts/setup-rounds-cleanup.sh
   ```

   (If you've cloned it before, the first line brings that copy up to date instead.)

   It creates the service account `github-rounds-cleanup`, a custom role that allows only finding and deleting documents, and the pool `github-cleanup`, which accepts only this repository's *firestore-cleanup* environment on `master`. No key is created. At the end it prints your project number. It's safe to run again.

2. **GitHub's side.** Settings → [Environments](https://github.com/JonathanJiWu/eyelevel/settings/environments) → *New environment*, named `firestore-cleanup`:
   - **Required reviewers**: none. It runs at night, on its own.
   - **Deployment branches and tags**: *Selected branches and tags*, then add `master`.
   - **Environment variables**: `GCP_PROJECT_NUMBER`, set to the number the script printed.

3. On the Actions tab, choose *Delete closed rounds* → **Run workflow**, with *dry run* ticked: it lists the closed rounds it would delete. After that it runs every night at 03:37 UTC.

Until this is set up, the nightly run only leaves a warning saying so (a run you start from the Actions tab fails), and closed rounds stay in the database: no one can join or change them, and the app just says they're over.

## 2. Deploy to Vercel (recommended)

1. <https://vercel.com/new> → **Import Git Repository** → `JonathanJiWu/eyelevel`.
2. Framework preset: **Other** (everything is configured in `vercel.json`: build `npm run build:web`, output `dist/client`, server function `api/index.js`).
3. **Environment Variables** (set for *Production* and *Preview*):

   | Name | Value | Secret? |
   | --- | --- | --- |
   | `TMDB_API_KEY` | your TMDB v3 key (or set `TMDB_READ_ACCESS_TOKEN` instead) | **yes** — server only |
   | `YOUTUBE_API_KEY` | optional: finds trailers TMDB doesn't have (see "YouTube key for trailers" below) | **yes** — server only |
   | `EXPO_PUBLIC_FIREBASE_API_KEY` | from the Firebase web app config | no (public) |
   | `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | `eyelevel-2025.firebaseapp.com` | no |
   | `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | `eyelevel-2025` | no |
   | `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` | `eyelevel-2025.firebasestorage.app` | no |
   | `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | from the config | no |
   | `EXPO_PUBLIC_FIREBASE_APP_ID` | from the config | no |

   `EXPO_PUBLIC_*` values are inlined into the browser bundle at **build time** — redeploy after changing them. Never prefix the TMDB key with `EXPO_PUBLIC_`.

   **Shared rate limit (recommended):** Vercel runs many instances of the API function, each with its own per-IP limiter. For one limit across all of them, add a Redis database: *Vercel → Storage → Marketplace → Upstash (Redis)* → connect it to the project (this sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`), or create one at <https://console.upstash.com> and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Defaults: 300 API requests per minute per IP (`API_RATE_LIMIT_PER_WINDOW`, `API_RATE_LIMIT_WINDOW_SECONDS`). If Redis is unreachable, requests are allowed and a warning is logged.
4. **Deploy.** Pushing to the production branch (`master`) redeploys automatically; every other branch/PR gets a preview URL.
5. Add the Vercel domain to Firebase **Authorized domains** (step 1.1.4). Custom domains: *Vercel → Project → Settings → Domains* (HTTPS certificates are automatic).

### YouTube key for trailers (optional)

Trailers play from TMDB's list. For a film where TMDB has none, the server can search YouTube instead, which needs a YouTube Data API key. Without one everything still works from TMDB's trailers alone.

1. In the [Google Cloud console](https://console.cloud.google.com/), choose a project (the Firebase project works) and **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. **APIs & Services → Credentials → Create credentials → API key**, then edit it: **API restrictions → Restrict key → YouTube Data API v3**. Leave **Application restrictions** at **None**: only the server uses this key, and Vercel's server addresses change, so an IP or referrer restriction can't apply.
3. In Vercel, add `YOUTUBE_API_KEY` for *Production* and *Preview*, then redeploy. It is a server environment variable only: never prefix it with `EXPO_PUBLIC_`, and never commit it.

How it's used (`src/server/trailers.ts`):

- A search runs only when TMDB has no YouTube trailer for the film and the key is set, when someone opens a film's trailer. It costs 100 quota units; the default quota is 10,000 units a day, about 100 searches.
- A found answer is kept in the server's memory for 6 hours and sent with `Cache-Control: public, s-maxage=604800, stale-while-revalidate=86400`, so it is cached for a week at Vercel's edge. An answer with no trailers is cached for a day (`s-maxage=86400`).
- A failed search (HTTP 403 when the quota is used up, another error status, or no answer within 8 seconds) is not cached at all (`no-store`): the film shows "No trailer found" for now and the next press tries again, for example after the quota resets.
- The key is never logged; only the status of a failed search is.
- `YOUTUBE_API_BASE` (default `https://www.googleapis.com/youtube/v3`) overrides where the search goes; the end-to-end tests point it at a mock.

## 3. Deploy with Docker / any Node host

```bash
docker build -t eyelevel \
  --build-arg EXPO_PUBLIC_FIREBASE_API_KEY=... \
  --build-arg EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=... \
  --build-arg EXPO_PUBLIC_FIREBASE_APP_ID=... .
```

```bash
docker run -p 3000:3000 -e TMDB_API_KEY=... eyelevel
```

Without Docker (Node 22.13+):

```bash
npm ci && npm run build:web && TMDB_API_KEY=... PORT=3000 npm run serve
```

`server/index.js` serves static assets with long-lived caching, the pre-rendered pages and `/api/*`, adds security headers (including the Content-Security-Policy), and exposes `GET /healthz`. Put it behind HTTPS (all the hosts above terminate TLS for you). With several instances, set the Upstash variables above for a shared rate limit.

---

## 4. Verify a deployment

Run the automated check first. It covers health and the TMDB key, movie data, cinephile filters, where-to-watch availability, pages and the 404 page, security headers, asset caching, and the Firebase config in the bundle:

```bash
npm run verify:deploy -- https://<your-domain>
```

Then check by hand what needs a person (and email):

1. Open the site: the Discover grid loads, search and filters work, a movie page shows details.
2. Create an account → you land on Discover signed in; reload — still signed in.
3. Save a movie, create a list, rate a movie; sign out and back in — everything is still there.
4. In Discover's *Filters* (under *Streaming*), or in your profile (the picture at the top right) → *Streaming services*, pick your country and a few streaming services. A movie page lists them under *Where to watch*, and *On my services* on Discover shows only films on them. A "Missing or insufficient permissions" error when saving services means the Firestore rules are older than the app: publish them (section 1.2).
5. Editor's Choice: as an editor (section 1.4), publish a list from `/editor`. Signed out in a private window, it appears at the top of Discover and in the Editor's Choice tab, and its page opens.
6. Request a password reset — the email arrives.
7. With a second account: send a friend request, accept it, and open Watch together with them.
8. Finding friends: on one account (with a verified email address, e.g. a Google account), turn on *Let friends find me* (your profile → Privacy, or when the Friends tab asks the first time). From the other, Friends → *Add friends* → *Email or contacts* with that address, then *Look up*, finds them. *Invite link* gives a link that, in a private window, opens a welcome page and leads to the inviter's profile after signing up.
9. Open the browser console on a few pages: there must be no "Refused to load / connect" messages from the Content-Security-Policy. To try a policy change safely, deploy with `CSP_REPORT_ONLY=true` first.

## 5. Redeploy / roll back

- **App:** push to `master` (Vercel builds and deploys automatically). Roll back from *Vercel → Deployments → ⋯ → Promote to Production* on an earlier deployment.
- **Firestore rules / indexes:** push the change to `master` and approve the *Publish Firestore rules* run ([1.2](#12-publish-firestore-security-rules-and-indexes)). Run `npm run test:rules` first. To roll back, revert the commit on `master` and approve the run that follows, which publishes the previous rules. Publishing never deletes indexes; remove an unused one in the Firebase console.
- **CI:** `.github/workflows/ci.yml` runs typecheck, lint, unit/API tests, Firestore rules tests, the production build and the Playwright end-to-end suite on every push. `.github/workflows/firestore-rules.yml` tests and publishes the rules and indexes after your approval ([1.2](#12-publish-firestore-security-rules-and-indexes)). `.github/workflows/android.yml` generates the Android project and compiles a release APK whenever dependencies or native configuration change (or on demand), and keeps the APK as a downloadable artifact for 7 days. For a version tag it publishes the APK as a GitHub release, signed with your release key ([Android releases on GitHub](#android-releases-on-github)).

## Environment variables reference

| Variable | Where | Required | Purpose |
| --- | --- | --- | --- |
| `TMDB_API_KEY` / `TMDB_READ_ACCESS_TOKEN` | server runtime | yes (one of) | TMDB credential used by `/api/*` |
| `TMDB_API_BASE_URL` | server runtime | no | Override TMDB base URL (tests use the mock) |
| `YOUTUBE_API_KEY` | server runtime | no | YouTube Data API v3 key, restricted to that API, for finding trailers TMDB doesn't have; without it trailers come from TMDB alone (secret, never `EXPO_PUBLIC_`) |
| `YOUTUBE_API_BASE` | server runtime | no | Override the YouTube API base URL (default `https://www.googleapis.com/youtube/v3`; tests use the mock) |
| `TMDB_LANGUAGE` | server runtime | no | Default `en-US` |
| `TMDB_TIMEOUT_MS`, `TMDB_MAX_RETRIES` | server runtime | no | Upstream timeout (8000) / retries (2) |
| `API_RATE_LIMIT_BURST`, `API_RATE_LIMIT_PER_SECOND` | server runtime | no | Per-IP limiter in each instance (120 burst, 4/s) |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | server runtime | recommended on Vercel | Rate limit shared by all instances (secret token) |
| `API_RATE_LIMIT_PER_WINDOW`, `API_RATE_LIMIT_WINDOW_SECONDS`, `API_RATE_LIMIT_TIMEOUT_MS` | server runtime | no | Shared limit: 300 requests / 60 s per IP; Redis timeout 500 ms |
| `IMPORT_RATE_LIMIT_BURST`, `IMPORT_RATE_LIMIT_PER_SECOND` | server runtime | no | Films the importer may look up per IP in each instance: 4,000 at once, then 10 a second |
| `FACTS_RATE_LIMIT_BURST`, `FACTS_RATE_LIMIT_PER_SECOND` | server runtime | no | Films Watch together may look up per IP in each instance (`/api/movies/facts` and `/api/movies/recommendations`; films already cached don't count): 3,000 at once, then 20 a second |
| `CSP_REPORT_ONLY`, `CSP_REPORT_URI`, `CSP_DISABLED` | server runtime | no | Content-Security-Policy mode and reporting |
| `CSP_EXTRA_CONNECT_SRC`, `CSP_EXTRA_IMG_SRC`, `CSP_EXTRA_SCRIPT_SRC`, `CSP_EXTRA_FRAME_SRC` | build time | no | Extra allowed origins (space-separated) |
| `PORT`, `EXPO_DIST_DIR`, `TRUST_PROXY_HOPS` | `server/index.js` | no | Node server settings |
| `EXPO_PUBLIC_FIREBASE_*` (6 values) | build time | yes | Firebase web config |
| `EXPO_PUBLIC_SIGN_IN_PROVIDERS` | build time | no | Sign-in options on the web besides email: comma-separated `google`, `github`, `facebook`. Default `google`; `none` for email only. Each must be enabled in Firebase ([1.5](#15-turn-on-github-and-facebook-sign-in)) |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | build time | no | Google sign-in in the Android app: the Firebase project's OAuth web client ID, as a GitHub Actions variable ([Google sign-in in the Android app](#google-sign-in-in-the-android-app)). The website doesn't use it |
| `EXPO_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` | build time | no | Firebase App Check on the web (reCAPTCHA v3 site key) |
| `EXPO_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN` | build time | no | App Check debug token (local development only) |
| `EXPO_PUBLIC_API_BASE_URL` | build time (native only) | for iOS/Android | Deployed site URL serving `/api` |
| GitHub Actions secrets and variables | Android builds on GitHub | for Android releases | The same `EXPO_PUBLIC_*` names; see [Android releases on GitHub](#android-releases-on-github) |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` (+ optional `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) | secrets of the `android-release` environment on GitHub | for Android releases | The release signing key ([Android releases on GitHub](#android-releases-on-github)) |
| `EXPO_PUBLIC_TMDB_IMAGE_BASE_URL` | build time | no | Image CDN override (tests) |
| `EXPO_PUBLIC_USE_FIREBASE_EMULATORS` (+ host/ports) | build time | no | Local development against emulators |

## Data migration

Schema v2 is documented in `src/data/types.ts`. When a user with v1 data signs in for the first time:

1. A public profile and a unique username are created (from their old `name`).
2. Their old `watchlist` array is imported into a new **private** list called "Watchlist" (one library document per movie; duplicates and malformed entries are skipped).
3. Their old one-way `friends` entries become **friend requests**, so nobody becomes a friend without accepting.
4. `schemaVersion: 2` is set. The legacy fields are **not deleted**, so the migration is non-destructive and can be audited or reverted.

## Native apps (iOS / Android)

The native projects are not committed: they are generated from `app.json` (Expo's *Continuous Native Generation*). `android/` and `ios/` are git-ignored; `npx expo prebuild`, `npx expo run:android|ios` and EAS Build create them, so they always match the installed Expo SDK.

**Before the first build:**

1. Deploy the website first. The apps call its `/api` routes, so set `EXPO_PUBLIC_API_BASE_URL=https://<your-domain>`.
2. The app's identifier is `io.github.jonathanjiwu.eyelevel` (`ios.bundleIdentifier` and `android.package` in `app.json`). Phones treat an app with another identifier as a different app, so it stays fixed once people have installed it. A fork should set its own reverse-DNS name before its first release.
3. Use an API key without website restrictions for native builds (see [1.3](#13-restrict-the-firebase-api-key-and-enable-app-check)).

**Build in the cloud with EAS** (no Mac needed for iOS; needs a free Expo account, plus Apple / Google developer accounts to publish):

```bash
npm install --global eas-cli
```

```bash
eas login
```

```bash
eas init
```

Add the `EXPO_PUBLIC_*` variables (Firebase config, `EXPO_PUBLIC_API_BASE_URL`) under *expo.dev → your project → Environment variables*, for the environments used in `eas.json` (`development`, `preview`, `production`). Then:

```bash
eas build --profile preview --platform android
```

```bash
eas build --profile production --platform all
```

`preview` produces an installable Android APK and an internal-distribution iOS build. `production` produces store builds; `eas submit` uploads them.

**Contacts.** In the apps, Friends → *Add friends* → *Email or contacts* → *From your contacts* explains what it does, then asks for permission to read the phone's contacts: `READ_CONTACTS` on Android (`WRITE_CONTACTS`, which the contacts module would also add, is blocked in `app.json`), and on iOS with the message set for the `expo-contacts` plugin in `app.json`. Only email addresses are read; each is turned into a one-way code (SHA-256) on the phone and looked up, and nothing from the contacts is uploaded or kept. Installed apps get this with their next build. On the website, Chrome on Android offers the same through its contact picker, where people choose which contacts to check.

### Android releases on GitHub

`.github/workflows/android.yml` also publishes the Android app on the repository's [Releases](https://github.com/JonathanJiWu/eyelevel/releases) page: an APK that people download on their phone and install directly. It runs on Android 7.0 and newer, on 64-bit (arm64) phones.

**Once:** add the app's configuration under *GitHub → the repository → Settings → Secrets and variables → Actions*. These are the values the website is built with (on Vercel, or in the Firebase console under *Project settings → General → Your apps*):

| Name | Add as | Value |
| --- | --- | --- |
| `EXPO_PUBLIC_FIREBASE_API_KEY` | secret | A Firebase API key without website restrictions. The website's key works until you restrict it, so a separate key for the app is better ([1.3](#13-restrict-the-firebase-api-key-and-enable-app-check)). |
| `EXPO_PUBLIC_FIREBASE_APP_ID` | variable | The web app's ID, `1:…:web:…` |
| `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | variable (optional) | As on Vercel |
| `EXPO_PUBLIC_API_BASE_URL` | variable (optional) | The site that serves `/api`. Default: `https://eyelevel-pi.vercel.app` |

Each one works as a secret or as a variable. The project ID, auth domain and storage bucket follow from `.firebaserc`; set them under the same names to override. Every Android build checks the configuration, including that the key works outside a browser, and lists what it found in its summary (never the values). Without a working configuration a release stops before it builds. Don't enforce App Check ([1.3](#13-restrict-the-firebase-api-key-and-enable-app-check)) while the app has no attestation provider: it would block the app.

**The release key, once:** releases are signed with your own key. A phone installs an update only if it's signed with the same key as the app it has, so every release from now on uses this key.

**Easiest, on Linux or a Mac:** install the [GitHub CLI](https://cli.github.com) (Fedora: `sudo dnf install gh`, macOS: `brew install gh`), sign in with `gh auth login`, then run:

```bash
git clone https://github.com/JonathanJiWu/eyelevel || git -C eyelevel pull
bash eyelevel/scripts/setup-android-release.sh
```

It makes the key with a long random password and saves both in your home folder (`eyelevel-release.p12` and `eyelevel-release-password.txt`). It then sets up the `android-release` environment (only `master` and `v*` tags) and gives it the key as secrets. It won't replace a key GitHub already has. Back up the two files (step 3). Or do it by hand:

1. Create the key. On Windows, in PowerShell (nothing to install), run these in the same window. The second one asks you to choose a password.

   ```powershell
   $cert = New-SelfSignedCertificate -Subject "CN=eyelevel" -Type CodeSigningCert -KeyAlgorithm RSA -KeyLength 4096 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(30) -CertStoreLocation Cert:\CurrentUser\My
   ```

   ```powershell
   Export-PfxCertificate -Cert "Cert:\CurrentUser\My\$($cert.Thumbprint)" -FilePath "$HOME\eyelevel-release.pfx" -CryptoAlgorithmOption AES256_SHA256 -Password (Read-Host "Choose a password for the key" -AsSecureString)
   ```

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\eyelevel-release.pfx")) | Set-Clipboard
   ```

   The key is now `eyelevel-release.pfx` in your user folder (`C:\Users\<you>`), and the last command copied it to the clipboard as text. On macOS or Linux, with a JDK:

   ```bash
   keytool -genkeypair -keystore eyelevel-release.p12 -storetype PKCS12 -alias eyelevel -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=eyelevel"
   ```

   Then copy the output of `base64 -i eyelevel-release.p12` (macOS) or `base64 -w 0 eyelevel-release.p12` (Linux). A keystore you already sign Android apps with works too.

2. Give it to GitHub: *Settings → Environments → New environment*, named `android-release`. Under *Deployment branches and tags*, choose *Selected branches and tags* and add two rules: the branch `master` and the tag `v*`. Then add these *environment secrets*:

   | Name | Value |
   | --- | --- |
   | `ANDROID_KEYSTORE_BASE64` | The key as text (paste from the clipboard) |
   | `ANDROID_KEYSTORE_PASSWORD` | The key's password |

   For a keystore that holds several keys, also add `ANDROID_KEY_ALIAS`; for a key with a password of its own (some `.jks` files), `ANDROID_KEY_PASSWORD`.

3. Back up `eyelevel-release.pfx` and its password, for example in a password manager. GitHub never shows a secret again, and without the key no later version can install over the app: everyone would have to uninstall it and install it again.

Only the release job can read these secrets, and only for `master` or a version tag. Every Android build rehearses the signing with a throwaway key. A release signs with your key, checks that the APK verifies and isn't signed with Android's public debug key, and puts the key's SHA-256 fingerprint in the release notes. Without the key, a release stops after the build: add the secrets, then *Re-run failed jobs*. To publish on Google Play later, let Play App Signing use this same key, so the app keeps updating.

**Each release:**

1. Set `"version"` in `app.json` (for example `1.2.0`) and push it to `master`. Android's version code follows from it (`1.2.0` → `10200`), so each release installs over the one before.
2. Tag that commit and push the tag:

   ```bash
   git tag v1.2.0
   ```

   ```bash
   git push origin v1.2.0
   ```

   Alternatives: *Actions → Android build → Run workflow* on `master` with **Publish a GitHub release** ticked, or publish a release on GitHub (*Releases → Draft a new release*) with the new tag `v1.2.0`: the APK is attached to it once built.

About half an hour later the release is published with `eyelevel-1.2.0-arm64.apk` attached: the build, then a check that it opens on an Android emulator. A tag that doesn't match `app.json` stops the release.

**To try a version on your phone first:** *Actions → Android build → Run workflow* on `master` with **Or publish it as a pre-release** ticked. A pre-release is signed with the release key, unlike the test builds under each run's *Artifacts*, so it installs over the app you have and Google sign-in works in it. GitHub doesn't show it as the latest release, and the app's update check doesn't offer it. When it's good: *Releases →* the release *→ Edit*, untick *Set as a pre-release*, tick *Set as the latest release*, then *Update release*. If it isn't, delete the release and then its tag (*Releases → Tags*), fix the problem, and run it again.

### Google sign-in in the Android app

The website's Google sign-in opens a popup, which can't open inside an app. So the app uses Google's own sign-in screen, which hands Firebase a token for your project. Until it's set up, the app offers email and password only. Setup, once:

1. **Register the app with Google.** In the [Google Cloud console](https://console.cloud.google.com/apis/credentials?project=eyelevel-2025), go to *APIs & Services → Credentials*. Choose *Create credentials → OAuth client ID*, application type **Android**, then enter:
   - **Package name:** `io.github.jonathanjiwu.eyelevel`
   - **SHA-1 certificate fingerprint:** your release key's. It's `3A:06:89:20:DB:44:F2:95:67:C5:6A:21:0B:19:19:8D:67:EC:D7:F7` for the key releases have used since 1.1.1; each release's build summary also prints it.

   Then *Create*. There's nothing to copy from this one: Google checks the app against it.
2. **Copy your web client ID.** In the Firebase console: *Authentication → Sign-in method → Google → Web SDK configuration → Web client ID*. It ends in `.apps.googleusercontent.com`, and it's public, like the rest of the Firebase config.
3. **Give it to the Android build.** On GitHub: *Settings → Secrets and variables → Actions → Variables → New repository variable*, named `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, with the web client ID as its value.
4. **Release a new version.** The next build shows *Continue with Google* on the app's sign-in and sign-up pages. The build summary says whether it found the variable, and a value that isn't a client ID stops a release. To try it before everyone gets it, publish a pre-release first ([Android releases on GitHub](#android-releases-on-github)).

If Google sign-in in the app says it isn't set up for this version, the package name or SHA-1 in step 1 doesn't match the installed app. Test builds from a run's *Artifacts* always say this: they aren't signed with the release key. Don't add their SHA-1 to the OAuth client, since that key is shared and anyone could sign an app with it. (An iOS app would also need an iOS OAuth client and its URL scheme; there isn't one yet.)

### Google Play

The Google Play version is the same app with two differences: it's an app bundle, from which Play makes each phone's APK, and it never offers the GitHub download as an update, because Play lets apps update only through Play. It's built with `EXPO_PUBLIC_DISTRIBUTION=play` and signed with the same release key as the GitHub releases.

1. **Build the bundle:** *Actions → Android build → Run workflow* on `master` with **Also build the Google Play bundle** ticked. About fifteen minutes later, `eyelevel-<version>-play.aab` is under the run's *Artifacts* for 7 days.
2. **Before the first upload, give Google a copy of the release key:** in Play Console, *Play app signing → Change key*, then provide a copy of your app signing key. Play Console shows the command to run (the PEPK tool) with `eyelevel-release.p12` and its password from your home folder (made by `scripts/setup-android-release.sh`). With the same key, Play and GitHub installs update each other, and Google sign-in keeps working, since the SHA-1 is the same. If Google made its own key instead, add the SHA-1 from Play Console's *App integrity* page to the Android OAuth client.
3. **Upload it:** *Test and release → Testing → Internal testing* (or Closed testing) *→ Create new release*, then upload the `.aab`. Google makes the first upload of a new app go through Play Console by hand.
4. **Each new release needs a higher version code:** change `"version"` in `app.json` first. Play refuses a version code it has seen.

The bundle is signed with the release key, which then also serves as Play's upload key; Google allows that, and a separate upload key can be registered later. It has arm64 code only, like the GitHub APK, so Play offers it to 64-bit ARM phones.

The store listing's icon (512 × 512) and feature graphic (1024 × 500) are in `store/google-play/`, made from the artist's files by `node scripts/make-icons.js`.

**Build locally:** Android needs JDK 17+ and the Android SDK; iOS needs macOS with Xcode and CocoaPods.

```bash
npx expo run:android --variant release
```

```bash
npx expo run:ios --configuration Release
```
