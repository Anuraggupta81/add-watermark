# Photo Watermarker Frontend (Android app and web portal) – Requirements

## 1. Summary
Two clients share one backend and one set of watermark settings. The Android app (`artifacts/mobile`) saves watermarked JPEG copies to the phone's Pictures folder. The web portal (`artifacts/watermarker-web`) renders the same watermark in the browser and downloads a ZIP. Both sign people in with Google, both read the company logo and options, and both record a batch after each run. Photos are processed only on the device or in the browser.

Requirements for the backend are in `docs/specs/photo-watermarker-backend/requirements.md`. Requirement IDs here start with `UI-`, `MOB-` or `WEB-`.

## 2. Users and goals
| Persona | Goal | Notes |
|---|---|---|
| Staff | Pick 1–10 photos and save watermarked copies | Read-only settings |
| Admin | Also set the logo and the watermark options | Sees the settings editor |
| Both | Keep working when the connection drops | Offline use for up to 7 days after the last contact |

## 3. Scope
**In scope:** Google sign-in and sign-out; viewing and (for admins) editing the logo and watermark options; choosing photos; rendering the watermark; saving results; batch history upload; offline behaviour; error and status messages on both clients.

**Out of scope:** Camera capture; editing photos beyond the watermark; sharing to other apps; iOS; a dark-mode redesign; in-app purchases; user management screens.

## 4. Requirements

### 4.1 Shared (both clients)
| ID | Requirement | Priority | Notes |
|---|---|---|---|
| UI-01 | Signed-out users see only the sign-in screen | Must | Mobile: redirect to sign-in. Web: sign-in button on the first page |
| UI-02 | Sign-in uses Google and shows a clear message for each failure | Must | Messages are listed in 4.4 |
| UI-03 | Users who are not allowed in see the reason, not a generic error | Must | Mobile: "This Google account is not allowed to use the app." |
| UI-04 | Sign-out clears the saved session on the device or in the browser | Must | |
| UI-05 | The current watermark settings are shown to every signed-in user | Must | Logo preview and option values |
| UI-06 | Admins are the only users who can change settings | Must | Staff see the same values with the controls disabled |
| UI-07 | Settings are saved as one update: logo and options together | Must | |
| UI-08 | After saving, the new settings version is shown | Should | |
| UI-09 | Each completed run is recorded as a batch in the backend | Must | Counts match the photos processed |
| UI-10 | If a batch cannot be recorded, it is kept and sent when the connection returns | Must | Mobile: local queue. Web: browser cache |
| UI-11 | The app shows whether it is online, and why a control is unavailable | Must | See MOB-08 |
| UI-12 | Photo pixels are never uploaded | Must | Only metadata and results are sent |

### 4.2 Android app (MOB)
| ID | Requirement | Priority | Notes |
|---|---|---|---|
| MOB-01 | The user picks one logo from the photo library. PNG, JPEG and WebP are accepted; anything else shows "Choose a PNG, JPEG or WebP logo." | Must | Logo picker in Settings |
| MOB-02 | The user picks between 1 and 10 photos from the photo library. JPEG and PNG (and other images the library offers) are accepted | Must | Photo picker in Process |
| MOB-03 | Each photo is watermarked with the saved logo and options, and saved as a JPEG in `Pictures/<Month Year>` | Must | Names use the original name with `_wm`; duplicates get a number |
| MOB-04 | The user can see progress for each photo and the result (saved or failed, with the reason) | Must | |
| MOB-05 | The user can open the folder where the copies were saved | Should | Folder screen |
| MOB-06 | Saving requires media-library permission; if it is refused, the app explains how to allow it in Settings | Must | |
| MOB-07 | Settings are reachable from the main tabs; the logo preview uses the same rendering as the saved output | Must | |
| MOB-08 | **Save changes** is enabled only when: the user is an admin, the device is online, a logo is selected, and no save is running. When it is disabled, the screen shows the reason in text next to the button | Must | Fixes the reported issue where Save could not be tapped after picking a logo |
| MOB-09 | When saving settings fails because storage is not configured, the message says so | Must | Backend code `STORAGE_NOT_CONFIGURED` |
| MOB-10 | The admin screen shows the message that account changes are not available, rather than an empty list with no explanation | Should | |
| MOB-11 | The app keeps working offline for up to 7 days after the last contact with the server; after that it asks the user to reconnect | Must | |
| MOB-12 | The app is installed as an Android APK for testing and as a store build for release | Must | Preview profile and production profile |

### 4.3 Web portal (WEB)
| ID | Requirement | Priority | Notes |
|---|---|---|---|
| WEB-01 | Sign-in returns to `/callback`, which completes the sign-in and then opens the app | Must | |
| WEB-02 | The user uploads one logo file: PNG, JPEG or WebP. Other files show "Please choose a PNG, JPEG or WebP logo." | Must | |
| WEB-03 | The user chooses 1–10 photos. Photos are rendered in the browser using the saved logo and options | Must | |
| WEB-04 | The user can download all results as one ZIP, with the copies in a `Pictures/<Month Year>` folder inside it, or download each JPEG separately | Must | |
| WEB-05 | Settings and batch history are cached in the browser for up to 7 days after the last contact with the server | Must | |
| WEB-06 | While offline, settings are read-only and batch records wait in the browser until the connection returns | Must | |
| WEB-07 | Each batch the user completes is recorded in the backend | Must | Same rule as UI-09 |
| WEB-08 | The page works on a phone-sized screen, with the primary action visible without scrolling | Should | |

### 4.4 Messages (both clients)
| Situation | Message |
|---|---|
| Sign-in cancelled | "Sign-in was cancelled. Tap Sign in with Google to try again." |
| Code expired | "Sign-in code expired. Tap Sign in with Google to try again." |
| Not allowed (`not_allowed`) | "This Google account is not allowed to use the app." |
| Access removed (`access_removed`) | "Access to this account was removed. Contact your admin." |
| Could not contact the service | "Could not contact the sign-in service. Check your connection and try again." |
| Storage not configured (`STORAGE_NOT_CONFIGURED`) | "Logo settings need storage, which is not configured." |
| Logo not PNG, JPEG or WebP | "Choose a PNG, JPEG or WebP logo." |

## 5. Business rules
- **BR-F01:** The watermark is drawn with the saved opacity, size, spacing and angle. The same numbers produce the same watermark on both clients.
- **BR-F02:** Output files are JPEG. Original photos are not changed.
- **BR-F03:** A batch is recorded only after its photos have been processed. Its counts equal the number of photos, saved copies and failed copies.
- **BR-F04:** Admin-only controls are disabled, not hidden, for staff, so the options stay visible.

## 6. Screens
| Screen ID | Client | Name | Purpose | Requirements covered |
|---|---|---|---|---|
| SCR-M01 | Mobile | Sign in | Start Google sign-in and show failures | UI-01, UI-02, UI-03 |
| SCR-M02 | Mobile | Waiting / not allowed | Explain why access is not yet possible | UI-03 |
| SCR-M03 | Mobile | Process | Choose photos, run the watermark, see results | MOB-02, MOB-03, MOB-04, UI-09, UI-10, UI-12 |
| SCR-M04 | Mobile | Folder / done | Show where the copies were saved | MOB-05 |
| SCR-M05 | Mobile | Settings | Logo, options, save, sign-out | UI-05, UI-06, UI-07, UI-08, MOB-01, MOB-07, MOB-08, MOB-09 |
| SCR-M06 | Mobile | Admin | Account list (unavailable notice) | MOB-10 |
| SCR-W01 | Web | Sign-in | Start sign-in | UI-01, UI-02 |
| SCR-W02 | Web | Callback | Finish sign-in | WEB-01 |
| SCR-W03 | Web | Watermark | Upload logo, choose photos, settings, download | WEB-02, WEB-03, WEB-04, UI-05, UI-06, UI-07, WEB-05, WEB-06 |

## 7. Assumptions
- **A-F01:** Both clients use the same backend endpoints as the current code, and the backend requirements in `photo-watermarker-backend` apply.
- **A-F02:** Android 10 or newer is the minimum version for the APK.
- **A-F03:** The web portal and the mobile app are both used by the same people, with the same Google accounts.
- **A-F04:** The mobile app keeps its Android package name `com.replit.photowatermarker` until a release is planned (see Q-F03).

## 8. Non-functional requirements
| ID | Requirement | Threshold |
|---|---|---|
| NFR-F01 | Rendering one photo completes | Under 3 seconds for a 12-megapixel photo on a mid-range phone |
| NFR-F02 | First screen appears | Under 3 seconds on a typical mobile connection |
| NFR-F03 | Photos never leave the device or browser | Verified by network inspection |
| NFR-F04 | Text meets WCAG AA contrast and fields have visible labels | Checked by review |

## 9. Open questions
- **Q-F01:** Should the web portal offer the same Save-changes rules as MOB-08, showing the reason when disabled? This spec assumes yes.
- **Q-F02:** Is a dark mode needed on the web portal? It is not in scope here.
- **Q-F03:** Should the Android package name change from `com.replit.photowatermarker` before a store release?
- **Q-F04:** Should the mobile app show a warning when the offline period is close to its 7-day limit?
