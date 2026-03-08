import { useEffect, useState, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { getUnseenArticles, getUnseenCount, markSeen, bulkMarkSeen, toggleBookmark, searchArticles, getSources } from '../../lib/api'
import {
  Shield, Clock, ChevronRight, RefreshCw,
  EyeOff, Sparkles, AlertTriangle, Rss, CheckCircle2,
  Bookmark, BookmarkCheck, Search, SlidersHorizontal,
  ArrowUpDown, Filter, X, CheckSquare, BookOpen, Image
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
  topics: string[] | null
  relevance_score: number | null
}

interface SourceOption {
  id: string
  name: string | null
  url: string
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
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
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${colorClass}`} aria-label={`Trust score: ${pct}%`}>
      <Icon className="w-3 h-3" /> {pct}%
    </span>
  )
}

function UnseenDot() {
  return <span className="w-2 h-2 rounded-full bg-[var(--color-unseen-dot)] shrink-0" aria-label="New unseen article" />
}

export default function FeedPage() {
  const [articles, setArticles] = useState<Article[]>([])
  const [totalUnseen, setTotalUnseen] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newArticlesBanner, setNewArticlesBanner] = useState(false)
  const knownCountRef = useRef<number | null>(null)

  // Sort & filter
  const [sortBy, setSortBy] = useState<'date' | 'trust' | 'relevance'>('relevance')
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [filterSource, setFilterSource] = useState<string>('')
  const [sources, setSources] = useState<SourceOption[]>([])
  const [showFilters, setShowFilters] = useState(false)

  // Search
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Article[] | null>(null)

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)

  useEffect(() => {
    getSources().then((data: any[]) => {
      setSources(data.map((s) => ({ id: s.id, name: s.name, url: s.url })))
    }).catch(() => { })
  }, [])

  const loadArticles = useCallback(async () => {
    setLoading(true)
    setError('')
    setSearchResults(null)
    setSearchQuery('')
    setNewArticlesBanner(false)
    try {
      const data = await getUnseenArticles(50, 0, 0, sortBy, sortOrder, filterSource || undefined)
      setArticles(data.articles)
      setTotalUnseen(data.total_unseen)
      knownCountRef.current = data.total_unseen
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [sortBy, sortOrder, filterSource])

  useEffect(() => { loadArticles() }, [loadArticles])

  // Poll for new articles every 30 seconds
  useEffect(() => {
    const interval = setInterval(async () => {
      if (document.hidden) return
      try {
        const count = await getUnseenCount()
        if (knownCountRef.current !== null && count > knownCountRef.current) {
          setNewArticlesBanner(true)
        }
      } catch {
        // silent — polling failure should not disrupt UX
      }
    }, 30_000)
    return () => clearInterval(interval)
  }, [])

  const handleSearch = async () => {
    if (!searchQuery.trim()) { setSearchResults(null); return }
    try {
      const data = await searchArticles(searchQuery.trim())
      setSearchResults(data.results)
    } catch (err: any) {
      setError(err.message)
    }
  }

  const handleMarkSeen = async (articleId: string) => {
    const originalArticles = articles
    setArticles((prev) => prev.filter((a) => a.id !== articleId))
    setTotalUnseen((prev) => Math.max(0, prev - 1))
    try { await markSeen(articleId, 'web') } catch { setArticles(originalArticles); setTotalUnseen((prev) => prev + 1) }
  }

  const handleToggleBookmark = async (articleId: string) => {
    setArticles((prev) => prev.map((a) => a.id === articleId ? { ...a, is_bookmarked: !a.is_bookmarked } : a))
    try { await toggleBookmark(articleId) } catch { setArticles((prev) => prev.map((a) => a.id === articleId ? { ...a, is_bookmarked: !a.is_bookmarked } : a)) }
  }

  const handleBulkMarkSeen = async () => {
    if (selectedIds.size === 0) return
    const ids = Array.from(selectedIds)
    setArticles((prev) => prev.filter((a) => !selectedIds.has(a.id)))
    setTotalUnseen((prev) => Math.max(0, prev - ids.length))
    setSelectedIds(new Set())
    setSelectMode(false)
    try { await bulkMarkSeen(ids) } catch { loadArticles() }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next })
  }

  const displayArticles = searchResults ?? articles

  return (
    <div>
      {/* New articles banner */}
      {newArticlesBanner && (
        <button
          onClick={loadArticles}
          className="w-full mb-4 flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors"
        >
          <RefreshCw className="w-4 h-4" /> New articles available — tap to refresh
        </button>
      )}

      {/* Header */}
      <div className="flex items-end justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">Unseen Feed</h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mt-1 flex items-center gap-2">
            {totalUnseen > 0 && <UnseenDot />}
            {totalUnseen} unseen {totalUnseen === 1 ? 'article' : 'articles'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {selectMode && selectedIds.size > 0 && (
            <button onClick={handleBulkMarkSeen} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[var(--color-ai-accent)] rounded-lg min-h-[36px]">
              <EyeOff className="w-3.5 h-3.5" /> Mark {selectedIds.size} seen
            </button>
          )}
          <button onClick={() => { setSelectMode(!selectMode); setSelectedIds(new Set()) }} className={`p-2 rounded-lg transition-colors ${selectMode ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)]'}`} title="Select mode">
            <CheckSquare className="w-4 h-4" />
          </button>
          <button onClick={() => setShowFilters(!showFilters)} className={`p-2 rounded-lg transition-colors ${showFilters ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)]'}`} title="Sort & filter">
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button onClick={loadArticles} disabled={loading} className="p-2 text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)] rounded-lg transition-colors disabled:opacity-50" aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-text-tertiary)]" />
        <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Search articles..." className="w-full pl-10 pr-10 py-2.5 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-shadow" />
        {searchQuery && (
          <button onClick={() => { setSearchQuery(''); setSearchResults(null) }} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Sort & Filter controls */}
      {showFilters && (
        <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4 mb-4 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <ArrowUpDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg px-2 py-1.5 text-[var(--color-text-primary)]">
              <option value="date">Date</option>
              <option value="trust">Trust Score</option>
              <option value="relevance">For You</option>
            </select>
            <button onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')} className="text-xs px-2 py-1 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-secondary)]">
              {sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-[var(--color-text-tertiary)]" />
            <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className="text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg px-2 py-1.5 text-[var(--color-text-primary)]">
              <option value="">All Sources</option>
              {sources.map((s) => (<option key={s.id} value={s.id}>{s.name || s.url}</option>))}
            </select>
            {filterSource && <button onClick={() => setFilterSource('')} className="text-xs text-[var(--color-ai-accent)]">Clear</button>}
          </div>
        </div>
      )}

      {searchResults && (
        <div className="flex items-center gap-2 mb-4 text-sm text-[var(--color-text-secondary)]">
          <Search className="w-4 h-4" /> {searchResults.length} result{searchResults.length !== 1 ? 's' : ''} for "{searchQuery}"
          <button onClick={() => { setSearchQuery(''); setSearchResults(null) }} className="text-[var(--color-ai-accent)] text-xs ml-2">Clear</button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 border border-red-100 p-4 rounded-xl mb-6" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {loading && articles.length === 0 ? (
        <div className="space-y-3" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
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
      ) : displayArticles.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-trust-high)]/8 flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 className="w-8 h-8 text-[var(--color-trust-high)]" />
          </div>
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{searchResults ? 'No results found' : 'All caught up!'}</h3>
          <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{searchResults ? 'Try different keywords.' : "You've seen everything."}</p>
          {!searchResults && <Link to="/sources" className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px]"><Rss className="w-4 h-4" /> Add Sources</Link>}
        </div>
      ) : (
        <div className="space-y-3" aria-live="polite">
          {displayArticles.map((article) => (
            <article key={article.id} className={`group bg-[var(--color-surface-card)] rounded-2xl border transition-all duration-150 p-4 sm:p-5 ${selectedIds.has(article.id) ? 'border-[var(--color-ai-accent)] ring-1 ring-[var(--color-ai-accent)]/20' : 'border-[var(--color-border)] hover:border-[var(--color-border-hover)] hover:shadow-sm'}`} onClick={selectMode ? () => toggleSelect(article.id) : undefined} style={selectMode ? { cursor: 'pointer' } : undefined}>
              <div className="flex gap-4">
                {/* Thumbnail */}
                <Link to={`/article/${article.id}`} className="shrink-0 hidden sm:block" onClick={(e) => selectMode && e.preventDefault()}>
                  <div className="w-28 h-20 rounded-xl overflow-hidden bg-[var(--color-surface)]">
                    {article.thumbnail_url ? (
                      <img src={article.thumbnail_url} alt="" className="w-full h-full object-cover" loading="lazy" onError={(e) => { (e.target as HTMLImageElement).parentElement!.innerHTML = '<div class="w-full h-full flex items-center justify-center"><svg class="w-6 h-6 text-[var(--color-border)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg></div>' }} />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Image className="w-6 h-6 text-[var(--color-border)]" />
                      </div>
                    )}
                  </div>
                </Link>

                <div className="flex-1 min-w-0">
                  {/* Meta row */}
                  <div className="flex items-center gap-2 mb-1.5 flex-wrap text-xs">
                    {selectMode ? (
                      <input type="checkbox" checked={selectedIds.has(article.id)} readOnly className="rounded border-[var(--color-border)] text-[var(--color-ai-accent)] w-3.5 h-3.5" />
                    ) : <UnseenDot />}
                    <span className="font-semibold text-[var(--color-ai-accent)]">{article.source_name || 'Unknown'}</span>
                    <span className="text-[var(--color-border-hover)]">·</span>
                    <span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><Clock className="w-3 h-3" />{article.published_at ? timeAgo(article.published_at) : timeAgo(article.ingested_at)}</span>
                    {article.reading_time_minutes != null && (
                      <><span className="text-[var(--color-border-hover)]">·</span><span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><BookOpen className="w-3 h-3" />{article.reading_time_minutes} min</span></>
                    )}
                    <TrustBadge score={article.trust_score} />
                  </div>

                  {/* Headline */}
                  <Link to={`/article/${article.id}`} className="block" onClick={(e) => selectMode && e.preventDefault()}>
                    <h2 className="text-base font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug line-clamp-2">{article.title || 'Untitled'}</h2>
                  </Link>

                  {/* Summary */}
                  {article.extractive_summary && (
                    <p className="text-sm text-[var(--color-text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">{article.extractive_summary}</p>
                  )}

                  {/* Topic tags */}
                  {article.topics && article.topics.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {article.topics.map((topic) => (
                        <span key={topic} className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--color-surface)] text-[var(--color-text-tertiary)] border border-[var(--color-border)]">
                          {topic}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Actions */}
                  {!selectMode && (
                    <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[var(--color-surface)]">
                      <div className="flex items-center gap-3">
                        <Link to={`/article/${article.id}`} className="text-xs font-medium text-[var(--color-ai-accent)] flex items-center gap-1">Read <ChevronRight className="w-3 h-3" /></Link>
                        {article.angles_available.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 px-2 py-0.5 rounded-md"><Sparkles className="w-3 h-3" /> AI</span>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button onClick={(e) => { e.stopPropagation(); handleToggleBookmark(article.id) }} className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/6 transition-colors" title={article.is_bookmarked ? 'Remove bookmark' : 'Save for later'}>
                          {article.is_bookmarked ? <BookmarkCheck className="w-4 h-4 text-[var(--color-ai-accent)]" /> : <Bookmark className="w-4 h-4" />}
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); handleMarkSeen(article.id) }} className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors" title="Dismiss">
                          <EyeOff className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
