import { Link } from 'react-router-dom'
import { X, Sparkles, Cloud, Shield, Bell } from 'lucide-react'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import { useTranslation } from 'react-i18next'

export default function LoginPromoBanner() {
    const { t } = useTranslation()
    const dismissed = useLocalPrefsStore((s) => s.dismissedLoginBanner)
    const dismiss = useLocalPrefsStore((s) => s.dismissLoginBanner)

    if (dismissed) return null

    return (
        <div className="relative mb-5 bg-gradient-to-r from-[var(--color-ai-accent)]/8 via-[var(--color-ai-accent)]/5 to-transparent border border-[var(--color-ai-accent)]/20 rounded-2xl p-4 sm:p-5">
            <button
                onClick={dismiss}
                className="absolute top-3 right-3 p-1 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                aria-label={t('layout.dismiss')}
            >
                <X className="w-4 h-4" />
            </button>

            <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--color-ai-accent)]/12 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5 text-[var(--color-ai-accent)]" />
                </div>
                <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">
                        {t('loginPromo.unlock')}
                    </h3>
                    <p className="text-xs text-[var(--color-text-secondary)] mb-3 leading-relaxed">
                        {t('loginPromo.desc')}
                    </p>
                    <div className="flex flex-wrap gap-3 mb-3 text-[11px] text-[var(--color-text-tertiary)]">
                        <span className="flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-[var(--color-ai-accent)]" />
                            {t('loginPromo.aiSummaries')}
                        </span>
                        <span className="flex items-center gap-1">
                            <Cloud className="w-3 h-3 text-[var(--color-ai-accent)]" />
                            {t('loginPromo.crossDevice')}
                        </span>
                        <span className="flex items-center gap-1">
                            <Shield className="w-3 h-3 text-[var(--color-ai-accent)]" />
                            {t('loginPromo.private')}
                        </span>
                        <span className="flex items-center gap-1">
                            <Bell className="w-3 h-3 text-[var(--color-ai-accent)]" />
                            {t('loginPromo.smartDigest')}
                        </span>
                    </div>
                    <Link
                        to="/login"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg hover:opacity-90 transition-opacity"
                    >
                        {t('loginPromo.cta')}
                    </Link>
                </div>
            </div>
        </div>
    )
}
