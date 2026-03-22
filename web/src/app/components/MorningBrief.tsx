/**
 * MorningBrief — "5-minute value session" card shown at the top of the feed.
 *
 * Goal: user opens app → scans 3 key articles → gets 1 AI insight → feels done.
 * "Đọc xong rồi, biết hết tin quan trọng hôm nay."
 *
 * Data: uses SmartDigest articles (already loaded in FeedPage — zero extra API calls).
 * State: read/dismiss persisted to localStorage, keyed by today's date so it
 *        resets every morning automatically.
 */

import { useState, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
    Sun, CheckCircle2, Clock, ChevronDown, ChevronUp,
    X, Zap, Sparkles, ArrowRight, Check
} from 'lucide-react'

interface Article {
    id: string
    url: string
    title: string | null
    source_name: string | null
    thumbnail_url: string | null
    reading_time_minutes: number | null
    recommendation_reasons: string[]
    extractive_summary: string | null
    topics: string[] | null
}

interface Props {
    articles: Article[]                     // top 3 from SmartDigest
    onArticleRead: (id: string) => void     // call parent's handleMarkSeen
}

// Stable localStorage key per calendar-day (YYYY-MM-DD)
function todayKey(suffix: string) {
    const d = new Date()
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return `duki_brief_${ymd}_${suffix}`
}

function loadSet(key: string): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')) } catch { return new Set() }
}
function saveSet(key: string, s: Set<string>) {
    try { localStorage.setItem(key, JSON.stringify([...s])) } catch { /* quota */ }
}

export default function MorningBrief({ articles, onArticleRead }: Props) {
    const { t } = useTranslation()
    const location = useLocation()

    const DISMISS_KEY = todayKey('dismissed')
    const READ_KEY = todayKey('read')

    const [collapsed, setCollapsed] = useState(false)
    const [dismissed, setDismissed] = useState(() => !!localStorage.getItem(DISMISS_KEY))
    const [readIds, setReadIds] = useState<Set<string>>(() => loadSet(READ_KEY))
    const completedBannerShown = useRef(false)
    const [showCompleted, setShowCompleted] = useState(false)

    const brief = articles.slice(0, 3)

    // Total estimated reading time in minutes
    const totalMins = brief.reduce((acc, a) => acc + (a.reading_time_minutes ?? 2), 0)
    const readCount = brief.filter(a => readIds.has(a.id)).length
    const remaining = totalMins - brief.filter(a => readIds.has(a.id))
        .reduce((acc, a) => acc + (a.reading_time_minutes ?? 2), 0)
    const percentDone = brief.length > 0 ? Math.round((readCount / brief.length) * 100) : 0
    const allDone = readCount >= brief.length && brief.length > 0

    // AI insight: first recommendation reason of the top article
    const insightArticle = brief[0]
    const insightText = insightArticle?.recommendation_reasons?.[0] || null

    // Show completion banner when all articles read
    useEffect(() => {
        if (allDone && !completedBannerShown.current) {
            completedBannerShown.current = true
            setShowCompleted(true)
        }
    }, [allDone])

    const handleRead = (id: string) => {
        setReadIds(prev => {
            const next = new Set(prev)
            next.add(id)
            saveSet(READ_KEY, next)
            return next
        })
        onArticleRead(id)
    }

    const handleDismiss = () => {
        try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* quota */ }
        setDismissed(true)
    }

    if (dismissed || brief.length === 0) return null

    // ── Completion state ─────────────────────────────────────────────────────
    if (showCompleted) {
        return (
            <div
                className="rounded-2xl border border-[var(--color-trust-high)]/30 bg-gradient-to-br from-[var(--color-trust-high)]/8 to-[var(--color-trust-high)]/3 p-5 mb-5"
                style={{ animation: 'briefIn 0.3s ease-out' }}
            >
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-[var(--color-trust-high)]/15 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5 text-[var(--color-trust-high)]" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-[var(--color-text-primary)]">{t('brief.allDoneTitle')}</p>
                        <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 leading-relaxed">{t('brief.allDoneDesc')}</p>
                        <div className="flex items-center gap-3 mt-3">
                            <button
                                onClick={handleDismiss}
                                className="!text-xs font-medium text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
                            >
                                {t('brief.dismiss')}
                            </button>
                            <span className="text-[var(--color-border)]">·</span>
                            <button
                                onClick={() => setShowCompleted(false)}
                                className="!text-xs font-semibold text-[var(--color-ai-accent)] hover:underline transition-colors"
                            >
                                {t('brief.continueReading')}
                            </button>
                        </div>
                    </div>
                    <button
                        onClick={handleDismiss}
                        className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-trust-high)]/10 transition-colors shrink-0"
                        aria-label={t('brief.dismiss')}
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>
        )
    }

    // ── Main brief card ──────────────────────────────────────────────────────
    return (
        <div
            className="rounded-2xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-br from-[var(--color-ai-accent)]/[0.05] to-transparent mb-5 overflow-hidden"
            style={{ animation: 'briefIn 0.3s ease-out' }}
        >
            {/* Header row */}
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--color-ai-accent)]/10">
                <div className="w-7 h-7 rounded-xl bg-[var(--color-ai-accent)]/12 flex items-center justify-center shrink-0">
                    <Sun className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                </div>
                <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-[var(--color-text-primary)] leading-tight">{t('brief.title')}</p>
                    <p className="text-[10px] text-[var(--color-text-tertiary)] leading-tight">
                        {allDone
                            ? t('brief.allDone')
                            : t('brief.subtitle', { mins: remaining > 0 ? remaining : totalMins })
                        }
                    </p>
                </div>

                {/* Progress fraction */}
                <span className={`text-[11px] font-bold tabular-nums ${allDone ? 'text-[var(--color-trust-high)]' : 'text-[var(--color-ai-accent)]'}`}>
                    {readCount}/{brief.length}
                </span>

                {/* Collapse toggle */}
                <button
                    onClick={() => setCollapsed(p => !p)}
                    className="p-1 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
                    aria-label={collapsed ? t('brief.expand') : t('brief.collapse')}
                >
                    {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>

                {/* Dismiss */}
                <button
                    onClick={handleDismiss}
                    className="p-1 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
                    aria-label={t('brief.dismiss')}
                >
                    <X className="w-4 h-4" />
                </button>
            </div>

            {/* Progress bar */}
            <div className="h-1 bg-[var(--color-surface)]">
                <div
                    className={`h-full transition-all duration-500 ease-out rounded-r-full ${allDone ? 'bg-[var(--color-trust-high)]' : 'bg-[var(--color-ai-accent)]'}`}
                    style={{ width: `${percentDone}%` }}
                />
            </div>

            {/* Collapsible body */}
            {!collapsed && (
                <div className="px-4 pt-3 pb-4 space-y-2">
                    {/* Article rows */}
                    {brief.map((article, idx) => {
                        const isRead = readIds.has(article.id)
                        return (
                            <Link
                                key={article.id}
                                to={`/article/${article.id}`}
                                state={{ backgroundLocation: location, articleUrl: article.url, articleTitle: article.title }}
                                onClick={() => handleRead(article.id)}
                                className={`flex items-start gap-3 p-2.5 rounded-xl transition-all group ${isRead
                                    ? 'opacity-60 hover:opacity-80'
                                    : 'hover:bg-[var(--color-surface-card)]'
                                    }`}
                            >
                                {/* Number / check indicator */}
                                <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${isRead
                                    ? 'bg-[var(--color-trust-high)]/15 border-[var(--color-trust-high)]/30 text-[var(--color-trust-high)]'
                                    : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] group-hover:border-[var(--color-ai-accent)]/40'
                                    }`}>
                                    {isRead
                                        ? <Check className="w-2.5 h-2.5" />
                                        : <span className="text-[9px] font-bold leading-none">{idx + 1}</span>
                                    }
                                </div>

                                {/* Thumbnail */}
                                {article.thumbnail_url && (
                                    <div className="w-12 h-9 rounded-lg overflow-hidden shrink-0 bg-[var(--color-surface)]">
                                        <img src={article.thumbnail_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                                    </div>
                                )}

                                {/* Text */}
                                <div className="flex-1 min-w-0">
                                    <p className={`text-sm font-semibold leading-snug line-clamp-2 transition-colors ${isRead
                                        ? 'text-[var(--color-text-tertiary)] line-through decoration-[var(--color-text-tertiary)]/30'
                                        : 'text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)]'
                                        }`}>
                                        {article.title || '—'}
                                    </p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                        {article.source_name && (
                                            <span className="text-[10px] font-semibold text-[var(--color-ai-accent)]">{article.source_name}</span>
                                        )}
                                        {article.reading_time_minutes != null && (
                                            <span className="flex items-center gap-0.5 text-[10px] text-[var(--color-text-tertiary)]">
                                                <Clock className="w-2.5 h-2.5" />
                                                {article.reading_time_minutes}m
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <ArrowRight className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] shrink-0 mt-1 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </Link>
                        )
                    })}

                    {/* AI Insight strip */}
                    {insightText && (
                        <div className="flex items-start gap-2 mt-3 pt-3 border-t border-[var(--color-ai-accent)]/10">
                            <div className="w-5 h-5 rounded-lg bg-[var(--color-ai-accent)]/12 flex items-center justify-center shrink-0 mt-0.5">
                                <Sparkles className="w-2.5 h-2.5 text-[var(--color-ai-accent)]" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-ai-accent)] mb-0.5">{t('brief.aiInsightLabel')}</p>
                                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">{insightText}</p>
                            </div>
                        </div>
                    )}

                    {/* Est. time footer */}
                    <div className="flex items-center gap-1.5 pt-1">
                        <Clock className="w-3 h-3 text-[var(--color-text-tertiary)]" />
                        <p className="text-[10px] text-[var(--color-text-tertiary)]">
                            {allDone
                                ? t('brief.estComplete')
                                : t('brief.estTime', { mins: remaining > 0 ? remaining : totalMins })
                            }
                        </p>
                        {allDone && <Zap className="w-3 h-3 text-[var(--color-trust-high)]" />}
                    </div>
                </div>
            )}

            <style>{`
                @keyframes briefIn {
                    from { opacity: 0; transform: translateY(-6px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </div>
    )
}
