# Rebrand Checklist: FinTrack → Pencekeep (`pencekeep.bustandeen.com`)

**Verified Clean:** `pencekeep` checked across GitHub, npm, Google Play, Apple App Store, and `.com/.app/.io/.dev` — zero matches found.

**Brand Specs:**

- **Name:** `Pencekeep` (wordmark: `Pence` primary text + `keep` emerald-to-gold gradient)
- **Production URL:** `https://pencekeep.bustandeen.com`
- **Tagline:** `Every pence, kept` (`EVERY PENCE, KEPT`)
- **Parent Suite:** Part of the `Bustandeen` open-source suite (`https://bustandeen.com`, alongside `https://foldline.bustandeen.com`)
- **GitHub Repo:** `https://github.com/isttiiak/pencekeep` (renamed from `isttiiak/FinTrack`)

---

## Part 1 — Code, SEO & Assets (Completed on `rebrand/pencekeep`, merged to `main`)

- [x] Create branch `rebrand/pencekeep`
- [x] Update `index.html` (title, description, canonical URL, Open Graph tags, `og:image:alt`, Twitter Card, `apple-mobile-web-app-title`)
- [x] Update `vite.config.ts` (VitePWA manifest `name`, `short_name`, `description`)
- [x] Update `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`
- [x] Update SVG `aria-label` attributes (`public/favicon.svg`, `public/pwa-maskable.svg`, `public/brand/*.svg`)
- [x] Update wordmark SVGs (`public/brand/readme-header.svg`, `public/brand/logo-lockup.svg`) with wider `viewBox` and `EVERY PENCE, KEPT`
- [x] Regenerate `public/og-image.png` (1200×630) and visually inspect it
- [x] Rebrand core UI & layout (`Logo.tsx`, `Sidebar.tsx`, `AppShell.tsx`, `App.tsx`)
- [x] Rebrand `LandingPage.tsx` with `Bustandeen` & `Foldline` footer suite links
- [x] Rebrand Auth, Profile, Recurring, Household Settings, and Settings pages (including export/import filenames)
- [x] Rebrand share links, household reports, AI copy/prompts, export helpers, and related tests
- [x] Rebrand `supabase/functions/notifications/index.ts` sender fallback & email signatures
- [x] Update `package.json`, `README.md`, and `SECURITY.md`
- [x] Run leftover-reference grep, `pnpm test`, `pnpm lint`, `pnpm build`, and inspect `dist/manifest.webmanifest`
- [x] Commit on `rebrand/pencekeep` and merge into `main`

### Deliberately Left Untouched

- Historical `supabase/migrations/*.sql`, `supabase/.temp/linked-project.json`, `supabase/seed/guest_user_seed.sql`
- Internal `fintrack_*` `localStorage`/`sessionStorage` keys, `EMPTY_VALUE_SENTINEL = '__FINTRACK_EMPTY__'`, and Realtime channel `fintrack-live-${userId}` (invisible to users)
- Historical planning docs (`AUDIT_TODO.md`, `ROADMAP_TODO.md`, `HOUSEHOLD_V2_TODO.md`, `FUTURE_UPDATES.md`, `CLAUDE.md`)

---

## Part 2 — Live Migration & Cutover

### Already Completed

- [x] Rename GitHub repository `isttiiak/FinTrack` → `isttiiak/pencekeep` and update local git remote `origin`
- [x] Update GitHub links in `README.md`, `src/pages/LandingPage.tsx`, and `public/llms.txt`
- [x] Push `main` to `origin` (`f90997e`) — Vercel auto-connected to `isttiiak/pencekeep` and Production deploy is **Ready**
- [x] Add Vercel `CNAME` record in Porkbun (`pencekeep` → `dd09904683fe73df.vercel-dns-017.com`, TTL `600`, Record ID `613701325`; all 20 prior records left intact)
- [x] Update Supabase Auth URL Configuration (`pqaehnscdhmgnwiqapiy`, verified after reload):
  - **Site URL:** `https://pencekeep.bustandeen.com` (was `https://fin-track-eight-blue.vercel.app`)
  - **Redirect URLs:** kept `http://localhost:5173/**`, `https://fin-track-eight-blue.vercel.app/`, `https://fin-track-eight-blue.vercel.app/**`, and added `https://pencekeep.bustandeen.com` + `https://pencekeep.bustandeen.com/**`
- [x] Redeploy Supabase `notifications` Edge Function (`--no-verify-jwt`) with new `— Pencekeep` signatures
- [x] Add `mail.bustandeen.com` in Resend (`Tokyo (ap-northeast-1)`, domain ID `d1a1b256-794f-4233-89c0-48fd5f6aa6a3`, Porkbun detected; Enable sending = ON, Enable receiving = OFF)
- [x] Update `cron-job.org` keep-alive job: **`Pencekeep Supabase Keep-Alive`** (ID `9079303`, Enabled, `0 2 */2 * *` `Asia/Dhaka`, URL updated to `https://pencekeep.bustandeen.com/api/keep-alive`, next run `Fri, Dec 25, 2026 2:00 AM Asia/Dhaka`)
- [x] Trigger Resend DNS verification on `mail.bustandeen.com` (`Pending` — awaiting Porkbun DNS propagation: DKIM `Pending`, SPF 1 `Pending`, SPF 2 `Not Started`)

---

### Action Required Now — Add These DNS Records in Porkbun (`bustandeen.com`)

| Purpose                              | Type    | Host / Name              | Answer / Value                                                                                                                                                                                                               | TTL              |
| ------------------------------------ | ------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Vercel (`pencekeep.bustandeen.com`)  | `CNAME` | `pencekeep`              | `dd09904683fe73df.vercel-dns-017.com`                                                                                                                                                                                        | `Auto` / default |
| Resend DKIM (`mail.bustandeen.com`)  | `TXT`   | `resend._domainkey.mail` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDC1yUaDu2Z1g2pT1KgIPkcH4VlQrjG8nvSaE7n/dkz5Tby3Qg09vRwJ1W5/y1V5kewpVfqithRE0vP1VlIMvahENVq6ivzqbiw/0o8RYUydKVYnA7AUjnapyWXxaAfDwF/shKKxuuYH52ETMTwD5gUxOrhSz6iOnbR2ShEK4UNdQIDAQAB` | `Auto`           |
| Resend SPF 1 (`mail.bustandeen.com`) | `CNAME` | `rsend.mail`             | `rsend-apne1.forge.rmta.net`                                                                                                                                                                                                 | `Auto`           |
| Resend SPF 2 (`mail.bustandeen.com`) | `CNAME` | `send.mail`              | `send.forge.rmta.net`                                                                                                                                                                                                        | `Auto`           |
| Resend DMARC (recommended)           | `TXT`   | `_dmarc`                 | `v=DMARC1; p=none;`                                                                                                                                                                                                          | `Auto`           |

_(If `_dmarc` already exists in Porkbun for `bustandeen.com`, keep the existing one instead of creating a duplicate. Vercel displays `dd09904683fe73df.vercel-dns-017.com.` with a trailing dot — Porkbun accepts it without the trailing dot.)_

---

### Remaining Steps After Porkbun DNS Is Added

- [x] **Vercel:** `pencekeep.bustandeen.com` shows **Valid Configuration** with SSL active, and `fin-track-eight-blue.vercel.app` is set to **308 Permanent Redirect** → `https://pencekeep.bustandeen.com`
- [x] Add all 4 Resend/DMARC records in Porkbun (`TTL 600`; total records `21 → 25`, all 21 prior records intact):
  - `TXT` `resend._domainkey.mail.bustandeen.com` (Record ID `613703214`) — **Verified** in Resend
  - `CNAME` `rsend.mail.bustandeen.com` → `rsend-apne1.forge.rmta.net` (Record ID `613703228`) — **Verified** in Resend
  - `CNAME` `send.mail.bustandeen.com` → `send.forge.rmta.net` (Record ID `613703261`) — **Verified** in Resend
  - `TXT` `_dmarc.bustandeen.com` → `v=DMARC1; p=none;` (Record ID `613703339`)
- [x] Test Run `cron-job.org` job `9079303` (`https://pencekeep.bustandeen.com/api/keep-alive`) — **`200 OK`**, `{"ok":true,"timestamp":"2026-12-23T18:37:44.329Z"}` (`2.2 s`)
- [x] **Resend:** `mail.bustandeen.com` is **Verified** (`DKIM` + `SPF 1` + `SPF 2` Verified, `Resend Forge` Ready — ready to send emails)
- [x] **Supabase Secret:** Set `RESEND_FROM_EMAIL="Pencekeep <pencekeep@mail.bustandeen.com>"` on `pqaehnscdhmgnwiqapiy` (`updated_at: 2026-12-23T18:42:18.274Z`)
      _(Optional)_ Configure Resend as Custom SMTP in Supabase Auth so signup/password-reset emails come from `mail.bustandeen.com`, and point `Reply-To` to your existing Zoho address (e.g. `support@bustandeen.com`).
- [x] **`cron-job.org`:** Update **`FinTrack Supabase Keep-Alive`** (ID `9079303`) title to `Pencekeep Supabase Keep-Alive` and URL to `https://pencekeep.bustandeen.com/api/keep-alive` _(Test Run verified `200 OK`)_
- [x] **Legal Pages:** Added public `/privacy` ([PrivacyPage.tsx](src/pages/PrivacyPage.tsx)) and `/terms` ([TermsPage.tsx](src/pages/TermsPage.tsx)) pages, linked from Sign-Up, Landing footer, and `public/sitemap.xml` (`d2c94aa`)
- [x] **Dedicated `Pencekeep` GCP Project (`pencekeep-518621` / `889815005196`, `authuser=1`):**
  - Publishing status: **`In production`** (External)
  - Branding: App name **`Pencekeep`**, Home `https://pencekeep.bustandeen.com`, Privacy `https://pencekeep.bustandeen.com/privacy`, Terms `https://pencekeep.bustandeen.com/terms`
  - OAuth Client: **`Pencekeep`** (`889815005196-lkkqjl2kidafrpgjjrifhumaeogk4j8j.apps.googleusercontent.com`), Authorized JS origins `https://pencekeep.bustandeen.com`, `http://localhost:5173`, `http://localhost`, Redirect URI `https://pqaehnscdhmgnwiqapiy.supabase.co/auth/v1/callback`
  - Supabase Google Provider (`pqaehnscdhmgnwiqapiy`): verified active with `889815005196-lkkqjl2...` _(Client Secret never stored in git)_
  - Duplicate unused GCP project `pencekeep` (`113948562499`) **shut down** (scheduled for permanent deletion after Jan 23, 2027)
- [x] **Free Branded Google Sign-In Domain (`signInWithIdToken` + GIS):**
  - Added `GoogleSignInButton` using Google Identity Services (`accounts.google.com/gsi/client`) + SHA-256 nonce + `supabase.auth.signInWithIdToken()` so Google shows **`pencekeep.bustandeen.com`** instead of `pqaehnscdhmgnwiqapiy.supabase.co` (falls back to `signInWithOAuth` if `VITE_GOOGLE_CLIENT_ID` is unset or blocked)
  - Added `VITE_GOOGLE_CLIENT_ID` to Vercel (**All Environments**) and updated `vercel.json` CSP + `Cross-Origin-Opener-Policy: same-origin-allow-popups`
- [x] **Post-Migration Cleanup:**
  - Removed obsolete `https://fin-track-eight-blue.vercel.app/` and `https://fin-track-eight-blue.vercel.app/**` from Supabase Redirect URLs (3 remain: `localhost:5173/**`, `pencekeep.bustandeen.com`, `pencekeep.bustandeen.com/**`)
  - Deleted merged local branch `rebrand/pencekeep`
- [x] **Dedicated `Foldline` GCP Project (`optical-precept-405506`, `authuser=1`):**
  - Renamed project `My First Project` → **`Foldline`**
  - Branding: App name **`Foldline`**, Home `https://foldline.bustandeen.com`, removed `pqaehnscdhmgnwiqapiy.supabase.co` from Authorized domains _(kept `ugfyxuhuxyzxxeckqgcx.supabase.co`, `myfoldline.vercel.app`, `bustandeen.com`)_
  - Deleted old `Pencekeep` client (`115150067205-vdn1...`); only `Foldline` client (`115150067205-e9ip...`) remains (`In production`)
- [ ] **Verify Live Production:**
  - Test Google OAuth login, email/password login, and password reset on `https://pencekeep.bustandeen.com`
  - Test household invite link & QR code generation
  - Check Open Graph preview (`https://www.opengraph.xyz/` for `https://pencekeep.bustandeen.com`)
  - Verify `/robots.txt` and `/sitemap.xml`
  - Test PWA _Add to Home Screen_ install on mobile
  - After cutover is verified, optionally remove old `fin-track-eight-blue.vercel.app` entries from Supabase Redirect URLs
- [ ] **Send User Rebrand & Domain Migration Email:**
  - **From:** `Pencekeep (formerly FinTrack) <pencekeep@mail.bustandeen.com>`
  - **Reply-To:** `support@bustandeen.com`
  - **Subject:** `FinTrack is now Pencekeep — please sign in at pencekeep.bustandeen.com`
  - **Body:**
    ```text
    Assalamu Alaikum / Hi {{full_name}},

    FinTrack has a new name and a permanent home: we are now Pencekeep at
    https://pencekeep.bustandeen.com — part of the open-source Bustandeen suite.

    All of your data (expenses, budgets, lent & debt ledger, investments, and
    households) is completely safe and already waiting for you.

    Because the domain changed, please take 30 seconds to do the following:
    1. Sign in again at https://pencekeep.bustandeen.com using your existing
       email/password or Google account.
    2. Reinstall the app (PWA): remove the old FinTrack home-screen icon,
       open https://pencekeep.bustandeen.com on your phone, and tap
       "Add to Home Screen".
    3. If you used AI features: browser security rules don't carry local
       settings across domains, so please re-enter your Groq API key in
       Settings once you're signed in.

    The old vercel.app link now redirects automatically to Pencekeep.

    Reply to this email anytime if you run into any issues.

    — Istiak
    Pencekeep (formerly FinTrack) · Part of Bustandeen
    ```
- [x] **Google Search Console (Verified & Live):**
  - `sc-domain:bustandeen.com` → `https://pencekeep.bustandeen.com/sitemap.xml`: **`Success`** (Last read `Dec 24, 2026`)
  - Dedicated URL-prefix property `https://pencekeep.bustandeen.com/` → **Verified owner**, `robots.txt: Valid`, `/sitemap.xml`: **`Success`** (will pick up newly added `/privacy` and `/terms` on next crawl)
- [x] **GCP Brand Verification (`pencekeep-518621`):** Pencekeep logo uploaded & saved, Brand Verification passed, and **`Publish branding`** completed (`"Your branding has been verified and is being shown to users."`, green checkmark)
- [x] **Google Search Console Request Indexing:** Submitted by user for `https://pencekeep.bustandeen.com/`
- [x] **Supabase Project Renamed:** Dashboard project name `fintrack` → **`pencekeep`** (`pqaehnscdhmgnwiqapiy` ref, API keys, and URLs unchanged)
- [x] **Vercel Project Renamed:** Project name `fin-track` → **`pencekeep`** (`pencekeep.bustandeen.com` Valid / Production; `fin-track-eight-blue.vercel.app` still `308 → pencekeep.bustandeen.com`)
- [x] **Free-Tier Limits & Scaling Reference:** Documented in [SCALING_AND_LIMITS.md](SCALING_AND_LIMITS.md)
