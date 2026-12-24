# Auth emails

Paste each file into Supabase → Authentication → Emails → Templates. Editing them needs custom SMTP.

| Template        | File                | Subject                          |
| --------------- | ------------------- | -------------------------------- |
| Confirm sign up | `confirmation.html` | Confirm your email for Pencekeep |
| Reset password  | `recovery.html`     | Set a new Pencekeep password     |

The links open `/confirm` and `/reset-password` on your own **Site URL**, not on `supabase.co`. Mail filters distrust
links that don't match the sender's domain. Deploy an app version that has both pages (v2.1.0 or later) before using them.
