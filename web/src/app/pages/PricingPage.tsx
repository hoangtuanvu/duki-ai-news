import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getPricing, createCheckout } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import {
    ArrowLeft, Check, Sparkles, Crown, Loader2, Star, Zap, MessageCircle
} from 'lucide-react'

interface PricingPlan {
    id: string
    name: string
    price: number
    period: string
    ai_summaries_per_month: number
    qa_per_month?: number
    features: string[]
}

export default function PricingPage() {
    const { t } = useTranslation()
    const user = useAuthStore((s) => s.user)
    const [plans, setPlans] = useState<PricingPlan[]>([])
    const [loading, setLoading] = useState(true)
    const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null)
    const [checkoutError, setCheckoutError] = useState<string | null>(null)
    const [searchParams] = useSearchParams()
    const reason = searchParams.get('reason') // 'summary_limit' or 'qa_limit'

    useEffect(() => {
        getPricing()
            .then((data) => setPlans(data?.plans || []))
            .catch(() => { })
            .finally(() => setLoading(false))
    }, [])

    const handleUpgrade = async (planId: string) => {
        setCheckoutLoading(planId)
        setCheckoutError(null)
        try {
            const data = await createCheckout(planId)
            if (data.checkout_url) {
                window.location.href = data.checkout_url
            }
        } catch (err: any) {
            const detail = err?.response?.data?.detail || err?.message || 'Failed to create checkout'
            setCheckoutError(detail)
        } finally {
            setCheckoutLoading(null)
        }
    }

    const currentPlan = user?.plan || 'free'

    return (
        <div className="max-w-4xl mx-auto">
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] hover:underline mb-6">
                <ArrowLeft className="w-4 h-4" /> {t('pricing.backToFeed')}
            </Link>

            {/* Header */}
            <div className="text-center mb-10">
                <h1 className="text-3xl font-bold text-[var(--color-text-primary)] tracking-tight mb-2">
                    {t('pricing.title')}
                </h1>
                <p className="text-[var(--color-text-tertiary)]">
                    {t('pricing.subtitle')}
                </p>

                {reason && (
                    <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-[var(--color-trust-mid)]/10 text-[var(--color-trust-mid)] rounded-xl text-sm font-medium">
                        <Zap className="w-4 h-4" />
                        {reason === 'qa_limit' ? t('article.qaLimitReached') : t('article.usageLimitReached')}
                    </div>
                )}

                {checkoutError && (
                    <div className="mt-4 px-4 py-3 bg-[var(--color-trust-low)]/10 border border-[var(--color-trust-low)]/20 text-[var(--color-trust-low)] rounded-xl text-sm">
                        {checkoutError}
                    </div>
                )}
            </div>

            {loading ? (
                <div className="flex justify-center py-20">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--color-text-tertiary)]" />
                </div>
            ) : (
                <div className="grid gap-6 sm:grid-cols-3">
                    {plans.map((plan, idx) => {
                        const isCurrent = currentPlan === plan.id
                        const isPopular = idx === 1

                        return (
                            <div
                                key={plan.id}
                                className={`relative bg-[var(--color-surface-card)] rounded-2xl border p-6 flex flex-col ${isPopular
                                        ? 'border-[var(--color-ai-accent)] ring-2 ring-[var(--color-ai-accent)]/20 shadow-lg'
                                        : 'border-[var(--color-border)]'
                                    }`}
                            >
                                {isPopular && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                                        <span className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--color-ai-accent)] text-white shadow-sm">
                                            <Star className="w-3 h-3" /> {t('pricing.popular')}
                                        </span>
                                    </div>
                                )}

                                <div className="mb-4">
                                    <h3 className="text-lg font-semibold text-[var(--color-text-primary)]">{plan.name}</h3>
                                    <div className="mt-2">
                                        <span className="text-3xl font-bold text-[var(--color-text-primary)]">
                                            {plan.price === 0 ? t('pricing.free') : `$${plan.price}`}
                                        </span>
                                        {plan.price > 0 && (
                                            <span className="text-sm text-[var(--color-text-tertiary)]">/{t('pricing.month')}</span>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-2 mb-4">
                                    <div className="flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] font-medium">
                                        <Sparkles className="w-4 h-4" />
                                        {plan.ai_summaries_per_month} {t('profile.summariesMonth')}
                                    </div>
                                    {plan.qa_per_month != null && (
                                        <div className="flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] font-medium">
                                            <MessageCircle className="w-4 h-4" />
                                            {plan.qa_per_month} {t('profile.qaMonth')}
                                        </div>
                                    )}
                                </div>

                                <ul className="space-y-2 flex-1 mb-6">
                                    {plan.features.map((f, i) => (
                                        <li key={i} className="text-sm text-[var(--color-text-secondary)] flex items-start gap-2">
                                            <Check className="w-4 h-4 text-[var(--color-trust-high)] mt-0.5 shrink-0" />
                                            <span>{f}</span>
                                        </li>
                                    ))}
                                </ul>

                                {isCurrent ? (
                                    <button
                                        disabled
                                        className="w-full py-2.5 text-sm font-medium rounded-xl border border-[var(--color-border)] text-[var(--color-text-tertiary)] cursor-default"
                                    >
                                        {t('pricing.currentPlan')}
                                    </button>
                                ) : plan.price > 0 ? (
                                    <button
                                        onClick={() => handleUpgrade(plan.id)}
                                        disabled={checkoutLoading === plan.id}
                                        className={`w-full py-2.5 text-sm font-medium rounded-xl transition-colors duration-150 flex items-center justify-center gap-2 min-h-[44px] ${isPopular
                                                ? 'bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90'
                                                : 'bg-[var(--color-surface)] text-[var(--color-text-primary)] border border-[var(--color-border)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)]'
                                            } disabled:opacity-50`}
                                    >
                                        {checkoutLoading === plan.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <>
                                                <Crown className="w-4 h-4" />
                                                {t('profile.upgrade')}
                                            </>
                                        )}
                                    </button>
                                ) : (
                                    <button
                                        disabled
                                        className="w-full py-2.5 text-sm font-medium rounded-xl border border-[var(--color-border)] text-[var(--color-text-tertiary)] cursor-default"
                                    >
                                        {t('pricing.getStarted')}
                                    </button>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
