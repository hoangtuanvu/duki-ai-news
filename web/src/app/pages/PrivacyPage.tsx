import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Newspaper, ArrowLeft } from 'lucide-react'

export default function PrivacyPage() {
  const { t } = useTranslation()

  const sections = Array.from({ length: 10 }, (_, i) => i + 1)

  return (
    <div className="min-h-screen bg-[var(--color-surface)]">
      <nav className="sticky top-0 z-50 bg-[var(--color-surface)]/90 backdrop-blur-xl border-b border-[var(--color-border)]">
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/landing" className="flex items-center gap-2.5 text-[var(--color-text-primary)] font-bold text-base no-underline">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex items-center justify-center">
              <Newspaper className="w-4 h-4 text-white" />
            </div>
            <span>Duki<span className="text-[var(--color-ai-accent)]">News</span></span>
          </Link>
          <Link to="/landing" className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] transition-colors no-underline">
            <ArrowLeft className="w-4 h-4" />
            {t('login.backToLanding')}
          </Link>
        </div>
      </nav>

      <main className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-bold text-[var(--color-text-primary)] mb-2">{t('privacy.title')}</h1>
        <p className="text-sm text-[var(--color-text-tertiary)] mb-8">{t('privacy.lastUpdated')}</p>
        <p className="text-[var(--color-text-secondary)] leading-relaxed mb-10">{t('privacy.intro')}</p>

        {sections.map((i) => (
          <section key={i} className="mb-8">
            <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-3">
              {t(`privacy.section${i}Title`)}
            </h2>
            <p className="text-[var(--color-text-secondary)] leading-relaxed text-[15px]">
              {t(`privacy.section${i}Content`)}
            </p>
          </section>
        ))}

        <div className="mt-12 pt-8 border-t border-[var(--color-border)]">
          <p className="text-sm text-[var(--color-text-tertiary)]">{t('privacy.contact')}</p>
        </div>
      </main>
    </div>
  )
}
