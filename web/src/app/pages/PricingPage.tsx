import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getPricing, createCheckout } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import {
    ArrowLeft, Check, Sparkles, Crown, Loader2, Star, Zap, Coins
} from 'lucide-react'

interface CreditPackage {
    id: string
    name: string
    price: number
    credits: number
    period: string
    description: string
    features: string[]
    popular?: boolean
}

interface PricingData {
    model: string
    free_monthly_credits: number
    credit_costs: Record<string, number>
    packages: CreditPackage[]
}

export default function PricingPage() {
    const { t } = useTranslation()
    const user = useAuthStore((s) => s.user)
    const [data, setData] = useState<PricingData | null>(null)
    const [loading, setLoading] = useState(true)
    const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null)
    const [checkoutError, setCheckoutError] = useState<string | null>(null)
    const [searchParams] = useSearchParams()
    const reason = searchParams.get('reason')

    useEffect(() => {
        getPricing()
            .then((d) => setData(d))
            .catch(() => { })
            .finally(() => setLoading(false))
    }, [])

    const handlePurchase = async (packageId: string) => {
        if (packageId === 'free') return
        setCheckoutLoading(packageId)
        setCheckoutError(null)
        try {
            const result = await createCheckout(packageId)
            if (result.checkout_url) {
                window.location.href = result.checkout_url
            }
        } catch (err: any) {
            const detail = err?.response?.data?.detail || err?.message || 'Failed to create checkout'
            setCheckoutError(detail)
        } finally {
            setCheckoutLoading(null)
        }
    }

    return (
        <div className="max-w-5xl mx-auto">
            <Link to="/feeds" className="inline-flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] hover:underline mb-6">
                <ArrowLeft className="w-4 h-4" /> {t('pricing.backToFeed')}
            </Link>

            {/* Header */}
            <div className="text-center mb-10">
                <h1 className="text-3xl font-bold text-[var(--color-text-primary)] tracking-tight mb-2">
                    {t('pricing.title')}
                </h1>
                <p className="text-[var(--color-text-tertiary)]">
                    {t('pricing.subtitle', 'Pay for what you use — buy credit packs anytime')}
                </p>

                {reason && (
                    <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-[var(--color-trust-mid)]/10 text-[var(--color-trust-mid)] rounded-xl text-sm font-medium">
                        <Zap className="w-4 h-4" />
                        {t('article.usageLimitReached', 'You\'ve run out of credits')}
                    </div>
                )}

                {checkoutError && (
                    <div className="mt-4 px-4 py-3 bg-[var(--color-trust-low)]/10 border border-[var(--color-trust-low)]/20 text-[var(--color-trust-low)] rounded-xl text-sm">
                        {checkoutError}
                    </div>
                )}
            </div>

            {/* Current balance */}
            {user && (
                <div className="mb-8 text-center">
                    <div className="inline-flex items-center gap-2 px-5 py-2.5 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-2xl">
                        <Coins className="w-5 h-5 text-[var(--color-ai-accent)]" />
                        <span className="text-sm text-[var(--color-text-secondary)]">{t('pricing.yourBalance', 'Your balance')}:</span>
                        <span className="text-lg font-bold text-[var(--color-text-primary)]">{user.credits_balance ?? 0}</span>
                        <span className="text-sm text-[var(--color-text-tertiary)]">{t('pricing.credits', 'credits')}</span>
                    </div>
                </div>
            )}

            {/* Credit costs info */}
            {data?.credit_costs && (
                <div className="mb-8 flex flex-wrap justify-center gap-4">
                    {Object.entries(data.credit_costs).map(([action, cost]) => (
                        <div key={action} className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)]">
                            <Sparkles className="w-3 h-3" />
                            <span className="capitalize">{action.replace('_', ' ')}</span>
                            <span className="font-medium text-[var(--color-text-secondary)]">= {cost} {cost === 1 ? 'credit' : 'credits'}</span>
                        </div>
                    ))}
                </div>
            )}

            {loading ? (
                <div className="flex justify-center py-20">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--color-text-tertiary)]" />
                </div>
            ) : data?.packages ? (
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                    {data.packages.map((pkg) => {
                        const isPopular = pkg.popular
                        const isFree = pkg.price === 0

                        return (
                            <div
                                key={pkg.id}
                                className={`relative bg-[var(--color-surface-card)] rounded-2xl border p-6 flex flex-col ${isPopular
                                    ? 'border-[var(--color-ai-accent)] ring-2 ring-[var(--color-ai-accent)]/20 shadow-lg'
                                    : 'border-[var(--color-border)]'
                                    }`}
                            >
                                {isPopular && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                                        <span className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--color-ai-accent)] text-white shadow-sm">
                                            <Star className="w-3 h-3" /> {t('pricing.popular', 'Most Popular')}
                                        </span>
                                    </div>
                                )}

                                <div className="mb-4">
                                    <h3 className="text-lg font-semibold text-[var(--color-text-primary)]">{pkg.name}</h3>
                                    <div className="mt-2">
                                        <span className="text-3xl font-bold text-[var(--color-text-primary)]">
                                            {isFree ? t('pricing.free', 'Free') : `$${pkg.price}`}
                                        </span>
                                        {!isFree && (
                                            <span className="text-sm text-[var(--color-text-tertiary)] ml-1">{t('pricing.oneTime', 'one-time')}</span>
                                        )}
                                    </div>
                                    <div className="mt-1 flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] font-medium">
                                        <Coins className="w-4 h-4" />
                                        {pkg.credits} {t('pricing.credits', 'credits')}
                                        {isFree && <span className="text-[var(--color-text-tertiary)] font-normal">/{t('pricing.month', 'mo')}</span>}
                                    </div>
                                </div>

                                <ul className="space-y-2 flex-1 mb-6">
                                    {pkg.features.map((f, i) => (
                                        <li key={i} className="text-sm text-[var(--color-text-secondary)] flex items-start gap-2">
                                            <Check className="w-4 h-4 text-[var(--color-trust-high)] mt-0.5 shrink-0" />
                                            <span>{f}</span>
                                        </li>
                                    ))}
                                </ul>

                                {isFree ? (
                                    <button
                                        disabled
                                        className="w-full py-2.5 text-sm font-medium rounded-xl border border-[var(--color-border)] text-[var(--color-text-tertiary)] cursor-default"
                                    >
                                        {t('pricing.included', 'Included')}
                                    </button>
                                ) : (
                                    <button
                                        onClick={() => handlePurchase(pkg.id)}
                                        disabled={checkoutLoading === pkg.id}
                                        className={`w-full py-2.5 text-sm font-medium rounded-xl transition-colors duration-150 flex items-center justify-center gap-2 min-h-[44px] ${isPopular
                                            ? 'bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90'
                                            : 'bg-[var(--color-surface)] text-[var(--color-text-primary)] border border-[var(--color-border)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)]'
                                            } disabled:opacity-50`}
                                    >
                                        {checkoutLoading === pkg.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <>
                                                <Crown className="w-4 h-4" />
                                                {t('pricing.buyCredits', 'Buy Credits')}
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                        )
                    })}
                </div>
            ) : null}
        </div>
    )
}
