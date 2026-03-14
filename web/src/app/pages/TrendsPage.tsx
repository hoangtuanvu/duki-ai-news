import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getTrends, getTrendsSummary, getUnseenArticles, getTopicSummary } from '../../lib/api'
import { TrendingUp, Loader2, ArrowRight, Flame, BarChart3, Sparkles, FileText, ExternalLink, Lock, Zap, AlertTriangle } from 'lucide-react'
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
  const [topicSummary, setTopicSummary] = useState('')
  const [topicSummaryLoading, setTopicSummaryLoading] = useState(false)
  const [creditsRemaining, setCreditsRemaining] = useState<number>(user?.credits_balance ?? 100)
  const [insufficientCredits, setInsufficientCredits] = useState(false)

  const language = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  /** Translate a topic name using i18n keys with fallback to raw topic */
  const translateTopic = (topic: string) => {
    const key = `topic.${topic}`
    const translated = t(key)
    return translated === key ? topic : translated
  }

  useEffect(() => {
    loadTrends()
    if (user) loadSummary()
  }, [user])

  const loadTrends = async () => {
    setLoading(true)
    try {
      const data = await getTrends(20)
      setTrends(data.trends || [])
    } catch { /* ignore */ }
    setLoading(false)
  }

  const loadSummary = async () => {
    const cacheKey = `${CACHE_PFX}_summary_${language}_${todayKey()}`
    const cached = getCached(cacheKey)
    if (cached) {
      setSummary(cached)
      return
    }
    setSummaryLoading(true)
    try {
      const data = await getTrendsSummary(10, language)
      const summaryText = data.summary || ''
      setSummary(summaryText)
      if (summaryText) setCache(cacheKey, summaryText)
      if (data.credits_remaining !== undefined) {
        setCreditsRemaining(data.credits_remaining)
        updateCredits(data.credits_remaining)
      }
      // Merge evidence data into trends if available
      if (data.trends?.length) {
        setTrends(prev => {
          if (prev.length === 0) return data.trends
          // Merge evidence_articles and source_names from summary response
          const evidenceMap = new Map((data.trends as TrendItem[]).map((t: TrendItem) => [t.topic, t]))
          return prev.map(trend => {
            const ev = evidenceMap.get(trend.topic)
            if (ev) {
              return { ...trend, evidence_articles: ev.evidence_articles, source_names: ev.source_names }
            }
            return trend
          })
        })
      }
    } catch (err: any) {
      if (err.code === 'INSUFFICIENT_CREDITS') {
        setInsufficientCredits(true)
        setCreditsRemaining(err.credits_balance ?? 0)
        updateCredits(err.credits_balance ?? 0)
      }
    }
    setSummaryLoading(false)
  }

  const selectTrend = async (trend: TrendItem) => {
    setSelectedTrend(trend)
    setArticlesLoading(true)
    setTopicSummary('')
    setTopicSummaryLoading(true)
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

    // Check cache for per-topic summary
    const cacheKey = `${CACHE_PFX}_topic_${trend.topic}_${language}_${todayKey()}`
    const cached = getCached(cacheKey)
    if (cached) {
      setTopicSummary(cached)
      setTopicSummaryLoading(false)
      return
    }

    try {
      const data = await getTopicSummary(trend.topic, language)
      const topicText = data.summary || ''
      setTopicSummary(topicText)
      if (topicText) setCache(cacheKey, topicText)
      if (data.credits_remaining !== undefined) {
        setCreditsRemaining(data.credits_remaining)
        updateCredits(data.credits_remaining)
      }
    } catch (err: any) {
      if (err.code === 'INSUFFICIENT_CREDITS') {
        setInsufficientCredits(true)
        setCreditsRemaining(err.credits_balance ?? 0)
        updateCredits(err.credits_balance ?? 0)
      }
    }
    setTopicSummaryLoading(false)
  }

  const maxScore = trends.length > 0 ? Math.max(...trends.map((t) => t.score)) : 1

  const SUMMARY_MD_CLASSES = 'prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-relaxed [&_p]:my-1.5 [&_li]:leading-relaxed [&_ul]:space-y-1 [&_ol]:space-y-1 [&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)] [&_a]:text-[var(--color-ai-accent)] [&_ul]:list-none [&_ul]:pl-0 [&_li]:flex [&_li]:gap-2 [&_li]:before:content-["•"] [&_li]:before:text-orange-500 [&_li]:before:font-bold [&_li]:before:shrink-0 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold'

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--color-ai-accent)]" />
      </div>
    )
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center">
          <TrendingUp className="w-5 h-5 text-orange-500" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('trends.title')}</h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-0.5">{t('trends.subtitle')}</p>
        </div>
        {user && (
          <div className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-tertiary)]">
            <Zap className="w-3 h-3" />
            <span>{creditsRemaining}</span>
          </div>
        )}
      </div>

      {/* AI Trending Summary */}
      {user ? (
        insufficientCredits ? (
          <div className="mb-8 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.insufficientCredits')}</p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{t('agent.insufficientCreditsDesc')}</p>
            </div>
            <a href="/settings/billing" className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors">
              {t('agent.upgradeForCredits')}
            </a>
          </div>
        ) : (
          (summary || summaryLoading) && (
            <div className="mb-8 rounded-2xl border border-orange-500/20 bg-orange-500/[0.03] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="w-4 h-4 text-orange-500" />
                <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.summaryTitle')}</h2>
              </div>
              {summaryLoading ? (
                <div className="flex items-center gap-2 py-4">
                  <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
                  <span className="text-sm text-[var(--color-text-tertiary)]">{t('trends.generatingSummary')}</span>
                </div>
              ) : (
                <div className={SUMMARY_MD_CLASSES}>
                  <Markdown remarkPlugins={[remarkGfm]}>{summary}</Markdown>
                </div>
              )}
            </div>
          )
        )
      ) : (
        <div className="mb-8 rounded-2xl border border-orange-500/20 bg-orange-500/[0.03] p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-orange-500" />
            <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('trends.summaryTitle')}</h2>
          </div>
          {/* Blurred preview */}
          <div className="blur-sm select-none pointer-events-none text-sm text-[var(--color-text-secondary)] leading-relaxed line-clamp-3 mb-4">
            AI is analyzing 20+ trending topics across your sources. Top trending this week: AI infrastructure, geopolitical tensions, clean energy breakthroughs, and market volatility driven by central bank decisions…
          </div>
          {/* Login gate overlay */}
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--color-surface)]/70 backdrop-blur-[2px] rounded-2xl gap-3 p-4">
            <div className="w-10 h-10 rounded-full bg-orange-500/10 flex items-center justify-center">
              <Lock className="w-5 h-5 text-orange-500" />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('trends.loginRequired')}</p>
              <p className="text-xs text-[var(--color-text-tertiary)] mt-1 max-w-xs">{t('trends.loginRequiredDesc')}</p>
            </div>
            <button
              onClick={() => navigate('/login')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
            >
              {t('trends.signInToUnlock')} <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {trends.length === 0 ? (
        <div className="text-center py-16">
          <BarChart3 className="w-12 h-12 text-[var(--color-text-tertiary)] mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('trends.empty')}</h3>
          <p className="text-sm text-[var(--color-text-secondary)]">{t('trends.emptyDescription')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
          {/* Trend list */}
          <div className="lg:col-span-2 space-y-2">
            {trends.map((trend, idx) => {
              const isSelected = selectedTrend?.id === trend.id
              const barWidth = Math.max(15, (trend.score / maxScore) * 100)
              return (
                <button
                  key={trend.id}
                  onClick={() => selectTrend(trend)}
                  className={`w-full text-left rounded-xl p-4 transition-all border ${isSelected
                    ? 'border-orange-500/30 bg-orange-500/5'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-card)] hover:border-orange-500/20'
                    }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-orange-500/10 text-orange-500 text-xs font-bold shrink-0">
                      {idx < 3 ? <Flame className="w-3.5 h-3.5" /> : idx + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                        {translateTopic(trend.topic)}
                      </h3>
                      <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">
                        {trend.article_count} {t('trends.articles')}
                        {trend.source_names && trend.source_names.length > 0 && (
                          <span className="ml-1">· {trend.source_names.slice(0, 2).join(', ')}</span>
                        )}
                      </p>
                      {/* Score bar */}
                      <div className="mt-2 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-orange-500 to-red-500 transition-all duration-500"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          {/* Trend detail */}
          <div className="lg:col-span-3">
            {selectedTrend ? (
              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-6">
                <div className="flex items-center gap-3 mb-4">
                  <Flame className="w-5 h-5 text-orange-500" />
                  <h2 className="text-lg font-bold text-[var(--color-text-primary)]">{translateTopic(selectedTrend.topic)}</h2>
                  <span className="ml-auto text-xs font-medium text-orange-500 bg-orange-500/10 px-2.5 py-1 rounded-full">
                    {selectedTrend.article_count} {t('trends.articles')}
                  </span>
                </div>

                {selectedTrend.description && (
                  <p className="text-sm text-[var(--color-text-secondary)] mb-4 leading-relaxed">
                    {selectedTrend.description}
                  </p>
                )}

                {/* AI Topic Summary */}
                {user ? (
                  (topicSummary || topicSummaryLoading) && (
                    <div className="mb-4 p-4 rounded-xl bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/15">
                      <div className="flex items-center gap-2 mb-2">
                        <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                        <h4 className="text-xs font-semibold text-[var(--color-ai-accent)] uppercase tracking-wider">
                          {t('trends.aiSummary')}
                        </h4>
                      </div>
                      {topicSummaryLoading ? (
                        <div className="flex items-center gap-2 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-ai-accent)]" />
                          <span className="text-xs text-[var(--color-text-tertiary)]">{t('trends.generatingTopicSummary')}</span>
                        </div>
                      ) : (
                        <div className={SUMMARY_MD_CLASSES}>
                          <Markdown remarkPlugins={[remarkGfm]}>{topicSummary}</Markdown>
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <div className="mb-4 p-4 rounded-xl bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/15 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Lock className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-[var(--color-text-primary)]">{t('trends.aiSummary')}</p>
                        <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('trends.loginRequired')}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => navigate('/login')}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
                    >
                      {t('trends.signInToUnlock')}
                    </button>
                  </div>
                )}

                {/* Evidence section */}
                {selectedTrend.evidence_articles && selectedTrend.evidence_articles.length > 0 && (
                  <div className="mb-4 p-3 rounded-lg bg-orange-500/[0.04] border border-orange-500/10">
                    <h4 className="text-xs font-semibold text-orange-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <FileText className="w-3 h-3" />
                      {t('trends.evidence')}
                    </h4>
                    <ul className="space-y-1.5">
                      {selectedTrend.evidence_articles.map((ea, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs">
                          <span className="text-orange-500 font-bold mt-0.5 shrink-0">•</span>
                          <span className="text-[var(--color-text-secondary)]">
                            {ea.title}
                            {ea.source_name && (
                              <span className="text-[var(--color-text-tertiary)]"> — {ea.source_name}</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {selectedTrend.source_names && selectedTrend.source_names.length > 0 && (
                      <p className="text-[10px] text-[var(--color-text-tertiary)] mt-2">
                        {t('trends.coveredBy')}: {selectedTrend.source_names.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                <h3 className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-3">
                  {t('trends.relatedArticles')}
                </h3>

                {articlesLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--color-text-tertiary)]" />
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
                        className="w-full flex items-start gap-3 p-3 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all group"
                      >
                        {article.thumbnail_url && (
                          <img
                            src={article.thumbnail_url}
                            alt=""
                            className="w-16 h-12 rounded-lg object-cover shrink-0"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors">
                            {article.title}
                          </h4>
                          <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                            {article.source_name}
                            {article.published_at && (
                              <> · {new Date(article.published_at).toLocaleDateString()}</>
                            )}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[var(--color-text-tertiary)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--color-border)] flex items-center justify-center h-64">
                <div className="text-center space-y-2">
                  <TrendingUp className="w-8 h-8 text-[var(--color-text-tertiary)] mx-auto" />
                  <p className="text-sm text-[var(--color-text-tertiary)]">{t('trends.selectTrend')}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
