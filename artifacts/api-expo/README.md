# Photo Watermarker API (Expo Router API routes)

The API for the web portal and the mobile app, written as Expo Router API routes
(`app/**/+api.ts`) so it can be deployed with EAS Hosting (`eas deploy`). Data is
stored in Cloudflare D1, accessed through its REST API.

It replaces `artifacts/api-server` (Express + PostgreSQL). Route paths match the
Express API: `/auth/*` and `/me` at the root, `/api/*` for settings, batches,
admin and health.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth Web application client |
| `SESSION_SECRET` | HMAC key for app sessions |
| `ADMIN_EMAILS` | Comma-separated emails promoted to admin on sign-in |
| `WEB_OAUTH_CALLBACK_URI` | Web app callback, e.g. `https://<domain>/callback` (`http://localhost:5173/callback` for local) |
| `API_PUBLIC_ORIGIN` | Public HTTPS origin of this API (needed for mobile sign-in) |
| `COMPANY_DOMAIN` | Optional Google hosted-domain restriction |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID` | The D1 database |
| `CLOUDFLARE_API_TOKEN` | API token with D1 edit permission |

Set these as hosting secrets (`eas env:create`) for production. For local runs,
export them in the shell. Do not commit them.

## Database

The tables are created automatically on first use (`server/d1.ts`). Create the
D1 database once in the Cloudflare dashboard or with `wrangler d1 create`.

## Run locally

```sh
pnpm --filter @workspace/api-expo run serve   # exports the web bundle and serves it
```

Then open `http://localhost:8081/api/healthz`.

## Google Console redirect URIs

- Web: `<web origin>/callback` (for example `http://localhost:5173/callback`)
- Mobile: `<API_PUBLIC_ORIGIN>/auth/google/callback`

## Limits to check before production

- D1 limits the size of a single value, so the 5 MB logo limit may need to
  move to object storage (R2). This has not been tested against real D1.
- Batch items are inserted one statement at a time (D1's REST API runs one
  statement per request), so a failure mid-insert removes the batch row.
