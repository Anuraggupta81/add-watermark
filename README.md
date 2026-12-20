# Photo Watermarker

An Android app and browser website that apply a repeating, translucent
company-logo watermark to 1–10 selected photos. The Android app saves JPEG
copies to `Pictures/Month Year`; the website downloads a ZIP containing that
month folder. Photo pixels stay on the device and never reach the server.
The server stores the logo, shared settings, account permissions, and batch
metadata only.

## Project structure

| Path                       | Purpose |
| -------------------------- | ------- |
| `artifacts/mobile/`        | Expo Router Android app, on-device Skia rendering, Gallery saving, offline cache, and EAS profiles |
| `artifacts/watermarker-web/` | React/Vite browser website, local Canvas rendering, and ZIP downloads |
| `artifacts/api-server/`    | Node.js and Express API for Google sign-in, access approval, settings, and batch history |
| `lib/api-spec/`            | OpenAPI contract used to generate API client types and hooks |
| `lib/api-client-react/`    | Generated React Query client shared by the web and mobile apps |
| `lib/db/`                  | PostgreSQL schema and Drizzle commands |
| `scripts/`                 | Workspace maintenance scripts |
| `.env.example`             | Safe environment-variable names and placeholders; it contains no credentials |

## Requirements

- Node.js 24
- pnpm 10.26.1 (pinned in the root `package.json`)
- A Replit PostgreSQL database for the API
- Android 10 or newer for device testing
- Google Cloud OAuth clients for Google sign-in

## Environment configuration

Add private backend values through **Tools → Secrets**. Never commit real
credentials or put backend secrets in mobile app code.

| Variable               | Used by              | Description                                                        |
| ---------------------- | -------------------- | ------------------------------------------------------------------ |
| `GOOGLE_CLIENT_ID`     | API                  | Google Web application OAuth client ID                             |
| `GOOGLE_CLIENT_SECRET` | API                  | Google Web application OAuth client secret; never embed in the app |
| `SESSION_SECRET`       | API                  | HMAC key used to sign 30-day app sessions                          |
| `ADMIN_EMAILS`         | API                  | Comma-separated emails for the initial and configured admins       |
| `COMPANY_DOMAIN`       | API                  | Optional verified Google hosted-domain restriction                 |
| `API_PUBLIC_ORIGIN`    | API                  | Public HTTPS origin used to build the fixed Google callback URL    |
| `DATABASE_URL`         | API and schema tools | PostgreSQL connection string supplied by Replit Database           |
| `EXPO_PUBLIC_DOMAIN`   | Mobile build         | API hostname embedded in the app, without `https://`               |
| `PORT`                 | API                  | Listen port; Replit assigns this dynamically                       |

`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, and at least one
`ADMIN_EMAILS` address are required for sign-in. `COMPANY_DOMAIN` is optional:
when it is blank, any verified Google account can request access, but new
accounts remain pending until an admin approves them. In development, the API
uses Replit's `REPLIT_DEV_DOMAIN` for its callback origin. For a published
deployment, set `API_PUBLIC_ORIGIN` to the exact HTTPS origin, without a path.
The mobile build only needs `EXPO_PUBLIC_DOMAIN`; it receives no Google client
secret or OAuth token.

`.env.example` is documentation only. The project scripts do not load `.env`
files automatically. For local development outside Replit, provide the values
in the shell or your development environment without committing them.

## Run the API and database

Replit provides the PostgreSQL database. It is a managed service, not a
separate app process. `DATABASE_URL` is available to the project after the
database is provisioned.

1. Install workspace dependencies from the repository root:

   ```sh
   pnpm install
   ```

2. Apply the schema to the **development** database:

   ```sh
   pnpm --filter @workspace/db run push
   ```

3. Start the API in a separate terminal or use the configured **API Server**
   workflow:

   ```sh
   pnpm --filter @workspace/api-server run dev
   ```

The API requires `PORT`, `DATABASE_URL`, `SESSION_SECRET`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `ADMIN_EMAILS`. The Replit
workflow supplies the port and development domain.

## Run the Expo app

Start the configured **expo** workflow in Replit, or run the mobile script from
the repository root:

```sh
pnpm --filter @workspace/mobile run dev
```

Keep the API Server workflow running at the same time. The mobile workflow
prints a QR code. Google sign-in opens the system browser and returns through
the app's `photowatermarker://auth/callback` deep link. Skia requires a custom
Android development build; Expo Go alone cannot run the complete app.

Useful checks:

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/mobile test
pnpm --filter @workspace/watermarker-web test
```

## Run the browser website

Keep the API Server workflow running, then start the configured **web**
workflow or run:

```sh
pnpm --filter @workspace/watermarker-web run dev
```

Open the web artifact's root preview in Replit. Google sign-in uses the system
browser and returns to the fixed same-origin route `/web-auth/callback`.
Photos are rendered in the browser with Canvas and are not uploaded. Use
**Download all as ZIP** to get a `Pictures/Month Year` folder in the archive,
or download individual JPEGs. Browsers control the actual download location;
the website cannot write directly to the Android Gallery or a computer's
Pictures directory. The browser caches account settings and history locally
for up to seven days after server contact. While offline, settings are
read-only and batch metadata waits on-device to sync after reconnecting;
photo contents are never cached or queued.

## Android development build and APK

`artifacts/mobile/eas.json` defines two installable APK profiles:

- `development` — development-client APK for connecting to the live Expo
  development server
- `preview` — standalone internal APK for direct installation

To set up EAS Build:

1. Create or select an Expo project and associate it with this app. Add the
   resulting project ID to `expo.extra.eas.projectId` in
   `artifacts/mobile/app.json`.
2. Link the Expo project to this GitHub repository and install the Expo GitHub
   App. Set the app's base directory to `artifacts/mobile` so it finds the
   Expo project and its `eas.json`.
3. Configure the build environment with `EXPO_PUBLIC_DOMAIN`, using the API's
   reachable Replit hostname for the target environment. Google OAuth
   credentials stay on the API server in Replit Secrets.
4. Complete Expo's one-time EAS Android project/build setup. Expo requires a
   successful initial Android build before GitHub-triggered builds are
   available. Follow the [Expo GitHub build setup guide](https://docs.expo.dev/build/building-from-github/)
   and [Android development build guide](https://docs.expo.dev/tutorial/eas/android-development-build/).
5. For later builds, open the Expo project's **Builds** page, choose **Build
   from GitHub**, select the `main` branch, Android, and either the
   `development` or `preview` profile. Download the APK from the completed
   build page or use its install QR code.

Install the `development` APK on an Android 10+ phone. Start the Replit
**expo** workflow and open its QR code with the installed development client.
This connects the phone to the running Metro server.

## Google Sign-In setup

1. In Google Cloud Console, configure the OAuth consent screen and enable the
   Google identity scopes `openid`, `email`, and `profile`.
2. Create one OAuth client with application type **Web application**. Copy its
   client ID and secret into Replit Secrets as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`.
3. Add the API callback as an **Authorized redirect URI**:
   `https://<development-API-origin>/auth/google/callback`. For a published
   deployment, register
   `https://<published-API-origin>/auth/google/callback` and set
   `API_PUBLIC_ORIGIN` to that same published HTTPS origin. Do not add a path or
   trailing slash to `API_PUBLIC_ORIGIN`.
4. Set `ADMIN_EMAILS` to one or more comma-separated Google account emails.
   Each listed account is promoted to approved admin at sign-in. Set
   `COMPANY_DOMAIN` only if you want to restrict sign-in requests to verified
   Google Workspace accounts from that domain.
5. Google redirects to the API callback, never directly to either client. The
   server returns the Android app to its fixed
   `photowatermarker://auth/callback` deep link or the website to
   `/web-auth/callback` on the same HTTPS origin. The Android package remains
   `com.replit.photowatermarker`; an Android OAuth client and signing-certificate
   SHA-1 are not needed for this server-side web OAuth flow.

## Access requests and admin approval

On startup and at each successful Google login, the API seeds or promotes
addresses in `ADMIN_EMAILS` to active, approved `admin` accounts. When
`COMPANY_DOMAIN` is set, Google's verified `hd` claim must match it. When it is
unset, any account with a verified email may request access.

Both clients create a PKCE verifier and open Google in the system browser.
The API validates Google state, PKCE, nonce, token audience, and verified email.
It then redirects to the selected client's fixed return route with a random
one-use login code that expires after 60 seconds. The server stores only the
code hash and binds it to the client's PKCE challenge. Each client exchanges
the code and verifier for its 30-day app session; Google OAuth tokens are not
retained.

If no account row exists, the API creates a `pending` access request. Pending
and denied accounts receive a limited session that can only read its own status
from `GET /me` (also available at `GET /api/me`); they cannot read settings,
history, or admin data. The app shows a waiting screen until approval, or a
denial screen with the reason if the admin supplied one.

An approved admin opens **Admin** from Home to review requests and manage
approved users. Admins can approve or deny requests, optionally add a denial
reason, remove access, and promote staff to admin or demote another admin to
staff. Each decision is written to `access_audit`. The app and API prevent
removing or demoting the last approved admin. Approved staff can use the
watermarking features and view shared settings, but cannot edit settings or
manage accounts.

`allowed_users.role` is `admin` or `staff`; `allowed_users.status` is
`pending`, `approved`, `denied`, or `removed`. The server checks account status
on every protected request. If an account is removed or otherwise loses
approval, its next server contact revokes the app session and clears cached
account data.

## GitHub connection and first push

The repository contains the application and workspace source. Before the first
push to an existing GitHub repository, pull its `main` branch and merge it; do
not force-push. If `README.md` conflicts, resolve it using this complete
README.
