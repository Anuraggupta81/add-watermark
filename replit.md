# Photo Watermarker

An Android app and browser website that apply a tiled company-logo watermark locally and save JPEG copies into monthly folders.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/mobile run dev` — run the Expo app
- `pnpm --filter @workspace/watermarker-web run dev` — run the browser website
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-server test` — run API role checks
- `pnpm --filter @workspace/mobile test` — test folder naming, output names and tile geometry
- `pnpm --filter @workspace/watermarker-web test` — test browser watermark geometry, folder naming, and output-name clashes
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required Replit Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, and `ADMIN_EMAILS`; `COMPANY_DOMAIN` is optional.
- `GOOGLE_CLIENT_SECRET` and Google OAuth tokens stay on the API server; the mobile bundle receives only the public API hostname.
- Set `API_PUBLIC_ORIGIN` to the public HTTPS origin in production; development uses the Replit development domain.
- `DATABASE_URL` is provided by the project PostgreSQL database.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Android app and Expo Router screens: `artifacts/mobile/app/`
- On-device rendering, Gallery saving, offline queues: `artifacts/mobile/lib/`
- Browser website and local Canvas rendering: `artifacts/watermarker-web/src/`
- API contract: `lib/api-spec/openapi.yaml`
- PostgreSQL schema: `lib/db/src/schema/watermark.ts`
- Server-side Google OAuth and app-session endpoints: `artifacts/api-server/src/routes/oauth.ts`
- Current-user, settings, and batch endpoints: `artifacts/api-server/src/routes/`
- Access requests, user management, and audit events: `artifacts/api-server/src/routes/admin.ts`
- Coral Reef web light/dark tokens: `artifacts/watermarker-web/src/index.css`
- Coral Reef mobile light/dark tokens: `artifacts/mobile/constants/colors.ts`

## Architecture decisions

- Photo pixels stay on the Android device or in the browser; neither client uploads photos. The API receives the company logo, watermark settings, and batch metadata.
- Expo Media Library albums place finished copies under the Android Pictures folder while leaving originals untouched.
- The website renders with Canvas and downloads individual JPEGs or a ZIP containing `Pictures/Month Year`; browsers choose the actual download location and cannot write directly to Gallery.
- The website caches server data locally for seven days after server contact and queues only batch metadata while offline; photo contents are never cached or queued.
- Google OAuth uses server-side Authorization Code + PKCE, state, nonce, and a hashed single-use app login code. Google tokens are never persisted; app sessions use a signed server token.
- The web OAuth client returns only to the fixed same-origin `/web-auth/callback`; the Android client returns to its fixed app deep link.
- Protected API routes re-check approved status and active state. Limited sessions can only read their own approval status.
- Query persistence stores offline settings and history; local batches remain queued until the API is reachable again.

## Product

- System-browser Google OAuth with admin/staff roles and in-app access requests.
- Pending and denied users can only check their own approval status; approved admins manage access in the mobile app.
- On-device, full-resolution tiled watermarks and monthly Gallery folders.
- Logo and watermark controls, cancellable batches, saved-photo summaries, and offline history sync.

## User preferences

- Limit photo selection to 10 per batch and do not upload photo contents.
- Use monthly folders named `Pictures/Month Year`.
- Use the Coral Reef light/dark tokens from `constants/colors.ts`; keep color literals out of UI components.
- Keep WCAG 2.2 AA and React Native accessibility support in all screens.

## Gotchas

- Skia requires a custom Android build; Expo Go cannot exercise the complete app.
- Store Google OAuth client credentials, session signing key, admin emails, and any company domain restriction in Replit Secrets; never put the client secret in the mobile bundle.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
