import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  getTrends, getTrendsSummary, getTrendsSummaryStream,
  getUnseenArticles, getTopicSummary, getTopicSummaryStream, getPreferences,
} from '../../lib/api'
import {
  TrendingUp, Loader2, ArrowRight, Flame, BarChart3, Sparkles,
  FileText, ExternalLink, Lock, Zap, AlertTriangle, RefreshCw,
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
    <div className="space-y-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-xl p-4 border border-[var(--color-border)] bg-[var(--color-surface-card)] animate-pulse">
          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-lg bg-[var(--color-border)]" />
            <div className="flex-1 space-y-2">
              <div className="h-4 bg-[var(--color-border)] rounded w-3/4" />
              <div className="h-3 bg-[var(--color-border)] rounded w-1/2" />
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
      <div className="h-4 bg-[var(--color-border)] rounded w-full" />
      <div className="h-4 bg-[var(--color-border)] rounded w-5/6" />
      <div className="h-4 bg-[var(--color-border)] rounded w-4/6" />
    </div>
  )
}

export default function TrendsPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const updateCredits = useAuthStore((s) => s.updateCredits)

  const [trends, setTrends] = useState<TrendItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedTrend, setSelectedTrend] = useState<TrendItem | null>(null)
  const [trendArticles, setTrendArticles] = useState<ArticlePreview[]>([])
  const [articlesLoading, setArticlesLoading] = useState(false)

  const [summary, setSummary] = useState('')
  const [summaryLoading, setSummaryLoading] = useState(false)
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
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const streamAbortRef = useRef<(() => void) | null>(null)
  const topicStreamAbortRef = useRef<(() => void) | null>(null)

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

  const loadSummary = async (forceRefresh = false) => {
    const cacheKey = `${CACHE_PFX}_summary_${summaryLanguage}_${todayKey()}`
    if (forceRefresh) clearCache(cacheKey)

    const cached = getCached(cacheKey)
    if (cached) {
      setSummary(cached)
      return
    }

    if (preferStreaming) {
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

  const handleLanguageChange = (lang: 'en' | 'vi') => {
    if (lang === summaryLanguage) return
    setSummaryLanguage(lang)
    setSummary('')
    setTopicSummary('')
    // Clear streaming
    streamAbortRef.current?.()
    topicStreamAbortRef.current?.()
  }

  // Re-load summary when language changes (after state update)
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

  const SUMMARY_MD_CLASSES = 'prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-relaxed [&_p]:my-1.5 [&_li]:leading-relaxed [&_ul]:space-y-1 [&_ol]:space-y-1 [&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)] [&_a]:text-[var(--color-ai-accent)] [&_ul]:list-none [&_ul]:pl-0 [&_li]:flex [&_li]:gap-2 [&_li]:before:content-["•"] [&_li]:before:text-orange-500 [&_li]:before:font-bold [&_li]:before:shrink-0 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold'

  // ── Language toggle pill ───────────────────────────────────────────────
  const LanguagePill = ({ size = 'sm' }: { size?: 'sm' | 'md' }) => (
    <div className={`flex items-center gap-0.5 ${size === 'md' ? 'p-0.5' : 'p-px'} rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]`}>
      {(['en', 'vi'] as const).map((lang) => (
        <button
          key={lang}
          onClick={() => handleLanguageChange(lang)}
          className={`${size === 'md' ? 'px-3 py-1.5 text-xs' : 'px-2 py-1 text-[10px]'} rounded-md font-semibold transition-all ${summaryLanguage === lang
            ? 'bg-orange-500 text-white shadow-sm'
            : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
        >
          {lang.toUpperCase()}
        </button>
      ))}
    </div>
  )

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden bg-[var(--color-surface)]">

      {/* LEFT: Trend list sidebar */}
      <aside className="w-64 shrink-0 border-r border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden lg:flex flex-col overflow-hidden">
        {/* Sidebar header */}
        <div className="px-4 py-3 border-b border-[var(--color-border)]/60 shrink-0 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-orange-500" />
              <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.title')}</span>
            </div>
            {user && (
              <button onClick={handleRefresh} disabled={refreshing} className="p-1.5 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors disabled:opacity-50" title={t('trends.refresh')}>
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--color-text-tertiary)]">
              {lastUpdated && `${t('trends.lastUpdated')} ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            </span>
            <LanguagePill />
          </div>
        </div>

        {/* Trend list — scrollable */}
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {loading ? (
            <div className="p-2 space-y-1.5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="rounded-lg p-2.5 border border-[var(--color-border)] bg-[var(--color-surface-card)] animate-pulse">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded bg-[var(--color-border)] shrink-0" />
                    <div className="flex-1 space-y-1">
                      <div className="h-3 bg-[var(--color-border)] rounded w-3/4" />
                      <div className="h-2 bg-[var(--color-border)] rounded w-1/2" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : trends.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
              <BarChart3 className="w-8 h-8 text-[var(--color-text-tertiary)]" />
              <p className="text-sm text-[var(--color-text-tertiary)]">{t('trends.empty')}</p>
            </div>
          ) : trends.map((trend, idx) => {
            const isSelected = selectedTrend?.id === trend.id
            const barWidth = Math.max(10, (trend.score / maxScore) * 100)
            const isHot = idx < 3
            return (
              <button
                key={trend.id}
                onClick={() => selectTrend(trend)}
                className={`w-full text-left rounded-lg px-3 py-2.5 transition-all group ${isSelected
                  ? 'bg-orange-500/8 border border-orange-500/30 text-[var(--color-text-primary)]'
                  : 'hover:bg-[var(--color-surface-card)] text-[var(--color-text-secondary)]'
                  }`}
              >
                <div className="flex items-start gap-2">
                  <div className={`flex items-center justify-center w-6 h-6 rounded text-[10px] font-bold shrink-0 mt-0.5 ${isHot
                    ? isSelected ? 'bg-orange-500 text-white' : 'bg-orange-500/15 text-orange-500'
                    : isSelected ? 'bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]' : 'bg-[var(--color-border)] text-[var(--color-text-tertiary)]'
                    }`}>
                    {isHot ? <Flame className="w-3 h-3" /> : idx + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium truncate ${isSelected ? 'text-[var(--color-text-primary)]' : ''}`}>
                      {translateTopic(trend.topic)}
                    </p>
                    <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">
                      {trend.article_count} {t('trends.articles')}
                    </p>
                    <div className="mt-1.5 h-1 rounded-full bg-[var(--color-border)] overflow-hidden">
                      <div className={`h-full rounded-full transition-all duration-700 ${isHot ? 'bg-gradient-to-r from-orange-500 to-red-500' : 'bg-[var(--color-ai-accent)]/50'}`} style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
        {/* Credits */}
        {user && (
          <div className="px-4 py-2 border-t border-[var(--color-border)]/60 flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] shrink-0">
            <Zap className="w-3 h-3" /> {creditsRemaining} credits
          </div>
        )}
      </aside>

      {/* CENTER: AI summary + related articles (or empty state) */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Mobile header (lg: sidebar handles it) */}
        <div className="lg:hidden px-4 py-3 border-b border-[var(--color-border)]/60 shrink-0 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-orange-500" />
              <h1 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.title')}</h1>
            </div>
            <div className="flex items-center gap-2">
              {user && <button onClick={handleRefresh} disabled={refreshing} className="p-1.5 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] disabled:opacity-50" title={t('trends.refresh')}><RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /></button>}
              <LanguagePill size="md" />
            </div>
          </div>
        </div>

        <div className="px-5 py-5 flex-1">
          {/* Insufficient credits banner */}
          {insufficientCredits && (
            <div className="mb-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.insufficientCredits')}</p>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{t('agent.insufficientCreditsDesc')}</p>
              </div>
              <a href="/settings/billing" className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors">{t('agent.upgradeForCredits')}</a>
            </div>
          )}

          {/* AI Trending Summary */}
          {user ? (
            !insufficientCredits && (summary || summaryLoading || summaryStreaming) && (
              <div className="mb-5 rounded-2xl border border-orange-500/20 bg-orange-500/[0.03] p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles className="w-4 h-4 text-orange-500" />
                  <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.summaryTitle')}</h2>
                  {summaryStreaming && (
                    <span className="inline-flex items-center gap-1 text-xs text-orange-500 ml-auto">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                      {t('trends.streamingAnalysis')}
                    </span>
                  )}
                </div>
                {summaryLoading ? <SummarySkeleton /> : (
                  <div className={SUMMARY_MD_CLASSES}>
                    <Markdown remarkPlugins={[remarkGfm]}>{summary}</Markdown>
                    {summaryStreaming && <span className="inline-block w-0.5 h-4 bg-orange-500 ml-0.5 animate-pulse align-text-bottom" />}
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="mb-5 rounded-2xl border border-orange-500/20 bg-orange-500/[0.03] p-4 relative overflow-hidden">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="w-4 h-4 text-orange-500" />
                <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.summaryTitle')}</h2>
              </div>
              <div className="blur-sm select-none pointer-events-none text-sm text-[var(--color-text-secondary)] leading-relaxed line-clamp-3 mb-4">
                AI is analyzing 20+ trending topics across your sources…
              </div>
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--color-surface)]/70 backdrop-blur-[2px] rounded-2xl gap-3 p-4">
                <Lock className="w-5 h-5 text-orange-500" />
                <div className="text-center">
                  <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.loginRequired')}</p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-1 max-w-xs">{t('trends.loginRequiredDesc')}</p>
                </div>
                <button onClick={() => navigate('/login')} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors">
                  {t('trends.signInToUnlock')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Selected trend: info */}
          {selectedTrend ? (
            <div className="flex flex-col items-center justify-center py-16 gap-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center">
                <Flame className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{translateTopic(selectedTrend.topic)}</p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{selectedTrend.article_count} {t('trends.articles')}</p>
              </div>
              <p className="text-xs text-[var(--color-text-tertiary)] max-w-xs">{t('trends.viewAnalysisHint', { defaultValue: 'View the AI analysis and related articles in the right panel' })}</p>
            </div>
          ) : (
            /* No trend selected: empty state */
            !loading && (
              <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[var(--color-surface-card)] border border-[var(--color-border)] flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-[var(--color-text-tertiary)]" />
                </div>
                <p className="text-sm font-medium text-[var(--color-text-secondary)]">{t('trends.selectTrend')}</p>
                <p className="text-xs text-[var(--color-text-tertiary)]">{trends.length} {t('trends.topTrends').toLowerCase()} {t('trends.articles')}</p>
              </div>
            )
          )}
        </div>
      </main>

      {/* RIGHT: AI Topic analysis panel */}
      <aside className="w-100 shrink-0 border-l border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden xl:flex flex-col overflow-y-auto">
        {selectedTrend ? (
          <div className="p-4">
            {/* Trend header */}
            <div className="flex items-start gap-3 mb-4 p-3 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/60">
              <div className="w-9 h-9 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                <Flame className="w-4.5 h-4.5 text-orange-500" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold text-[var(--color-text-primary)] truncate">
                  {translateTopic(selectedTrend.topic)}
                </h2>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">
                  {selectedTrend.article_count} {t('trends.articles')}
                  {selectedTrend.source_names && selectedTrend.source_names.length > 0 && (
                    <> · {selectedTrend.source_names.length} {t('trends.sources')}</>
                  )}
                </p>
              </div>
              <span className="text-xs font-bold text-orange-500 bg-orange-500/10 px-2 py-0.5 rounded-full shrink-0">
                #{trends.findIndex(t => t.id === selectedTrend.id) + 1}
              </span>
            </div>

            {selectedTrend.description && (
              <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-4">{selectedTrend.description}</p>
            )}

            {/* AI Topic Summary */}
            {user ? (
              (topicSummary || topicSummaryLoading || topicSummaryStreaming) && (
                <div className="p-3 rounded-xl bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/15 mb-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                    <h4 className="text-xs font-semibold text-[var(--color-ai-accent)] uppercase tracking-wider">{t('trends.aiSummary')}</h4>
                    {topicSummaryStreaming && <span className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--color-ai-accent)]"><span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)] animate-pulse" /></span>}
                  </div>
                  {topicSummaryLoading ? <SummarySkeleton /> : (
                    <div className={SUMMARY_MD_CLASSES}>
                      <Markdown remarkPlugins={[remarkGfm]}>{topicSummary}</Markdown>
                      {topicSummaryStreaming && <span className="inline-block w-0.5 h-4 bg-[var(--color-ai-accent)] ml-0.5 animate-pulse align-text-bottom" />}
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="p-3 rounded-xl bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/15 flex items-center gap-3 mb-4">
                <Lock className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-[var(--color-text-primary)]">{t('trends.aiSummary')}</p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('trends.loginRequired')}</p>
                </div>
                <button onClick={() => navigate('/login')} className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors">
                  {t('trends.signInToUnlock')}
                </button>
              </div>
            )}

            {/* Evidence */}
            {selectedTrend.evidence_articles && selectedTrend.evidence_articles.length > 0 && (
              <div>
                <h4 className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <FileText className="w-3 h-3" /> {t('trends.evidence')}
                </h4>
                <div className="rounded-lg border border-orange-500/10 bg-orange-500/[0.03] p-3 space-y-2">
                  {selectedTrend.evidence_articles.map((ea, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      <span className="text-orange-500 font-bold mt-0.5 shrink-0">•</span>
                      <span className="text-[var(--color-text-secondary)] leading-relaxed">
                        {ea.title}
                        {ea.source_name && <span className="text-[var(--color-text-tertiary)]"> — {ea.source_name}</span>}
                      </span>
                    </div>
                  ))}
                  {selectedTrend.source_names && selectedTrend.source_names.length > 0 && (
                    <p className="text-[10px] text-[var(--color-text-tertiary)] pt-1 border-t border-orange-500/10">
                      {t('trends.coveredBy')}: {selectedTrend.source_names.join(', ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Related Articles */}
            <div className="mt-4">
              <h4 className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-2.5">
                {t('trends.relatedArticles')} · {translateTopic(selectedTrend.topic)}
              </h4>
              {articlesLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-16 rounded-xl bg-[var(--color-border)] animate-pulse" />)}
                </div>
              ) : trendArticles.length === 0 ? (
                <p className="text-sm text-[var(--color-text-tertiary)] py-4">{t('trends.noArticles')}</p>
              ) : (
                <div className="space-y-2">
                  {trendArticles.map((article) => (
                    <Link
                      key={article.id}
                      to={`/article/${article.id}`}
                      state={{ backgroundLocation: location }}
                      className="flex items-start gap-3 p-2.5 rounded-xl border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all group"
                    >
                      {article.thumbnail_url && (
                        <img src={article.thumbnail_url} alt="" className="w-14 h-11 rounded-lg object-cover shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                          {article.title}
                        </h4>
                        <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">
                          {article.source_name}
                          {article.published_at && <> · {new Date(article.published_at).toLocaleDateString()}</>}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--color-surface-card)] border border-dashed border-[var(--color-border)] flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-[var(--color-text-tertiary)]" />
            </div>
            <p className="text-sm font-medium text-[var(--color-text-secondary)]">{t('trends.selectTrend')}</p>
            <p className="text-xs text-[var(--color-text-tertiary)]">{t('trends.aiSummary')} {t('common.available', { defaultValue: 'available' })}</p>
          </div>
        )}
      </aside>

    </div>
  )
}
