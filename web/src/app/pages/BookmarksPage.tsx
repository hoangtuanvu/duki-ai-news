import { useEffect, useState, useCallback } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getBookmarks, toggleBookmark } from '../../lib/api'
import {
  Shield, Clock, ChevronRight, RefreshCw,
  Sparkles, AlertTriangle, BookmarkCheck, BookOpen,
  Bookmark as BookmarkIcon, Image, ChevronDown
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
}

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
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [total, setTotal] = useState(0)

  const loadBookmarks = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getBookmarks(20, 0)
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
      const data = await getBookmarks(20, nextOffset)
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

  return (
    <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <div className="flex items-end justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('bookmarks.title')}</h1>
            <p className="text-sm text-[var(--color-text-tertiary)] mt-1">{t('bookmarks.count', { count: total })}</p>
          </div>
          <button onClick={loadBookmarks} disabled={loading} className="p-2 text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)] rounded-lg transition-colors disabled:opacity-50" aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 border border-red-100 p-4 rounded-xl mb-6" role="alert">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}

        {loading && articles.length === 0 ? (
          <div className="space-y-3" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 animate-pulse">
                <div className="flex gap-4">
                  <div className="w-28 h-20 bg-[var(--color-border)] rounded-xl shrink-0 hidden sm:block" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-[var(--color-border)] rounded w-24" />
                    <div className="h-5 bg-[var(--color-border)] rounded w-3/4" />
                    <div className="h-4 bg-[var(--color-surface)] rounded w-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : articles.length === 0 ? (
          <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
              <BookmarkIcon className="w-8 h-8 text-[var(--color-ai-accent)]" />
            </div>
            <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('bookmarks.empty')}</h3>
            <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{t('bookmarks.emptyDesc')}</p>
            <Link to="/feeds" className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px]">{t('bookmarks.browse')}</Link>
          </div>
        ) : (
          <div className="space-y-3">
            {articles.map((article) => (
              <article key={article.id} className="group bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] hover:border-[var(--color-border-hover)] hover:shadow-sm transition-all duration-150 p-4 sm:p-5">
                <div className="flex gap-4">
                  <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="shrink-0 hidden sm:block">
                    <div className="w-28 h-20 rounded-xl overflow-hidden bg-[var(--color-surface)]">
                      {article.thumbnail_url ? (
                        <img src={article.thumbnail_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center"><Image className="w-6 h-6 text-[var(--color-border)]" /></div>
                      )}
                    </div>
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap text-xs">
                      <span className="font-semibold text-[var(--color-ai-accent)]">{article.source_name || t('common.unknown')}</span>
                      <span className="text-[var(--color-border-hover)]">·</span>
                      <span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><Clock className="w-3 h-3" />{article.published_at ? timeAgo(article.published_at, t) : timeAgo(article.ingested_at, t)}</span>
                      {article.reading_time_minutes != null && (
                        <><span className="text-[var(--color-border-hover)]">·</span><span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><BookOpen className="w-3 h-3" />{article.reading_time_minutes} {t('common.min')}</span></>
                      )}
                      <TrustBadge score={article.trust_score} />
                    </div>
                    <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="block">
                      <h2 className="text-base font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug line-clamp-2">{article.title || t('common.untitled')}</h2>
                    </Link>
                    {article.extractive_summary && <p className="text-sm text-[var(--color-text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">{article.extractive_summary}</p>}
                    <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[var(--color-surface)]">
                      <div className="flex items-center gap-3">
                        <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="text-xs font-medium text-[var(--color-ai-accent)] flex items-center gap-1">{t('bookmarks.read')} <ChevronRight className="w-3 h-3" /></Link>
                        {article.angles_available.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 px-2 py-0.5 rounded-md"><Sparkles className="w-3 h-3" /> {t('common.ai')}</span>
                        )}
                      </div>
                      <button onClick={() => handleRemoveBookmark(article.id)} className="p-1.5 rounded-lg text-[var(--color-ai-accent)] hover:text-[var(--color-trust-low)] hover:bg-red-50 transition-colors" title={t('bookmarks.removeBookmark')}>
                        <BookmarkCheck className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Load More button */}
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
