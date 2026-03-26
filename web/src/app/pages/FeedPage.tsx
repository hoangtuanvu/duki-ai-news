import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { getUnseenArticles, getUnseenCount, getUnseenTopicCounts, markSeen, bulkMarkSeen, toggleBookmark, searchArticles, getSources, sendPersonalizationFeedback, updatePreferences, getPreferences, getSmartDigest, getPublicArticles, getPublicTopics, getPublicSources, getArticleSummaryStream, getSummaryCache, setSummaryCache, getRelatedArticles, getSuggestedTopics } from '../../lib/api'
import { trackSearch, trackTopicSelect, trackBookmark, trackSourceAction } from '../../lib/analytics'
import { useAuthStore } from '../../store/authStore'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import LoginPromoBanner from '../components/LoginPromoBanner'
import MorningBrief from '../components/MorningBrief'
import HighlightedText from '../components/HighlightedText'
import GuestTrialModal, { type GuestTrialVariant } from '../components/GuestTrialModal'
import {
  Shield, Clock, ChevronRight, RefreshCw,
  EyeOff, Sparkles, AlertTriangle, Rss, CheckCircle2,
  Bookmark, BookmarkCheck, Search,
  X, CheckSquare, BookOpen, Image,
  ThumbsUp, ThumbsDown, Ban, Heart, ChevronDown, ChevronUp, Zap,
  TrendingUp, Star, Newspaper, MoreVertical, LayoutGrid, List, Columns3, Settings2,
  ExternalLink, Share2, History, Trash2, PanelLeftClose, PanelLeftOpen, PanelRightClose, ChevronLeft, Plus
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
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${colorClass} ${pct >= 80 ? 'border-[var(--color-trust-high)]/20' : pct >= 50 ? 'border-[var(--color-trust-mid)]/20' : 'border-[var(--color-trust-low)]/20'}`} aria-label={`Trust score: ${pct}%`}>
      <Icon className="w-2.5 h-2.5" /> {pct}%
    </span>
  )
}

/** Returns freshness class / label for article time — visually signals hot/recent articles */
function getFreshnessInfo(dateStr: string | null): { className: string; isHot: boolean } {
  if (!dateStr) return { className: '', isHot: false }
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000)
  if (mins < 60) return { className: 'time-hot', isHot: true }
  if (mins < 360) return { className: 'time-recent', isHot: false }
  return { className: '', isHot: false }
}

export default function FeedPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const isAnon = !user
  const defaultSortBy: 'date' | 'trust' = 'date'
  const normalizeSortBy = (value: string | undefined): 'date' | 'trust' => (value === 'trust' ? 'trust' : 'date')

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
  const localSortPref = useLocalPrefsStore((s) => s.sortPreference)
  const setLocalSortPref = useLocalPrefsStore((s) => s.setSortPreference)
  const toggleLocalBookmark = useLocalPrefsStore((s) => s.toggleLocalBookmark)
  const isLocalBookmarked = useLocalPrefsStore((s) => s.isLocalBookmarked)
  const localDismissedCount = useLocalPrefsStore((s) => s.dismissedArticleIds.length)
  const localHiddenSourcesCount = useLocalPrefsStore((s) => s.hiddenSourceIds.length)
  const resetLocalFeedVisibility = useLocalPrefsStore((s) => s.resetFeedVisibility)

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
  const [selectedTopic, setSelectedTopic] = useState<string | null>(() => {
    return (location.state as any)?.topicFilter ?? null
  })

  // Sort & filter (use persisted prefs for anon)
  const [sortBy, setSortBy] = useState<'date' | 'trust'>(() =>
    isAnon ? normalizeSortBy(localSortPref.sortBy) : 'date'
  )
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>(() =>
    isAnon ? (localSortPref.sortOrder as 'desc' | 'asc') : 'desc'
  )
  const [filterSource, setFilterSource] = useState<string>('')
  const [sources, setSources] = useState<SourceOption[]>([])

  // Search
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Article[] | null>(null)

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)

  // Personalization: followed topics + sources (auth only)
  // Seed from navigation state when coming from onboarding to avoid race condition
  const [followedTopics, setFollowedTopics] = useState<Set<string>>(
    () => new Set((location.state as any)?.initialTopics || [])
  )
  const [followedSources, setFollowedSources] = useState<Set<string>>(new Set())

  // Smart Digest (auth only)
  const [digestArticles, setDigestArticles] = useState<Article[]>([])
  const [showDigest, setShowDigest] = useState(true)
  const [suggestedTopics, setSuggestedTopics] = useState<{ topic: string; read_count: number }[]>([])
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

  // Action menu — single fixed-position popup shared across all cards
  const [openMenuArticleId, setOpenMenuArticleId] = useState<string | null>(null)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number }>(({ top: 0, right: 0 }))
  // Memoized O(n) lookup — avoids re-scanning articles on every render (rerender-memo)
  const openMenuArticle = useMemo(
    () => articles.find(a => a.id === openMenuArticleId) ?? null,
    [articles, openMenuArticleId],
  )
  const closeMenu = useCallback(() => setOpenMenuArticleId(null), [])

  // Feedback toast
  const [feedbackToast, setFeedbackToast] = useState<{ message: string; type: 'success' | 'info' | 'warn' } | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoMarkTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const autoMarkObserverRef = useRef<IntersectionObserver | null>(null)
  // Always-current ref so the IntersectionObserver callback never captures a stale handleMarkSeen
  const handleMarkSeenRef = useRef<(id: string) => void>(() => { })
  // Swipe-to-skip: direct DOM refs for 60fps touch performance (no React re-renders during gesture)
  const swipingRef = useRef<{
    id: string; el: HTMLElement; startX: number; startY: number; dx: number; cancelled: boolean
  } | null>(null)
  // Keyboard shortcut — tracks which article card the cursor is currently hovering
  const hoveredArticleIdRef = useRef<string | null>(null)

  const showFeedbackToast = useCallback((message: string, type: 'success' | 'info' | 'warn' = 'success') => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    setFeedbackToast({ message, type })
    feedbackTimerRef.current = setTimeout(() => setFeedbackToast(null), 2800)
  }, [])

  // ── Mobile swipe-to-skip handlers ──────────────────────────────────────────
  // Uses direct DOM manipulation for 60fps — avoids React re-renders per frame.
  // touch-action: pan-y on each card lets the browser handle vertical scroll natively
  // while passing horizontal touches to these handlers.
  const handleArticleTouchStart = useCallback((articleId: string, e: React.TouchEvent<HTMLElement>) => {
    if (selectMode) return
    const touch = e.touches[0]
    const card = e.currentTarget as HTMLElement
    card.classList.remove('swipe-bookmark-commit', 'swipe-dismiss-commit')
    card.style.transition = ''
    card.style.transform = ''
    card.style.opacity = ''
    swipingRef.current = {
      id: articleId, el: card,
      startX: touch.clientX, startY: touch.clientY, dx: 0, cancelled: false,
    }
  }, [selectMode])

  const handleArticleTouchMove = useCallback((e: React.TouchEvent<HTMLElement>) => {
    const state = swipingRef.current
    if (!state || state.cancelled) return
    const dx = e.touches[0].clientX - state.startX
    const dy = e.touches[0].clientY - state.startY
    // Cancel when the gesture is more vertical than horizontal (let list scroll)
    if (state.dx === 0 && Math.abs(dy) > Math.abs(dx) + 8) { state.cancelled = true; return }
    state.dx = dx
    const dampedDx = dx * 0.72
    const tilt = Math.max(-6, Math.min(6, dampedDx / 28))
    state.el.style.transform = `translateX(${dampedDx}px) rotate(${tilt}deg)`
    state.el.style.opacity = String(Math.max(0.48, 1 - Math.abs(dx) / 300))
    const lo = state.el.querySelector<HTMLElement>('[data-swipe="left"]')
    const ro = state.el.querySelector<HTMLElement>('[data-swipe="right"]')
    if (lo) {
      const progress = dx < -16 ? Math.min(1, (-dx - 16) / 84) : 0
      lo.style.opacity = String(progress)
      lo.style.transform = `scale(${0.92 + progress * 0.08})`
    }
    if (ro) {
      const progress = dx > 16 ? Math.min(1, (dx - 16) / 84) : 0
      ro.style.opacity = String(progress)
      ro.style.transform = `scale(${0.92 + progress * 0.08})`
    }
  }, [])

  // handleArticleTouchEnd is NOT memoized intentionally — it closes over the current
  // handleMarkSeen / handleToggleBookmark (which themselves are recreated each render).
  const handleArticleTouchEnd = (article: Article) => {
    const state = swipingRef.current
    if (!state) return
    swipingRef.current = null
    const lo = state.el.querySelector<HTMLElement>('[data-swipe="left"]')
    const ro = state.el.querySelector<HTMLElement>('[data-swipe="right"]')
    const snapBack = () => {
      state.el.style.transition = 'transform 0.3s cubic-bezier(0.34,1.56,0.64,1), opacity 0.2s'
      state.el.style.transform = ''
      state.el.style.opacity = ''
      setTimeout(() => {
        if (lo) lo.style.opacity = '0'
        if (ro) ro.style.opacity = '0'
        if (lo) lo.style.transform = ''
        if (ro) ro.style.transform = ''
        state.el.style.transition = ''
      }, 300)
    }
    if (state.cancelled || Math.abs(state.dx) < 8) { snapBack(); return }
    const THRESHOLD = 90
    if (state.dx < -THRESHOLD) {
      // Left swipe → skip / dismiss
      state.el.classList.add('swipe-dismiss-commit')
      state.el.style.transition = 'transform 0.25s cubic-bezier(0.4,0,0.6,1), opacity 0.2s'
      state.el.style.transform = 'translateX(-112%) rotate(-5deg)'
      state.el.style.opacity = '0'
      setTimeout(() => handleMarkSeen(article.id), 260)
    } else if (state.dx > THRESHOLD) {
      // Right swipe → bookmark
      state.el.classList.add('swipe-bookmark-commit')
      handleToggleBookmark(article.id)
      state.el.style.transition = 'transform 0.16s cubic-bezier(0.22,1,0.36,1), opacity 0.16s'
      state.el.style.transform = 'translateX(22px) rotate(2deg)'
      setTimeout(() => snapBack(), 120)
    } else {
      snapBack()
    }
  }

  // Record visit for anonymous users
  useEffect(() => { if (isAnon) recordVisit() }, [isAnon, recordVisit])

  // Load topics + sources in parallel on mount — both work for auth and anon (async-parallel)
  useEffect(() => {
    const topicLoader = isAnon ? getPublicTopics : getUnseenTopicCounts
    const sourceLoader = isAnon ? getPublicSources : getSources
    Promise.all([topicLoader(), sourceLoader()]).then(([topicData, sourceData]: any[]) => {
      if (topicData.topics) setTopicList(topicData.topics)
      setSources(sourceData.map((s: any) => ({ id: s.id, name: s.name, url: s.url })))
    }).catch(() => { })
  }, [isAnon])

  // Load auth-only data in parallel — preferences, digest, and topic suggestions
  // fire concurrently instead of sequentially (async-parallel)
  useEffect(() => {
    if (isAnon) return
    Promise.all([
      getPreferences(),
      getSmartDigest(),
      getSuggestedTopics(),
    ]).then(([prefs, digest, sugg]: any[]) => {
      // preferences
      setFollowedTopics(new Set(prefs.preferred_topics || []))
      setFollowedSources(new Set(prefs.preferred_source_ids || []))
      const store = useLocalPrefsStore.getState()
      if (prefs.font_size) store.setFontSize(prefs.font_size)
      if (prefs.content_density) store.setContentDensity(prefs.content_density)
      if (prefs.feed_layout) store.setFeedLayout(prefs.feed_layout)
      if (prefs.auto_mark_read_seconds != null) store.setAutoMarkReadSeconds(prefs.auto_mark_read_seconds)
      if (prefs.summary_length_pref) store.setSummaryLengthPref(prefs.summary_length_pref)
      if (prefs.highlight_keywords?.length) store.setHighlightKeywords(prefs.highlight_keywords)
      if (prefs.daily_reading_goal != null) store.setDailyReadingGoal(prefs.daily_reading_goal)
      // digest
      if (digest.articles && digest.articles.length > 0) setDigestArticles(digest.articles)
      // suggested topics
      setSuggestedTopics((sugg.suggestions || []).slice(0, 6))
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
        const filtered = data.articles.filter((a: Article) => !isArticleDismissed(a.id) && !isSourceHidden(a.source_id))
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
  }, [sortBy, sortOrder, filterSource, isAnon, selectedTopic, isArticleDismissed, isSourceHidden])

  useEffect(() => { loadArticles() }, [loadArticles])

  // Force-refresh when user clicks the already-active topic (e.g., "All" while All is selected).
  // Without this, clicking "All" when selectedTopic is already null wouldn't retrigger loadArticles.
  const handleSelectTopic = useCallback((topic: string | null) => {
    if (topic === selectedTopic) {
      if (topic === null) loadArticles() // re-fetch All when already on All
      return
    }
    setSelectedTopic(topic)
  }, [selectedTopic, loadArticles])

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
  }, [loadingMore, hasMore, searchResults, isAnon, nextOffset, selectedTopic, sortBy, sortOrder, filterSource, isArticleDismissed, isSourceHidden])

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

  // Keyboard shortcut: press 's' while hovering an article card to skip / dismiss it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const id = hoveredArticleIdRef.current
        if (id) handleMarkSeenRef.current(id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, []) // stable — reads only refs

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
    setSuggestedTopics((prev) => prev.filter((entry) => entry.topic !== topic))
    showFeedbackToast(
      isFollowing ? t('feed.topicUnfollowed', { topic }) : t('feed.topicFollowed', { topic }),
      'success'
    )
    try {
      await updatePreferences({ preferred_topics: Array.from(next) })
    } catch {
      setFollowedTopics(followedTopics) // rollback
      showFeedbackToast(t('common.error'), 'warn')
    }
  }

  const handleAddSuggestedTopic = async (topic: string) => {
    if (isAnon || followedTopics.has(topic)) return
    const next = new Set(followedTopics)
    next.add(topic)
    setFollowedTopics(next)
    setSuggestedTopics((prev) => prev.filter((entry) => entry.topic !== topic))
    try {
      await updatePreferences({ preferred_topics: Array.from(next) })
      showFeedbackToast(t('feed.topicFollowed', { topic }), 'success')
      setSortBy('date')
    } catch {
      setFollowedTopics(followedTopics)
    }
  }

  const formatRecommendationReason = useCallback((reason: string) => {
    const normalized = reason.trim().toLowerCase()
    if (!normalized) return null
    if (normalized.includes('source you prefer')) return t('feed.reasonSourcePreferred')
    if (normalized.includes('high trust')) return t('feed.reasonHighTrust')
    if (normalized.includes('engaged')) return t('feed.reasonEngaged')
    if (normalized.includes('fresh unseen')) return t('feed.reasonFresh')
    if (normalized.includes('current feed settings')) return t('feed.reasonSettings')
    return t('feed.reasonTopicMatch', { topics: reason })
  }, [t])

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

  const [filterMultiAngle, setFilterMultiAngle] = useState(false)
  const [filterHighTrust, setFilterHighTrust] = useState(false)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [reviewMode, setReviewMode] = useState<'all' | 'focused'>(() => {
    const saved = localStorage.getItem('duki_feed_review_mode')
    return saved === 'focused' ? 'focused' : 'all'
  })
  const [freshnessHours, setFreshnessHours] = useState<number>(() => {
    const saved = Number(localStorage.getItem('duki_feed_freshness_hours') || '0')
    return [0, 24, 72].includes(saved) ? saved : 0
  })

  // Multi-angle analysis for selected topic
  const [angleArticle, setAngleArticle] = useState<Article | null>(null)
  const [selectedAngle, setSelectedAngle] = useState<'summary' | 'context' | 'implications' | 'counterpoint'>('summary')
  const [angleSummary, setAngleSummary] = useState('')
  const [angleSummaryStreaming, setAngleSummaryStreaming] = useState(false)
  const [showOtherTopics, setShowOtherTopics] = useState(false)
  const angleAbortRef = useRef<(() => void) | null>(null)

  // Collapsible sidebar + sliding analysis panel
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('duki_sidebar_collapsed') === '1')
  const [analysisPanelOpen, setAnalysisPanelOpen] = useState(false)

  // Guest-gate modal
  const [guestTrialModal, setGuestTrialModal] = useState<GuestTrialVariant | null>(null)
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed(prev => {
      const next = !prev
      localStorage.setItem('duki_sidebar_collapsed', next ? '1' : '0')
      return next
    })
  }, [])

  // First-use discovery tip for Analyze feature (localStorage-controlled)
  const [showAnalyzeTip, setShowAnalyzeTip] = useState(() => !localStorage.getItem('duki_analyze_tip_seen'))
  const [analyzeSeen, setAnalyzeSeen] = useState(() => !!localStorage.getItem('duki_analyze_used'))
  const dismissAnalyzeTip = () => { localStorage.setItem('duki_analyze_tip_seen', '1'); setShowAnalyzeTip(false) }

  // Analyzed articles history (localStorage)
  type RelatedArticleEntry = { id: string; title: string | null; source_name: string | null; thumbnail_url: string | null; published_at: string | null; url?: string | null }
  type AnalyzedEntry = { id: string; title: string | null; source_name: string | null; thumbnail_url: string | null; related?: RelatedArticleEntry[] }
  const [analyzedHistory, setAnalyzedHistory] = useState<AnalyzedEntry[]>(() => {
    try { return JSON.parse(localStorage.getItem('duki_analyzed_history') || '[]') } catch { return [] }
  })
  const [showAnalyzedHistory, setShowAnalyzedHistory] = useState(true)
  const addToAnalyzedHistory = (article: Article) => {
    setAnalyzedHistory(prev => {
      const entry: AnalyzedEntry = { id: article.id, title: article.title, source_name: article.source_name, thumbnail_url: article.thumbnail_url }
      const updated = [entry, ...prev.filter(e => e.id !== article.id)].slice(0, 10)
      localStorage.setItem('duki_analyzed_history', JSON.stringify(updated))
      return updated
    })
    // Fetch and persist related articles for this analyzed entry (auth only)
    if (user) {
      getRelatedArticles(article.id, 5).then((related: any[]) => {
        const simplified: RelatedArticleEntry[] = related.map((r: any) => ({
          id: r.id,
          title: r.title ?? null,
          source_name: r.source_name ?? null,
          thumbnail_url: r.thumbnail_url ?? null,
          published_at: r.published_at ?? null,
          url: r.url ?? null,
        }))
        setAnalyzedHistory(prev => {
          const updated = prev.map(e => e.id === article.id ? { ...e, related: simplified } : e)
          localStorage.setItem('duki_analyzed_history', JSON.stringify(updated))
          return updated
        })
      }).catch(() => { /* silently ignore */ })
    }
  }
  const clearAnalyzedHistory = () => { localStorage.removeItem('duki_analyzed_history'); setAnalyzedHistory([]) }
  const removeFromAnalyzedHistory = (id: string) => {
    setAnalyzedHistory(prev => {
      const updated = prev.filter(e => e.id !== id)
      localStorage.setItem('duki_analyzed_history', JSON.stringify(updated))
      return updated
    })
  }

  const handleShareAnalysis = useCallback(() => {
    if (!angleArticle || !angleSummary) return
    const angleLabel = t(`feed.angle.${selectedAngle}`, { defaultValue: selectedAngle })
    const text = `${angleArticle.title}\n\n${angleLabel.toUpperCase()}\n\n${angleSummary}\n\n— Analyzed with Duki AI`
    navigator.clipboard.writeText(text)
      .then(() => showFeedbackToast(t('feed.shareAnalysisCopied'), 'success'))
      .catch(() => showFeedbackToast(t('feed.shareAnalysisCopied'), 'info'))
  }, [angleArticle, angleSummary, selectedAngle, t, showFeedbackToast])

  const markAnalyzeUsed = () => {
    localStorage.setItem('duki_analyze_used', '1')
    setAnalyzeSeen(true)
    dismissAnalyzeTip()
  }

  const loadAngleSummary = useCallback(async (articleId: string, angle: string, force = false) => {
    angleAbortRef.current?.()
    const lang = i18n.language?.startsWith('vi') ? 'vi' : 'en'
    // Fast path: serve from client-side cache when not forcing a re-analyze
    if (!force) {
      const cached = getSummaryCache(articleId, angle, lang)
      if (cached) {
        setAngleSummary(cached)
        setAngleSummaryStreaming(false)
        angleAbortRef.current = null
        return
      }
    }
    setAngleSummary('')
    setAngleSummaryStreaming(true)
    let aborted = false
    angleAbortRef.current = () => { aborted = true }
    let accumulated = ''
    try {
      await getArticleSummaryStream(
        articleId, angle,
        (chunk) => { if (!aborted) { accumulated += chunk; setAngleSummary(accumulated) } },
        () => {
          if (!aborted) {
            setSummaryCache(articleId, angle, lang, accumulated)
            setAngleSummaryStreaming(false)
          }
        },
        () => { if (!aborted) setAngleSummaryStreaming(false) },
        lang,
        force,
      )
    } catch (err) {
      if (!aborted) {
        setAngleSummaryStreaming(false)
        const msg = err instanceof Error ? err.message : ''
        if (msg.includes('401') || msg.includes('403') || msg.toLowerCase().includes('authentication')) {
          showFeedbackToast(t('feed.analyzeLoginRequired'), 'warn')
          setGuestTrialModal('angle_locked')
        } else if (msg && !msg.toLowerCase().includes('abort')) {
          showFeedbackToast(t('feed.analyzeError'), 'warn')
        }
      }
    }
    angleAbortRef.current = null
  }, [i18n.language, showFeedbackToast, t])

  // When the topic filter changes, close the analysis panel and clear stale state.
  // The panel opens ONLY via an explicit "Analyze" button click — never auto-triggered.
  useEffect(() => {
    angleAbortRef.current?.()
    setAngleArticle(null)
    setAngleSummary('')
    setAngleSummaryStreaming(false)
    setAnalysisPanelOpen(false)
  }, [selectedTopic]) // eslint-disable-line react-hooks/exhaustive-deps


  const isFreshWithinHours = (article: Article, hours: number) => {
    if (hours <= 0) return true
    const stamp = article.published_at || article.ingested_at
    if (!stamp) return true
    const threshold = Date.now() - (hours * 60 * 60 * 1000)
    return new Date(stamp).getTime() >= threshold
  }

  const matchesFocusedReview = (article: Article) => {
    if (reviewMode !== 'focused') return true
    const topicSet = isAnon ? new Set(localSelectedTopics) : followedTopics
    const hasFocusedTopic = topicSet.size > 0 && (article.topics || []).some((topic) => topicSet.has(topic))
    const hasFocusedSource = !isAnon && followedSources.has(article.source_id)
    // Avoid surprising empty feeds when users have no followed entities yet.
    if (!hasFocusedTopic && !hasFocusedSource && topicSet.size === 0 && (isAnon || followedSources.size === 0)) return true
    return hasFocusedTopic || hasFocusedSource
  }

  const matchesReviewFilters = (article: Article) => {
    if (filterMultiAngle && article.angles_available.length === 0) return false
    if (filterHighTrust && (article.trust_score == null || article.trust_score < 0.8)) return false
    if (!matchesFocusedReview(article)) return false
    return true
  }

  const archiveOlderArticles = async () => {
    const ageWindow = freshnessHours > 0 ? freshnessHours : 72
    const staleIds = (searchResults ?? articles)
      .filter((article) => matchesReviewFilters(article) && !isFreshWithinHours(article, ageWindow))
      .map((article) => article.id)

    if (staleIds.length === 0) {
      showFeedbackToast(t('feed.archiveNoOld'), 'info')
      return
    }

    setArticles((prev) => prev.filter((a) => !staleIds.includes(a.id)))
    setSearchResults((prev) => prev ? prev.filter((a) => !staleIds.includes(a.id)) : prev)
    setTotalUnseen((prev) => Math.max(0, prev - staleIds.length))

    if (isAnon) {
      staleIds.forEach((id) => localDismissArticle(id))
      showFeedbackToast(t('feed.archiveDone', { count: staleIds.length }), 'success')
      return
    }

    try {
      await bulkMarkSeen(staleIds)
      showFeedbackToast(t('feed.archiveDone', { count: staleIds.length }), 'success')
    } catch {
      loadArticles()
      showFeedbackToast(t('common.error'), 'warn')
    }
  }

  // Memoized filtered view — only recomputes when articles or filter state changes (rerender-memo)
  const displayArticles = useMemo(() => {
    const base = searchResults ?? articles
    return base.filter((a) => {
      // matchesReviewFilters inlined
      if (filterMultiAngle && a.angles_available.length === 0) return false
      if (filterHighTrust && (a.trust_score == null || a.trust_score < 0.8)) return false
      if (reviewMode === 'focused') {
        const topicSet = isAnon ? new Set(localSelectedTopics) : followedTopics
        const hasFocusedTopic = topicSet.size > 0 && (a.topics || []).some((t) => topicSet.has(t))
        const hasFocusedSource = !isAnon && followedSources.has(a.source_id)
        const noConstraints = topicSet.size === 0 && (isAnon || followedSources.size === 0)
        if (!hasFocusedTopic && !hasFocusedSource && !noConstraints) return false
      }
      // isFreshWithinHours inlined
      if (freshnessHours > 0) {
        const stamp = a.published_at || a.ingested_at
        if (stamp && new Date(stamp).getTime() < Date.now() - freshnessHours * 3_600_000) return false
      }
      return true
    })
  }, [searchResults, articles, filterMultiAngle, filterHighTrust, reviewMode, freshnessHours, isAnon, localSelectedTopics, followedTopics, followedSources])

  const hasLocalVisibilityFilters = localDismissedCount > 0 || localHiddenSourcesCount > 0
  const shouldSuggestLocalReset = isAnon && !loading && !searchResults && selectedTopic === null && displayArticles.length <= 2 && hasLocalVisibilityFilters
  const activeFilterCount = [
    Boolean(selectedTopic),
    Boolean(filterSource),
    filterMultiAngle,
    filterHighTrust,
    reviewMode !== 'all',
    freshnessHours !== 0,
    sortBy !== defaultSortBy,
    sortOrder !== 'desc',
  ].filter(Boolean).length
  const hasActiveFilters = activeFilterCount > 0

  return (
    <>
      {/* Global action menu — rendered outside any overflow:hidden boundary */}
      {openMenuArticle && (
        <div
          className="fixed z-50"
          style={{ top: menuPos.top, right: menuPos.right }}
        >
          {/* Backdrop — closes menu on outside click */}
          <div className="fixed inset-0 -z-10" onClick={closeMenu} />
          <div className="w-48 bg-[var(--color-surface-card)] border border-[var(--color-border)]/80 rounded-2xl overflow-hidden"
            style={{ boxShadow: '0 8px 32px -4px rgba(0,0,0,0.18), 0 2px 8px -2px rgba(0,0,0,0.10)' }}
          >
            <div className="px-2 pt-2 pb-1 space-y-0.5">
              <button
                onClick={() => { handleFeedback(openMenuArticle, 'more_like_this'); closeMenu() }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-trust-high)]/8 hover:text-[var(--color-trust-high)] transition-colors group"
              >
                <ThumbsUp className={`w-3.5 h-3.5 shrink-0 ${likedArticleIds.has(openMenuArticle.id) ? 'text-[var(--color-trust-high)]' : 'group-hover:text-[var(--color-trust-high)]'}`} />
                {t('feed.moreLikeThis')}
              </button>
              <button
                onClick={() => { handleFeedback(openMenuArticle, 'less_like_this'); closeMenu() }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-trust-low)]/8 hover:text-[var(--color-trust-low)] transition-colors group"
              >
                <ThumbsDown className="w-3.5 h-3.5 shrink-0 group-hover:text-[var(--color-trust-low)]" />
                {t('feed.lessLikeThis')}
              </button>
            </div>
            <div className="px-2 pb-2 pt-1 border-t border-[var(--color-border)]/60 space-y-0.5">
              <button
                onClick={() => { handleFeedback(openMenuArticle, 'hide_source'); closeMenu() }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-trust-low)]/8 hover:text-[var(--color-trust-low)] transition-colors group"
              >
                <Ban className="w-3.5 h-3.5 shrink-0 group-hover:text-[var(--color-trust-low)]" />
                {t('feed.hideSource')}
              </button>
              <button
                onClick={() => { handleMarkSeen(openMenuArticle.id); closeMenu() }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                {t('feed.dismiss')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback toast — fixed overlay */}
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

      {/* Three-column layout: topics | feed | extras */}
      <div className="duki-page-shell flex h-[calc(100vh-3.5rem)] overflow-hidden">

        {/* LEFT: Topics + Filters sidebar — desktop only, collapsible */}
        <aside className={`shrink-0 border-r border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden lg:flex flex-col overflow-hidden transition-all duration-300 ease-in-out ${sidebarCollapsed ? 'w-0 !border-r-0' : 'w-72'}`}>
          {/* My Topics header */}
          <div className="px-4 py-3 border-b border-[var(--color-border)]/60 shrink-0 flex items-center justify-between min-w-[18rem]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)]">
              {t('feed.myTopics')}
            </p>
            <button
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
              title={t('feed.collapseSidebar')}
              aria-label={t('feed.collapseSidebar')}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          {/* Topic list — scrollable */}
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {/* All topics */}
            <button
              onClick={() => handleSelectTopic(null)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl !text-[13px] transition-all ${!selectedTopic
                ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] font-semibold border border-[var(--color-ai-accent)]/20'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] border border-transparent'
                }`}
            >
              <div className="flex items-center gap-2.5">
                <Newspaper className="w-4 h-4 shrink-0" />
                <span>{t('feed.allTopics')}</span>
              </div>
              {totalUnseen > 0 && (
                <span className="text-[10px] font-bold tabular-nums bg-[var(--color-surface-card)] px-1.5 py-0.5 rounded-md">{totalUnseen > 99 ? '99+' : totalUnseen}</span>
              )}
            </button>

            {/* Followed / Other topics */}
            {(() => {
              const followed = topicList.filter(topic =>
                isAnon ? localSelectedTopics.includes(topic.name) : followedTopics.has(topic.name)
              )
              const others = topicList.filter(topic =>
                isAnon ? !localSelectedTopics.includes(topic.name) : !followedTopics.has(topic.name)
              )
              const hasFollowed = followed.length > 0
              const renderTopicBtn = (topic: { name: string; article_count: number }, isFollowed: boolean) => (
                <div key={topic.name} className="group relative flex items-center">
                  <button
                    onClick={() => handleSelectTopic(selectedTopic === topic.name ? null : topic.name)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl !text-[13px] transition-all ${selectedTopic === topic.name
                      ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] font-semibold border border-[var(--color-ai-accent)]/20'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] border border-transparent'
                      } ${!isAnon ? 'pr-8' : ''}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isFollowed
                        ? <Star className="w-3 h-3 text-[var(--color-ai-accent)] fill-current shrink-0" />
                        : <span className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{t(`topic.${topic.name}`, { defaultValue: topic.name })}</span>
                    </div>
                    {topic.article_count > 0 && (
                      <span className="!text-[10px] font-bold tabular-nums bg-[var(--color-surface-card)] px-1.5 py-0.5 rounded-md shrink-0 ml-2">{topic.article_count}</span>
                    )}
                  </button>
                  {!isAnon && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleFollowTopic(topic.name) }}
                      title={isFollowed ? t('feed.unfollowTopic', { topic: topic.name }) : t('feed.followTopic', { topic: topic.name })}
                      aria-label={isFollowed ? t('feed.unfollowTopic', { topic: topic.name }) : t('feed.followTopic', { topic: topic.name })}
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md opacity-0 group-hover:opacity-100 transition-all ${isFollowed
                        ? 'text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10'
                        : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/10'
                        }`}
                    >
                      {isFollowed ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    </button>
                  )}
                </div>
              )
              return (
                <>
                  {hasFollowed ? (
                    <>
                      {followed.map(topic => renderTopicBtn(topic, true))}
                      {others.length > 0 && (
                        <>
                          <div
                            onClick={() => setShowOtherTopics(v => !v)}
                            className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors mt-1 cursor-pointer"
                          >
                            <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${showOtherTopics ? 'rotate-180' : ''}`} />
                            <span className="flex-1 min-w-0 truncate">{t('feed.otherTopics')} ({others.length})</span>
                          </div>
                          {showOtherTopics && others.map(topic => renderTopicBtn(topic, false))}
                        </>
                      )}
                    </>
                  ) : (
                    topicList.map(topic => renderTopicBtn(topic, false))
                  )}
                </>
              )
            })()}
          </div>

          {/* Recently Analyzed */}
          {analyzedHistory.length > 0 && (
            <div className="border-t border-[var(--color-border)]/60 shrink-0">
              <div
                onClick={() => setShowAnalyzedHistory(v => !v)}
                className="flex items-center gap-1 px-4 py-3 cursor-pointer hover:bg-[var(--color-surface-card)] transition-colors"
              >
                <History className="w-3 h-3 shrink-0 text-[var(--color-text-tertiary)]" />
                <p className="flex-1 min-w-0 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] truncate">
                  {t('feed.analyzedHistory')} ({analyzedHistory.length})
                </p>
                <button
                  onClick={(e) => { e.stopPropagation(); clearAnalyzedHistory() }}
                  className="p-0.5 rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors shrink-0"
                  title={t('feed.clearHistory')}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
                <ChevronDown className={`w-3 h-3 shrink-0 text-[var(--color-text-tertiary)] transition-transform ${showAnalyzedHistory ? 'rotate-180' : ''}`} />
              </div>
              {showAnalyzedHistory && (
                <div className="px-2 pb-2 space-y-0.5 max-h-52 overflow-y-auto">
                  {analyzedHistory.map(entry => (
                    <div
                      key={entry.id}
                      onClick={() => {
                        const found = articles.find(a => a.id === entry.id)
                        const target = found ?? { id: entry.id, title: entry.title, source_name: entry.source_name, thumbnail_url: entry.thumbnail_url, angles_available: [], trust_score: null, published_at: null, topics: null, source_id: '', url: '', author: null, ingested_at: '', extractive_summary: null, reading_time_minutes: null, is_paywalled: false, status: 'published', is_bookmarked: false, relevance_score: null, recommendation_reasons: [] } as Article
                        setAngleArticle(target)
                        setSelectedAngle('summary')
                        loadAngleSummary(entry.id, 'summary')
                        setAnalysisPanelOpen(true)
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface-card)] transition-colors group cursor-pointer"
                    >
                      {entry.thumbnail_url && (
                        <img src={entry.thumbnail_url} alt="" className="w-8 h-6 rounded object-cover shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-[var(--color-text-secondary)] line-clamp-1 group-hover:text-[var(--color-text-primary)] transition-colors">{entry.title}</p>
                        {entry.source_name && <p className="text-[9px] text-[var(--color-text-tertiary)] truncate">{entry.source_name}</p>}
                      </div>
                      <Columns3 className="w-3 h-3 text-[var(--color-ai-accent)] shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                      <button
                        onClick={(e) => { e.stopPropagation(); removeFromAnalyzedHistory(entry.id) }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-[var(--color-trust-low)] transition-all shrink-0"
                        title={t('feed.removeFromHistory')}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Filters footer */}
          {/* <div className="px-4 py-3 border-t border-[var(--color-border)]/60 space-y-1.5 shrink-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-2">
              {t('feed.filters')}
            </p>
            <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface-card)] cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={filterMultiAngle}
                onChange={(e) => setFilterMultiAngle(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-ai-accent)]"
              />
              <span className="text-xs text-[var(--color-text-secondary)]">{t('feed.multiAngleOnly')}</span>
            </label>
            <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface-card)] cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={filterHighTrust}
                onChange={(e) => setFilterHighTrust(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-ai-accent)]"
              />
              <span className="text-xs text-[var(--color-text-secondary)]">{t('feed.highTrustOnly')}</span>
            </label>
          </div> */}
        </aside>

        {/* Sidebar expand button — shown when sidebar is collapsed (desktop only) */}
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

        {/* RIGHT: Multi-angle analysis — slides open on Analyze click */}
        <aside className={`shrink-0 border-l border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden xl:flex flex-col overflow-y-auto transition-all duration-300 ease-in-out ${analysisPanelOpen ? 'w-100' : 'w-0 !border-l-0'}`} style={{ order: 2 }}>
          <div className="min-w-[25rem]">
            {/* Close button header */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)]/60 shrink-0">
              <button
                onClick={() => setAnalysisPanelOpen(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
                title={t('feed.closeAnalysis')}
                aria-label={t('feed.closeAnalysis')}
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>

            {angleArticle ? (
              analyzedHistory.some(e => e.id === angleArticle.id) ? (
                /* Multi-angle analysis panel */
                <div className="p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Columns3 className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                      <span className="text-[10px] font-bold text-[var(--color-ai-accent)] uppercase tracking-wider">
                        {t('feed.multiAngleAnalysis')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={handleShareAnalysis}
                        disabled={!angleSummary || angleSummaryStreaming}
                        title={t('feed.shareAnalysis')}
                        className="p-1 rounded-md hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors disabled:opacity-40"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => angleArticle && loadAngleSummary(angleArticle.id, selectedAngle, true)}
                        disabled={angleSummaryStreaming}
                        title={t('feed.reanalyze')}
                        className="p-1 rounded-md hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors disabled:opacity-40"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${angleSummaryStreaming ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        onClick={() => { setAngleArticle(null); setAngleSummary(''); setAnalysisPanelOpen(false); }}
                        className="p-1 rounded-md hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Article header */}
                  <div className="mb-3 p-3 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/60">
                    <h3 className="text-sm font-semibold text-[var(--color-text-primary)] line-clamp-2 leading-snug mb-1.5">
                      {angleArticle.title}
                    </h3>
                    <p className="text-[11px] text-[var(--color-text-secondary)]">
                      {angleArticle.source_name}
                      {angleArticle.published_at && <> · {timeAgo(angleArticle.published_at, t)}</>}
                    </p>
                    {angleArticle.trust_score != null && (
                      <div className="mt-2">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-1">
                          {t('feed.sourceTrustScore')}
                        </p>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.round(angleArticle.trust_score * 100)}%`,
                                backgroundColor: angleArticle.trust_score >= 0.8 ? 'var(--color-trust-high)' : angleArticle.trust_score >= 0.5 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)',
                              }}
                            />
                          </div>
                          <span className="text-xs font-bold" style={{ color: angleArticle.trust_score >= 0.8 ? 'var(--color-trust-high)' : angleArticle.trust_score >= 0.5 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)' }}>
                            {Math.round(angleArticle.trust_score * 100)}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Angle tabs */}
                  <div className="flex gap-1 p-1 rounded-lg bg-[var(--color-surface)] mb-3">
                    {(['summary', 'context', 'implications', 'counterpoint'] as const).map(angle => (
                      (angleArticle.angles_available.length === 0 || angleArticle.angles_available.includes(angle)) && (
                        <button
                          key={angle}
                          onClick={() => {
                            setSelectedAngle(angle)
                            loadAngleSummary(angleArticle.id, angle)
                          }}
                          className={`flex-1 py-1.5 rounded-md !text-[12px] font-semibold transition-all min-w-0 truncate ${selectedAngle === angle
                            ? 'bg-[var(--color-ai-accent)] text-white shadow-sm'
                            : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                        >
                          {t(`feed.angle.${angle}`)}
                        </button>
                      )
                    ))}
                  </div>

                  {/* Angle content */}
                  <div className="text-sm text-[var(--color-text-primary)] leading-relaxed">
                    {angleSummaryStreaming && !angleSummary ? (
                      <div className="space-y-2 animate-pulse">
                        <div className="h-3 bg-[var(--color-border)] rounded w-full" />
                        <div className="h-3 bg-[var(--color-border)] rounded w-5/6" />
                        <div className="h-3 bg-[var(--color-border)] rounded w-4/6" />
                      </div>
                    ) : (
                      <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-relaxed [&_p]:my-1.5 [&_a]:text-[var(--color-ai-accent)] [&_strong]:text-[var(--color-text-primary)] [&_li]:my-0.5 [&_ul]:my-1 [&_ol]:my-1">
                        <Markdown remarkPlugins={[remarkGfm]}>{angleSummary || ''}</Markdown>
                        {angleSummaryStreaming && (
                          <span className="inline-block w-0.5 h-3.5 bg-[var(--color-ai-accent)] ml-0.5 animate-pulse align-text-bottom" />
                        )}
                      </div>
                    )}
                    {!angleSummary && !angleSummaryStreaming && !user && (
                      <p className="text-xs text-[var(--color-text-tertiary)] italic">{t('trends.loginRequired')}</p>
                    )}
                  </div>

                  {/* Link to full article */}
                  <Link
                    to={`/article/${angleArticle.id}`}
                    state={{ backgroundLocation: location }}
                    className="mt-4 flex items-center gap-1.5 text-xs font-medium text-[var(--color-ai-accent)] hover:underline"
                    onClick={() => handleMarkSeen(angleArticle.id)}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    {t('article.readFull', { defaultValue: 'Read full article' })}
                  </Link>

                  {/* Related articles */}
                  {(() => {
                    // Prefer API-fetched related articles stored with the analyzed entry
                    const historyEntry = analyzedHistory.find(e => e.id === angleArticle.id)
                    const storedRelated = historyEntry?.related
                    const feedRelated = (searchResults ?? articles)
                      .filter(a => a.id !== angleArticle.id && a.topics?.some(t2 => angleArticle.topics?.includes(t2)))
                      .slice(0, 5)
                      .map(a => ({ id: a.id, title: a.title, source_name: a.source_name, thumbnail_url: a.thumbnail_url ?? null, published_at: a.published_at, url: a.url ?? null }))
                    const related = (storedRelated && storedRelated.length > 0) ? storedRelated : feedRelated
                    if (related.length === 0) return null
                    return (
                      <div className="mt-4 pt-4 border-t border-[var(--color-border)]/60">
                        <h4 className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-2.5">
                          {t('trends.relatedArticles')}
                        </h4>
                        <div className="space-y-2">
                          {related.map(ra => (
                            <Link
                              key={ra.id}
                              to={`/article/${ra.id}`}
                              state={{ backgroundLocation: location, articleUrl: ra.url, articleTitle: ra.title }}
                              className="flex items-start gap-3 p-2.5 rounded-xl border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all group"
                            >
                              {ra.thumbnail_url && (
                                <img src={ra.thumbnail_url} alt="" className="w-12 h-9 rounded-lg object-cover shrink-0" />
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                                  {ra.title}
                                </p>
                                <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">
                                  {ra.source_name}
                                  {ra.published_at && <> · {timeAgo(ra.published_at, t)}</>}
                                </p>
                              </div>
                              <ExternalLink className="w-3 h-3 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] shrink-0 mt-0.5 transition-colors" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                /* Not yet analyzed: prompt user to click Analyze */
                <div className="p-4">
                  {/* Article header */}
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-bold text-[var(--color-ai-accent)] uppercase tracking-wider flex items-center gap-1.5">
                      <Columns3 className="w-3.5 h-3.5" />
                      {t('feed.multiAngleAnalysis')}
                    </span>
                    <button
                      onClick={() => setAngleArticle(null)}
                      className="p-1 rounded-md hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="mb-4 p-3 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/60">
                    <h3 className="text-sm font-semibold text-[var(--color-text-primary)] line-clamp-2 leading-snug mb-1">
                      {angleArticle.title}
                    </h3>
                    <p className="text-[11px] text-[var(--color-text-secondary)]">
                      {angleArticle.source_name}
                      {angleArticle.published_at && <> · {timeAgo(angleArticle.published_at, t)}</>}
                    </p>
                  </div>
                  {/* How-to prompt */}
                  <div className="flex flex-col items-center text-center gap-3 py-2">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--color-ai-accent)]/10 border border-[var(--color-ai-accent)]/20 flex items-center justify-center">
                      <Columns3 className="w-5 h-5 text-[var(--color-ai-accent)]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[var(--color-text-primary)]">{t('feed.notAnalyzedYet')}</h4>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-1 leading-relaxed max-w-[180px] mx-auto">{t('feed.analyzeFeatureDesc')}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-1 w-full text-left">
                      <div className="p-2 rounded-lg text-[10px] font-semibold text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]">{t('feed.angle.summary')}</div>
                      <div className="p-2 rounded-lg text-[10px] font-semibold text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]">{t('feed.angle.context')}</div>
                      <div className="p-2 rounded-lg text-[10px] font-semibold text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]">{t('feed.angle.implications')}</div>
                      <div className="p-2 rounded-lg text-[10px] font-semibold text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]">{t('feed.angle.counterpoint')}</div>
                    </div>
                    {user ? (
                      <button
                        onClick={() => {
                          loadAngleSummary(angleArticle.id, 'summary')
                          markAnalyzeUsed()
                          addToAnalyzedHistory(angleArticle)
                        }}
                        className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-gradient-to-r from-[var(--color-ai-accent)] to-indigo-500 text-white !text-sm font-semibold shadow-sm hover:shadow-md hover:opacity-90 transition-all"
                      >
                        <Sparkles className="w-4 h-4" />
                        {t('feed.analyzeNow')}
                      </button>
                    ) : (
                      <p className="text-xs text-[var(--color-text-tertiary)] italic">{t('trends.loginRequired')}</p>
                    )}
                    <p className="text-[11px] text-[var(--color-text-tertiary)] leading-relaxed">{t('feed.analyzeClickHint')}</p>
                  </div>
                </div>
              )
            ) : (
              /* Default: Smart Digest + Daily Goal */
              <div className="p-4 space-y-4">

                {/* Feature showcase — Multi-angle Analysis discovery */}
                {!selectedTopic && !angleArticle && (
                  <div className="p-1">
                    <div className="flex flex-col items-center text-center mb-4 pt-2">
                      <div className="w-12 h-12 rounded-2xl bg-[var(--color-ai-accent)]/10 border border-[var(--color-ai-accent)]/20 flex items-center justify-center mb-3">
                        <Columns3 className="w-5 h-5 text-[var(--color-ai-accent)]" />
                      </div>
                      <h3 className="text-sm font-bold text-[var(--color-text-primary)]">{t('feed.multiAngleAnalysis')}</h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-1 max-w-[200px] leading-relaxed">{t('feed.analyzeFeatureDesc')}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 mb-3">
                      <div className="p-2.5 rounded-xl border bg-[var(--color-surface-elevated)] border-[var(--color-border)]">
                        <div className="flex items-center gap-1.5 mb-1 text-[var(--color-ai-accent)]">
                          <BookOpen className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-bold">{t('feed.angle.summary')}</span>
                        </div>
                        <p className="text-[9px] text-[var(--color-text-tertiary)] leading-relaxed">{t('feed.angle.summary.desc')}</p>
                      </div>
                      <div className="p-2.5 rounded-xl border bg-[var(--color-surface-elevated)] border-[var(--color-border)]">
                        <div className="flex items-center gap-1.5 mb-1 text-[var(--color-ai-accent)]">
                          <Newspaper className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-bold">{t('feed.angle.context')}</span>
                        </div>
                        <p className="text-[9px] text-[var(--color-text-tertiary)] leading-relaxed">{t('feed.angle.context.desc')}</p>
                      </div>
                      <div className="p-2.5 rounded-xl border bg-[var(--color-surface-elevated)] border-[var(--color-border)]">
                        <div className="flex items-center gap-1.5 mb-1 text-[var(--color-ai-accent)]">
                          <TrendingUp className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-bold">{t('feed.angle.implications')}</span>
                        </div>
                        <p className="text-[9px] text-[var(--color-text-tertiary)] leading-relaxed">{t('feed.angle.implications.desc')}</p>
                      </div>
                      <div className="p-2.5 rounded-xl border bg-[var(--color-surface-elevated)] border-[var(--color-border)]">
                        <div className="flex items-center gap-1.5 mb-1 text-[var(--color-ai-accent)]">
                          <Shield className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-bold">{t('feed.angle.counterpoint')}</span>
                        </div>
                        <p className="text-[9px] text-[var(--color-text-tertiary)] leading-relaxed">{t('feed.angle.counterpoint.desc')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--color-ai-accent)]/5 border border-[var(--color-ai-accent)]/20">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)] shrink-0" />
                      <p className="text-xs text-[var(--color-text-secondary)] flex-1 leading-relaxed">{t('feed.analyzeClickHint')}</p>
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--color-ai-accent)] shrink-0 animate-bounce" />
                    </div>
                  </div>
                )}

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
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {article.recommendation_reasons.slice(0, 2).map((reason) => (
                                    <span key={reason} className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20">
                                      {formatRecommendationReason(reason)}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              </div>
            )}
          </div>{/* end min-width wrapper */}
        </aside>{/* end RIGHT sidebar */}

        {/* Mobile analysis panel overlay — shown below xl when analysis panel is open */}
        {analysisPanelOpen && (
          <div className="xl:hidden fixed inset-0 z-40 flex flex-col bg-[var(--color-surface)]" style={{ order: 99 }}>
            {/* Mobile panel header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)]/60 shrink-0 safe-area-top">
              <div className="flex items-center gap-2">
                <Columns3 className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <span className="text-xs font-bold text-[var(--color-ai-accent)] uppercase tracking-wider">{t('feed.multiAngleAnalysis')}</span>
              </div>
              <button
                onClick={() => setAnalysisPanelOpen(false)}
                className="p-2 rounded-xl text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label={t('feed.closeAnalysis')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Mobile panel content */}
            <div className="flex-1 overflow-y-auto p-4">
              {angleArticle ? (
                analyzedHistory.some(e => e.id === angleArticle.id) ? (
                  <div>
                    {/* Article info */}
                    <div className="flex items-start gap-3 mb-4 p-3 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/40">
                      {angleArticle.thumbnail_url && (
                        <img src={angleArticle.thumbnail_url} alt="" className="w-14 h-10 rounded-lg object-cover shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="!text-xs font-semibold text-[var(--color-ai-accent)] mb-0.5">{angleArticle.source_name}</p>
                        <p className="!text-sm font-medium text-[var(--color-text-primary)] line-clamp-2 leading-snug">{angleArticle.title}</p>
                      </div>
                    </div>
                    {/* Angle tabs */}
                    <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1">
                      {(['summary', 'context', 'implications', 'counterpoint'] as const).map(angle => (
                        <button
                          key={angle}
                          onClick={() => { setSelectedAngle(angle); loadAngleSummary(angleArticle.id, angle) }}
                          className={`px-3 py-2 rounded-xl !text-xs font-semibold whitespace-nowrap transition-all min-h-[44px] ${selectedAngle === angle
                            ? 'bg-[var(--color-ai-accent)] text-white shadow-sm'
                            : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                            }`}
                        >
                          {t(`feed.angle.${angle}`)}
                        </button>
                      ))}
                    </div>
                    {/* Summary content */}
                    <div className="prose prose-sm max-w-none text-[var(--color-text-secondary)]">
                      {angleSummaryStreaming && !angleSummary ? (
                        <div className="space-y-2">
                          <div className="skeleton h-3 rounded w-full" />
                          <div className="skeleton h-3 rounded w-5/6" />
                          <div className="skeleton h-3 rounded w-4/6" />
                        </div>
                      ) : angleSummary ? (
                        <Markdown remarkPlugins={[remarkGfm]}>{angleSummary}</Markdown>
                      ) : (
                        <p className="text-sm text-[var(--color-text-tertiary)]">{t('feed.selectAngle')}</p>
                      )}
                      {angleSummaryStreaming && angleSummary && (
                        <span className="inline-block w-1.5 h-4 bg-[var(--color-ai-accent)] animate-pulse rounded-sm ml-0.5 align-text-bottom" />
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12">
                    <Sparkles className="w-8 h-8 mx-auto text-[var(--color-ai-accent)] mb-3" />
                    <p className="text-sm font-medium text-[var(--color-text-primary)] mb-2">{angleArticle.title}</p>
                    <button
                      onClick={() => { loadAngleSummary(angleArticle.id, 'summary'); addToAnalyzedHistory(angleArticle); markAnalyzeUsed() }}
                      className="px-5 py-2.5 rounded-xl bg-[var(--color-ai-accent)] text-white text-sm font-semibold shadow-sm min-h-[44px]"
                    >
                      {t('feed.analyzeNow')}
                    </button>
                  </div>
                )
              ) : (
                <div className="text-center py-12">
                  <Columns3 className="w-8 h-8 mx-auto text-[var(--color-text-tertiary)] mb-3 opacity-40" />
                  <p className="text-sm text-[var(--color-text-tertiary)]">{t('feed.analyzeClickHint')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* CENTER: Main feed column — order-1 so it appears between left and right sidebars */}
        <div className="flex-1 flex flex-col min-w-0 overflow-y-auto" style={{ order: 1 }}>

          {/* New articles banner */}
          {!isAnon && newArticlesBanner && newArticlesCount > 0 && (
            <button
              onClick={loadArticles}
              className="w-full flex items-center justify-center gap-2.5 py-3 text-sm font-semibold text-white transition-all duration-200 active:scale-[0.98] shadow-sm shrink-0 banner-slide-down"
              style={{ background: 'linear-gradient(135deg, var(--color-ai-accent), var(--color-unseen-dot))' }}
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

          {/* Login promo banner */}
          {isAnon && <div className="px-4 pt-3 shrink-0"><LoginPromoBanner /></div>}

          {/* Feed content with padding */}
          <div className="px-4 sm:px-5 py-4 flex-1 min-w-0 max-w-4xl mx-auto w-full">
            {/* Morning Brief — 5-minute value session (auth only, above fold) */}
            {!isAnon && digestArticles.length > 0 && !selectedTopic && !searchResults && (
              <MorningBrief
                articles={digestArticles.slice(0, 3)}
                onArticleRead={handleMarkSeen}
              />
            )}

            <div className="hidden sm:flex items-end justify-between mb-5">
              <div>
                <h1 className="duki-page-title">{t('feed.title')}</h1>
                <p className="text-xs sm:text-sm text-[var(--color-text-tertiary)] mt-0.5">{isAnon ? t('feed.browsingPublic') : t('feed.browsingPersonal')}</p>
              </div>
              <div className="flex items-center gap-1">
                {/* Layout toggles — desktop only */}
                <div className="hidden sm:flex items-center gap-0.5 bg-[var(--color-surface)] rounded-lg p-0.5 border border-[var(--color-border)]">
                  {([
                    { key: 'card' as const, Icon: LayoutGrid, label: t('readingPrefs.layout_card') },
                    { key: 'list' as const, Icon: List, label: t('readingPrefs.layout_list') },
                    { key: 'magazine' as const, Icon: Columns3, label: t('readingPrefs.layout_magazine') },
                  ] as const).map(({ key, Icon, label }) => (
                    <button
                      key={key}
                      onClick={() => setFeedLayout(key)}
                      title={label}
                      className={`p-1.5 rounded-md transition-all min-w-[32px] min-h-[32px] flex items-center justify-center ${feedLayout === key
                        ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                        : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
                        }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
                <Link
                  to="/preferences"
                  className="hidden sm:flex p-2 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 transition-colors items-center justify-center"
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
              </div>
            </div>

            {/* ── Search + Filter Bar ── */}
            <div className="mb-4 space-y-2">
              {/* Search row */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-text-tertiary)] pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  placeholder={t('feed.search')}
                  className="w-full pl-10 pr-10 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/20 focus:border-[var(--color-ai-accent)] transition-all min-h-[44px]"
                />
                {searchQuery && (
                  <button
                    onClick={() => { setSearchQuery(''); setSearchResults(null) }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {/* Mobile compact filter row */}
              <div className="sm:hidden flex items-center gap-2">
                <button
                  onClick={() => {
                    setSortBy('date')
                    const next = sortBy === 'date' ? (sortOrder === 'desc' ? 'asc' : 'desc') : 'desc'
                    setSortOrder(next)
                    if (isAnon) setLocalSortPref('date', next)
                  }}
                  className={`inline-flex items-center gap-1.5 !text-xs px-3 py-2 rounded-lg border font-medium transition-all ${sortBy === 'date'
                    ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)]'
                    : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                    }`}
                >
                  {t('feed.sortDate')} {sortBy === 'date' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}
                </button>
                <button
                  onClick={() => {
                    setSortBy('trust')
                    const next = sortBy === 'trust' ? (sortOrder === 'desc' ? 'asc' : 'desc') : 'desc'
                    setSortOrder(next)
                    if (isAnon) setLocalSortPref('trust', next)
                  }}
                  className={`inline-flex items-center gap-1.5 !text-xs px-3 py-2 rounded-lg border font-medium transition-all ${sortBy === 'trust'
                    ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)]'
                    : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                    }`}
                  title={t('feed.trustTooltip')}
                >
                  {t('feed.sortTrust')} {sortBy === 'trust' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}
                </button>
                <button
                  onClick={() => setMobileFiltersOpen(true)}
                  className={`ml-auto inline-flex items-center gap-1.5 !text-xs px-3 py-2 rounded-lg border font-medium transition-all ${hasActiveFilters
                    ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)]'
                    : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                    }`}
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  {t('feed.advancedFilters')}
                  {hasActiveFilters && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-[var(--color-ai-accent)] text-white">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Progressive filter panel (desktop/tablet) */}
              <div className="hidden sm:block rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)]/50 p-2.5 sm:p-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] uppercase tracking-wide font-semibold text-[var(--color-text-tertiary)]">{t('feed.quickSort')}</span>
                    {(['date', 'trust'] as const).map((key) => {
                      const labels: Record<string, string> = { date: t('feed.sortDate'), trust: t('feed.sortTrust') }
                      const tooltips: Record<string, string | undefined> = { trust: t('feed.trustTooltip') }
                      const isActive = sortBy === key
                      return (
                        <button
                          key={key}
                          title={tooltips[key]}
                          onClick={() => {
                            if (isActive) {
                              const v = sortOrder === 'desc' ? 'asc' : 'desc'
                              setSortOrder(v)
                              if (isAnon) setLocalSortPref(key, v)
                            } else {
                              setSortBy(key)
                              if (isAnon) setLocalSortPref(key, sortOrder)
                            }
                          }}
                          className={`inline-flex items-center gap-1 !text-xs px-2.5 py-1.5 rounded-lg border font-medium transition-all ${isActive
                            ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)]'
                            : 'bg-transparent border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]'
                            }`}
                        >
                          {isActive && <span className="font-bold">{sortOrder === 'desc' ? '↓' : '↑'}</span>}
                          {labels[key]}
                        </button>
                      )
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => setShowAdvancedFilters((v) => !v)}
                      className={`inline-flex items-center gap-1.5 !text-xs px-2.5 py-1.5 rounded-lg border font-medium transition-all ${showAdvancedFilters || hasActiveFilters
                        ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)]'
                        : 'bg-transparent border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]'
                        }`}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      {t('feed.advancedFilters')}
                      {hasActiveFilters && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-[var(--color-ai-accent)] text-white">
                          {activeFilterCount}
                        </span>
                      )}
                      {showAdvancedFilters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    {/* {!isAnon && (
                      <Link
                        to="/preferences"
                        className="inline-flex items-center gap-1 !text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[var(--color-ai-accent)]/20 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 transition-colors"
                      >
                        <Star className="w-3 h-3" />
                        {t('feed.editInterests')}
                      </Link>
                    )} */}

                    {hasActiveFilters && (
                      <button
                        onClick={() => {
                          setFilterSource('')
                          setFilterMultiAngle(false)
                          setFilterHighTrust(false)
                          setReviewMode('all'); localStorage.setItem('duki_feed_review_mode', 'all')
                          setFreshnessHours(0); localStorage.setItem('duki_feed_freshness_hours', '0')
                          setSortBy(defaultSortBy)
                          setSortOrder('desc')
                          if (isAnon) setLocalSortPref('date', 'desc')
                        }}
                        className="shrink-0 !text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors"
                      >
                        {t('feed.clearFilters')}
                      </button>
                    )}
                  </div>
                </div>

                {showAdvancedFilters && (
                  <div className="mt-3 pt-3 border-t border-[var(--color-border)]/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {topicList.length > 0 && (
                      <div className="relative">
                        <select
                          value={selectedTopic ?? ''}
                          onChange={(e) => handleSelectTopic(e.target.value || null)}
                          className={`w-full !text-xs pl-2.5 pr-6 py-2 rounded-lg border appearance-none cursor-pointer transition-all ${selectedTopic
                            ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                            : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] hover:text-[var(--color-text-secondary)]'
                            }`}
                        >
                          <option value="">{t('feed.filterTopic')}</option>
                          {topicList.map((topic) => (
                            <option key={topic.name} value={topic.name}>
                              {t(`topic.${topic.name}`, { defaultValue: topic.name })}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none text-[var(--color-text-tertiary)]" />
                      </div>
                    )}

                    {sources.length > 0 && (
                      <div className="relative">
                        <select
                          value={filterSource}
                          onChange={(e) => setFilterSource(e.target.value)}
                          className={`w-full !text-xs pl-2.5 pr-6 py-2 rounded-lg border appearance-none cursor-pointer transition-all ${filterSource
                            ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                            : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] hover:text-[var(--color-text-secondary)]'
                            }`}
                        >
                          <option value="">{t('feed.filterSource')}</option>
                          {sources.map((s) => <option key={s.id} value={s.id}>{s.name || s.url}</option>)}
                        </select>
                        <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none text-[var(--color-text-tertiary)]" />
                      </div>
                    )}

                    <div className="flex items-center gap-1 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg p-1">
                      <button
                        onClick={() => { setReviewMode('all'); localStorage.setItem('duki_feed_review_mode', 'all') }}
                        className={`flex-1 !text-xs px-2 py-1.5 rounded-md font-medium transition-colors ${reviewMode === 'all'
                          ? 'bg-[var(--color-surface-card)] text-[var(--color-text-primary)]'
                          : 'text-[var(--color-text-tertiary)]'
                          }`}
                      >
                        {t('feed.reviewModeAll')}
                      </button>
                      <button
                        onClick={() => { setReviewMode('focused'); localStorage.setItem('duki_feed_review_mode', 'focused') }}
                        className={`flex-1 !text-xs px-2 py-1.5 rounded-md font-medium transition-colors ${reviewMode === 'focused'
                          ? 'bg-[var(--color-ai-accent)]/12 text-[var(--color-ai-accent)]'
                          : 'text-[var(--color-text-tertiary)]'
                          }`}
                        title={t('feed.smartReviewHint')}
                      >
                        {t('feed.reviewModeFocused')}
                      </button>
                    </div>

                    <div className="relative">
                      <select
                        value={freshnessHours}
                        onChange={(e) => { const h = Number(e.target.value); setFreshnessHours(h); localStorage.setItem('duki_feed_freshness_hours', String(h)) }}
                        className={`w-full !text-xs pl-2.5 pr-6 py-2 rounded-lg border appearance-none cursor-pointer transition-all ${freshnessHours > 0
                          ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                          : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] hover:text-[var(--color-text-secondary)]'
                          }`}
                        title={t('feed.freshnessWindow')}
                      >
                        <option value={0}>{t('feed.freshnessAny')}</option>
                        <option value={24}>{t('feed.freshness24h')}</option>
                        <option value={72}>{t('feed.freshness72h')}</option>
                      </select>
                      <Clock className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none text-[var(--color-text-tertiary)]" />
                    </div>

                    <div className="flex items-center gap-3 px-2.5 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={filterMultiAngle}
                          onChange={(e) => setFilterMultiAngle(e.target.checked)}
                        />
                        {t('feed.multiAngleOnly')}
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={filterHighTrust}
                          onChange={(e) => setFilterHighTrust(e.target.checked)}
                        />
                        {t('feed.highTrustOnly')}
                      </label>
                    </div>

                    {/* <button
                      onClick={archiveOlderArticles}
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 !text-xs px-2.5 py-2 rounded-lg border border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-all"
                      title={t('feed.archiveOldHint')}
                    >
                      <History className="w-3.5 h-3.5" />
                      {t('feed.archiveOld')}
                    </button> */}
                  </div>
                )}
              </div>

              {/* Mobile advanced filters bottom sheet */}
              {mobileFiltersOpen && (
                <div className="sm:hidden fixed inset-0 z-50">
                  <button
                    className="absolute inset-0 bg-black/45"
                    onClick={() => setMobileFiltersOpen(false)}
                    aria-label={t('common.close', { defaultValue: 'Close' })}
                  />
                  <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-2xl max-h-[82vh] overflow-y-auto">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('feed.advancedFilters')}</p>
                      <button
                        onClick={() => setMobileFiltersOpen(false)}
                        className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]"
                        aria-label={t('common.close', { defaultValue: 'Close' })}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-3">
                      {topicList.length > 0 && (
                        <div className="relative">
                          <select
                            value={selectedTopic ?? ''}
                            onChange={(e) => handleSelectTopic(e.target.value || null)}
                            className={`w-full text-sm pl-3 pr-8 py-2.5 rounded-lg border appearance-none cursor-pointer transition-all ${selectedTopic
                              ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                              : 'border-[var(--color-border)] text-[var(--color-text-secondary)] bg-[var(--color-surface-card)]'
                              }`}
                          >
                            <option value="">{t('feed.filterTopic')}</option>
                            {topicList.map((topic) => (
                              <option key={topic.name} value={topic.name}>
                                {t(`topic.${topic.name}`, { defaultValue: topic.name })}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none text-[var(--color-text-tertiary)]" />
                        </div>
                      )}

                      {sources.length > 0 && (
                        <div className="relative">
                          <select
                            value={filterSource}
                            onChange={(e) => setFilterSource(e.target.value)}
                            className={`w-full text-sm pl-3 pr-8 py-2.5 rounded-lg border appearance-none cursor-pointer transition-all ${filterSource
                              ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                              : 'border-[var(--color-border)] text-[var(--color-text-secondary)] bg-[var(--color-surface-card)]'
                              }`}
                          >
                            <option value="">{t('feed.filterSource')}</option>
                            {sources.map((s) => <option key={s.id} value={s.id}>{s.name || s.url}</option>)}
                          </select>
                          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none text-[var(--color-text-tertiary)]" />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-lg p-1.5">
                        <button
                          onClick={() => { setReviewMode('all'); localStorage.setItem('duki_feed_review_mode', 'all') }}
                          className={`text-xs px-2 py-2 rounded-md font-medium transition-colors ${reviewMode === 'all'
                            ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)]'
                            : 'text-[var(--color-text-tertiary)]'
                            }`}
                        >
                          {t('feed.reviewModeAll')}
                        </button>
                        <button
                          onClick={() => { setReviewMode('focused'); localStorage.setItem('duki_feed_review_mode', 'focused') }}
                          className={`text-xs px-2 py-2 rounded-md font-medium transition-colors ${reviewMode === 'focused'
                            ? 'bg-[var(--color-ai-accent)]/12 text-[var(--color-ai-accent)]'
                            : 'text-[var(--color-text-tertiary)]'
                            }`}
                          title={t('feed.smartReviewHint')}
                        >
                          {t('feed.reviewModeFocused')}
                        </button>
                      </div>

                      <div className="relative">
                        <select
                          value={freshnessHours}
                          onChange={(e) => { const h = Number(e.target.value); setFreshnessHours(h); localStorage.setItem('duki_feed_freshness_hours', String(h)) }}
                          className={`w-full text-sm pl-3 pr-8 py-2.5 rounded-lg border appearance-none cursor-pointer transition-all ${freshnessHours > 0
                            ? 'border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                            : 'border-[var(--color-border)] text-[var(--color-text-secondary)] bg-[var(--color-surface-card)]'
                            }`}
                          title={t('feed.freshnessWindow')}
                        >
                          <option value={0}>{t('feed.freshnessAny')}</option>
                          <option value={24}>{t('feed.freshness24h')}</option>
                          <option value={72}>{t('feed.freshness72h')}</option>
                        </select>
                        <Clock className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none text-[var(--color-text-tertiary)]" />
                      </div>

                      <div className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-card)] px-3 py-2.5">
                        <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text-secondary)] cursor-pointer w-full">
                          <input
                            type="checkbox"
                            checked={filterMultiAngle}
                            onChange={(e) => setFilterMultiAngle(e.target.checked)}
                          />
                          {t('feed.multiAngleOnly')}
                        </label>
                        <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text-secondary)] cursor-pointer w-full">
                          <input
                            type="checkbox"
                            checked={filterHighTrust}
                            onChange={(e) => setFilterHighTrust(e.target.checked)}
                          />
                          {t('feed.highTrustOnly')}
                        </label>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        {hasActiveFilters ? (
                          <button
                            onClick={() => {
                              setSelectedTopic(null)
                              setFilterSource('')
                              setFilterMultiAngle(false)
                              setFilterHighTrust(false)
                              setReviewMode('all'); localStorage.setItem('duki_feed_review_mode', 'all')
                              setFreshnessHours(0); localStorage.setItem('duki_feed_freshness_hours', '0')
                              setSortBy(defaultSortBy)
                              setSortOrder('desc')
                              if (isAnon) setLocalSortPref('date', 'desc')
                            }}
                            className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors"
                          >
                            {t('feed.clearFilters')}
                          </button>
                        ) : <span />}
                        <button
                          onClick={() => setMobileFiltersOpen(false)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-[var(--color-ai-accent)] text-white"
                        >
                          {t('common.close', { defaultValue: 'Done' })}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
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

            {/* No sources banner — prompt authenticated users to add sources */}
            {!isAnon && !loading && sources.length === 0 && (
              <div className="flex items-center gap-3 px-4 py-3 mb-4 rounded-xl bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/20">
                <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
                <p className="flex-1 text-xs text-[var(--color-text-secondary)]">
                  <span className="font-semibold text-[var(--color-text-primary)]">{t('sources.proRecommend')} </span>
                </p>
                <Link to="/sources" className="text-xs font-semibold text-[var(--color-ai-accent)] hover:underline shrink-0">
                  {t('sources.proRecommendCta')}
                </Link>
              </div>
            )}

            {/* {!isAnon && !selectedTopic && suggestedTopics.length > 0 && (
              <div className="mb-4 rounded-xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-r from-[var(--color-ai-accent)]/6 to-transparent px-4 py-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-xs font-semibold text-[var(--color-text-primary)]">{t('feed.discoverTopicsTitle')}</p>
                  <Link to="/preferences" className="text-xs font-medium text-[var(--color-ai-accent)] hover:underline">
                    {t('feed.discoverTopicsManage')}
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedTopics.map(({ topic, read_count }) => (
                    <button
                      key={topic}
                      onClick={() => handleAddSuggestedTopic(topic)}
                      className="inline-flex items-center gap-1 !text-xs px-2.5 py-1 rounded-full border border-[var(--color-ai-accent)]/25 text-[var(--color-ai-accent)] bg-[var(--color-surface-card)] hover:bg-[var(--color-ai-accent)]/10 transition-colors"
                    >
                      <CheckSquare className="w-3 h-3" />
                      {topic}
                      <span className="text-[10px] opacity-70">{t('feed.readCountCompact', { count: read_count })}</span>
                    </button>
                  ))}
                </div>
              </div>
            )} */}



            {searchResults && (
              <div className="flex items-center gap-2 mb-4 text-sm text-[var(--color-text-secondary)]">
                <Search className="w-4 h-4" /> {t('feed.resultsFor', { count: searchResults.length, query: searchQuery })}
                <button onClick={() => { setSearchQuery(''); setSearchResults(null) }} className="text-[var(--color-ai-accent)] text-xs ml-2">{t('feed.clear')}</button>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20 p-4 rounded-xl mb-6" role="alert">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
              </div>
            )}

            {shouldSuggestLocalReset && (
              <div className="flex items-center gap-3 px-4 py-3 mb-4 rounded-xl bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/20">
                <AlertTriangle className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
                <p className="flex-1 text-xs text-[var(--color-text-secondary)]">
                  <span className="font-semibold text-[var(--color-text-primary)]">{t('feed.fewArticlesDueToLocalFiltersTitle')} </span>
                  {t('feed.fewArticlesDueToLocalFiltersDesc', {
                    dismissed: localDismissedCount,
                    sources: localHiddenSourcesCount,
                  })}
                </p>
                <button
                  onClick={() => {
                    resetLocalFeedVisibility()
                    loadArticles()
                  }}
                  className="text-xs font-semibold text-[var(--color-ai-accent)] hover:underline shrink-0"
                >
                  {t('feed.restoreAllArticles')}
                </button>
              </div>
            )}

            {loading && articles.length === 0 ? (
              <div className="space-y-3" aria-busy="true" aria-label="Loading articles">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)]/40 p-4 sm:p-5" style={{ animationDelay: `${i * 80}ms` }}>
                    <div className="flex gap-3.5">
                      <div className="skeleton w-[72px] h-[72px] sm:w-[100px] sm:h-[80px] rounded-xl shrink-0 hidden sm:block" />
                      <div className="flex-1 space-y-3">
                        <div className="flex items-center gap-2">
                          <div className="skeleton h-2.5 rounded-full w-16" />
                          <div className="skeleton h-2.5 rounded-full w-12" />
                        </div>
                        <div className="skeleton h-4 rounded-lg w-[85%]" />
                        <div className="skeleton h-3.5 rounded w-full" />
                        <div className="skeleton h-3.5 rounded w-3/4" />
                        <div className="flex gap-1.5 mt-1">
                          <div className="skeleton h-5 w-14 rounded-full" />
                          <div className="skeleton h-5 w-12 rounded-full" />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : displayArticles.length === 0 ? (
              <div className="text-center py-20">
                {isAnon && !searchResults ? (
                  // Anonymous user — show refresh CTA so they can retry a failed load
                  <>
                    <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
                      <Rss className="w-8 h-8 text-[var(--color-ai-accent)]" />
                    </div>
                    <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('feed.noPublicArticles')}</h3>
                    <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{t('feed.noPublicArticlesDesc')}</p>
                    <button
                      onClick={() => loadArticles()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px] hover:bg-[var(--color-ai-accent)]/90 transition-colors"
                    >
                      <RefreshCw className="w-4 h-4" /> {t('article.tryAgain')}
                    </button>
                  </>
                ) : (
                  // Authenticated user or search results
                  <>
                    <div className="w-16 h-16 rounded-2xl bg-[var(--color-trust-high)]/8 flex items-center justify-center mx-auto mb-5">
                      <CheckCircle2 className="w-8 h-8 text-[var(--color-trust-high)]" />
                    </div>
                    <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{searchResults ? t('feed.noResults') : t('feed.allCaughtUp')}</h3>
                    <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">{searchResults ? t('feed.tryKeywords') : t('feed.seenEverything')}</p>
                    {!searchResults && !isAnon && <Link to="/sources" className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl min-h-[44px]"><Rss className="w-4 h-4" /> {t('feed.addSources')}</Link>}
                  </>
                )}
              </div>
            ) : (
              <>
                {showAnalyzeTip && (
                  <div className="mb-4 flex items-start gap-3 rounded-2xl border border-[var(--color-ai-accent)]/25 bg-gradient-to-r from-[var(--color-ai-accent)]/8 to-transparent p-3.5">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-ai-accent)]/15 flex items-center justify-center shrink-0">
                      <Columns3 className="w-4 h-4 text-[var(--color-ai-accent)]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('feed.analyzeTipTitle')}</p>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 leading-relaxed">{t('feed.analyzeTipDesc')}</p>
                    </div>
                    <button onClick={dismissAnalyzeTip} className="shrink-0 p-1 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-tertiary)] transition-colors">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <div className={
                  feedLayout === 'magazine'
                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 card-enter-stagger'
                    : feedLayout === 'list'
                      ? 'space-y-1 card-enter-stagger'
                      : 'space-y-3 card-enter-stagger'
                } aria-live="polite">
                  {displayArticles.map((article) => {
                    const { className: freshnessClass, isHot } = getFreshnessInfo(article.published_at || article.ingested_at)
                    return (
                      <article
                        key={article.id}
                        data-article-id={article.id}
                        className={`group relative bg-[var(--color-surface-card)] ${feedLayout === 'list' ? 'rounded-xl' : 'rounded-2xl'} border transition-all duration-250 overflow-hidden ${selectedIds.has(article.id)
                          ? 'border-[var(--color-ai-accent)] ring-2 ring-[var(--color-ai-accent)]/20 shadow-md'
                          : 'border-[var(--color-border)]/40 hover:border-[var(--color-border)] sm:hover:-translate-y-[2px]'
                          } ${isHot ? 'fresh-article-glow' : ''}`}
                        onClick={selectMode ? () => toggleSelect(article.id) : undefined}
                        onTouchStart={(e) => handleArticleTouchStart(article.id, e)}
                        onTouchMove={handleArticleTouchMove}
                        onTouchEnd={() => handleArticleTouchEnd(article)}
                        onMouseEnter={() => { hoveredArticleIdRef.current = article.id }}
                        onMouseLeave={() => { if (hoveredArticleIdRef.current === article.id) hoveredArticleIdRef.current = null }}
                        style={{
                          boxShadow: selectedIds.has(article.id) ? undefined : 'var(--shadow-card)',
                          ...(selectMode ? { cursor: 'pointer' } : undefined),
                          touchAction: 'pan-y',
                        }}
                      >
                        {/* Swipe overlays — mobile gesture feedback (left = skip, right = bookmark) */}
                        <div
                          data-swipe="left"
                          className="pointer-events-none absolute inset-0 z-20 flex items-center px-5"
                          style={{ opacity: 0, background: 'linear-gradient(90deg, var(--color-trust-low) 30%, transparent 100%)', borderRadius: 'inherit' }}
                        >
                          <div className="flex items-center gap-2 text-white font-semibold text-sm drop-shadow">
                            <EyeOff className="w-5 h-5 shrink-0" />
                            {t('feed.swipeToSkip')}
                          </div>
                        </div>
                        <div
                          data-swipe="right"
                          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-end px-5"
                          style={{ opacity: 0, background: 'linear-gradient(270deg, var(--color-ai-accent) 30%, transparent 100%)', borderRadius: 'inherit' }}
                        >
                          <div className="flex items-center gap-2 text-white font-semibold text-sm drop-shadow">
                            {t('feed.swipeToBookmark')}
                            <Bookmark className="w-5 h-5 shrink-0 fill-current" />
                          </div>
                        </div>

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
                        <div className={contentDensity === 'compact' ? 'p-2.5 sm:p-3' : contentDensity === 'spacious' ? 'p-4 sm:p-6' : 'p-3 sm:p-5'}>
                          <div className="flex gap-2.5 sm:gap-3.5">
                            {/* Thumbnail — larger, with gradient fallback */}
                            <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="shrink-0 block" onClick={(e) => { if (selectMode) { e.preventDefault(); return; } handleMarkSeen(article.id); }}>
                              <div className={`${feedLayout === 'list' ? 'w-[60px] h-[60px] sm:w-[64px] sm:h-[64px]' : 'w-[78px] h-[78px] sm:w-[108px] sm:h-[88px]'} rounded-xl overflow-hidden bg-[var(--color-surface)] ring-1 ring-black/5 shadow-sm transition-all duration-300 group-hover:shadow-md group-hover:ring-[var(--color-ai-accent)]/25`}>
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

                            <div className="flex-1 min-w-0 flex flex-col gap-1">
                              {/* Source + meta row */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {selectMode ? (
                                    <input type="checkbox" checked={selectedIds.has(article.id)} readOnly className="rounded border-[var(--color-border)] text-[var(--color-ai-accent)] w-3.5 h-3.5" />
                                  ) : (
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isHot ? 'bg-[var(--color-trust-high)] unseen-dot-pulse' : 'bg-[var(--color-unseen-dot)]'}`} aria-label="Unseen" />
                                  )}
                                  <button
                                    onClick={(e) => { e.stopPropagation(); handleFollowSource(article.source_id) }}
                                    className={`inline-flex items-center gap-0.5 !text-[11px] font-bold uppercase tracking-wide transition-colors leading-none truncate max-w-[11rem] sm:max-w-none ${followedSources.has(article.source_id)
                                      ? 'text-[var(--color-trust-high)]'
                                      : 'text-[var(--color-ai-accent)] hover:text-[var(--color-trust-high)]'
                                      }`}
                                    title={followedSources.has(article.source_id) ? t('feed.unfollowSource') : t('feed.followSource')}
                                  >
                                    {article.source_name || t('common.unknown')}
                                    {followedSources.has(article.source_id) && <Heart className="w-2.5 h-2.5 fill-current ml-0.5" />}
                                  </button>
                                </div>
                                <TrustBadge score={article.trust_score} />
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-[10px] flex items-center gap-0.5 ${freshnessClass}`}>
                                  <Clock className="w-3 h-3" />
                                  {article.published_at ? timeAgo(article.published_at, t) : timeAgo(article.ingested_at, t)}
                                  {isHot && <span className="ml-0.5 inline-flex items-center px-1 py-px rounded text-[9px] font-bold bg-[var(--color-trust-high)]/10 text-[var(--color-trust-high)] border border-[var(--color-trust-high)]/20">NEW</span>}
                                </span>
                                {article.reading_time_minutes != null && (
                                  <>
                                    <span className="text-[var(--color-border-hover)] text-xs">·</span>
                                    <span className="text-[10px] text-[var(--color-text-tertiary)] items-center gap-0.5 flex">
                                      <BookOpen className="w-3 h-3" />{article.reading_time_minutes} {t('common.min')}
                                    </span>
                                  </>
                                )}
                              </div>

                              {/* Headline */}
                              <Link to={`/article/${article.id}`} state={{ backgroundLocation: location }} className="block" onClick={(e) => { if (selectMode) { e.preventDefault(); return; } handleMarkSeen(article.id); }}>
                                <h2 className={`${fontSize === 'small' ? 'text-xs sm:text-sm' : fontSize === 'large' ? 'text-base sm:text-[17px]' : 'text-sm sm:text-[15px]'} font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug line-clamp-2 tracking-tight`}>
                                  {article.title || t('common.untitled')}
                                </h2>
                              </Link>

                              {/* AI Summary — always visible: AI-first experience */}
                              {article.extractive_summary && (
                                <div className="ai-summary-accent mt-0.5">
                                  <p className={`${fontSize === 'large' ? 'text-[13px]' : fontSize === 'small' ? 'text-[10px]' : 'text-xs'} text-[var(--color-text-secondary)] ${feedLayout === 'list' || contentDensity === 'compact' ? 'line-clamp-2' : 'line-clamp-2'} leading-relaxed`}>
                                    <HighlightedText text={stripMarkdown(article.extractive_summary)} />
                                  </p>
                                </div>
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
                                        className={`topic-pill inline-flex items-center gap-0.5 !text-[10px] font-medium px-2 py-0.5 rounded-full border transition-all duration-150 leading-none hover:-translate-y-px ${following
                                          ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/30'
                                          : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-ai-accent)]'
                                          }`}
                                      >
                                        {following && <span className="text-[var(--color-ai-accent)]">✓</span>}{t(`topic.${topic}`, { defaultValue: topic })}
                                      </button>
                                    )
                                  })}
                                  {article.angles_available.length > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[var(--color-ai-accent)] bg-gradient-to-r from-[var(--color-ai-accent)]/10 to-[var(--color-ai-accent)]/5 border border-[var(--color-ai-accent)]/20 px-1.5 py-0.5 rounded-full">
                                      <Sparkles className="w-2.5 h-2.5" /> {t('common.ai')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Action bar */}
                          {!selectMode && (
                            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-[var(--color-border)]/60">
                              <div className="flex items-center gap-2">
                                <Link
                                  to={`/article/${article.id}`}
                                  state={{ backgroundLocation: location }}
                                  className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-ai-accent)] hover:underline"
                                >
                                  {t('feed.readMore')} <ChevronRight className="w-3 h-3" />
                                </Link>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (isAnon) { setGuestTrialModal('angle_locked'); return }
                                    setAngleArticle(article)
                                    setSelectedAngle('summary')
                                    loadAngleSummary(article.id, 'summary')
                                    markAnalyzeUsed()
                                    addToAnalyzedHistory(article)
                                    setAnalysisPanelOpen(true)
                                  }}
                                  className="inline-flex items-center gap-1.5 !text-xs font-semibold p-2 sm:px-3 sm:py-1.5 rounded-xl bg-[var(--color-ai-accent)] text-white shadow-sm hover:bg-[var(--color-ai-accent)]/90 hover:shadow-md transition-all duration-200 tracking-wide group"
                                  title={t('feed.analyzeArticle')}
                                >
                                  <Sparkles className={`w-3.5 h-3.5 transition-all duration-300 group-hover:scale-110 group-hover:rotate-12${!analyzeSeen ? ' animate-pulse' : ''}`} />
                                  <span className="hidden sm:inline">{t('feed.analyze')}</span>
                                </button>
                              </div>

                              {/* Inline bookmark button */}
                              <div className="flex items-center gap-0.5">
                                {/* Skip — revealed on hover (desktop); press 's' to skip */}
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleMarkSeen(article.id) }}
                                  className="hidden sm:inline-flex items-center gap-1 !text-xs font-medium px-2 py-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/8 border border-transparent hover:border-[var(--color-trust-low)]/20 transition-all opacity-0 group-hover:opacity-100"
                                  title={`${t('feed.skip')} — ${t('feed.skipKeyHint')}`}
                                  aria-label={t('feed.skip')}
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>{t('feed.skip')}</span>
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleToggleBookmark(article.id) }}
                                  className={`p-2 rounded-lg transition-all duration-150 active:scale-90 ${(isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked)
                                    ? 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8'
                                    : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8'
                                    }`}
                                  title={(isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked) ? t('feed.removeBookmark') : t('feed.bookmark')}
                                  aria-label={(isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked) ? t('feed.removeBookmark') : t('feed.bookmark')}
                                  aria-pressed={(isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked)}
                                >
                                  {(isAnon ? isLocalBookmarked(article.id) : article.is_bookmarked)
                                    ? <BookmarkCheck className="w-3.5 h-3.5" />
                                    : <Bookmark className="w-3.5 h-3.5" />}
                                </button>

                                {/* More actions trigger */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect()
                                    setMenuPos({
                                      top: rect.bottom + 6,
                                      right: window.innerWidth - rect.right,
                                    })
                                    setOpenMenuArticleId(prev => prev === article.id ? null : article.id)
                                  }}
                                  className="p-2 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] active:scale-90 transition-all duration-150"
                                  title={t('feed.actionMenu')}
                                  aria-label={t('feed.actionMenu')}
                                >
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </>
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

          </div>{/* end Feed content */}
        </div>{/* end CENTER */}
      </div>{/* end three-column layout */}

      {/* Guest-gate modal */}
      {guestTrialModal && (
        <GuestTrialModal
          variant={guestTrialModal}
          onClose={() => setGuestTrialModal(null)}
        />
      )}
    </>
  )
}
