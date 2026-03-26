import { create } from 'zustand'

/** Lightweight local preferences for anonymous (non-logged-in) users.
 *  All state is persisted to localStorage so it survives page reloads. */

const LS_KEY = 'duki_local_prefs'

interface ReadHistoryEntry {
    id: string
    timestamp: string
    topics: string[]
}

interface LocalPrefs {
    selectedTopics: string[]
    dismissedArticleIds: string[]
    dismissedLoginBanner: boolean
    lastVisit: string | null
    hiddenSourceIds: string[]
    readHistory: ReadHistoryEntry[]
    topicAffinity: Record<string, number>
    localBookmarks: string[]
    sortPreference: { sortBy: string; sortOrder: string }
    summaryLanguage: string | null
    visitCount: number
    // Reading preferences
    fontSize: 'small' | 'medium' | 'large'
    contentDensity: 'compact' | 'comfortable' | 'spacious'
    feedLayout: 'card' | 'list' | 'magazine'
    autoMarkReadSeconds: number // 0 = disabled
    summaryLengthPref: 'brief' | 'standard' | 'detailed'
    highlightKeywords: string[]
    dailyReadingGoal: number // 0 = disabled
    dailyReadingProgress: { date: string; count: number }
}

interface LocalPrefsState extends LocalPrefs {
    setSelectedTopics: (topics: string[]) => void
    toggleTopic: (topic: string) => void
    dismissArticle: (articleId: string) => void
    isArticleDismissed: (articleId: string) => boolean
    dismissLoginBanner: () => void
    recordVisit: () => void
    hideSource: (sourceId: string) => void
    isSourceHidden: (sourceId: string) => boolean
    unhideSource: (sourceId: string) => void
    recordRead: (articleId: string, topics: string[]) => void
    hasRead: (articleId: string) => boolean
    getRecentReads: (limit?: number) => ReadHistoryEntry[]
    boostTopic: (topic: string) => void
    reduceTopic: (topic: string) => void
    getTopTopics: (n?: number) => string[]
    toggleLocalBookmark: (articleId: string) => void
    isLocalBookmarked: (articleId: string) => boolean
    setSortPreference: (sortBy: string, sortOrder: string) => void
    setSummaryLanguage: (lang: string) => void
    resetFeedVisibility: () => void
    /** Compute a relevance boost score for an article based on topic affinity */
    articleRelevanceScore: (articleTopics: string[]) => number
    // Reading preferences
    setFontSize: (size: 'small' | 'medium' | 'large') => void
    setContentDensity: (density: 'compact' | 'comfortable' | 'spacious') => void
    setFeedLayout: (layout: 'card' | 'list' | 'magazine') => void
    setAutoMarkReadSeconds: (seconds: number) => void
    setSummaryLengthPref: (pref: 'brief' | 'standard' | 'detailed') => void
    setHighlightKeywords: (keywords: string[]) => void
    addHighlightKeyword: (keyword: string) => void
    removeHighlightKeyword: (keyword: string) => void
    setDailyReadingGoal: (goal: number) => void
    incrementDailyProgress: () => void
    getDailyProgress: () => { goal: number; count: number; percentage: number }
}

const DEFAULTS: LocalPrefs = {
    selectedTopics: [],
    dismissedArticleIds: [],
    dismissedLoginBanner: false,
    lastVisit: null,
    hiddenSourceIds: [],
    readHistory: [],
    topicAffinity: {},
    localBookmarks: [],
    sortPreference: { sortBy: 'date', sortOrder: 'desc' },
    summaryLanguage: null,
    visitCount: 0,
    fontSize: 'medium',
    contentDensity: 'comfortable',
    feedLayout: 'card',
    autoMarkReadSeconds: 0,
    summaryLengthPref: 'standard',
    highlightKeywords: [],
    dailyReadingGoal: 0,
    dailyReadingProgress: { date: '', count: 0 },
}

function loadFromStorage(): LocalPrefs {
    try {
        const raw = localStorage.getItem(LS_KEY)
        if (raw) {
            const parsed = JSON.parse(raw)
            return { ...DEFAULTS, ...parsed }
        }
    } catch { /* ignore parse errors */ }
    return { ...DEFAULTS }
}

function saveToStorage(prefs: LocalPrefs) {
    const capped: LocalPrefs = {
        ...prefs,
        dismissedArticleIds: prefs.dismissedArticleIds.slice(-500),
        readHistory: prefs.readHistory.slice(-200),
        localBookmarks: prefs.localBookmarks.slice(-200),
        hiddenSourceIds: prefs.hiddenSourceIds.slice(-100),
    }
    localStorage.setItem(LS_KEY, JSON.stringify(capped))
}

function pickPersistedPrefs(state: LocalPrefs): LocalPrefs {
    return {
        selectedTopics: state.selectedTopics,
        dismissedArticleIds: state.dismissedArticleIds,
        dismissedLoginBanner: state.dismissedLoginBanner,
        lastVisit: state.lastVisit,
        hiddenSourceIds: state.hiddenSourceIds,
        readHistory: state.readHistory,
        topicAffinity: state.topicAffinity,
        localBookmarks: state.localBookmarks,
        sortPreference: state.sortPreference,
        summaryLanguage: state.summaryLanguage,
        visitCount: state.visitCount,
        fontSize: state.fontSize,
        contentDensity: state.contentDensity,
        feedLayout: state.feedLayout,
        autoMarkReadSeconds: state.autoMarkReadSeconds,
        summaryLengthPref: state.summaryLengthPref,
        highlightKeywords: state.highlightKeywords,
        dailyReadingGoal: state.dailyReadingGoal,
        dailyReadingProgress: state.dailyReadingProgress,
    }
}

export const useLocalPrefsStore = create<LocalPrefsState>((set, get) => {
    const initial = loadFromStorage()
    const persist = (patch: Partial<LocalPrefs>) => {
        const next = { ...pickPersistedPrefs(get() as LocalPrefs), ...patch }
        saveToStorage(next)
    }

    return {
        ...initial,

        setSelectedTopics: (topics) => {
            set({ selectedTopics: topics })
            persist({ selectedTopics: topics })
        },

        toggleTopic: (topic) => {
            const current = get().selectedTopics
            const next = current.includes(topic)
                ? current.filter((t) => t !== topic)
                : [...current, topic]
            set({ selectedTopics: next })
            persist({ selectedTopics: next })
        },

        dismissArticle: (articleId) => {
            const current = get().dismissedArticleIds
            if (current.includes(articleId)) return
            const next = [...current, articleId]
            set({ dismissedArticleIds: next })
            persist({ dismissedArticleIds: next })
        },

        isArticleDismissed: (articleId) => {
            return get().dismissedArticleIds.includes(articleId)
        },

        dismissLoginBanner: () => {
            set({ dismissedLoginBanner: true })
            persist({ dismissedLoginBanner: true })
        },

        recordVisit: () => {
            const now = new Date().toISOString()
            const count = get().visitCount + 1
            set({ lastVisit: now, visitCount: count })
            persist({ lastVisit: now, visitCount: count })
        },

        // ── Hidden sources ──
        hideSource: (sourceId) => {
            const current = get().hiddenSourceIds
            if (current.includes(sourceId)) return
            const next = [...current, sourceId]
            set({ hiddenSourceIds: next })
            persist({ hiddenSourceIds: next })
        },

        isSourceHidden: (sourceId) => get().hiddenSourceIds.includes(sourceId),

        unhideSource: (sourceId) => {
            const next = get().hiddenSourceIds.filter((id) => id !== sourceId)
            set({ hiddenSourceIds: next })
            persist({ hiddenSourceIds: next })
        },

        // ── Reading history ──
        recordRead: (articleId, topics) => {
            const history = get().readHistory
            if (history.some((h) => h.id === articleId)) return
            const entry: ReadHistoryEntry = { id: articleId, timestamp: new Date().toISOString(), topics }
            const next = [...history, entry]
            // Also boost topic affinity from implicit signal
            const affinity = { ...get().topicAffinity }
            for (const t of topics) {
                affinity[t] = (affinity[t] || 0) + 1
            }
            set({ readHistory: next, topicAffinity: affinity })
            persist({ readHistory: next, topicAffinity: affinity })
        },

        hasRead: (articleId) => get().readHistory.some((h) => h.id === articleId),

        getRecentReads: (limit = 20) => get().readHistory.slice(-limit).reverse(),

        // ── Topic affinity ──
        boostTopic: (topic) => {
            const affinity = { ...get().topicAffinity }
            affinity[topic] = (affinity[topic] || 0) + 2
            set({ topicAffinity: affinity })
            persist({ topicAffinity: affinity })
        },

        reduceTopic: (topic) => {
            const affinity = { ...get().topicAffinity }
            affinity[topic] = Math.max(0, (affinity[topic] || 0) - 2)
            if (affinity[topic] === 0) delete affinity[topic]
            set({ topicAffinity: affinity })
            persist({ topicAffinity: affinity })
        },

        getTopTopics: (n = 5) => {
            const affinity = get().topicAffinity
            return Object.entries(affinity)
                .sort(([, a], [, b]) => b - a)
                .slice(0, n)
                .map(([topic]) => topic)
        },

        // ── Local bookmarks ──
        toggleLocalBookmark: (articleId) => {
            const current = get().localBookmarks
            const next = current.includes(articleId)
                ? current.filter((id) => id !== articleId)
                : [...current, articleId]
            set({ localBookmarks: next })
            persist({ localBookmarks: next })
        },

        isLocalBookmarked: (articleId) => get().localBookmarks.includes(articleId),

        // ── Sort preference ──
        setSortPreference: (sortBy, sortOrder) => {
            const pref = { sortBy, sortOrder }
            set({ sortPreference: pref })
            persist({ sortPreference: pref })
        },

        // ── Summary language ──
        setSummaryLanguage: (lang) => {
            set({ summaryLanguage: lang })
            persist({ summaryLanguage: lang })
        },

        // Restore all articles/sources that were hidden locally by anonymous feedback actions.
        resetFeedVisibility: () => {
            set({ dismissedArticleIds: [], hiddenSourceIds: [] })
            persist({ dismissedArticleIds: [], hiddenSourceIds: [] })
        },

        // ── Relevance scoring ──
        articleRelevanceScore: (articleTopics) => {
            const affinity = get().topicAffinity
            const followed = get().selectedTopics
            let score = 0
            for (const t of articleTopics) {
                if (followed.includes(t)) score += 5
                score += (affinity[t] || 0)
            }
            return score
        },

        // ── Reading preferences ──
        setFontSize: (size) => {
            set({ fontSize: size })
            persist({ fontSize: size })
        },

        setContentDensity: (density) => {
            set({ contentDensity: density })
            persist({ contentDensity: density })
        },

        setFeedLayout: (layout) => {
            set({ feedLayout: layout })
            persist({ feedLayout: layout })
        },

        setAutoMarkReadSeconds: (seconds) => {
            set({ autoMarkReadSeconds: seconds })
            persist({ autoMarkReadSeconds: seconds })
        },

        setSummaryLengthPref: (pref) => {
            set({ summaryLengthPref: pref })
            persist({ summaryLengthPref: pref })
        },

        setHighlightKeywords: (keywords) => {
            set({ highlightKeywords: keywords })
            persist({ highlightKeywords: keywords })
        },

        addHighlightKeyword: (keyword) => {
            const trimmed = keyword.trim().toLowerCase()
            if (!trimmed) return
            const current = get().highlightKeywords
            if (current.includes(trimmed)) return
            const next = [...current, trimmed].slice(0, 20) // max 20 keywords
            set({ highlightKeywords: next })
            persist({ highlightKeywords: next })
        },

        removeHighlightKeyword: (keyword) => {
            const next = get().highlightKeywords.filter((k) => k !== keyword)
            set({ highlightKeywords: next })
            persist({ highlightKeywords: next })
        },

        setDailyReadingGoal: (goal) => {
            set({ dailyReadingGoal: goal })
            persist({ dailyReadingGoal: goal })
        },

        incrementDailyProgress: () => {
            const today = new Date().toISOString().slice(0, 10)
            const progress = get().dailyReadingProgress
            const updated = progress.date === today
                ? { date: today, count: progress.count + 1 }
                : { date: today, count: 1 }
            set({ dailyReadingProgress: updated })
            persist({ dailyReadingProgress: updated })
        },

        getDailyProgress: () => {
            const today = new Date().toISOString().slice(0, 10)
            const goal = get().dailyReadingGoal
            const progress = get().dailyReadingProgress
            const count = progress.date === today ? progress.count : 0
            return { goal, count, percentage: goal > 0 ? Math.min(100, Math.round((count / goal) * 100)) : 0 }
        },
    }
})
