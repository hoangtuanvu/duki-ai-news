import { Shield, AlertTriangle, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type TrustScope = 'feed' | 'article'

type Props = {
    score: number | null
    sources: string[]
    scope?: TrustScope
    compact?: boolean
}

export default function TrustExplainCard({
    score,
    sources,
    scope = 'feed',
    compact = false,
}: Props) {
    const { t } = useTranslation()
    const hasScore = score != null
    const pct = hasScore ? Math.round((score as number) * 100) : 0
    const color =
        pct >= 80
            ? 'var(--color-trust-high)'
            : pct >= 50
                ? 'var(--color-trust-mid)'
                : 'var(--color-trust-low)'

    const tierText = !hasScore
        ? t(`${scope}.trustTierUnknown`)
        : pct >= 80
            ? t(`${scope}.trustTierHigh`)
            : pct >= 50
                ? t(`${scope}.trustTierMid`)
                : t(`${scope}.trustTierLow`)

    const Icon = pct >= 80 ? Shield : AlertTriangle
    const uniqueSources = Array.from(new Set(sources.filter(Boolean))).slice(0, 4)

    return (
        <div className={`rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] ${compact ? 'p-2.5' : 'p-3'}`}>
            <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-1">
                {t(`${scope}.sourceTrustScore`)}
            </p>

            <div className="flex items-center gap-2 mb-2">
                <div className="flex-1 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                </div>
                <span className="text-xs font-bold" style={{ color }}>
                    {hasScore ? `${pct}%` : 'N/A'}
                </span>
            </div>

            <div className="flex items-start gap-1.5 mb-2">
                <Info className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                    <p className="font-semibold text-[var(--color-text-secondary)]">{t(`${scope}.whyThisScore`)}</p>
                    <p className="text-[var(--color-text-tertiary)]">{tierText}</p>
                </div>
            </div>

            {uniqueSources.length > 0 && (
                <div>
                    <p className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-1.5">
                        {t(`${scope}.sourcesUsedInAnalysis`)}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        {uniqueSources.map((source) => (
                            <span
                                key={source}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] border border-[var(--color-border)] text-[var(--color-text-secondary)]"
                            >
                                <Icon className="w-2.5 h-2.5" style={{ color }} />
                                {source}
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}
