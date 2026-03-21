import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sparkles, Loader2, RefreshCw, Plus, X, AlertCircle } from 'lucide-react'
import { analyzeInterestProfile } from '../../lib/api'

interface ProfileResult {
    topic_distribution: { topic: string; pct: number }[]
    suggest_add: string[]
    suggest_remove: string[]
    insight: string
    total_articles_analyzed: number
}

interface Props {
    onAddTopic: (topic: string) => void
    onRemoveTopic: (topic: string) => void
}

// ─── SVG Radar / Spider chart ─────────────────────────────────────────────────
function RadarChart({ data }: { data: { topic: string; pct: number }[] }) {
    if (data.length === 0) return null

    const size = 200
    const cx = size / 2
    const cy = size / 2
    const maxR = 80
    const n = data.length
    const maxPct = Math.max(...data.map((d) => d.pct), 1)

    const angleFor = (i: number) => (Math.PI * 2 * i) / n - Math.PI / 2

    // Grid rings
    const rings = [0.25, 0.5, 0.75, 1]

    // Points for the filled polygon
    const pts = data.map((d, i) => {
        const r = (d.pct / maxPct) * maxR
        const a = angleFor(i)
        return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
    })
    const polyPoints = pts.map((p) => `${p.x},${p.y}`).join(' ')

    // Label positions (slightly outside maxR)
    const labelR = maxR + 18

    return (
        <svg
            viewBox={`0 0 ${size} ${size}`}
            width={size}
            height={size}
            role="img"
            aria-label="Interest distribution radar chart"
            className="mx-auto"
        >
            {/* Grid rings */}
            {rings.map((frac, ri) => {
                const ringPts = Array.from({ length: n }, (_, i) => {
                    const a = angleFor(i)
                    const r = frac * maxR
                    return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`
                }).join(' ')
                return (
                    <polygon
                        key={ri}
                        points={ringPts}
                        fill="none"
                        stroke="var(--color-border)"
                        strokeWidth={0.75}
                    />
                )
            })}

            {/* Spokes */}
            {data.map((_, i) => {
                const a = angleFor(i)
                return (
                    <line
                        key={i}
                        x1={cx}
                        y1={cy}
                        x2={cx + maxR * Math.cos(a)}
                        y2={cy + maxR * Math.sin(a)}
                        stroke="var(--color-border)"
                        strokeWidth={0.75}
                    />
                )
            })}

            {/* Filled area */}
            <polygon
                points={polyPoints}
                fill="var(--color-ai-accent)"
                fillOpacity={0.18}
                stroke="var(--color-ai-accent)"
                strokeWidth={1.5}
                strokeLinejoin="round"
            />

            {/* Data points */}
            {pts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={3} fill="var(--color-ai-accent)" />
            ))}

            {/* Labels */}
            {data.map((d, i) => {
                const a = angleFor(i)
                const lx = cx + labelR * Math.cos(a)
                const ly = cy + labelR * Math.sin(a)
                const anchor = lx < cx - 5 ? 'end' : lx > cx + 5 ? 'start' : 'middle'
                return (
                    <text
                        key={i}
                        x={lx}
                        y={ly}
                        textAnchor={anchor}
                        dominantBaseline="middle"
                        fontSize={7.5}
                        fill="var(--color-text-secondary)"
                    >
                        {d.topic} {d.pct}%
                    </text>
                )
            })}
        </svg>
    )
}

// ─── Main panel ───────────────────────────────────────────────────────────────
export default function InterestProfilerPanel({ onAddTopic, onRemoveTopic }: Props) {
    const { t, i18n } = useTranslation()
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState(false)
    const [result, setResult] = useState<ProfileResult | null>(null)
    const [appliedAdd, setAppliedAdd] = useState<Set<string>>(new Set())
    const [appliedRemove, setAppliedRemove] = useState<Set<string>>(new Set())

    const run = async () => {
        setLoading(true)
        setError(false)
        try {
            const data = await analyzeInterestProfile(i18n.language)
            setResult(data)
            setAppliedAdd(new Set())
            setAppliedRemove(new Set())
        } catch {
            setError(true)
        } finally {
            setLoading(false)
        }
    }

    const handleAdd = (topic: string) => {
        onAddTopic(topic)
        setAppliedAdd((prev) => new Set([...prev, topic]))
    }

    const handleRemove = (topic: string) => {
        onRemoveTopic(topic)
        setAppliedRemove((prev) => new Set([...prev, topic]))
    }

    return (
        <div className="bg-gradient-to-br from-[var(--color-ai-accent)]/6 to-transparent border border-[var(--color-ai-accent)]/25 rounded-2xl p-5">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                    <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)]" />
                        {t('preferences.profiler.title')}
                    </h2>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">
                        {t('preferences.profiler.subtitle')}
                    </p>
                </div>
                {result && !loading && (
                    <button
                        onClick={run}
                        aria-label={t('preferences.profiler.refresh')}
                        className="flex items-center gap-1 text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {t('preferences.profiler.refresh')}
                    </button>
                )}
            </div>

            {/* Analyze button (shown when no result yet) */}
            {!result && !loading && (
                <button
                    onClick={run}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--color-ai-accent)] text-white !text-sm font-medium hover:opacity-90 active:scale-[0.98] transition-all"
                >
                    <Sparkles className="w-4 h-4" />
                    {t('preferences.profiler.analyzeBtn')}
                </button>
            )}

            {/* Loading state */}
            {loading && (
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--color-text-tertiary)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--color-ai-accent)]" />
                    {t('preferences.profiler.analyzing')}
                </div>
            )}

            {/* Error state */}
            {error && !loading && (
                <div className="flex flex-col items-center gap-3 py-4">
                    <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)]">
                        <AlertCircle className="w-4 h-4" />
                        {t('preferences.profiler.errorRetry')}
                    </div>
                    <button
                        onClick={run}
                        className="text-xs px-4 py-1.5 rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)] transition-colors"
                    >
                        {t('preferences.profiler.refresh')}
                    </button>
                </div>
            )}

            {/* Results */}
            {result && !loading && (
                <div className="mt-4 space-y-5">
                    {/* Radar chart + distribution */}
                    {result.topic_distribution.length > 0 ? (
                        <div>
                            <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-3">
                                {t('preferences.profiler.yourDistribution')}
                            </p>
                            <div className="flex flex-col sm:flex-row items-center gap-4">
                                <RadarChart data={result.topic_distribution} />
                                {/* Legend bar list */}
                                <div className="flex-1 space-y-1.5 w-full sm:w-auto">
                                    {result.topic_distribution.map(({ topic, pct }) => (
                                        <div key={topic} className="flex items-center gap-2">
                                            <div
                                                className="h-1.5 rounded-full bg-[var(--color-ai-accent)] min-w-[4px]"
                                                style={{ width: `${Math.max(pct, 4)}%` }}
                                            />
                                            <span className="text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                                                {topic}
                                                <span className="ml-1 text-[10px] text-[var(--color-text-tertiary)]">
                                                    {pct}%
                                                </span>
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <p className="text-sm text-[var(--color-text-tertiary)] text-center py-3">
                            {t('preferences.profiler.noData')}
                        </p>
                    )}

                    {/* AI insight */}
                    {result.insight && (
                        <div className="bg-[var(--color-surface)] rounded-xl px-4 py-3 border border-[var(--color-border)]">
                            <p className="text-[11px] font-semibold text-[var(--color-ai-accent)] uppercase tracking-wide mb-1">
                                {t('preferences.profiler.insight')}
                            </p>
                            <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                                {result.insight}
                            </p>
                        </div>
                    )}

                    {/* Suggest add */}
                    {result.suggest_add.length > 0 && (
                        <div>
                            <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">
                                {t('preferences.profiler.suggestAdd')}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {result.suggest_add.map((topic) => (
                                    <button
                                        key={topic}
                                        onClick={() => handleAdd(topic)}
                                        disabled={appliedAdd.has(topic)}
                                        className={`inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${appliedAdd.has(topic)
                                            ? 'border-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)] cursor-default'
                                            : 'border-[var(--color-ai-accent)]/30 bg-[var(--color-ai-accent)]/6 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/15'
                                            }`}
                                    >
                                        <Plus className="w-3 h-3" />
                                        {topic}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Suggest remove */}
                    {result.suggest_remove.length > 0 && (
                        <div>
                            <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">
                                {t('preferences.profiler.suggestRemove')}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {result.suggest_remove.map((topic) => (
                                    <button
                                        key={topic}
                                        onClick={() => handleRemove(topic)}
                                        disabled={appliedRemove.has(topic)}
                                        className={`inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${appliedRemove.has(topic)
                                            ? 'border-[var(--color-trust-low)]/40 bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]/60 cursor-default line-through'
                                            : 'border-[var(--color-text-tertiary)]/30 text-[var(--color-text-tertiary)] hover:border-[var(--color-trust-low)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/6'
                                            }`}
                                    >
                                        <X className="w-3 h-3" />
                                        {topic}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
