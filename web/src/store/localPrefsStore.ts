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
    /** Compute a relevance boost score for an article based on topic affinity */
    articleRelevanceScore: (articleTopics: string[]) => number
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

export const useLocalPrefsStore = create<LocalPrefsState>((set, get) => {
    const initial = loadFromStorage()
    return {
        ...initial,

        setSelectedTopics: (topics) => {
            set({ selectedTopics: topics })
            saveToStorage({ ...get(), selectedTopics: topics })
        },

        toggleTopic: (topic) => {
            const current = get().selectedTopics
            const next = current.includes(topic)
                ? current.filter((t) => t !== topic)
                : [...current, topic]
            set({ selectedTopics: next })
            saveToStorage({ ...get(), selectedTopics: next })
        },

        dismissArticle: (articleId) => {
            const current = get().dismissedArticleIds
            if (current.includes(articleId)) return
            const next = [...current, articleId]
            set({ dismissedArticleIds: next })
            saveToStorage({ ...get(), dismissedArticleIds: next })
        },

        isArticleDismissed: (articleId) => {
            return get().dismissedArticleIds.includes(articleId)
        },

        dismissLoginBanner: () => {
            set({ dismissedLoginBanner: true })
            saveToStorage({ ...get(), dismissedLoginBanner: true })
        },

        recordVisit: () => {
            const now = new Date().toISOString()
            const count = get().visitCount + 1
            set({ lastVisit: now, visitCount: count })
            saveToStorage({ ...get(), lastVisit: now, visitCount: count })
        },

        // ── Hidden sources ──
        hideSource: (sourceId) => {
            const current = get().hiddenSourceIds
            if (current.includes(sourceId)) return
            const next = [...current, sourceId]
            set({ hiddenSourceIds: next })
            saveToStorage({ ...get(), hiddenSourceIds: next })
        },

        isSourceHidden: (sourceId) => get().hiddenSourceIds.includes(sourceId),

        unhideSource: (sourceId) => {
            const next = get().hiddenSourceIds.filter((id) => id !== sourceId)
            set({ hiddenSourceIds: next })
            saveToStorage({ ...get(), hiddenSourceIds: next })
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
            saveToStorage({ ...get(), readHistory: next, topicAffinity: affinity })
        },

        hasRead: (articleId) => get().readHistory.some((h) => h.id === articleId),

        getRecentReads: (limit = 20) => get().readHistory.slice(-limit).reverse(),

        // ── Topic affinity ──
        boostTopic: (topic) => {
            const affinity = { ...get().topicAffinity }
            affinity[topic] = (affinity[topic] || 0) + 2
            set({ topicAffinity: affinity })
            saveToStorage({ ...get(), topicAffinity: affinity })
        },

        reduceTopic: (topic) => {
            const affinity = { ...get().topicAffinity }
            affinity[topic] = Math.max(0, (affinity[topic] || 0) - 2)
            if (affinity[topic] === 0) delete affinity[topic]
            set({ topicAffinity: affinity })
            saveToStorage({ ...get(), topicAffinity: affinity })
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
            saveToStorage({ ...get(), localBookmarks: next })
        },

        isLocalBookmarked: (articleId) => get().localBookmarks.includes(articleId),

        // ── Sort preference ──
        setSortPreference: (sortBy, sortOrder) => {
            const pref = { sortBy, sortOrder }
            set({ sortPreference: pref })
            saveToStorage({ ...get(), sortPreference: pref })
        },

        // ── Summary language ──
        setSummaryLanguage: (lang) => {
            set({ summaryLanguage: lang })
            saveToStorage({ ...get(), summaryLanguage: lang })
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
    }
})
