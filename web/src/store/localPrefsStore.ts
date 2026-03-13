import { create } from 'zustand'

/** Lightweight local preferences for anonymous (non-logged-in) users.
 *  All state is persisted to localStorage so it survives page reloads. */

const LS_KEY = 'duki_local_prefs'

interface LocalPrefs {
    selectedTopics: string[]
    dismissedArticleIds: string[]
    dismissedLoginBanner: boolean
    lastVisit: string | null
}

interface LocalPrefsState extends LocalPrefs {
    setSelectedTopics: (topics: string[]) => void
    toggleTopic: (topic: string) => void
    dismissArticle: (articleId: string) => void
    isArticleDismissed: (articleId: string) => boolean
    dismissLoginBanner: () => void
    recordVisit: () => void
}

function loadFromStorage(): LocalPrefs {
    try {
        const raw = localStorage.getItem(LS_KEY)
        if (raw) return JSON.parse(raw)
    } catch { /* ignore parse errors */ }
    return {
        selectedTopics: [],
        dismissedArticleIds: [],
        dismissedLoginBanner: false,
        lastVisit: null,
    }
}

function saveToStorage(prefs: LocalPrefs) {
    // Cap dismissed IDs to prevent unbounded growth
    const capped = {
        ...prefs,
        dismissedArticleIds: prefs.dismissedArticleIds.slice(-500),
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
            set({ lastVisit: now })
            saveToStorage({ ...get(), lastVisit: now })
        },
    }
})
