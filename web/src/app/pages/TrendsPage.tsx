import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  getTrends, getTrendsSummary, getTrendsSummaryStream,
  getUnseenArticles, getTopicSummary, getTopicSummaryStream, getPreferences,
  getPublicTrendsSummary,
} from '../../lib/api'
import {
  TrendingUp, ArrowRight, Flame, BarChart3, Sparkles,
  FileText, ExternalLink, Lock, Zap, AlertTriangle, RefreshCw,
  ChevronLeft, ChevronRight, Brain, Radio, Newspaper, Activity,
  ArrowUpRight, PanelLeftClose, PanelLeftOpen, X, Loader2,
} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuthStore } from '../../store/authStore'

// ── localStorage cache helpers ─────────────────────────────────────────
const todayKey = () => new Date().toISOString().slice(0, 10)
const CACHE_PFX = 'duki_trend'
const getCached = (key: string): string | null => {
  try { return localStorage.getItem(key) } catch { return null }
}
const setCache = (key: string, value: string): void => {
  try { localStorage.setItem(key, value) } catch { }
}
const clearCache = (key: string): void => {
  try { localStorage.removeItem(key) } catch { }
}

interface TrendItem {
  id: string
  topic: string
  score: number
  article_count: number
  description?: string
  article_ids: string[]
  evidence_articles?: { id: string; title?: string; url?: string; source_name?: string; published_at?: string }[]
  source_names?: string[]
  window_start?: string
  window_end?: string
}

interface ArticlePreview {
  id: string
  title?: string
  url: string
  source_name?: string
  published_at?: string
  thumbnail_url?: string
}

function TrendSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-2xl p-4 border border-[var(--color-border)] bg-[var(--color-surface-card)] animate-pulse">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--color-border)]" />
            <div className="flex-1 space-y-2.5">
              <div className="h-4 bg-[var(--color-border)] rounded-lg w-3/4" />
              <div className="h-3 bg-[var(--color-border)] rounded-lg w-1/2" />
              <div className="h-1.5 bg-[var(--color-border)] rounded-full w-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function SummarySkeleton() {
  return (
    <div className="space-y-2.5 animate-pulse">
      <div className="h-3.5 bg-[var(--color-border)] rounded-lg w-full" />
      <div className="h-3.5 bg-[var(--color-border)] rounded-lg w-5/6" />
      <div className="h-3.5 bg-[var(--color-border)] rounded-lg w-4/6" />
      <div className="h-3.5 bg-[var(--color-border)] rounded-lg w-5/6" />
    </div>
  )
}

export default function TrendsPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const updateCredits = useAuthStore((s) => s.updateCredits)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('duki_trends_sidebar') === '1')
  const toggleSidebar = () => setSidebarCollapsed(prev => {
    const next = !prev
    localStorage.setItem('duki_trends_sidebar', next ? '1' : '0')
    return next
  })

  const [trends, setTrends] = useState<TrendItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedTrend, setSelectedTrend] = useState<TrendItem | null>(null)
  const [trendArticles, setTrendArticles] = useState<ArticlePreview[]>([])
  const [articlesLoading, setArticlesLoading] = useState(false)

  const [summary, setSummary] = useState('')
  const [summaryLoading, setSummaryLoading] = useState(() => !!user)
  const [summaryStreaming, setSummaryStreaming] = useState(false)

  const [topicSummary, setTopicSummary] = useState('')
  const [topicSummaryLoading, setTopicSummaryLoading] = useState(false)
  const [topicSummaryStreaming, setTopicSummaryStreaming] = useState(false)

  const [creditsRemaining, setCreditsRemaining] = useState<number>(user?.credits_balance ?? 100)
  const [insufficientCredits, setInsufficientCredits] = useState(false)

  const [preferStreaming, setPreferStreaming] = useState(false)
  const [summaryLanguage, setSummaryLanguage] = useState<'en' | 'vi'>(
    i18n.language?.startsWith('vi') ? 'vi' : 'en'
  )

  // Keep summaryLanguage in sync with the app-wide language toggle (globe icon in nav)
  useEffect(() => {
    const newLang: 'en' | 'vi' = i18n.language?.startsWith('vi') ? 'vi' : 'en'
    setSummaryLanguage(newLang)
    setSummary('')
    setTopicSummary('')
    streamAbortRef.current?.()
    topicStreamAbortRef.current?.()
  }, [i18n.language])

  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  // Mobile topic articles bottom sheet
  const [mobileTopicSheet, setMobileTopicSheet] = useState<TrendItem | null>(null)
  const [mobileSheetArticles, setMobileSheetArticles] = useState<ArticlePreview[]>([])
  const [mobileSheetLoading, setMobileSheetLoading] = useState(false)

  const streamAbortRef = useRef<(() => void) | null>(null)
  const topicStreamAbortRef = useRef<(() => void) | null>(null)

  const handleMobileChipTap = async (trend: TrendItem) => {
    setMobileTopicSheet(trend)
    setMobileSheetLoading(true)
    setMobileSheetArticles([])
    try {
      const data = await getUnseenArticles(10, 0, 0, 'date', 'desc', undefined, trend.topic)
      setMobileSheetArticles(data.articles || [])
    } catch {
      setMobileSheetArticles([])
    }
    setMobileSheetLoading(false)
  }

  /** Translate a topic name using i18n keys with fallback to raw topic */
  const translateTopic = (topic: string) => {
    const key = `topic.${topic}`
    const translated = t(key)
    return translated === key ? topic : translated
  }

  // Load preferences (streaming flag)
  useEffect(() => {
    if (!user) return
    getPreferences().then((p) => {
      if (p?.prefer_streaming) setPreferStreaming(true)
    }).catch(() => { })
  }, [user])

  useEffect(() => {
    loadTrends()
    if (user) loadSummary()
    else loadGuestSummary()
  }, [user])

  const loadTrends = async () => {
    setLoading(true)
    try {
      const data = await getTrends(20)
      setTrends(data.trends || [])
      setLastUpdated(new Date())
    } catch { /* ignore */ }
    setLoading(false)
  }

  const loadGuestSummary = async () => {
    const cacheKey = `${CACHE_PFX}_summary_guest_${summaryLanguage}_${todayKey()}`
    const cached = getCached(cacheKey)
    if (cached) { setSummary(cached); setSummaryLoading(false); return }
    setSummaryLoading(true)
    try {
      const data = await getPublicTrendsSummary(summaryLanguage)
      if (data?.summary) { setSummary(data.summary); setCache(cacheKey, data.summary) }
    } catch { /* best effort */ }
    setSummaryLoading(false)
  }

  const loadSummary = async (forceRefresh = false) => {
    const cacheKey = `${CACHE_PFX}_summary_${summaryLanguage}_${todayKey()}`
    if (forceRefresh) clearCache(cacheKey)

    const cached = getCached(cacheKey)
    if (cached) {
      setSummary(cached)
      setSummaryLoading(false)
      return
    }

    if (preferStreaming) {
      setSummaryLoading(false)
      setSummaryStreaming(true)
      setSummary('')
      let accumulated = ''
      let aborted = false
      streamAbortRef.current = () => { aborted = true }
      try {
        await getTrendsSummaryStream(
          10,
          summaryLanguage,
          (chunk) => {
            if (aborted) return
            accumulated += chunk
            setSummary(accumulated)
          },
          (data) => {
            if (aborted) return
            if (accumulated) setCache(cacheKey, accumulated)
            if (data.credits_remaining !== undefined) {
              setCreditsRemaining(data.credits_remaining)
              updateCredits(data.credits_remaining)
            }
            if (data.trends?.length) mergeTrendEvidence(data.trends)
          },
          (error) => {
            if (!aborted) console.warn('Trend summary stream error:', error)
          },
        )
      } catch (err: any) {
        if (!aborted) handleCreditError(err)
      }
      setSummaryStreaming(false)
      streamAbortRef.current = null
    } else {
      setSummaryLoading(true)
      try {
        const data = await getTrendsSummary(10, summaryLanguage)
        const summaryText = data.summary || ''
        setSummary(summaryText)
        if (summaryText) setCache(cacheKey, summaryText)
        if (data.credits_remaining !== undefined) {
          setCreditsRemaining(data.credits_remaining)
          updateCredits(data.credits_remaining)
        }
        if (data.trends?.length) mergeTrendEvidence(data.trends)
      } catch (err: any) {
        handleCreditError(err)
      }
      setSummaryLoading(false)
    }
  }

  const mergeTrendEvidence = (incomingTrends: TrendItem[]) => {
    setTrends(prev => {
      if (prev.length === 0) return incomingTrends
      const evidenceMap = new Map(incomingTrends.map((t) => [t.topic, t]))
      return prev.map(trend => {
        const ev = evidenceMap.get(trend.topic)
        return ev ? { ...trend, evidence_articles: ev.evidence_articles, source_names: ev.source_names } : trend
      })
    })
  }

  const handleCreditError = (err: any) => {
    if (err.code === 'INSUFFICIENT_CREDITS') {
      setInsufficientCredits(true)
      setCreditsRemaining(err.credits_balance ?? 0)
      updateCredits(err.credits_balance ?? 0)
    }
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    setSummary('')
    setTopicSummary('')
    setSelectedTrend(null)
    await Promise.all([loadTrends(), loadSummary(true)])
    setRefreshing(false)
  }

  // Re-load summary when language or streaming preference changes
  useEffect(() => {
    if (user) loadSummary()
  }, [summaryLanguage, preferStreaming])

  const selectTrend = async (trend: TrendItem) => {
    // Abort any ongoing topic summary stream
    topicStreamAbortRef.current?.()

    setSelectedTrend(trend)
    setArticlesLoading(true)
    setTopicSummary('')
    setTopicSummaryLoading(true)
    setTopicSummaryStreaming(false)

    try {
      const data = await getUnseenArticles(10, 0, 0, 'date', 'desc', undefined, trend.topic)
      setTrendArticles(data.articles || [])
    } catch {
      setTrendArticles([])
    }
    setArticlesLoading(false)

    if (!user) {
      setTopicSummary(t('trends.guestTopicTeaser'))
      setTopicSummaryLoading(false)
      return
    }

    const cacheKey = `${CACHE_PFX}_topic_${trend.topic}_${summaryLanguage}_${todayKey()}`
    const cached = getCached(cacheKey)
    if (cached) {
      setTopicSummary(cached)
      setTopicSummaryLoading(false)
      return
    }

    setTopicSummaryLoading(false)

    if (preferStreaming) {
      setTopicSummaryStreaming(true)
      let accumulated = ''
      let aborted = false
      topicStreamAbortRef.current = () => { aborted = true }
      try {
        await getTopicSummaryStream(
          trend.topic,
          summaryLanguage,
          (chunk) => {
            if (aborted) return
            accumulated += chunk
            setTopicSummary(accumulated)
          },
          (data) => {
            if (aborted) return
            if (accumulated) setCache(cacheKey, accumulated)
            if (data.credits_remaining !== undefined) {
              setCreditsRemaining(data.credits_remaining)
              updateCredits(data.credits_remaining)
            }
          },
          (error) => {
            if (!aborted) console.warn('Topic summary stream error:', error)
          },
        )
      } catch (err: any) {
        if (!aborted) handleCreditError(err)
      }
      setTopicSummaryStreaming(false)
      topicStreamAbortRef.current = null
    } else {
      setTopicSummaryLoading(true)
      try {
        const data = await getTopicSummary(trend.topic, summaryLanguage)
        const topicText = data.summary || ''
        setTopicSummary(topicText)
        if (topicText) setCache(cacheKey, topicText)
        if (data.credits_remaining !== undefined) {
          setCreditsRemaining(data.credits_remaining)
          updateCredits(data.credits_remaining)
        }
      } catch (err: any) {
        handleCreditError(err)
      }
      setTopicSummaryLoading(false)
    }
  }

  const maxScore = trends.length > 0 ? Math.max(...trends.map((t) => t.score)) : 1

  const SUMMARY_MD_CLASSES = 'prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-relaxed [&_p]:my-1.5 [&_li]:leading-relaxed [&_ul]:space-y-1 [&_ol]:space-y-1 [&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)] [&_a]:text-[var(--color-ai-accent)] [&_ul]:list-none [&_ul]:pl-0 [&_li]:flex [&_li]:gap-2 [&_li]:before:content-["•"] [&_li]:before:text-[var(--color-ai-accent)] [&_li]:before:font-bold [&_li]:before:shrink-0 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold'

  // ── Heat gradient class by rank
  const heatClass = (idx: number) => {
    if (idx === 0) return 'from-orange-500 to-rose-500'
    if (idx <= 2) return 'from-[var(--color-ai-accent)] to-violet-500'
    if (idx <= 6) return 'from-[var(--color-ai-accent)] to-[var(--color-ai-accent)]/60'
    return 'from-[var(--color-ai-accent)]/60 to-[var(--color-ai-accent)]/30'
  }

  const rankBgClass = (idx: number) => {
    if (idx === 0) return 'bg-gradient-to-br from-orange-500/20 to-rose-500/20 text-orange-500'
    if (idx <= 2) return 'bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]'
    return 'bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)]'
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden bg-[var(--color-surface)]">

      {/* ── LEFT: compact trend sidebar (desktop only) ─────────────────── */}
      <aside className={`shrink-0 border-r border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden lg:flex flex-col overflow-hidden transition-all duration-300 ease-in-out ${sidebarCollapsed ? 'w-0 !border-r-0' : 'w-72'}`} aria-label="Trending topics list">
        {/* Sidebar header */}
        <div className="px-3 py-3 border-b border-[var(--color-border)]/60 shrink-0 space-y-2 min-w-[18rem]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-5 h-5 rounded-md bg-gradient-to-br from-orange-500 to-rose-500 flex items-center justify-center">
                <Radio className="w-2.5 h-2.5 text-white" />
              </div>
              <span className="text-xs font-bold text-[var(--color-text-primary)]">{t('trends.title')}</span>
              {trends.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]">
                  {trends.length}
                </span>
              )}
            </div>
            <button
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
              title={t('feed.collapseSidebar')}
              aria-label={t('feed.collapseSidebar')}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
          {lastUpdated && (
            <p className="text-[9px] text-[var(--color-text-tertiary)] tabular-nums">
              {t('trends.lastUpdated')} {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>

        {/* Trend list */}
        <div className="flex-1 overflow-y-auto py-1" role="list">
          {loading ? (
            <div className="p-2 space-y-1">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="h-9 rounded-xl bg-[var(--color-border)]/50 animate-pulse" style={{ animationDelay: `${i * 40}ms` }} />
              ))}
            </div>
          ) : trends.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-2 p-4 text-center">
              <BarChart3 className="w-6 h-6 text-[var(--color-text-tertiary)]" />
              <p className="text-xs text-[var(--color-text-tertiary)]">{t('trends.empty')}</p>
            </div>
          ) : trends.map((trend, idx) => {
            const isSelected = selectedTrend?.id === trend.id
            const barWidth = Math.max(8, (trend.score / maxScore) * 100)
            const isHot = idx < 3
            return (
              <div
                key={trend.id}
                role="listitem"
                className={`group/trendrow flex items-center border-l-2 transition-all duration-150 ${isSelected
                  ? 'bg-[var(--color-ai-accent)]/8 border-l-[var(--color-ai-accent)]'
                  : 'hover:bg-[var(--color-surface-card)] border-l-transparent'
                  }`}
              >
                <button
                  onClick={() => selectTrend(trend)}
                  className="flex-1 min-w-0 text-left px-2.5 py-2 flex items-center gap-2"
                  aria-pressed={isSelected}
                  title={translateTopic(trend.topic)}
                >
                  <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 !text-[12px] font-bold transition-all ${isHot
                    ? idx === 0 ? 'bg-gradient-to-br from-orange-500/20 to-rose-500/20 text-orange-500'
                      : 'bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]'
                    : 'text-[var(--color-text-tertiary)]'
                    }`}>
                    {isHot ? <Flame className="w-3 h-3" /> : idx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className={`!text-[11px] font-medium truncate leading-tight ${isSelected ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-secondary)] group-hover/trendrow:text-[var(--color-text-primary)]'} transition-colors`}>
                      {translateTopic(trend.topic)}
                    </p>
                    <div className="mt-1 h-0.5 rounded-full bg-[var(--color-border)] overflow-hidden">
                      <div className={`h-full rounded-full bg-gradient-to-r ${heatClass(idx)} transition-all duration-700`} style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                  <span className="!text-[9px] text-[var(--color-text-tertiary)] shrink-0 tabular-nums group-hover/trendrow:opacity-0 transition-opacity">
                    {trend.article_count}
                  </span>
                </button>
                <button
                  onClick={() => navigate('/deep-analysis', { state: { analysisTopic: trend.topic } })}
                  aria-label={`${t('trends.deepAnalyze')}: ${translateTopic(trend.topic)}`}
                  className="opacity-0 group-hover/trendrow:opacity-100 shrink-0 mr-1.5 p-1 rounded-md hover:bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)] transition-all duration-150"
                >
                  <Brain className="w-3 h-3" />
                </button>
              </div>
            )
          })}
        </div>

        {user && (
          <div className="px-3 py-2.5 border-t border-[var(--color-border)]/60 flex items-center gap-1.5 shrink-0">
            <Zap className="w-3 h-3 text-[var(--color-ai-accent)]" />
            <span className="text-[10px] text-[var(--color-text-tertiary)]">{creditsRemaining} {t('nav.credits', { defaultValue: 'credits' })}</span>
          </div>
        )}
      </aside>

      {/* Sidebar expand strip — shown when collapsed (desktop only) */}
      {sidebarCollapsed && (
        <button
          onClick={toggleSidebar}
          className="hidden lg:flex items-center justify-center w-8 shrink-0 border-r border-[var(--color-border)]/60 bg-[var(--color-surface)] hover:bg-[var(--color-surface-card)] transition-colors cursor-pointer group"
          title={t('feed.expandSidebar')}
          aria-label={t('feed.expandSidebar')}
        >
          <PanelLeftOpen className="w-4 h-4 text-[var(--color-text-tertiary)] group-hover:text-[var(--color-ai-accent)] transition-colors" />
        </button>
      )}

      {/* ── MAIN content ──────────────────────────────────────────────── */}
      <main className="flex-1 min-w-0 overflow-y-auto">

        {/* Mobile sticky header */}
        <div className="lg:hidden sticky top-0 z-10 px-4 py-2.5 border-b border-[var(--color-border)]/60 bg-[var(--color-surface)]/95 backdrop-blur-sm flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {selectedTrend && (
              <button
                onClick={() => setSelectedTrend(null)}
                aria-label="Back to all trends"
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-5 h-5 rounded-md bg-gradient-to-br from-orange-500 to-rose-500 flex items-center justify-center">
              <Radio className="w-2.5 h-2.5 text-white" />
            </div>
            <span className="text-sm font-bold text-[var(--color-text-primary)]">
              {selectedTrend ? translateTopic(selectedTrend.topic) : t('trends.title')}
            </span>
          </div>
          {user && !selectedTrend && (
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label={t('trends.refresh')}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] disabled:opacity-40 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>

        {/* Mobile horizontal trend chips — quick topic switch */}
        {!loading && trends.length > 0 && (
          <div className="lg:hidden flex items-center gap-2 px-3 py-2.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden border-b border-[var(--color-border)]/40 bg-[var(--color-surface-card)]/60 shrink-0">
            {trends.slice(0, 15).map((trend, idx) => (
              <button
                key={trend.id}
                onClick={() => handleMobileChipTap(trend)}
                className={`flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full !text-[11px] font-medium border transition-all whitespace-nowrap touch-manipulation min-h-[32px] ${selectedTrend?.id === trend.id
                    ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/40 text-[var(--color-ai-accent)]'
                    : 'bg-[var(--color-surface-card)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)]/30 hover:text-[var(--color-ai-accent)]'
                  }`}
              >
                {idx < 3 && <Flame className="w-3 h-3 text-orange-500 shrink-0" />}
                {translateTopic(trend.topic)}
              </button>
            ))}
          </div>
        )}

        <div className="max-w-3xl mx-auto px-4 py-5 pb-12">

          {/* ── Insufficient credits banner ─────────────────────────── */}
          {insufficientCredits && (
            <div role="alert" className="mb-5 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.insufficientCredits')}</p>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{t('agent.insufficientCreditsDesc')}</p>
              </div>
              <a
                href="/settings/billing"
                className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-xl bg-amber-500 text-white hover:bg-amber-600 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2"
              >
                {t('agent.upgradeForCredits')}
              </a>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════
              MODE A: Overview (no trend selected)
          ═══════════════════════════════════════════════════════════ */}
          {!selectedTrend ? (
            <>
              {/* Desktop page header */}
              <div className="hidden lg:flex items-start justify-between mb-6">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <h1 className="text-xl font-bold text-[var(--color-text-primary)] font-display">
                      {t('trends.title')}
                    </h1>
                    {!loading && trends.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gradient-to-r from-orange-500/15 to-rose-500/15 text-orange-500 border border-orange-500/20">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                        {t('trends.trendingNow', { defaultValue: 'Live' })}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[var(--color-text-secondary)]">{t('trends.subtitle')}</p>
                </div>
                {user && (
                  <button
                    onClick={handleRefresh}
                    disabled={refreshing}
                    aria-label={t('trends.refresh')}
                    className="flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium rounded-xl border border-[var(--color-border)] hover:border-[var(--color-border-hover)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] bg-[var(--color-surface-card)] transition-all disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    {refreshing ? t('trends.refreshing') : t('trends.refresh')}
                  </button>
                )}
              </div>

              {/* ── AI Overall trend summary ────────────────────────────── */}
              {user ? (
                !insufficientCredits && (
                  <div className="mb-6 rounded-2xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-br from-[var(--color-ai-accent)]/[0.04] to-[var(--color-surface-elevated)] overflow-hidden">
                    {/* Card header */}
                    <div className="px-4 pt-4 pb-3 flex items-center gap-2.5 border-b border-[var(--color-ai-accent)]/10">
                      <div className="w-7 h-7 rounded-xl bg-[var(--color-ai-accent)]/15 flex items-center justify-center shrink-0">
                        <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.summaryTitle')}</h2>
                        <p className="text-[10px] text-[var(--color-text-tertiary)]">{t('trends.analysisLanguage')}: {summaryLanguage.toUpperCase()}</p>
                      </div>
                      {summaryStreaming && (
                        <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-semibold bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)] animate-pulse" />
                          {t('trends.streamingAnalysis')}
                        </span>
                      )}
                    </div>
                    {/* Card body */}
                    <div className="px-4 py-3.5">
                      {summaryLoading ? (
                        <SummarySkeleton />
                      ) : (
                        <div className={SUMMARY_MD_CLASSES}>
                          <Markdown remarkPlugins={[remarkGfm]}>{summary}</Markdown>
                          {summaryStreaming && (
                            <span className="inline-block w-0.5 h-4 bg-[var(--color-ai-accent)] ml-0.5 animate-pulse align-text-bottom" />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              ) : (
                /* Locked summary for guests */
                <div className="mb-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] overflow-hidden">
                  <div className="px-4 pt-4 pb-3 flex items-center gap-2.5 border-b border-[var(--color-border)]">
                    <div className="w-7 h-7 rounded-xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" aria-hidden="true" />
                    </div>
                    <h2 className="text-sm font-bold text-[var(--color-text-primary)] flex-1">{t('trends.summaryTitle')}</h2>
                  </div>
                  <div className="relative px-4 py-4">
                    <div className="blur-sm select-none pointer-events-none text-sm text-[var(--color-text-secondary)] leading-relaxed line-clamp-3 mb-16">
                      AI is analyzing trending topics across your sources and identifying signals that matter most to your reading patterns…
                    </div>
                    <div className="absolute inset-x-0 bottom-0 flex flex-col items-center justify-center bg-gradient-to-t from-[var(--color-surface-card)] via-[var(--color-surface-card)]/90 to-transparent h-28 gap-3 px-4 pb-5">
                      <Lock className="w-4 h-4 text-[var(--color-ai-accent)]" aria-hidden="true" />
                      <p className="text-xs text-center text-[var(--color-text-secondary)]">{t('trends.loginRequiredDesc')}</p>
                      <button
                        onClick={() => navigate('/login')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:ring-offset-2"
                      >
                        {t('trends.signInToUnlock')} <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Section header: Trending Now ────────────────────────── */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[var(--color-ai-accent)]" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-[var(--color-text-primary)]">
                    {t('trends.trendingNow', { defaultValue: 'Trending Now' })}
                  </h2>
                  {!loading && trends.length > 0 && (
                    <span className="text-xs text-[var(--color-text-tertiary)] tabular-nums">· {trends.length}</span>
                  )}
                </div>
              </div>

              {/* ── Trend grid ──────────────────────────────────────────── */}
              {loading ? (
                <TrendSkeleton />
              ) : trends.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--color-surface-elevated)] flex items-center justify-center">
                    <BarChart3 className="w-6 h-6 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.empty')}</p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-1 max-w-xs">{t('trends.emptyDescription')}</p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="list">
                  {trends.map((trend, idx) => {
                    const barWidth = Math.max(12, (trend.score / maxScore) * 100)
                    const isHot = idx < 3
                    const isTop = idx === 0
                    return (
                      <button
                        key={trend.id}
                        role="listitem"
                        onClick={() => {
                          if (window.matchMedia('(max-width: 1023px)').matches) {
                            handleMobileChipTap(trend)
                          } else {
                            selectTrend(trend)
                          }
                        }}
                        aria-label={`${translateTopic(trend.topic)}, ${trend.article_count} ${t('trends.articles')}`}
                        className={`group text-left rounded-2xl p-4 border transition-all duration-200 hover:shadow-[var(--shadow-card-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 ${isTop
                          ? 'border-orange-500/25 bg-gradient-to-br from-orange-500/[0.04] to-rose-500/[0.02] hover:border-orange-500/40'
                          : isHot
                            ? 'border-[var(--color-ai-accent)]/20 bg-[var(--color-surface-card)] hover:border-[var(--color-ai-accent)]/40 hover:bg-[var(--color-ai-accent)]/[0.03]'
                            : 'border-[var(--color-border)] bg-[var(--color-surface-card)] hover:border-[var(--color-border-hover)] hover:bg-[var(--color-surface-elevated)]'
                          }`}
                      >
                        <div className="flex items-start gap-3">
                          {/* Rank badge */}
                          <div className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center text-sm font-bold transition-transform duration-200 group-hover:scale-110 ${rankBgClass(idx)}`}>
                            {isTop ? (
                              <Flame className="w-4 h-4" aria-label="Top trending" />
                            ) : isHot ? (
                              <Flame className="w-3.5 h-3.5" aria-label="Hot" />
                            ) : (
                              <span className="text-xs">{idx + 1}</span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            {/* Topic name */}
                            <p className={`text-sm font-semibold leading-tight transition-colors ${isTop
                              ? 'text-[var(--color-text-primary)] group-hover:text-orange-500'
                              : 'text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)]'
                              }`}>
                              {translateTopic(trend.topic)}
                            </p>

                            {/* Stats row */}
                            <div className="flex items-center gap-1.5 mt-1.5">
                              <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${isTop
                                ? 'bg-orange-500/15 text-orange-500'
                                : isHot
                                  ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                                  : 'bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)]'
                                }`}>
                                <Newspaper className="w-2.5 h-2.5" aria-hidden="true" />
                                {trend.article_count} {t('trends.articles')}
                              </span>
                              {trend.source_names && trend.source_names.length > 0 && (
                                <span className="text-[10px] text-[var(--color-text-tertiary)]">
                                  · {trend.source_names.length} {t('trends.sources')}
                                </span>
                              )}
                            </div>

                            {/* Momentum bar */}
                            <div className="mt-2.5 h-1 rounded-full bg-[var(--color-border)] overflow-hidden">
                              <div
                                className={`h-full rounded-full bg-gradient-to-r ${heatClass(idx)} transition-all duration-700 group-hover:opacity-90`}
                                style={{ width: `${barWidth}%` }}
                                role="meter"
                                aria-valuenow={barWidth}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label="Trend momentum"
                              />
                            </div>
                          </div>

                          <ChevronRight className="w-4 h-4 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-0.5" aria-hidden="true" />
                        </div>

                        {/* Source names */}
                        {trend.source_names && trend.source_names.length > 0 && (
                          <p className="text-[10px] text-[var(--color-text-tertiary)] mt-2.5 pl-12 truncate">
                            {trend.source_names.slice(0, 3).join(' · ')}
                            {trend.source_names.length > 3 && <> +{trend.source_names.length - 3}</>}
                          </p>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          ) : (
            /* ═══════════════════════════════════════════════════════════
               MODE B: Trend detail
            ═══════════════════════════════════════════════════════════ */
            <>
              {/* Back button (desktop) */}
              <button
                onClick={() => setSelectedTrend(null)}
                aria-label={t('trends.allTrends')}
                className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors mb-5 group"
              >
                <ChevronLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
                {t('trends.allTrends')}
              </button>

              {/* ── Trend hero card ──────────────────────────────────── */}
              <div className={`rounded-2xl border overflow-hidden mb-5 ${trends.findIndex(t => t.id === selectedTrend.id) === 0
                ? 'border-orange-500/25 bg-gradient-to-br from-orange-500/[0.05] to-rose-500/[0.02]'
                : trends.findIndex(t => t.id === selectedTrend.id) <= 2
                  ? 'border-[var(--color-ai-accent)]/20 bg-gradient-to-br from-[var(--color-ai-accent)]/[0.04] to-[var(--color-surface-card)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-card)]'
                }`}>
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    {/* Rank + flame */}
                    <div className={`w-11 h-11 rounded-xl shrink-0 flex items-center justify-center font-bold ${rankBgClass(trends.findIndex(t => t.id === selectedTrend.id))}`}>
                      {trends.findIndex(t => t.id === selectedTrend.id) < 3
                        ? <Flame className="w-5 h-5" aria-hidden="true" />
                        : <span>#{trends.findIndex(t => t.id === selectedTrend.id) + 1}</span>
                      }
                    </div>

                    <div className="flex-1 min-w-0">
                      <h1 className="text-base font-bold text-[var(--color-text-primary)] font-display leading-tight">
                        {translateTopic(selectedTrend.topic)}
                      </h1>
                      {/* Metrics chips */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                          <span className="font-bold text-[var(--color-ai-accent)">#{trends.findIndex(t => t.id === selectedTrend.id) + 1}</span>
                          {t('trends.rank')}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                          <Newspaper className="w-2.5 h-2.5" aria-hidden="true" />
                          {selectedTrend.article_count} {t('trends.articles')}
                        </span>
                        {selectedTrend.source_names && selectedTrend.source_names.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                            {selectedTrend.source_names.length} {t('trends.sources')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* CTA buttons */}
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button
                      onClick={() => navigate('/feeds', { state: { topicFilter: selectedTrend.topic } })}
                      className="flex items-center gap-1.5 px-3 py-1.5 !text-xs font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:ring-offset-2"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('trends.browseInFeed')}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => navigate('/deep-analysis', { state: { analysisTopic: selectedTrend.topic } })}
                      className="flex items-center gap-1.5 px-3 py-1.5 !text-xs font-semibold rounded-xl border border-[var(--color-ai-accent)]/30 bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/15 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:ring-offset-2"
                    >
                      <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('trends.deepAnalyze')}
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Momentum bar at bottom of hero */}
                <div className="h-1 bg-[var(--color-border)]">
                  <div
                    className={`h-full bg-gradient-to-r ${heatClass(trends.findIndex(t => t.id === selectedTrend.id))} transition-all duration-700`}
                    style={{ width: `${Math.max(12, (selectedTrend.score / maxScore) * 100)}%` }}
                  />
                </div>
              </div>

              {/* ── AI topic summary ──────────────────────────────────── */}
              {user ? (
                (topicSummary || topicSummaryLoading || topicSummaryStreaming) && (
                  <div className="rounded-2xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-br from-[var(--color-ai-accent)]/[0.04] to-[var(--color-surface-elevated)] overflow-hidden mb-4">
                    <div className="px-4 pt-3.5 pb-3 flex items-center gap-2 border-b border-[var(--color-ai-accent)]/10">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)] shrink-0" aria-hidden="true" />
                      <span className="text-xs font-bold text-[var(--color-ai-accent)] uppercase tracking-wider flex-1">{t('trends.aiSummary')}</span>
                      {topicSummaryStreaming && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--color-ai-accent)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)] animate-pulse" />
                          {t('trends.streamingAnalysis')}
                        </span>
                      )}
                    </div>
                    <div className="px-4 py-3.5">
                      {topicSummaryLoading ? (
                        <SummarySkeleton />
                      ) : (
                        <div className={SUMMARY_MD_CLASSES}>
                          <Markdown remarkPlugins={[remarkGfm]}>{topicSummary}</Markdown>
                          {topicSummaryStreaming && (
                            <span className="inline-block w-0.5 h-4 bg-[var(--color-ai-accent)] ml-0.5 animate-pulse align-text-bottom" />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              ) : (
                <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] flex items-start gap-3 p-4 mb-4">
                  <Lock className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.aiSummary')}</p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('trends.loginRequired')}</p>
                  </div>
                  <button
                    onClick={() => navigate('/login')}
                    className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:ring-offset-2"
                  >
                    {t('trends.signInToUnlock')}
                  </button>
                </div>
              )}

              {/* ── Evidence: Why it's trending ───────────────────────── */}
              {selectedTrend.evidence_articles && selectedTrend.evidence_articles.length > 0 && (
                <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center gap-2">
                    <Flame className="w-3.5 h-3.5 text-orange-500 shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-tertiary)]">{t('trends.evidence')}</h3>
                    <span className="ml-auto text-[10px] text-[var(--color-text-tertiary)]">{selectedTrend.evidence_articles.length}</span>
                  </div>
                  <div className="divide-y divide-[var(--color-border)]">
                    {selectedTrend.evidence_articles.map((ea, i) => (
                      <div key={i} className="px-4 py-2.5 flex items-start gap-2.5 group/ev">
                        <span className="shrink-0 w-4 h-4 mt-0.5 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] text-[9px] font-bold flex items-center justify-center tabular-nums">
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                            {ea.title}
                          </p>
                          {ea.source_name && (
                            <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{ea.source_name}</p>
                          )}
                        </div>
                        {ea.url && (
                          <a
                            href={ea.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open source article: ${ea.title}`}
                            className="shrink-0 opacity-0 group-hover/ev:opacity-100 p-1 rounded-md hover:bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-all"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                  {selectedTrend.source_names && selectedTrend.source_names.length > 0 && (
                    <div className="px-4 py-2.5 border-t border-[var(--color-border)] bg-[var(--color-surface-elevated)]">
                      <p className="text-[10px] text-[var(--color-text-tertiary)]">
                        <span className="font-semibold">{t('trends.coveredBy')}:</span>{' '}
                        {selectedTrend.source_names.join(', ')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ── Related articles ──────────────────────────────────── */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <FileText className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    {t('trends.relatedArticles')}
                  </h3>
                  {!articlesLoading && trendArticles.length > 0 && (
                    <span className="text-[10px] text-[var(--color-text-tertiary)] tabular-nums">· {trendArticles.length}</span>
                  )}
                </div>

                {articlesLoading ? (
                  <div className="space-y-2.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-[76px] rounded-2xl bg-[var(--color-border)]/50 animate-pulse" style={{ animationDelay: `${i * 60}ms` }} />
                    ))}
                  </div>
                ) : trendArticles.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 gap-2 text-center rounded-2xl border border-dashed border-[var(--color-border)]">
                    <Newspaper className="w-6 h-6 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                    <p className="text-sm text-[var(--color-text-tertiary)]">{t('trends.noArticles')}</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {trendArticles.map((article) => (
                      <Link
                        key={article.id}
                        to={`/article/${article.id}`}
                        state={{ backgroundLocation: location }}
                        aria-label={article.title}
                        className="flex items-start gap-3 p-3.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] hover:border-[var(--color-ai-accent)]/30 hover:shadow-[var(--shadow-card-hover)] transition-all duration-200 group"
                      >
                        {article.thumbnail_url && (
                          <img
                            src={article.thumbnail_url}
                            alt=""
                            width={64}
                            height={48}
                            loading="lazy"
                            className="w-16 h-12 rounded-xl object-cover shrink-0"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                            {article.title}
                          </h4>
                          <p className="text-[11px] text-[var(--color-text-tertiary)] mt-1 tabular-nums">
                            {article.source_name}
                            {article.published_at && (
                              <> · {new Date(article.published_at).toLocaleDateString()}</>
                            )}
                          </p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* View all in feed */}
              {trendArticles.length > 0 && (
                <div className="mt-5 pt-4 border-t border-[var(--color-border)]/60">
                  <button
                    onClick={() => navigate('/feeds', { state: { topicFilter: selectedTrend.topic } })}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl border border-dashed border-[var(--color-ai-accent)]/30 !text-sm font-medium text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/5 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/40"
                  >
                    {t('trends.viewAllInFeed')}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Mobile Topic Articles Sheet */}
      {mobileTopicSheet && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileTopicSheet(null)} />
          <div className="relative bg-[var(--color-surface-card)] rounded-t-2xl max-h-[80vh] flex flex-col shadow-2xl">
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-8 h-1 rounded-full bg-[var(--color-border)]" />
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-orange-500/15 to-[var(--color-ai-accent)]/10 flex items-center justify-center">
                  <Flame className="w-3.5 h-3.5 text-orange-500" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[var(--color-text-primary)] leading-tight">{translateTopic(mobileTopicSheet.topic)}</p>
                  <p className="text-[10px] text-[var(--color-text-tertiary)]">{mobileTopicSheet.article_count} {t('trends.articles')}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { navigate('/feeds', { state: { topicFilter: mobileTopicSheet.topic } }); setMobileTopicSheet(null) }}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[var(--color-ai-accent)] text-white hover:opacity-90 transition-opacity min-h-[32px] cursor-pointer"
                >
                  {t('trends.viewAllInFeed')}
                </button>
                <button
                  onClick={() => setMobileTopicSheet(null)}
                  className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                  aria-label={t('common.close')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto flex-1 py-2 px-3 space-y-2">
              {mobileSheetLoading ? (
                <div className="py-8 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[var(--color-ai-accent)] animate-spin" />
                </div>
              ) : mobileSheetArticles.length === 0 ? (
                <div className="py-10 flex flex-col items-center gap-2 text-center">
                  <Newspaper className="w-6 h-6 text-[var(--color-text-tertiary)]" />
                  <p className="text-sm text-[var(--color-text-tertiary)]">{t('trends.noArticles')}</p>
                </div>
              ) : mobileSheetArticles.map((article) => (
                <Link
                  key={article.id}
                  to={`/article/${article.id}`}
                  state={{ backgroundLocation: location }}
                  onClick={() => setMobileTopicSheet(null)}
                  className="flex items-start gap-3 p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] hover:border-[var(--color-ai-accent)]/30 transition-all group"
                >
                  {article.thumbnail_url && (
                    <img
                      src={article.thumbnail_url}
                      alt=""
                      width={56}
                      height={40}
                      loading="lazy"
                      className="w-14 h-10 rounded-lg object-cover shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] line-clamp-2 leading-snug group-hover:text-[var(--color-ai-accent)] transition-colors">
                      {article.title}
                    </p>
                    <p className="text-[10px] text-[var(--color-text-tertiary)] mt-1">
                      {article.source_name}
                      {article.published_at && <> · {new Date(article.published_at).toLocaleDateString()}</>}
                    </p>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
