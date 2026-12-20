# Photo Watermarker Backend – Requirements

## 1. Summary
The backend signs people in with Google, stores the company watermark settings (logo and options) and a history of watermarking batches, and serves both the Android app and the web portal. Photo pixels never reach the backend: watermarking happens on the device or in the browser. The backend stores only the logo, the settings, the sign-in state and the batch records.

The backend is an Expo Router API (`artifacts/api-expo`) deployed to EAS Hosting, with Supabase Postgres as the database.

## 2. Users and goals
| Persona | Goal | Notes |
|---|---|---|
| Admin (email listed in ADMIN_EMAILS) | Set the company logo and watermark options; review batches | Can change settings and see every batch |
| Staff (any other verified Google account) | Watermark photos with the company settings; see their own history | Can read settings; cannot change them |
| Platform operator | Deploy, configure secrets, and monitor the API | Works in the Expo and Supabase dashboards |

## 3. Scope
**In scope:** Google sign-in and session handling for the mobile app and the web portal; read and write of the watermark settings; storage and listing of batch history; health check; secure configuration.

**Out of scope:** Storing or transmitting photo pixels; watermarking on the server; user management screens (approve, deny, remove); billing; email notifications; sign-in with methods other than Google; multi-company tenancy.

## 4. Functional requirements
| ID | Requirement | Priority | Notes |
|---|---|---|---|
| FR-01 | A person starts Google sign-in from the mobile app or the web portal, and is sent to Google with a one-time PKCE challenge | Must | `GET /auth/google` |
| FR-02 | After Google accepts the person, the backend returns a short-lived one-time login code to the client | Must | Mobile: `/auth/google/callback` redirects to the app deep link. Web: `POST /auth/google/complete` returns JSON |
| FR-03 | The client exchanges the login code and its PKCE verifier for a session token | Must | `POST /auth/exchange` |
| FR-04 | The session token is accepted for 30 days and can be renewed while valid | Must | `POST /auth/refresh` |
| FR-05 | The client can read who is signed in (email, name, role, status) | Must | `GET /me` and `GET /api/me` |
| FR-06 | Any verified Google account is allowed in as staff | Must | See BR-01 |
| FR-07 | Accounts whose email is in ADMIN_EMAILS are admins | Must | See BR-02 |
| FR-08 | The client can check whether sign-in is configured on the server | Must | `GET /auth/config` and `GET /api/auth/config` |
| FR-09 | Anyone can read the watermark settings; only admins can change them | Must | `GET /api/settings`, `PUT /api/settings` |
| FR-10 | An admin saves the logo (PNG, JPEG or WebP, up to 5 MB) and the watermark options together | Must | Saving increments the settings version |
| FR-11 | Each settings read returns the logo, its size and transparency, the options, the last update time and the version | Must | Used by both clients to reproduce the same watermark |
| FR-12 | A signed-in staff or admin member records a batch after watermarking: start and end time, counts, output folder, settings version, and each photo's name, output name, status and error | Must | `POST /api/batches`. Batch counts must match the item list |
| FR-13 | Staff see only their own batches; admins see all batches | Must | `GET /api/batches` |
| FR-14 | A batch holds between 1 and 10 photos | Must | Enforced on save |
| FR-15 | Account changes (approve, deny, remove, change role) are not available; the admin list endpoints return empty lists | Must | Admin endpoints return `501` for changes. See Assumption A-03 |
| FR-16 | A health check reports that the service is running | Must | `GET /api/healthz` |
| FR-17 | When storage is not configured, reads still work with defaults and writes are refused with a clear error | Must | Settings read defaults; batches list empty; writes return `503 STORAGE_NOT_CONFIGURED` |
| FR-18 | Every error returns a JSON body with a human-readable `error` and a machine-readable `code` | Must | Clients map codes to messages |
| FR-19 | Clients keep working when a request fails temporarily; the backend never keeps pending work on their behalf | Should | Offline queueing is a client responsibility |

## 5. Business rules
- **BR-01:** Any Google account whose email is verified is allowed in. If COMPANY_DOMAIN is set, only accounts hosted on that domain are allowed.
- **BR-02:** Admin is decided at sign-in by membership of ADMIN_EMAILS (case-insensitive). Role changes take effect at the next sign-in.
- **BR-03:** Opacity is 5–80 (percent). Size is 5–50 (percent of the photo's shorter side). Spacing is 0.25–3.00 (stored as 25–300). Angle is −90 to 90 degrees.
- **BR-04:** A logo is PNG, JPEG or WebP, and at most 5 MB after decoding. Anything else is refused with `LOGO_TOO_LARGE` or a validation error.
- **BR-05:** A batch's `photoCount` equals the number of items, `successCount` equals the saved items, and `failedCount` equals the failed items. Otherwise it is refused with `INVALID_BATCH_COUNTS`.
- **BR-06:** A login code is valid for 60 seconds. The OAuth state is valid for 5 minutes. A PKCE verifier that does not match the challenge is refused.
- **BR-07:** A session token expires 30 days after it is issued.
- **BR-08:** Photo pixels and original file names never leave the device, except the batch item names, which are stored as text.

## 6. Screens
Back-end only. The screens that use these requirements are in `docs/specs/photo-watermarker-frontend/requirements.md`.

## 7. Assumptions
- **A-01:** Supabase Postgres holds the settings and batch records. Only the backend connects to it, with a server-side key. The mobile and web apps never hold that key.
- **A-02:** Sign-in does not use the database. Sessions and login codes are encrypted or signed values, so no user table is needed.
- **A-03:** Approvals, denials and removals are not required for this version, because any verified account is allowed in. If they are needed later, they become a new requirement set.
- **A-04:** The logo is stored in the database as base64 text, so each save replaces the whole logo. The 5 MB limit applies to the decoded image.
- **A-05:** Batch history is kept for 12 months and then deleted. This is a default; see Q-02.
- **A-06:** The backend runs on EAS Hosting in production and on the local Expo server in development.
- **A-07:** Batches store the account's email, so admins can tell who watermarked what. This is an addition to the current behaviour; see Q-03.

## 8. Non-functional requirements
| ID | Requirement | Threshold |
|---|---|---|
| NFR-01 | Settings read completes | 95% within 1 second, excluding network |
| NFR-02 | Batch save completes | 95% within 2 seconds for 10 items |
| NFR-03 | Secrets (client secret, session key, service key) are never returned by any endpoint or written to logs | Checked by test |
| NFR-04 | All traffic uses HTTPS in production | Redirects and local development excepted |
| NFR-05 | Logs record each failed sign-in with its error code and no tokens or codes | Checked by sample log review |
| NFR-06 | Settings and batch data survive a restart or redeploy | Persistent storage in Supabase |

## 9. Configuration (names only, never values)
| Name | Purpose | Required |
|---|---|---|
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Google OAuth client | Yes |
| SESSION_SECRET | Signs and encrypts tokens and codes | Yes |
| ADMIN_EMAILS | Comma-separated admin emails | Yes |
| API_PUBLIC_ORIGIN | Public HTTPS address of this API | Yes (mobile sign-in) |
| WEB_OAUTH_CALLBACK_URI | Web portal callback address | Yes (web sign-in) |
| COMPANY_DOMAIN | Optional Google hosted-domain restriction | No |
| SUPABASE_URL | Supabase project address | Yes (storage) |
| SUPABASE_SERVICE_KEY | Server-only key for the Supabase project | Yes (storage) |

## 10. Open questions
- **Q-01:** Should the Supabase project be a new project or the existing classroom project? A separate project is recommended, so the two apps' data and access stay apart.
- **Q-02:** How long should batch history be kept? The default is 12 months.
- **Q-03:** Is it acceptable that batch records store the email of the person who watermarked the photos?
- **Q-04:** Should admins be able to approve, deny or remove accounts in a later release? If so, a users table and admin screens are needed.
- **Q-05:** Which Supabase region should the project use, for the company's location?
