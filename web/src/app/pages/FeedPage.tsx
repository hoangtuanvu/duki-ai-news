import { useEffect, useState, useCallback, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getUnseenArticles, getUnseenCount, getUnseenTopicCounts, markSeen, bulkMarkSeen, toggleBookmark, searchArticles, getSources, sendPersonalizationFeedback, updatePreferences, getPreferences, getSmartDigest, getPublicArticles, getPublicTopics, getPublicSources } from '../../lib/api'
import { trackSearch, trackTopicSelect, trackBookmark, trackSourceAction } from '../../lib/analytics'
import { useAuthStore } from '../../store/authStore'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import TopicFilterBar from '../components/TopicFilterBar'
import LoginPromoBanner from '../components/LoginPromoBanner'
import TopicPulse from '../components/TopicPulse'
import DailyGoalWidget from '../components/DailyGoalWidget'
import QuickReactions from '../components/QuickReactions'
import HighlightedText from '../components/HighlightedText'
import {
  Shield, Clock, ChevronRight, RefreshCw,
  EyeOff, Sparkles, AlertTriangle, Rss, CheckCircle2,
  Bookmark, BookmarkCheck, Search, SlidersHorizontal,
  ArrowUpDown, Filter, X, CheckSquare, BookOpen, Image,
  ThumbsUp, ThumbsDown, Ban, Heart, ChevronDown, ChevronUp, Zap,
  TrendingUp, Star, Newspaper, MoreVertical, LayoutGrid, List, Columns3, Settings2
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
  recommendation_reasons: string[]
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

/** Strip common markdown syntax for plain-text previews in feed cards */
function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')   // **bold**
    .replace(/\*(.+?)\*/g, '$1')        // *italic*
    .replace(/^#{1,6}\s+/gm, '')        // ## headings
    .replace(/^[-*+]\s+/gm, '')         // bullet list markers
    .replace(/\[(.+?)\]\(.+?\)/g, '$1') // [link](url)
    .replace(/`(.+?)`/g, '$1')          // `code`
    .replace(/\n+/g, ' ')               // newlines → space
    .trim()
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
  const { t } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const isAnon = !user

  // Local prefs for anonymous users
  const localSelectedTopics = useLocalPrefsStore((s) => s.selectedTopics)
  const localToggleTopic = useLocalPrefsStore((s) => s.toggleTopic)
  const localDismissArticle = useLocalPrefsStore((s) => s.dismissArticle)
  const isArticleDismissed = useLocalPrefsStore((s) => s.isArticleDismissed)
  const recordVisit = useLocalPrefsStore((s) => s.recordVisit)
  const hideSource = useLocalPrefsStore((s) => s.hideSource)
  const isSourceHidden = useLocalPrefsStore((s) => s.isSourceHidden)
  const boostTopic = useLocalPrefsStore((s) => s.boostTopic)
  const reduceTopic = useLocalPrefsStore((s) => s.reduceTopic)
  const articleRelevanceScore = useLocalPrefsStore((s) => s.articleRelevanceScore)
  const localSortPref = useLocalPrefsStore((s) => s.sortPreference)
  const setLocalSortPref = useLocalPrefsStore((s) => s.setSortPreference)
  const toggleLocalBookmark = useLocalPrefsStore((s) => s.toggleLocalBookmark)
  const isLocalBookmarked = useLocalPrefsStore((s) => s.isLocalBookmarked)

  // Reading preferences
  const fontSize = useLocalPrefsStore((s) => s.fontSize)
  const contentDensity = useLocalPrefsStore((s) => s.contentDensity)
  const feedLayout = useLocalPrefsStore((s) => s.feedLayout)
  const autoMarkReadSeconds = useLocalPrefsStore((s) => s.autoMarkReadSeconds)
  const incrementDailyProgress = useLocalPrefsStore((s) => s.incrementDailyProgress)
  const highlightKeywords = useLocalPrefsStore((s) => s.highlightKeywords)
  const setFeedLayout = useLocalPrefsStore((s) => s.setFeedLayout)

  const [articles, setArticles] = useState<Article[]>([])
  const [totalUnseen, setTotalUnseen] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newArticlesBanner, setNewArticlesBanner] = useState(false)
  const knownCountRef = useRef<number | null>(null)

  // Topic filter bar
  const [topicList, setTopicList] = useState<{ name: string; article_count: number }[]>([])
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null)

  // Sort & filter (use persisted prefs for anon)
  const [sortBy, setSortBy] = useState<'date' | 'trust' | 'relevance'>(() =>
    isAnon ? (localSortPref.sortBy as 'date' | 'trust' | 'relevance') : 'date'
  )
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>(() =>
    isAnon ? (localSortPref.sortOrder as 'desc' | 'asc') : 'desc'
  )
  const [filterSource, setFilterSource] = useState<string>('')
  const [sources, setSources] = useState<SourceOption[]>([])
  const [showFilters, setShowFilters] = useState(false)

  // Search
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Article[] | null>(null)

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)

  // Personalization: followed topics + sources (auth only)
  const [followedTopics, setFollowedTopics] = useState<Set<string>>(new Set())
  const [followedSources, setFollowedSources] = useState<Set<string>>(new Set())

  // Smart Digest (auth only)
  const [digestArticles, setDigestArticles] = useState<Article[]>([])
  const [showDigest, setShowDigest] = useState(true)
  const [showPersonalizeNudge, setShowPersonalizeNudge] = useState(
    () => localStorage.getItem('duki_personalize_nudge_dismissed') !== '1'
  )
  const dismissPersonalizeNudge = () => {
    localStorage.setItem('duki_personalize_nudge_dismissed', '1')
    setShowPersonalizeNudge(false)
  }

  // New articles count for banner (updated by polling)
  const [newArticlesCount, setNewArticlesCount] = useState(0)

  // Pagination state
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  // Liked article IDs — visual confirmation for 'more_like_this'
  const [likedArticleIds, setLikedArticleIds] = useState<Set<string>>(new Set())

  // Feedback toast
  const [feedbackToast, setFeedbackToast] = useState<{ message: string; type: 'success' | 'info' | 'warn' } | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoMarkTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const autoMarkObserverRef = useRef<IntersectionObserver | null>(null)
  // Always-current ref so the IntersectionObserver callback never captures a stale handleMarkSeen
  const handleMarkSeenRef = useRef<(id: string) => void>(() => { })

  const showFeedbackToast = useCallback((message: string, type: 'success' | 'info' | 'warn' = 'success') => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    setFeedbackToast({ message, type })
    feedbackTimerRef.current = setTimeout(() => setFeedbackToast(null), 2800)
  }, [])

  // Record visit for anonymous users
  useEffect(() => { if (isAnon) recordVisit() }, [isAnon, recordVisit])

  // Load topics for filter bar — auth users get per-user unseen counts so the
  // numbers shown in TopicFilterBar/TopicPulse match what the feed will show
  useEffect(() => {
    const loader = isAnon ? getPublicTopics : getUnseenTopicCounts
    loader().then((data: any) => {
      if (data.topics) setTopicList(data.topics)
    }).catch(() => { })
  }, [isAnon])

  // Load current preferences to know what's already followed (auth only)
  useEffect(() => {
    if (isAnon) return
    getPreferences().then((p: any) => {
      setFollowedTopics(new Set(p.preferred_topics || []))
      setFollowedSources(new Set(p.preferred_source_ids || []))
      // Sync reading preferences from backend to local store
      const store = useLocalPrefsStore.getState()
      if (p.font_size) store.setFontSize(p.font_size)
      if (p.content_density) store.setContentDensity(p.content_density)
      if (p.feed_layout) store.setFeedLayout(p.feed_layout)
      if (p.auto_mark_read_seconds != null) store.setAutoMarkReadSeconds(p.auto_mark_read_seconds)
      if (p.summary_length_pref) store.setSummaryLengthPref(p.summary_length_pref)
      if (p.highlight_keywords?.length) store.setHighlightKeywords(p.highlight_keywords)
      if (p.daily_reading_goal != null) store.setDailyReadingGoal(p.daily_reading_goal)
    }).catch(() => { })
  }, [isAnon])

  // Load Smart Digest (auth only)
  useEffect(() => {
    if (isAnon) return
    getSmartDigest().then((d: any) => {
      if (d.articles && d.articles.length > 0) setDigestArticles(d.articles)
    }).catch(() => { })
  }, [isAnon])

  useEffect(() => {
    const loadSources = isAnon ? getPublicSources : getSources
    loadSources().then((data: any[]) => {
      setSources(data.map((s) => ({ id: s.id, name: s.name, url: s.url })))
    }).catch(() => { })
  }, [isAnon])

  // Auto-mark-read: create/destroy the IntersectionObserver when the dwell setting changes.
  // Using a ref for handleMarkSeen avoids stale closures without adding it to deps.
  useEffect(() => {
    const timers = autoMarkTimersRef.current
    if (autoMarkReadSeconds <= 0) {
      autoMarkObserverRef.current?.disconnect()
      autoMarkObserverRef.current = null
      timers.forEach((t) => clearTimeout(t))
      timers.clear()
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = (entry.target as HTMLElement).dataset.articleId
          if (!id) return
          if (entry.isIntersecting) {
            if (!timers.has(id)) {
              timers.set(id, setTimeout(() => {
                timers.delete(id)
                handleMarkSeenRef.current(id)
              }, autoMarkReadSeconds * 1000))
            }
          } else {
            const t = timers.get(id)
            if (t) { clearTimeout(t); timers.delete(id) }
          }
        })
      },
      { threshold: 0.5 }
    )
    autoMarkObserverRef.current = observer
    document.querySelectorAll('[data-article-id]').forEach((el) => observer.observe(el))
    return () => {
      observer.disconnect()
      autoMarkObserverRef.current = null
      timers.forEach((t) => clearTimeout(t))
      timers.clear()
    }
  }, [autoMarkReadSeconds])

  // When articles update (initial load or loadMore), observe any new card elements.
  // Re-observing already-watched elements is a no-op in the IntersectionObserver API.
  useEffect(() => {
    const observer = autoMarkObserverRef.current
    if (!observer) return
    document.querySelectorAll('[data-article-id]').forEach((el) => observer.observe(el))
  }, [articles])

  const loadArticles = useCallback(async () => {
    setLoading(true)
    setError('')
    setSearchResults(null)
    setSearchQuery('')
    setNewArticlesBanner(false)
    setNewArticlesCount(0)
    try {
      const PAGE_SIZE = 20
      if (isAnon) {
        // Public API — no auth required
        const data = await getPublicArticles(PAGE_SIZE, 0, selectedTopic || undefined, sortBy, sortOrder, filterSource || undefined)
        // Filter out locally dismissed articles and hidden sources
        let filtered = data.articles.filter((a: Article) => !isArticleDismissed(a.id) && !isSourceHidden(a.source_id))
        // Apply client-side topic affinity re-ranking when sorting by date
        if (sortBy === 'date' && !selectedTopic) {
          filtered = [...filtered].sort((a, b) => {
            const scoreA = articleRelevanceScore(a.topics || [])
            const scoreB = articleRelevanceScore(b.topics || [])
            if (scoreA !== scoreB) return scoreB - scoreA
            return new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime()
          })
        }
        setArticles(filtered)
        setTotalUnseen(data.total_unseen ?? filtered.length)
        setNextOffset(data.next_offset ?? filtered.length)
        setHasMore(data.has_more ?? false)
        knownCountRef.current = data.total_unseen ?? filtered.length
      } else {
        const data = await getUnseenArticles(PAGE_SIZE, 0, 0, sortBy, sortOrder, filterSource || undefined, selectedTopic || undefined)
        setArticles(data.articles)
        setTotalUnseen(data.total_unseen)
        setNextOffset(data.next_offset ?? data.articles.length)
        setHasMore(data.has_more ?? false)
        knownCountRef.current = data.total_unseen
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [sortBy, sortOrder, filterSource, isAnon, selectedTopic, isArticleDismissed, isSourceHidden, articleRelevanceScore])

  useEffect(() => { loadArticles() }, [loadArticles])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || searchResults) return
    setLoadingMore(true)
    try {
      const PAGE_SIZE = 20
      if (isAnon) {
        const data = await getPublicArticles(PAGE_SIZE, nextOffset, selectedTopic || undefined, sortBy, sortOrder, filterSource || undefined)
        const newArticles = data.articles.filter((a: Article) => !isArticleDismissed(a.id) && !isSourceHidden(a.source_id))
        setArticles((prev) => {
          const existingIds = new Set(prev.map((a) => a.id))
          return [...prev, ...newArticles.filter((a: Article) => !existingIds.has(a.id))]
        })
        setNextOffset(data.next_offset ?? nextOffset + newArticles.length)
        setHasMore(data.has_more ?? false)
      } else {
        const data = await getUnseenArticles(PAGE_SIZE, nextOffset, 0, sortBy, sortOrder, filterSource || undefined, selectedTopic || undefined)
        setArticles((prev) => {
          const existingIds = new Set(prev.map((a) => a.id))
          return [...prev, ...data.articles.filter((a: Article) => !existingIds.has(a.id))]
        })
        setNextOffset(data.next_offset ?? nextOffset + data.articles.length)
        setHasMore(data.has_more ?? false)
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, hasMore, searchResults, isAnon, nextOffset, selectedTopic, sortBy, sortOrder, filterSource, isArticleDismissed])

  // Poll for new articles every 30 seconds (auth only)
  useEffect(() => {
    if (isAnon) return
    const interval = setInterval(async () => {
      if (document.hidden) return
      try {
        const count = await getUnseenCount()
        if (knownCountRef.current !== null && count > knownCountRef.current) {
          setNewArticlesCount(count - knownCountRef.current)
          setNewArticlesBanner(true)
        }
      } catch {
        // silent — polling failure should not disrupt UX
      }
    }, 30_000)
    return () => clearInterval(interval)
  }, [isAnon])

  const handleSearch = async () => {
    if (!searchQuery.trim()) { setSearchResults(null); return }
    trackSearch(searchQuery.trim())
    if (isAnon) {
      // Client-side filter for anonymous
      const q = searchQuery.trim().toLowerCase()
      setSearchResults(articles.filter((a) => a.title?.toLowerCase().includes(q) || a.extractive_summary?.toLowerCase().includes(q)))
      return
    }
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
    incrementDailyProgress()
    if (isAnon) {
      localDismissArticle(articleId)
      return
    }
    try { await markSeen(articleId, 'web') } catch { setArticles(originalArticles); setTotalUnseen((prev) => prev + 1) }
  }
  // Keep the IntersectionObserver callback pointing at the latest handleMarkSeen
  handleMarkSeenRef.current = handleMarkSeen

  const handleToggleBookmark = async (articleId: string) => {
    if (isAnon) {
      toggleLocalBookmark(articleId)
      const saved = isLocalBookmarked(articleId)
      showFeedbackToast(saved ? t('feed.bookmarkRemoved', 'Bookmark removed') : t('feed.bookmarkSaved', 'Bookmarked locally'), 'success')
      return
    }
    setArticles((prev) => prev.map((a) => a.id === articleId ? { ...a, is_bookmarked: !a.is_bookmarked } : a))
    try { await toggleBookmark(articleId) } catch { setArticles((prev) => prev.map((a) => a.id === articleId ? { ...a, is_bookmarked: !a.is_bookmarked } : a)) }
  }

  const handleFeedback = async (
    article: Article,
    action: 'more_like_this' | 'less_like_this' | 'hide_source',
  ) => {
    if (isAnon) {
      // For anon: local dismiss + persist hidden sources + topic affinity
      if (action === 'less_like_this' || action === 'hide_source') {
        if (action === 'hide_source') {
          hideSource(article.source_id)
          setArticles((prev) => prev.filter((a) => a.source_id !== article.source_id))
          showFeedbackToast(`"${article.source_name || 'Source'}" ${t('feed.sourceHidden')}`, 'warn')
        } else {
          localDismissArticle(article.id)
          if (article.topics?.length) article.topics.forEach((t) => reduceTopic(t))
          setArticles((prev) => prev.filter((a) => a.id !== article.id))
          showFeedbackToast(t('feed.fewerLikeThis'), 'info')
        }
        setTotalUnseen((prev) => Math.max(0, prev - 1))
      } else {
        // more_like_this — track topic affinity locally
        if (article.topics?.length) article.topics.forEach((t) => boostTopic(t))
        setLikedArticleIds((prev) => { const s = new Set(prev); s.add(article.id); return s })
        showFeedbackToast(t('feed.moreLikeNoted'), 'success')
      }
      return
    }
    try {
      await sendPersonalizationFeedback(article.id, action)
      if (action === 'hide_source') {
        setArticles((prev) => prev.filter((a) => a.source_id !== article.source_id))
        setDigestArticles((prev) => prev.filter((a) => a.source_id !== article.source_id))
        setFollowedSources((prev) => { const s = new Set(prev); s.delete(article.source_id); return s })
        showFeedbackToast(`"${article.source_name || 'Source'}" ${t('feed.sourceHidden')}`, 'warn')
      } else if (action === 'less_like_this') {
        setArticles((prev) => prev.filter((a) => a.id !== article.id))
        showFeedbackToast(t('feed.fewerLikeThis'), 'info')
      } else if (action === 'more_like_this') {
        setLikedArticleIds((prev) => { const s = new Set(prev); s.add(article.id); return s })
        showFeedbackToast(t('feed.moreLikeNoted'), 'success')
      }
      if (action !== 'more_like_this') {
        setTotalUnseen((prev) => Math.max(0, prev - 1))
      }
    } catch (err: any) {
      setError(err.message || 'Could not save feedback')
    }
  }

  const handleFollowTopic = async (topic: string) => {
    if (isAnon) {
      // For anon: toggle topic in local prefs
      localToggleTopic(topic)
      const isNowFollowing = !localSelectedTopics.includes(topic)
      showFeedbackToast(isNowFollowing ? t('feed.topicFollowed', { topic }) : t('feed.topicUnfollowed', { topic }), 'success')
      return
    }
    const isFollowing = followedTopics.has(topic)
    const next = new Set(followedTopics)
    if (isFollowing) {
      next.delete(topic)
    } else {
      next.add(topic)
    }
    setFollowedTopics(next)
    try {
      await updatePreferences({ preferred_topics: Array.from(next) })
    } catch {
      setFollowedTopics(followedTopics) // rollback
    }
  }

  const handleFollowSource = async (sourceId: string) => {
    if (isAnon) {
      showFeedbackToast(t('feed.signInToFollow'), 'info')
      return
    }
    const isFollowing = followedSources.has(sourceId)
    const next = new Set(followedSources)
    if (isFollowing) {
      next.delete(sourceId)
    } else {
      next.add(sourceId)
    }
    setFollowedSources(next)
    try {
      await updatePreferences({ preferred_source_ids: Array.from(next) })
    } catch {
      setFollowedSources(followedSources) // rollback
    }
  }

  const handleBulkMarkSeen = async () => {
    if (selectedIds.size === 0) return
    const ids = Array.from(selectedIds)
    setArticles((prev) => prev.filter((a) => !selectedIds.has(a.id)))
    setTotalUnseen((prev) => Math.max(0, prev - ids.length))
    setSelectedIds(new Set())
    setSelectMode(false)
    if (isAnon) {
      ids.forEach((id) => localDismissArticle(id))
      return
    }
    try { await bulkMarkSeen(ids) } catch { loadArticles() }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next })
  }

  const displayArticles = searchResults ?? articles

  return (
    <div>
      {/* Feedback toast — bottom-center */}
      {feedbackToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className={`flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-xl text-sm font-medium text-white transition-all ${feedbackToast.type === 'success' ? 'bg-[var(--color-trust-high)]'
            : feedbackToast.type === 'warn' ? 'bg-[var(--color-trust-mid)]'
              : 'bg-[var(--color-ai-accent)]'
            }`}>
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedbackToast.message}
          </div>
        </div>
      )}

      {/* New articles banner — only shows when new articles have arrived for this user */}
      {!isAnon && newArticlesBanner && newArticlesCount > 0 && (
        <button
          onClick={loadArticles}
          className="w-full mb-4 flex items-center justify-center gap-2.5 py-3 text-sm font-semibold text-white rounded-xl transition-all duration-200 active:scale-[0.98] shadow-lg"
          style={{ background: 'linear-gradient(135deg, var(--color-ai-accent), color-mix(in srgb, var(--color-ai-accent) 60%, #7c3aed))' }}
        >
          <span className="relative flex items-center justify-center w-6 h-6 rounded-full bg-white/25 text-xs font-bold shrink-0">
            <span className="absolute inset-0 rounded-full bg-white/20 animate-ping" />
            {newArticlesCount > 99 ? '99+' : newArticlesCount}
          </span>
          <TrendingUp className="w-4 h-4" />
          {newArticlesCount === 1
            ? t('feed.newArticle')
            : t('feed.newArticlesPlural', { count: newArticlesCount })}
          <RefreshCw className="w-3.5 h-3.5 opacity-70" />
        </button>
      )}

      {/* Login promo banner for anonymous users */}
      {isAnon && <LoginPromoBanner />}

      {/* Topic filter bar */}
      {topicList.length > 0 && (
        <TopicFilterBar
          topics={topicList}
          selectedTopic={selectedTopic}
          onSelectTopic={(t) => setSelectedTopic(t)}
        />
      )}

      {/* Two-column layout: feed + sidebar on desktop */}
      <div className="flex flex-col lg:grid lg:grid-cols-[1fr_300px] lg:gap-6">
        {/* Sidebar — mobile: inline above feed, desktop: sticky right column */}
        <div className="mb-4 lg:mb-0 lg:order-2">
          <div className="lg:sticky lg:top-20 space-y-4">

            {/* Smart Digest — personalized top picks (auth only) */}
            {!isAnon && digestArticles.length > 0 && (
              <div className="bg-gradient-to-br from-[var(--color-ai-accent)]/6 to-transparent border border-[var(--color-ai-accent)]/20 rounded-2xl overflow-hidden">
                <button
                  onClick={() => setShowDigest(!showDigest)}
                  className="w-full flex items-center justify-between px-5 py-3 text-left"
                >
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" />
                    <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('feed.smartDigest')}</span>
                    <span className="text-[11px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md">{t('feed.topPicks', { count: digestArticles.length })}</span>
                  </div>
                  {showDigest ? <ChevronUp className="w-4 h-4 text-[var(--color-text-tertiary)]" /> : <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />}
                </button>
                {showDigest && (
                  <div className="px-4 pb-4 space-y-2">
                    {digestArticles.map((article) => (
                      <Link key={article.id} to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="flex items-start gap-3 p-3 rounded-xl hover:bg-[var(--color-surface-card)] transition-colors group" onClick={() => handleMarkSeen(article.id)}>
                        <div className="w-14 h-10 rounded-lg overflow-hidden bg-[var(--color-surface)] shrink-0">
                          {article.thumbnail_url ? (
                            <img src={article.thumbnail_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Image className="w-4 h-4 text-[var(--color-border)]" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[var(--color-ai-accent)] mb-0.5">{article.source_name}</p>
                          <p className="text-sm font-medium text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] line-clamp-2 leading-snug">{article.title}</p>
                          {article.recommendation_reasons.length > 0 && (
                            <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{article.recommendation_reasons[0]}</p>
                          )}
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Topic Pulse — visual trending topics */}
            {topicList.length > 0 && (
              <TopicPulse
                topics={topicList}
                onSelectTopic={(topic) => setSelectedTopic(topic)}
              />
            )}

            {/* Daily Reading Goal */}
            <DailyGoalWidget />

          </div>
        </div>

        {/* Main feed column */}
        <div className="min-w-0 lg:order-1">

          {/* Header */}
          <div className="flex items-end justify-between mb-6">
            <div>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('feed.title')}</h1>
              <p className="text-sm text-[var(--color-text-tertiary)] mt-1 flex items-center gap-2">
                {!isAnon && totalUnseen > 0 && <UnseenDot />}
                {isAnon ? t('feed.browsingPublic') : totalUnseen === 1 ? t('feed.unseenOne') : `${totalUnseen} ${t('feed.unseen')}`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {/* Layout toggles — card / list / magazine */}
              <div className="flex items-center gap-0.5 bg-[var(--color-surface)] rounded-lg p-0.5 border border-[var(--color-border)]">
                {([
                  { key: 'card' as const, Icon: LayoutGrid, label: t('readingPrefs.layout_card') },
                  { key: 'list' as const, Icon: List, label: t('readingPrefs.layout_list') },
                  { key: 'magazine' as const, Icon: Columns3, label: t('readingPrefs.layout_magazine') },
                ] as const).map(({ key, Icon, label }) => (
                  <button
                    key={key}
                    onClick={() => setFeedLayout(key)}
                    title={label}
                    className={`p-1.5 rounded-md transition-all ${feedLayout === key
                      ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                      : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
                      }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
              {/* Link to Reading Preferences */}
              <Link
                to="/preferences"
                className="p-2 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 transition-colors"
                title={t('readingPrefs.sectionTitle')}
              >
                <Settings2 className="w-4 h-4" />
              </Link>
              {selectMode && selectedIds.size > 0 && (
                <button onClick={handleBulkMarkSeen} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[var(--color-ai-accent)] rounded-lg min-h-[36px]">
                  <EyeOff className="w-3.5 h-3.5" /> {t('feed.markNSeen', { count: selectedIds.size })}
                </button>
              )}
              <button onClick={() => { setSelectMode(!selectMode); setSelectedIds(new Set()) }} className={`p-2 rounded-lg transition-colors ${selectMode ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)]'}`} title={t('feed.selectMode')} style={isAnon ? { display: 'none' } : undefined}>
                <CheckSquare className="w-4 h-4" />
              </button>
              <button onClick={() => setShowFilters(!showFilters)} className={`p-2 rounded-lg transition-colors ${showFilters ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface)]'}`} title={t('feed.sortFilter')}>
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
            <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder={t('feed.search')} className="w-full pl-10 pr-10 py-2.5 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-shadow" />
            {searchQuery && (
              <button onClick={() => { setSearchQuery(''); setSearchResults(null) }} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Personalization nudge — shown once until dismissed */}
          {showPersonalizeNudge && (
            <div className="flex items-center gap-3 px-4 py-3 mb-4 rounded-xl bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/20">
              <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
              <p className="flex-1 text-xs text-[var(--color-text-secondary)]">
                <span className="font-semibold text-[var(--color-text-primary)]">{t('feed.personalizeNudgeTitle')} </span>
                {t('feed.personalizeNudgeDesc')}
              </p>
              <Link to="/preferences" className="text-xs font-semibold text-[var(--color-ai-accent)] hover:underline shrink-0" onClick={dismissPersonalizeNudge}>
                {t('feed.personalizeNudgeCta')}
              </Link>
              <button onClick={dismissPersonalizeNudge} className="text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Sort & Filter controls */}
          {showFilters && (
            <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4 mb-4 flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <ArrowUpDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                <select value={sortBy} onChange={(e) => { const v = e.target.value as any; setSortBy(v); if (isAnon) setLocalSortPref(v, sortOrder) }} className="text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg px-2 py-1.5 text-[var(--color-text-primary)]">
                  <option value="date">{t('feed.sortDate')}</option>
                  <option value="trust">{t('feed.sortTrust')}</option>
                  <option value="relevance">{t('feed.sortRelevance')}</option>
                </select>
                <button onClick={() => { const v = sortOrder === 'desc' ? 'asc' : 'desc'; setSortOrder(v); if (isAnon) setLocalSortPref(sortBy, v) }} className="text-xs px-2 py-1 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-secondary)]">
                  {sortOrder === 'desc' ? t('feed.newest') : t('feed.oldest')}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className="text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg px-2 py-1.5 text-[var(--color-text-primary)]">
                  <option value="">{t('feed.filterSource')}</option>
                  {sources.map((s) => (<option key={s.id} value={s.id}>{s.name || s.url}</option>))}
                </select>
                {filterSource && <button onClick={() => setFilterSource('')} className="text-xs text-[var(--color-ai-accent)]">{t('feed.clear')}</button>}
              </div>
            </div>
          )}

          {searchResults && (
            <div className="flex items-center gap-2 mb-4 text-sm text-[var(--color-text-secondary)]">
              <Search className="w-4 h-4" /> {t('feed.resultsFor', { count: searchResults.length, query: searchQuery })}
              <button onClick={() => { setSearchQuery(''); setSearchResults(null) }} className="text-[var(--color-ai-accent)] text-xs ml-2">{t('feed.clear')}</button>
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
              <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{searchResults ? t('feed.noResults') : t('feed.allCaughtUp')}</h3>
              <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{searchResults ? t('feed.tryKeywords') : t('feed.seenEverything')}</p>
              {!searchResults && !isAnon && <Link to="/sources" className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px]"><Rss className="w-4 h-4" /> {t('feed.addSources')}</Link>}
            </div>
          ) : (
            <div className={
              feedLayout === 'magazine'
                ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                : feedLayout === 'list'
                  ? 'space-y-1'
                  : 'space-y-3'
            } aria-live="polite">
              {displayArticles.map((article) => (
                <article
                  key={article.id}
                  data-article-id={article.id}
                  className={`group relative bg-[var(--color-surface-card)] ${feedLayout === 'list' ? 'rounded-lg' : 'rounded-2xl'} border transition-all duration-200 overflow-hidden ${selectedIds.has(article.id)
                    ? 'border-[var(--color-ai-accent)] ring-2 ring-[var(--color-ai-accent)]/20 shadow-md'
                    : 'border-[var(--color-border)] hover:border-[var(--color-border-hover)] hover:shadow-[0_6px_28px_-6px_rgba(0,0,0,0.12)] hover:-translate-y-0.5'
                    }`}
                  onClick={selectMode ? () => toggleSelect(article.id) : undefined}
                  style={selectMode ? { cursor: 'pointer' } : undefined}
                >
                  {/* Trust accent bar — animates width on hover */}
                  <div className={`absolute left-0 top-0 bottom-0 w-[3px] group-hover:w-[4px] transition-all duration-300 ${(article.trust_score ?? 0) >= 0.8 ? 'bg-[var(--color-trust-high)]'
                    : (article.trust_score ?? 0) >= 0.5 ? 'bg-[var(--color-trust-mid)]'
                      : article.trust_score != null ? 'bg-[var(--color-trust-low)]'
                        : 'bg-[var(--color-border-hover)]'} opacity-60 group-hover:opacity-100`}
                  />

                  {/* Paywall ribbon */}
                  {article.is_paywalled && (
                    <div className="absolute top-3 right-3 z-10">
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[var(--color-trust-mid)]/10 text-[var(--color-trust-mid)] border border-[var(--color-trust-mid)]/20 tracking-wide uppercase">
                        {t('feed.paywall')}
                      </span>
                    </div>
                  )}

                  {/* Main card content */}
                  <div className={contentDensity === 'compact' ? 'p-2.5 sm:p-3' : contentDensity === 'spacious' ? 'p-5 sm:p-6' : 'p-4 sm:p-5'}>
                    <div className="flex gap-3.5">
                      {/* Thumbnail — larger, with gradient fallback */}
                      <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="shrink-0 block" onClick={(e) => { if (selectMode) { e.preventDefault(); return; } handleMarkSeen(article.id); }}>
                        <div className={`${feedLayout === 'list' ? 'w-[64px] h-[64px]' : 'w-[88px] h-[88px] sm:w-[108px] sm:h-[88px]'} rounded-xl overflow-hidden bg-[var(--color-surface)] ring-1 ring-black/5 shadow-sm transition-all duration-300 group-hover:shadow-md group-hover:ring-[var(--color-ai-accent)]/25`}>
                          {article.thumbnail_url ? (
                            <img
                              src={article.thumbnail_url}
                              alt=""
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.06]"
                              loading="lazy"
                              onError={(e) => {
                                const el = e.target as HTMLImageElement
                                el.style.display = 'none'
                                const parent = el.parentElement
                                if (parent) {
                                  parent.style.display = 'flex'
                                  parent.style.alignItems = 'center'
                                  parent.style.justifyContent = 'center'
                                  parent.style.background = 'linear-gradient(135deg, var(--color-surface), color-mix(in srgb, var(--color-ai-accent) 6%, var(--color-surface)))'
                                  const icon = document.createElement('div')
                                  icon.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.25;color:var(--color-text-tertiary)"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>'
                                  parent.appendChild(icon)
                                }
                              }}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg, var(--color-surface), color-mix(in srgb, var(--color-ai-accent) 6%, var(--color-surface)))' }}>
                              <Newspaper className="w-7 h-7 opacity-20 text-[var(--color-text-secondary)]" />
                            </div>
                          )}
                        </div>
                      </Link>

                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        {/* Source + meta row */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {selectMode ? (
                            <input type="checkbox" checked={selectedIds.has(article.id)} readOnly className="rounded border-[var(--color-border)] text-[var(--color-ai-accent)] w-3.5 h-3.5" />
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-unseen-dot)] shrink-0" aria-label="Unseen" />
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); handleFollowSource(article.source_id) }}
                            className={`inline-flex items-center gap-0.5 text-[11px] font-bold uppercase tracking-wide transition-colors leading-none ${followedSources.has(article.source_id)
                              ? 'text-[var(--color-trust-high)]'
                              : 'text-[var(--color-ai-accent)] hover:text-[var(--color-trust-high)]'
                              }`}
                            title={followedSources.has(article.source_id) ? t('feed.unfollowSource') : t('feed.followSource')}
                          >
                            {article.source_name || t('common.unknown')}
                            {followedSources.has(article.source_id) && <Heart className="w-2.5 h-2.5 fill-current ml-0.5" />}
                          </button>
                          <span className="text-[var(--color-border-hover)] text-xs">·</span>
                          <span className="text-[10px] text-[var(--color-text-tertiary)] flex items-center gap-0.5">
                            <Clock className="w-3 h-3" />
                            {article.published_at ? timeAgo(article.published_at) : timeAgo(article.ingested_at)}
                          </span>
                          {article.reading_time_minutes != null && (
                            <>
                              <span className="text-[var(--color-border-hover)] text-xs hidden sm:inline">·</span>
                              <span className="text-[10px] text-[var(--color-text-tertiary)] items-center gap-0.5 hidden sm:flex">
                                <BookOpen className="w-3 h-3" />{article.reading_time_minutes} {t('common.min')}
                              </span>
                            </>
                          )}
                          <TrustBadge score={article.trust_score} />
                        </div>

                        {/* Headline */}
                        <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="block" onClick={(e) => { if (selectMode) { e.preventDefault(); return; } handleMarkSeen(article.id); }}>
                          <h2 className={`${fontSize === 'small' ? 'text-xs sm:text-sm' : fontSize === 'large' ? 'text-base sm:text-[17px]' : 'text-sm sm:text-[15px]'} font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug line-clamp-2 tracking-tight`}>
                            {article.title || t('common.untitled')}
                          </h2>
                        </Link>

                        {/* Summary — hidden in list layout for compact view */}
                        {article.extractive_summary && feedLayout !== 'list' && contentDensity !== 'compact' && (
                          <p className={`${fontSize === 'large' ? 'text-[13px]' : fontSize === 'small' ? 'text-[10px]' : 'text-xs'} text-[var(--color-text-secondary)] ${contentDensity === 'spacious' ? 'line-clamp-3' : 'line-clamp-2'} leading-relaxed`}>
                            <HighlightedText text={stripMarkdown(article.extractive_summary)} />
                          </p>
                        )}

                        {/* Topic chips + AI badge — hidden in list layout */}
                        {feedLayout !== 'list' && ((article.topics && article.topics.length > 0) || article.angles_available.length > 0) && (
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {article.topics?.slice(0, 3).map((topic) => {
                              const following = isAnon ? localSelectedTopics.includes(topic) : followedTopics.has(topic)
                              return (
                                <button
                                  key={topic}
                                  onClick={(e) => { e.stopPropagation(); handleFollowTopic(topic) }}
                                  title={following ? t('feed.unfollowTopic', { topic }) : t('feed.followTopic', { topic })}
                                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border transition-all duration-150 ${following
                                    ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/30'
                                    : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-ai-accent)]'
                                    }`}
                                >
                                  {following ? '✓ ' : ''}{topic}
                                </button>
                              )
                            })}
                            {article.angles_available.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/20 px-1.5 py-0.5 rounded-md">
                                <Sparkles className="w-2.5 h-2.5" /> {t('common.ai')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Picked for you — relevance reason (auth only) */}
                    {!selectMode && !isAnon && article.recommendation_reasons && article.recommendation_reasons.length > 0 && (
                      <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[var(--color-text-tertiary)] px-0.5">
                        <Star className="w-3 h-3 text-[var(--color-trust-mid)] shrink-0" />
                        <span className="font-medium text-[var(--color-text-secondary)]">{t('feed.pickedForYou')}</span>
                        <span className="truncate">{article.recommendation_reasons[0]}</span>
                      </div>
                    )}

                    {/* Action bar */}
                    {!selectMode && (
                      <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[var(--color-border)]/60">
                        <Link
                          to={`/article/${article.id}`}
                          state={{ backgroundLocation: location }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-ai-accent)] hover:underline"
                        >
                          {t('feed.readMore')} <ChevronRight className="w-3 h-3" />
                        </Link>

                        <QuickReactions
                          articleId={article.id}
                          isBookmarked={isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked}
                          isLiked={likedArticleIds.has(article.id)}
                          onLike={() => handleFeedback(article, 'more_like_this')}
                          onDislike={() => handleFeedback(article, 'less_like_this')}
                          onBookmark={() => handleToggleBookmark(article.id)}
                        />

                        {/* More actions dropdown */}
                        <div className="relative">
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              const menuId = `action-menu-${article.id}`
                              const el = document.getElementById(menuId)
                              if (el) el.classList.toggle('hidden')
                              document.querySelectorAll('[data-action-menu]').forEach(m => {
                                if (m.id !== menuId) m.classList.add('hidden')
                              })
                            }}
                            className="p-2 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] active:scale-90 transition-all duration-150"
                            title={t('feed.actionMenu')}
                            aria-label={t('feed.actionMenu')}
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                          <div
                            id={`action-menu-${article.id}`}
                            data-action-menu
                            className="hidden absolute right-0 bottom-full mb-1 z-30 w-48 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-xl py-1 overflow-hidden"
                          >
                            {/* Hide source */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                handleFeedback(article, 'hide_source')
                                document.getElementById(`action-menu-${article.id}`)?.classList.add('hidden')
                              }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              {t('feed.hideSource')}
                            </button>
                            <div className="border-t border-[var(--color-border)] my-1" />
                            {/* Dismiss */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                handleMarkSeen(article.id)
                                document.getElementById(`action-menu-${article.id}`)?.classList.add('hidden')
                              }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                              {t('feed.dismiss')}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Load More / infinite scroll footer */}
          {!searchResults && (hasMore || loadingMore) && (
            <div className="mt-6 flex justify-center">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 hover:bg-[var(--color-ai-accent)]/14 border border-[var(--color-ai-accent)]/20 rounded-xl transition-colors disabled:opacity-60 min-h-[44px]"
              >
                {loadingMore ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    {t('feed.loadingMore')}
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    {t('feed.loadMore')}
                  </>
                )}
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  )
}
