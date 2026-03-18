import { useEffect, useState, useCallback } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getBookmarks, toggleBookmark } from '../../lib/api'
import {
  Shield, Clock, ChevronRight, RefreshCw,
  Sparkles, AlertTriangle, BookmarkCheck, BookOpen,
  Bookmark as BookmarkIcon, Image, ChevronDown, Brain,
  SortAsc, SortDesc, Filter, X as XIcon, Check,
} from 'lucide-react'

interface Article {
  id: string
  source_id: string
  url: string
  title: string | null
  author: string | null
  published_at: string | null
  ingested_at: string
  extractive_summary: string | null
  thumbnail_url: string | null
  reading_time_minutes: number | null
  trust_score: number | null
  is_paywalled: boolean
  status: string
  source_name: string | null
  angles_available: string[]
  is_bookmarked: boolean
  topics?: string[] | null
}

type SortKey = 'date_desc' | 'date_asc' | 'trust'

function timeAgo(dateStr: string, t?: (key: string, options?: any) => string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (t) {
    if (mins < 1) return t('common.justNow')
    if (mins < 60) return t('common.minsAgo', { count: mins })
    const hours = Math.floor(mins / 60)
    if (hours < 24) return t('common.hoursAgo', { count: hours })
    const days = Math.floor(hours / 24)
    if (days < 7) return t('common.daysAgo', { count: days })
  } else {
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
  }
  return new Date(dateStr).toLocaleDateString()
}

function TrustBadge({ score }: { score: number | null }) {
  if (score == null) return null
  const pct = Math.round(score * 100)
  const colorClass = pct >= 80 ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8'
    : pct >= 50 ? 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/8'
      : 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8'
  const Icon = pct >= 80 ? Shield : AlertTriangle
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${colorClass}`}>
      <Icon className="w-3 h-3" /> {pct}%
    </span>
  )
}

export default function BookmarksPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [total, setTotal] = useState(0)
  const [sort, setSort] = useState<SortKey>('date_desc')
  const [topicFilter, setTopicFilter] = useState<string | null>(null)

  const loadBookmarks = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getBookmarks(100, 0)
      setArticles(data.articles)
      setTotal(data.total ?? data.articles.length)
      setNextOffset(data.next_offset ?? data.articles.length)
      setHasMore(data.has_more ?? false)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadBookmarks() }, [loadBookmarks])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const data = await getBookmarks(100, nextOffset)
      setArticles((prev) => {
        const existingIds = new Set(prev.map((a) => a.id))
        return [...prev, ...data.articles.filter((a: Article) => !existingIds.has(a.id))]
      })
      setTotal(data.total ?? 0)
      setNextOffset(data.next_offset ?? nextOffset + data.articles.length)
      setHasMore(data.has_more ?? false)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, hasMore, nextOffset])

  const handleRemoveBookmark = async (articleId: string) => {
    setArticles((prev) => prev.filter((a) => a.id !== articleId))
    try { await toggleBookmark(articleId) } catch { loadBookmarks() }
  }

  const handleAnalyze = (article: Article) => {
    navigate('/deep-analysis', {
      state: {
        navArticleUrl: article.url,
        navArticleTitle: article.title,
        showForm: true,
      },
    })
  }

  // Derive all unique topics from bookmarked articles
  const allTopics = Array.from(
    new Set(articles.flatMap((a) => a.topics ?? []))
  ).sort()

  // Filter + sort
  const displayed = articles
    .filter((a) => !topicFilter || (a.topics ?? []).includes(topicFilter))
    .sort((a, b) => {
      if (sort === 'date_asc') return new Date(a.published_at ?? a.ingested_at).getTime() - new Date(b.published_at ?? b.ingested_at).getTime()
      if (sort === 'trust') return (b.trust_score ?? 0) - (a.trust_score ?? 0)
      return new Date(b.published_at ?? b.ingested_at).getTime() - new Date(a.published_at ?? a.ingested_at).getTime()
    })

  return (
    <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">

        {/* ── Header ── */}
        <div className="flex items-start justify-between mb-5">
          <div>
            <h1 className="text-xl font-bold text-[var(--color-text-primary)] tracking-tight flex items-center gap-2">
              <BookmarkIcon className="w-5 h-5 text-[var(--color-ai-accent)]" />
              {t('bookmarks.title')}
            </h1>
            <p className="text-sm text-[var(--color-text-tertiary)] mt-0.5">
              {t('bookmarks.count', { count: total })}
            </p>
          </div>
          <button
            onClick={loadBookmarks}
            disabled={loading}
            className="p-2 text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface-card)] rounded-xl transition-colors disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label={t('common.refresh')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* ── Toolbar: Sort + Topic filter ── */}
        {articles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {/* Sort */}
            <div className="flex items-center gap-1 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl p-1">
              {([
                { key: 'date_desc', icon: SortDesc, label: t('bookmarks.sortNewest') },
                { key: 'date_asc', icon: SortAsc, label: t('bookmarks.sortOldest') },
                { key: 'trust', icon: Shield, label: t('bookmarks.sortTrust') },
              ] as { key: SortKey; icon: any; label: string }[]).map(({ key, icon: Icon, label }) => (
                <button
                  key={key}
                  onClick={() => setSort(key)}
                  title={label}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 !text-xs font-medium rounded-lg transition-all duration-150 min-h-[32px] cursor-pointer ${sort === key
                      ? 'bg-[var(--color-ai-accent)] text-white shadow-sm'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)]'
                    }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            {/* Topic filter pills */}
            {allTopics.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <Filter className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] shrink-0" />
                {allTopics.slice(0, 6).map((topic) => (
                  <button
                    key={topic}
                    onClick={() => setTopicFilter((prev) => prev === topic ? null : topic)}
                    className={`!text-xs px-2.5 py-1 rounded-full border transition-all duration-150 cursor-pointer min-h-[30px] ${topicFilter === topic
                        ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)]'
                        : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-text-primary)]'
                      }`}
                  >
                    {topicFilter === topic && <XIcon className="w-2.5 h-2.5 inline mr-1" />}
                    {t(`topic.${topic}`, { defaultValue: topic })}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Error ── */}
        {error && (
          <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20 p-4 rounded-xl mb-4" role="alert">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}

        {/* ── Loading skeletons ── */}
        {loading && articles.length === 0 ? (
          <div className="space-y-3" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 animate-pulse">
                <div className="flex gap-4">
                  <div className="w-24 h-18 bg-[var(--color-border)] rounded-xl shrink-0 hidden sm:block" />
                  <div className="flex-1 space-y-2.5">
                    <div className="h-3 bg-[var(--color-border)] rounded w-24" />
                    <div className="h-5 bg-[var(--color-border)] rounded w-3/4" />
                    <div className="h-4 bg-[var(--color-border)]/60 rounded w-full" />
                    <div className="h-4 bg-[var(--color-border)]/40 rounded w-2/3" />
                  </div>
                </div>
              </div>
            ))}
          </div>

        ) : displayed.length === 0 ? (
          /* ── Empty state ── */
          <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
              <BookmarkIcon className="w-8 h-8 text-[var(--color-ai-accent)]" />
            </div>
            {topicFilter ? (
              <>
                <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('bookmarks.noTopicMatch')}</h3>
                <button onClick={() => setTopicFilter(null)} className="text-sm text-[var(--color-ai-accent)] hover:underline mt-2">{t('bookmarks.clearFilter')}</button>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('bookmarks.empty')}</h3>
                <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{t('bookmarks.emptyDesc')}</p>
                <Link to="/feeds" className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px]">
                  {t('bookmarks.browse')}
                </Link>
              </>
            )}
          </div>

        ) : (
          /* ── Article list ── */
          <div className="space-y-3">
            {displayed.map((article) => (
              <article
                key={article.id}
                className="group bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] hover:border-[var(--color-border-hover)] hover:shadow-sm transition-all duration-150"
              >
                <div className="p-4 sm:p-5">
                  <div className="flex gap-4">
                    {/* Thumbnail */}
                    <Link
                      to={`/article/${article.id}`}
                      state={{ backgroundLocation: location }}
                      className="shrink-0 hidden sm:block"
                      aria-hidden="true" tabIndex={-1}
                    >
                      <div className="w-24 h-18 rounded-xl overflow-hidden bg-[var(--color-surface)]" style={{ height: '72px' }}>
                        {article.thumbnail_url ? (
                          <img src={article.thumbnail_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Image className="w-5 h-5 text-[var(--color-border)]" />
                          </div>
                        )}
                      </div>
                    </Link>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {/* Meta row */}
                      <div className="flex items-center gap-1.5 mb-1.5 flex-wrap !text-xs">
                        <span className="font-semibold text-[var(--color-ai-accent)] truncate max-w-[120px]">
                          {article.source_name || t('common.unknown')}
                        </span>
                        <span className="text-[var(--color-border-hover)]">·</span>
                        <span className="text-[var(--color-text-tertiary)] flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {article.published_at ? timeAgo(article.published_at, t) : timeAgo(article.ingested_at, t)}
                        </span>
                        {article.reading_time_minutes != null && (
                          <>
                            <span className="text-[var(--color-border-hover)]">·</span>
                            <span className="text-[var(--color-text-tertiary)] flex items-center gap-1">
                              <BookOpen className="w-3 h-3" />
                              {article.reading_time_minutes} {t('common.min')}
                            </span>
                          </>
                        )}
                        <TrustBadge score={article.trust_score} />
                        {article.is_paywalled && (
                          <span className="text-[10px] font-medium px-1.5 py-px rounded bg-amber-100 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400">$</span>
                        )}
                      </div>

                      {/* Title */}
                      <Link
                        to={`/article/${article.id}`}
                        state={{ backgroundLocation: location }}
                        className="block"
                      >
                        <h2 className="text-sm font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug line-clamp-2">
                          {article.title || t('common.untitled')}
                        </h2>
                      </Link>

                      {/* Extractive summary */}
                      {article.extractive_summary && (
                        <p className="text-xs text-[var(--color-text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">
                          {article.extractive_summary}
                        </p>
                      )}

                      {/* Topic chips */}
                      {article.topics && article.topics.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {article.topics.slice(0, 3).map((topic) => (
                            <button
                              key={topic}
                              onClick={() => setTopicFilter((prev) => prev === topic ? null : topic)}
                              className={`!text-[10px] font-medium px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${topicFilter === topic
                                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)]'
                                  : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-ai-accent)]'
                                }`}
                            >
                              {topicFilter === topic && <Check className="w-2.5 h-2.5 inline mr-0.5" />}
                              {t(`topic.${topic}`, { defaultValue: topic })}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ── Action bar ── */}
                  <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[var(--color-border)]/60">
                    {/* Left: Read + AI badge */}
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/article/${article.id}`}
                        state={{ backgroundLocation: location }}
                        className="text-xs font-semibold text-[var(--color-ai-accent)] flex items-center gap-1 hover:underline"
                      >
                        {t('bookmarks.read')} <ChevronRight className="w-3 h-3" />
                      </Link>
                      {article.angles_available.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/20 px-1.5 py-0.5 rounded-md">
                          <Sparkles className="w-2.5 h-2.5" /> {t('common.ai')}
                        </span>
                      )}
                    </div>

                    {/* Right: Analyze + Remove bookmark */}
                    <div className="flex items-center gap-1.5">
                      {/* Analysis button */}
                      <button
                        onClick={() => handleAnalyze(article)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-semibold rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)]/10 to-indigo-500/6 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/25 hover:border-[var(--color-ai-accent)]/45 hover:from-[var(--color-ai-accent)]/18 hover:to-indigo-500/12 transition-all duration-200 min-h-[32px] cursor-pointer group"
                        title={t('bookmarks.analyzeTitle')}
                      >
                        <Brain className="w-3.5 h-3.5 group-hover:scale-110 transition-transform duration-200" />
                        <span className="hidden sm:inline">{t('bookmarks.analyze')}</span>
                      </button>

                      {/* Remove bookmark */}
                      <button
                        onClick={() => handleRemoveBookmark(article.id)}
                        className="p-2 rounded-xl text-[var(--color-ai-accent)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/8 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                        title={t('bookmarks.removeBookmark')}
                        aria-label={t('bookmarks.removeBookmark')}
                      >
                        <BookmarkCheck className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* ── Load More ── */}
        {(hasMore || loadingMore) && (
          <div className="mt-6 flex justify-center">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 hover:bg-[var(--color-ai-accent)]/14 border border-[var(--color-ai-accent)]/20 rounded-xl transition-colors disabled:opacity-60 min-h-[44px]"
            >
              {loadingMore ? (
                <><RefreshCw className="w-4 h-4 animate-spin" />{t('feed.loadingMore')}</>
              ) : (
                <><ChevronDown className="w-4 h-4" />{t('feed.loadMore')}</>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
