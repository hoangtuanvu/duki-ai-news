import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DigestPreviewCard, getDigestPreview } from '../../lib/api'
import { OnboardingPurpose } from './OnboardingPurposeStep'

type Props = {
    interests: string[]
    purpose: OnboardingPurpose
}

export default function DigestPreviewPanel({ interests, purpose }: Props) {
    const { t } = useTranslation()
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [cards, setCards] = useState<DigestPreviewCard[]>([])

    const primaryInterest = useMemo(() => interests[0] || '', [interests])

    const loadPreview = async () => {
        if (!primaryInterest) {
            setCards([])
            setError(null)
            return
        }
        setLoading(true)
        setError(null)
        try {
            const data = await getDigestPreview(primaryInterest, purpose, 3)
            setCards(Array.isArray(data.cards) ? data.cards : [])
        } catch (err: any) {
            setError(err?.message ?? t('common.error'))
            setCards([])
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        void loadPreview()
    }, [primaryInterest, purpose])

    return (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-4 mb-6">
            <div className="flex items-center justify-between gap-3 mb-2">
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {t('onboarding.digestPreview.title')}
                </h3>
                <button
                    type="button"
                    onClick={() => void loadPreview()}
                    className="text-xs text-[var(--color-ai-accent)] hover:opacity-80 transition-opacity"
                >
                    {t('onboarding.digestPreview.retry')}
                </button>
            </div>
            <p className="text-xs text-[var(--color-text-tertiary)] mb-3">
                {t('onboarding.digestPreview.subtitle')}
            </p>

            {loading && (
                <p className="text-xs text-[var(--color-text-tertiary)]">{t('onboarding.digestPreview.loading')}</p>
            )}

            {!loading && error && (
                <p className="text-xs text-red-400">{t('onboarding.digestPreview.error')}</p>
            )}

            {!loading && !error && cards.length === 0 && (
                <p className="text-xs text-[var(--color-text-tertiary)]">{t('onboarding.digestPreview.empty')}</p>
            )}

            {!loading && !error && cards.length > 0 && (
                <div className="space-y-3">
                    {cards.map((card) => (
                        <article key={card.id} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                            <p className="text-xs text-[var(--color-text-tertiary)] mb-1">{card.source_name || 'Source'}</p>
                            <h4 className="text-sm font-semibold text-[var(--color-text-primary)] leading-snug mb-1">
                                {card.title}
                            </h4>
                            <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed mb-2">{card.summary}</p>
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                    <ShieldCheck className="w-3 h-3" />
                                    {t('onboarding.digestPreview.trustScore')}: {Math.round((card.trust_score || 0) * 100)}%
                                </span>
                                <a
                                    href={card.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ai-accent)] hover:opacity-80"
                                >
                                    {t('onboarding.digestPreview.openArticle')} <ExternalLink className="w-3 h-3" />
                                </a>
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </div>
    )
}
