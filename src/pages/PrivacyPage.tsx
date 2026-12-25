import { Link } from '@tanstack/react-router'
import { Logo } from '@/components/common/Logo'
import './LegalPage.css'

export default function PrivacyPage() {
  return (
    <div className="legal-shell">
      <nav className="legal-nav">
        <Link to="/" className="legal-nav-brand">
          <Logo size={28} withWordmark />
        </Link>
        <div className="legal-nav-links">
          <Link to="/terms" className="legal-nav-link">Terms</Link>
          <Link to="/login" className="legal-nav-link">Sign in</Link>
        </div>
      </nav>

      <main className="legal-main">
        <article className="legal-card">
          <h1 className="legal-title">Privacy Policy</h1>
          <p className="legal-updated">Last updated: December 25, 2026</p>

          <p>
            Pencekeep (<a href="https://pencekeep.bustandeen.com">pencekeep.bustandeen.com</a>) is an
            open-source personal finance manager and part of the{' '}
            <a href="https://bustandeen.com" target="_blank" rel="noopener noreferrer">Bustandeen</a>{' '}
            suite. We do not sell your personal data, run advertising trackers, or monetize your
            financial records.
          </p>

          <h2>1. Information We Collect</h2>
          <ul>
            <li>
              <strong>Account information:</strong> When you create an account using email or Google
              Sign-In, we store your email address, display name, and optional profile photo URL.
            </li>
            <li>
              <strong>Financial records you enter:</strong> Transactions, categories, budgets,
              recurring rules, events, lent &amp; debt ledger entries, investments, your balance, receipt files,
              and shared household records you choose to add.
            </li>
            <li>
              <strong>Preferences:</strong> Currency, timezone, tracking mode, and notification
              opt-in flags.
            </li>
          </ul>

          <h2>2. How Your Data Is Stored</h2>
          <p>
            All account and financial data is stored in Supabase PostgreSQL with Row-Level Security
            (RLS) policies ensuring users can only access their own records or households they
            explicitly belong to. Because Pencekeep is open-source (MIT License), you can also
            self-host it on your own Supabase project.
          </p>

          <h2>3. Optional AI Features (Bring Your Own Key)</h2>
          <p>
            AI features are optional and require explicit consent plus your own Groq API key. Your
            Groq key is kept in your browser&apos;s <code>localStorage</code> and cleared from that
            browser on sign-out. If you choose &quot;Keep this key in my account&quot;, a copy is also
            stored encrypted in our database, together with your AI model, consent and name masking
            choices, so AI works on your other devices. The app only returns it to your own signed-in
            session. As with any hosted service, the operator of the database has the technical
            ability to decrypt it. You can remove it at any time in Settings, and it is deleted with your
            account. Requests about your own finances include only your share of household
            expenses. The AI insight on a household&apos;s Analytics tab also includes each
            member&apos;s totals. When enabled, AI requests are sent directly from your browser to{' '}
            <code>api.groq.com</code>, never proxied through a Pencekeep server.
          </p>
          <p>
            <strong>Receipt photos:</strong> The AI Advisor can read a photo you choose. It asks first,
            because names, phone numbers or card digits on a photo cannot be hidden. Location and camera
            details are removed, then the photo goes to Groq. The items it read follow, with your category names and a few of your past
            expense descriptions, to choose categories. Groq says
            it does not keep requests by default, but may log them for up to 30 days to deal with faults or
            abuse. We do not store the photo unless you keep it with the expense. The items it read stay
            in your chat history on that device.
          </p>

          <h2>4. Optional Email Notifications</h2>
          <p>
            Budget alerts and weekly, monthly and year-end summaries are on when you create an account.
            They are sent via Resend from <code>pencekeep@mail.bustandeen.com</code> and can include
            your totals and category names, but never the names of people, descriptions or account
            names. A budget alert for an event includes the event&apos;s name. You can hide amounts or
            turn off any email
            notification anytime in Settings. Essential account emails (such as signup confirmation
            and password resets) are sent by Supabase Auth.
          </p>

          <h2>5. Data Ownership, Export &amp; Deletion</h2>
          <ul>
            <li>
              <strong>Export anytime:</strong> Download your data as Excel or CSV from Settings at
              any time.
            </li>
            <li>
              <strong>Delete anytime:</strong> You may delete your account from Settings. Account
              deletion starts a 30-day recovery window, after which your data is permanently
              removed. To skip the wait, sign in again during that window and choose to delete
              permanently now.
            </li>
          </ul>

          <h2>6. Source Code &amp; Contact</h2>
          <p>
            Pencekeep&apos;s source code is publicly auditable at{' '}
            <a href="https://github.com/isttiiak/pencekeep" target="_blank" rel="noopener noreferrer">
              github.com/isttiiak/pencekeep
            </a>
            . For privacy questions or data requests, email{' '}
            <a href="mailto:isttiiak@gmail.com">isttiiak@gmail.com</a>.
          </p>
        </article>
      </main>

      <footer className="legal-footer">
        <span>Pencekeep · Part of Bustandeen · MIT License</span>
        <div className="legal-footer-links">
          <Link to="/">Home</Link>
          <Link to="/terms">Terms of Service</Link>
          <a href="https://github.com/isttiiak/pencekeep" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </footer>
    </div>
  )
}
