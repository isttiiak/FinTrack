# Pencekeep — Free-Tier Limits & Scaling Guide

Reference sheet for our future selves: what the current **$0/month stack** gives us, which limit hits **first** as users grow, and the cleanest free or paid upgrade path for each.

> **Note:** Free-tier limits and pricing change periodically. Double-check provider dashboards when approaching ~70% of any cap.

---

## 1. Current Free-Tier Limits (`$0/mo`)

| Service                                     | Plan            | Key Free Limits                                                                                                                                                                                                                                                                                          | Current Usage Notes                                                                                               |
| ------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Supabase** (`pqaehnscdhmgnwiqapiy`)       | Free            | • **500 MB** Postgres database<br>• **1 GB** File Storage (receipts)<br>• **5 GB/mo** Egress (+ 5 GB cached)<br>• **50,000 MAU** (Auth)<br>• **500,000** Edge Function invocations/mo<br>• **30 auth emails/hr** through Resend SMTP (adjustable; the built-in sender allows 2)<br>• **No** automatic daily backups<br>• Pauses after **7 days** inactivity | Inactivity pause mitigated by `cron-job.org` pinging `/api/keep-alive` every 2 days (`0 2 */2 * *` `Asia/Dhaka`). |
| **Vercel** (`pencekeep`)                    | Hobby           | • **100 GB/mo** Fast Data Transfer<br>• **1,000,000** Edge Requests/mo<br>• Serverless Functions (for `/api/keep-alive`)<br>• **Non-commercial** personal use policy                                                                                                                                     | Vite static SPA + 1 lightweight keep-alive route.                                                                 |
| **Resend** (`mail.bustandeen.com`)          | Free            | • **100 emails/day**<br>• **3,000 emails/month**<br>• **1** verified sending domain<br>• Dedicated sender addresses allowed (e.g. `pencekeep@mail.bustandeen.com`)                                                                                                                                       | Shares the 100/day & 3,000/mo quota across all apps using `mail.bustandeen.com`.                                  |
| **Google Cloud OAuth** (`pencekeep-518621`) | Free            | • **Unlimited** standard sign-ins (`email` / `profile` / `openid`)                                                                                                                                                                                                                                       | App is **In production** and **Brand Verified** with logo — no 100-user cap.                                      |
| **Groq AI** (BYOK)                          | Free (per user) | • Each user supplies **their own** free Groq API key                                                                                                                                                                                                                                                     | Scales at **$0** regardless of user count.                                                                        |
| **cron-job.org**                            | Free            | • Frequent HTTP cron pings (we run 1 ping every 2 days)                                                                                                                                                                                                                                                  | Negligible usage.                                                                                                 |
| **Porkbun DNS**                             | Domain only     | • ~$10–$12/yr renewal for `bustandeen.com`                                                                                                                                                                                                                                                               | Shared across Bustandeen, Foldline, and Pencekeep.                                                                |

---

## 2. What Breaks First as the Userbase Grows (Priority Order)

### 1. Supabase Default Auth SMTP — **2 emails/hour** _(Fixed on the hosted app, 2026-12-24: Resend SMTP, 30/hour)_

- **Symptom:** More than 2 people try to sign up or reset passwords in the same hour and later requests fail/rate-limit.
- **Free fix:** Connect **Resend as Custom SMTP** inside **Supabase Dashboard → Authentication → SMTP Settings** (using `smtp.resend.com`, port `465`, user `resend`, password = Resend API key, sender = `no-reply@mail.bustandeen.com`). That lifts the cap to Resend's **100 emails/day** immediately for **$0**.

### 2. Resend Email Quota — **100 emails/day · 3,000/month**

- **Symptom:** Once ~70–80 users opt into weekly digests or monthly summaries that all fire in the same cron run, later emails fail with HTTP `429`.
- **Free fix:** Stagger digest sends in `supabase/functions/notifications/index.ts` across days of the week / hours (e.g., shard by user ID hash) so daily spikes stay under 100/day.
- **Paid upgrade:** **Resend Pro** (~$20/mo for 50,000 emails/mo) or switch to **Amazon SES** (~$0.10 per 1,000 emails).

### 3. Supabase Storage & Egress — **1 GB storage · 5 GB/mo egress**

- **Symptom:** Receipt image uploads fill 1 GB fast if users upload raw 4–8 MB phone photos.
- **Free fix:** Compress receipts client-side to WebP/JPEG (e.g., max 1600px, ~150–300 KB) and enforce a strict max upload size; keep `Cache-Control` headers long on immutable receipt URLs.
- **Paid upgrade:** **Supabase Pro** ($25/mo → 100 GB storage, 250 GB egress) or move receipts to **Cloudflare R2** (10 GB free, $0 egress).

### 4. Supabase Database Size & Backups — **500 MB · No Daily Backups**

- **Symptom:** 500 MB comfortably holds ~1–2 million transaction rows, so raw DB size usually hits much later than email/storage — **the bigger risk is zero automated backups** on the Free plan.
- **Free mitigation:** Run occasional `pg_dump` backups via GitHub Actions (encrypted artifact/offsite) and encourage users to export full Excel backups from Settings.
- **Paid upgrade:** **Supabase Pro** ($25/mo) gives **8 GB DB**, **daily automated backups**, **no 7-day pause**, and point-in-time recovery.

### 5. Vercel Hobby Bandwidth & Policy — **100 GB/mo · Non-Commercial**

- **Symptom:** Very high traffic or charging money / ads violates Vercel Hobby's personal non-commercial terms.
- **Free alternative:** Move the static Vite SPA to **Cloudflare Pages** (unlimited free bandwidth for static assets + Workers for `/api/keep-alive`).
- **Paid upgrade:** **Vercel Pro** ($20/mo per seat) → 1 TB transfer/mo + commercial use allowed.

### 6. Groq AI & Google OAuth — **Scales at $0**

- **Groq:** BYOK means zero server bills at any scale.
- **Google OAuth:** Standard sign-in scopes stay free indefinitely.

---

## 3. Quick Monthly Monitoring Checklist

- [ ] **Supabase → Settings → Usage:** Check Database size (< 350 MB), Storage (< 700 MB), and Egress (< 3.5 GB/mo).
- [ ] **Resend → Metrics:** Check daily peak emails (< 75/day) and bounce/spam rate (< 2%).
- [ ] **Vercel → Usage:** Check Fast Data Transfer (< 70 GB/mo).
- [ ] **cron-job.org (`9079303`):** Glance that `Pencekeep Supabase Keep-Alive` keeps returning `200 OK`.
- [ ] **Backups:** Export/verify a recent database backup once user activity grows meaningfully.

---

## 4. Recommended Upgrade Milestones

- **0–50 active users:** Stay on **$0/mo**; client-side receipt compression (Resend SMTP is already set up).
- **50–300 active users:** Still **$0/mo** if digest emails are staggered across days; add scheduled `pg_dump` backup.
- **300+ active users (or serious financial data trust):** Upgrade **Supabase Pro ($25/mo)** first (backups + no pause + 100 GB storage + 250 GB egress), then **Resend Pro ($20/mo)** or **SES** when email volume passes 100/day.
