# Rebrand Checklist: FinTrack → Pencekeep (`pencekeep.bustandeen.com`)

**Verified Clean:** `pencekeep` checked across GitHub, npm, Google Play, Apple App Store, and `.com/.app/.io/.dev` — zero matches found.

**Brand Specs:**

- **Name:** `Pencekeep` (wordmark: `Pence` primary text + `keep` emerald-to-gold gradient)
- **Production URL:** `https://pencekeep.bustandeen.com`
- **Tagline:** `Every pence, kept` (`EVERY PENCE, KEPT`)
- **Parent Suite:** Part of the `BustanDeen` open-source suite (`https://bustandeen.com`, alongside `https://foldline.bustandeen.com`)
- **GitHub Repo Links:** Kept at `https://github.com/isttiiak/FinTrack` until you optionally rename the repository.

---

## Part 1 — Today's Code, SEO & Assets (Automated on `rebrand/pencekeep`)

- [x] Create branch `rebrand/pencekeep`
- [x] Update `index.html` (title, description, canonical URL, Open Graph tags, `og:image:alt`, Twitter Card, `apple-mobile-web-app-title`)
- [x] Update `vite.config.ts` (VitePWA manifest `name`, `short_name`, `description`)
- [x] Update `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`
- [x] Update SVG `aria-label` attributes (`public/favicon.svg`, `public/pwa-maskable.svg`, `public/brand/*.svg`)
- [x] Update wordmark SVGs (`public/brand/readme-header.svg`, `public/brand/logo-lockup.svg`) with wider `viewBox` and `EVERY PENCE, KEPT`
- [x] Regenerate `public/og-image.png` (1200×630) and visually inspect it
- [x] Rebrand core UI & layout (`Logo.tsx`, `Sidebar.tsx`, `AppShell.tsx`, `App.tsx`)
- [x] Rebrand `LandingPage.tsx` with `BustanDeen` & `Foldline` footer suite links
- [x] Rebrand Auth, Profile, Recurring, Household Settings, and Settings pages (including export/import filenames)
- [x] Rebrand share links, household reports, AI copy/prompts, export helpers, and related tests
- [x] Rebrand `supabase/functions/notifications/index.ts` sender fallback & email signatures
- [x] Update `package.json`, `README.md`, and `SECURITY.md`
- [x] Run leftover-reference grep, `pnpm test`, `pnpm lint`, `pnpm build`, and inspect `dist/manifest.webmanifest`
- [x] Commit on `rebrand/pencekeep` and merge into `main` (do **not** push yet — push tomorrow with DNS/Vercel rollout)

### Deliberately Left Untouched

- Historical `supabase/migrations/*.sql`, `supabase/.temp/linked-project.json`, `supabase/seed/guest_user_seed.sql`
- Internal `fintrack_*` `localStorage`/`sessionStorage` keys, `EMPTY_VALUE_SENTINEL = '__FINTRACK_EMPTY__'`, and Realtime channel `fintrack-live-${userId}` (invisible to users)
- Historical planning docs (`AUDIT_TODO.md`, `ROADMAP_TODO.md`, `HOUSEHOLD_V2_TODO.md`, `FUTURE_UPDATES.md`, `CLAUDE.md`)

---

## Part 2 — Tomorrow's Manual Tasks (In Order)

1. **DNS (`bustandeen.com`)**
   - Add a `CNAME` record:
     - **Type:** `CNAME`
     - **Name:** `pencekeep`
     - **Target:** `cname.vercel-dns.com`
2. **Vercel Domains**
   - Open Vercel Project → **Settings → Domains**.
   - Add `pencekeep.bustandeen.com` and wait for SSL certificate provisioning.
   - Set `pencekeep.bustandeen.com` as the **Primary Domain**.
   - Configure `fin-track-eight-blue.vercel.app` to **308 Permanent Redirect** → `https://pencekeep.bustandeen.com`.
3. **Deploy Rebranded Code**
   - Run `git push origin main` (or trigger a Vercel production deploy once `main` is pushed).
4. **Supabase Auth URL Configuration**
   - Open Supabase Dashboard → **Authentication → URL Configuration**.
   - Set **Site URL** to `https://pencekeep.bustandeen.com`.
   - Add `https://pencekeep.bustandeen.com` and `https://pencekeep.bustandeen.com/**` to **Redirect URLs**.
   - Remove the old `fin-track-eight-blue.vercel.app` redirect URL after cutover is verified.
5. **Google Cloud OAuth Consent Screen**
   - Update **App Name** → `Pencekeep`.
   - Update **Application Home Page** → `https://pencekeep.bustandeen.com`.
   - Under **Authorized Domains**, add `bustandeen.com`.
   - _(Supabase's `*.supabase.co/auth/v1/callback` redirect URI stays unchanged.)_
6. **Keep-Alive Cron (`cron-job.org`)**
   - Update the scheduled job URL from `https://fin-track-eight-blue.vercel.app/api/keep-alive` to `https://pencekeep.bustandeen.com/api/keep-alive` (HTTP redirects can strip the `Authorization: Bearer` header).
7. **Resend Custom Domain & Supabase Emails**
   - Verify `mail.bustandeen.com` (or `bustandeen.com`) in Resend with the SPF, DKIM, and DMARC DNS records.
   - Update the Edge Function secret:
     ```bash
     supabase secrets set RESEND_FROM_EMAIL="Pencekeep <hello@mail.bustandeen.com>"
     ```
   - Redeploy the notifications Edge Function:
     ```bash
     supabase functions deploy notifications --project-ref pqaehnscdhmgnwiqapiy --no-verify-jwt
     ```
   - _(Optional)_ Configure Resend as Custom SMTP in Supabase Auth so signup and password-reset emails come from `pencekeep` / `bustandeen.com`.
   - Set up a free Cloudflare Email Routing address (e.g. `support@bustandeen.com`) to use as `Reply-To`.
8. **Verify Live Production**
   - Test Google OAuth login, email/password login, and password reset.
   - Test household invite link & QR code generation.
   - Verify Open Graph card preview (e.g. `https://www.opengraph.xyz/` for `https://pencekeep.bustandeen.com`).
   - Verify `https://pencekeep.bustandeen.com/robots.txt` and `https://pencekeep.bustandeen.com/sitemap.xml`.
   - Test installing the PWA (_Add to Home Screen_) on mobile.
9. **Send User Rebrand & Domain Migration Email**
   - **From:** `Pencekeep (formerly FinTrack) <hello@mail.bustandeen.com>`
   - **Reply-To:** `support@bustandeen.com`
   - **Subject:** `FinTrack is now Pencekeep — please sign in at pencekeep.bustandeen.com`
   - **Body:**
     ```text
     Assalamu Alaikum / Hi {{full_name}},

     FinTrack has a new name and a permanent home: we are now Pencekeep at
     https://pencekeep.bustandeen.com — part of the open-source BustanDeen suite.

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
     Pencekeep (formerly FinTrack) · Part of BustanDeen
     ```
10. **Optional Follow-ups**
    - Submit `https://pencekeep.bustandeen.com/sitemap.xml` in Google Search Console.
    - Optionally rename the GitHub repository `isttiiak/FinTrack` → `isttiiak/pencekeep` (GitHub auto-redirects old URLs) and update GitHub links in `README.md`, `LandingPage.tsx`, and `public/llms.txt`.
