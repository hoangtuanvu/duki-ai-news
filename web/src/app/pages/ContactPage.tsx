import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Mail, ArrowLeft, MessageSquare, Zap, Users } from 'lucide-react'

const CONTACT_EMAIL = 'hoangvu.kstn@gmail.com'

export default function ContactPage() {
  const { t } = useTranslation()
  const location = useLocation()

  // If user came from within the app (has history state hint), link back to app
  const isFromApp = location.state?.fromApp === true

  const mailtoHref = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Duki News — Business Inquiry')}`

  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex flex-col">
      {/* Back link */}
      <div className="px-6 pt-6">
        {isFromApp ? (
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('contact.backToApp')}
          </Link>
        ) : (
          <Link
            to="/landing"
            className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('contact.backToLanding')}
          </Link>
        )}
      </div>

      {/* Main content */}
      <div className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-lg">
          {/* Header */}
          <div className="text-center mb-10">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] mb-5">
              <Mail className="w-7 h-7" />
            </div>
            <h1 className="text-3xl font-bold text-[var(--color-text-primary)] tracking-tight mb-3">
              {t('contact.title')}
            </h1>
            <p className="text-base text-[var(--color-text-secondary)] leading-relaxed">
              {t('contact.subtitle')}
            </p>
          </div>

          {/* Info card */}
          <div className="bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-2xl p-6 mb-6">
            <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-6">
              {t('contact.desc')}
            </p>

            {/* Feature points */}
            <div className="space-y-3 mb-8">
              {[
                { icon: Zap, text: t('contact.pricingNote') },
                { icon: MessageSquare, text: t('contact.featureNote') },
                { icon: Users, text: t('contact.enterpriseNote') },
              ].map(({ icon: Icon, text }, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-[var(--color-ai-accent)]/8 flex items-center justify-center mt-0.5">
                    <Icon className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                  </div>
                  <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">{text}</p>
                </div>
              ))}
            </div>

            {/* Email CTA */}
            <div className="border-t border-[var(--color-border)] pt-5">
              <p className="text-xs font-medium text-[var(--color-text-tertiary)] uppercase tracking-wide mb-2">
                {t('contact.emailLabel')}
              </p>
              <a
                href={mailtoHref}
                className="inline-flex items-center gap-2 w-full justify-center px-5 py-3 rounded-xl font-semibold text-sm text-white bg-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                <Mail className="w-4 h-4" />
                {t('contact.emailCta')}
              </a>
              <p className="text-center text-xs text-[var(--color-text-tertiary)] mt-2">
                {CONTACT_EMAIL}
              </p>
            </div>
          </div>

          {/* Footer note */}
          <p className="text-center text-xs text-[var(--color-text-tertiary)]">
            {t('contact.responseTime')}
          </p>
        </div>
      </div>
    </div>
  )
}
