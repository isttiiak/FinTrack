import { Link } from '@tanstack/react-router'
import { Logo } from '@/components/common/Logo'
import './LegalPage.css'

export default function TermsPage() {
  return (
    <div className="legal-shell">
      <nav className="legal-nav">
        <Link to="/" className="legal-nav-brand">
          <Logo size={28} withWordmark />
        </Link>
        <div className="legal-nav-links">
          <Link to="/privacy" className="legal-nav-link">Privacy</Link>
          <Link to="/login" className="legal-nav-link">Sign in</Link>
        </div>
      </nav>

      <main className="legal-main">
        <article className="legal-card">
          <h1 className="legal-title">Terms of Service</h1>
          <p className="legal-updated">Last updated: December 24, 2026</p>

          <p>
            By accessing or using Pencekeep (
            <a href="https://pencekeep.bustandeen.com">pencekeep.bustandeen.com</a>), you agree to
            these terms. Pencekeep is free, open-source software released under the MIT License as
            part of the{' '}
            <a href="https://bustandeen.com" target="_blank" rel="noopener noreferrer">Bustandeen</a>{' '}
            suite.
          </p>

          <h2>1. Not Financial, Tax, or Legal Advice</h2>
          <p>
            Pencekeep helps you organize and analyze personal and household financial records.
            Nothing in the app — including charts, forecasts, budgets, or optional AI-generated
            insights — constitutes licensed financial, investment, tax, or legal advice.
          </p>

          <h2>2. Your Responsibilities</h2>
          <ul>
            <li>Keep your login credentials and email account secure.</li>
            <li>
              If you enable optional AI features using your own Groq API key, you are responsible
              for keeping that key private and complying with Groq&apos;s terms.
            </li>
            <li>
              Only share household invite links or codes with people you trust to view and record
              shared household expenses.
            </li>
          </ul>

          <h2>3. Your Data &amp; Availability</h2>
          <p>
            You retain full ownership of all records you enter into Pencekeep. You can export your
            data or request account deletion anytime from Settings. Please review our{' '}
            <Link to="/privacy">Privacy Policy</Link> for how data is handled.
          </p>
          <p>
            Pencekeep is provided &ldquo;as is&rdquo; without warranty of any kind, including
            continuous uptime or accuracy of user-entered or AI-generated figures. We recommend
            periodically downloading a backup export from Settings.
          </p>

          <h2>4. Contact</h2>
          <p>
            Questions about these terms can be sent to{' '}
            <a href="mailto:isttiiak@gmail.com">isttiiak@gmail.com</a>, or filed via{' '}
            <a href="https://github.com/isttiiak/pencekeep" target="_blank" rel="noopener noreferrer">
              github.com/isttiiak/pencekeep
            </a>
            .
          </p>
        </article>
      </main>

      <footer className="legal-footer">
        <span>Pencekeep · Part of Bustandeen · MIT License</span>
        <div className="legal-footer-links">
          <Link to="/">Home</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <a href="https://github.com/isttiiak/pencekeep" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </footer>
    </div>
  )
}
