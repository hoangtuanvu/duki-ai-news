/**
 * Guest trial tracking store.
 *
 * Tracks daily AI feature usage for unauthenticated users via localStorage.
 * Limits reset automatically at midnight (local time).
 *
 * Limits:
 *   - AI summaries: 5 per day
 *   - Q&A:          3 per day
 *   - Agent chat:   5 per day
 *   - NewsForge:    2 per day
 *
 * Bookmarks and Reasoning require login.
 */

import { create } from 'zustand'

const LS_KEY = 'duki_guest_trial'
export const GUEST_SUMMARY_LIMIT = 10
export const GUEST_QA_LIMIT = 10
export const GUEST_AGENT_LIMIT = 5
export const GUEST_NEWSFORGE_LIMIT = 5

interface DailyUsage {
    date: string      // 'YYYY-MM-DD'
    summariesUsed: number
    qaUsed: number
    agentUsed: number
    newsforgeUsed: number
}

function todayStr(): string {
    return new Date().toISOString().slice(0, 10)
}

function loadUsage(): DailyUsage {
    try {
        const raw = localStorage.getItem(LS_KEY)
        if (!raw) return { date: todayStr(), summariesUsed: 0, qaUsed: 0, agentUsed: 0, newsforgeUsed: 0 }
        const parsed = JSON.parse(raw) as DailyUsage
        // Auto-reset when a new day begins
        if (parsed.date !== todayStr()) return { date: todayStr(), summariesUsed: 0, qaUsed: 0, agentUsed: 0, newsforgeUsed: 0 }
        // Backfill missing fields for users with older stored values
        return {
            ...parsed,
            summariesUsed: parsed.summariesUsed ?? 0,
            qaUsed: parsed.qaUsed ?? 0,
            agentUsed: parsed.agentUsed ?? 0,
            newsforgeUsed: parsed.newsforgeUsed ?? 0,
        }
    } catch {
        return { date: todayStr(), summariesUsed: 0, qaUsed: 0, agentUsed: 0, newsforgeUsed: 0 }
    }
}

function saveUsage(usage: DailyUsage) {
    localStorage.setItem(LS_KEY, JSON.stringify(usage))
}

interface GuestTrialState {
    usage: DailyUsage
    /** Refresh usage from localStorage (useful after storage events). */
    hydrate: () => void

    // ── Summary ──────────────────────────────────────────────────────
    canUseSummary: () => boolean
    summaryRemaining: () => number
    consumeSummary: () => void

    // ── Q&A ──────────────────────────────────────────────────────────
    canUseQA: () => boolean
    qaRemaining: () => number
    consumeQA: () => void

    // ── Agent chat ───────────────────────────────────────────────────
    canUseAgent: () => boolean
    agentRemaining: () => number
    consumeAgent: () => void

    // ── NewsForge ────────────────────────────────────────────────────
    canUseNewsforge: () => boolean
    newsforgeRemaining: () => number
    consumeNewsforge: () => void

    /** Mark today's summary limit as fully exhausted (called on backend 429). */
    exhaustToday: () => void
}

export const useGuestTrialStore = create<GuestTrialState>((set, get) => ({
    usage: loadUsage(),

    hydrate() {
        set({ usage: loadUsage() })
    },

    // ── Summary ──────────────────────────────────────────────────────
    canUseSummary() {
        return loadUsage().summariesUsed < GUEST_SUMMARY_LIMIT
    },
    summaryRemaining() {
        return Math.max(0, GUEST_SUMMARY_LIMIT - loadUsage().summariesUsed)
    },
    consumeSummary() {
        const u = loadUsage()
        const next = { ...u, summariesUsed: u.summariesUsed + 1 }
        saveUsage(next)
        set({ usage: next })
    },

    // ── Q&A ──────────────────────────────────────────────────────────
    canUseQA() {
        return loadUsage().qaUsed < GUEST_QA_LIMIT
    },
    qaRemaining() {
        return Math.max(0, GUEST_QA_LIMIT - loadUsage().qaUsed)
    },
    consumeQA() {
        const u = loadUsage()
        const next = { ...u, qaUsed: u.qaUsed + 1 }
        saveUsage(next)
        set({ usage: next })
    },

    // ── Agent ─────────────────────────────────────────────────────────
    canUseAgent() {
        return loadUsage().agentUsed < GUEST_AGENT_LIMIT
    },
    agentRemaining() {
        return Math.max(0, GUEST_AGENT_LIMIT - loadUsage().agentUsed)
    },
    consumeAgent() {
        const u = loadUsage()
        const next = { ...u, agentUsed: u.agentUsed + 1 }
        saveUsage(next)
        set({ usage: next })
    },

    // ── NewsForge ────────────────────────────────────────────────────
    canUseNewsforge() {
        return loadUsage().newsforgeUsed < GUEST_NEWSFORGE_LIMIT
    },
    newsforgeRemaining() {
        return Math.max(0, GUEST_NEWSFORGE_LIMIT - loadUsage().newsforgeUsed)
    },
    consumeNewsforge() {
        const u = loadUsage()
        const next = { ...u, newsforgeUsed: u.newsforgeUsed + 1 }
        saveUsage(next)
        set({ usage: next })
    },

    exhaustToday() {
        const next = { date: todayStr(), summariesUsed: GUEST_SUMMARY_LIMIT, qaUsed: GUEST_QA_LIMIT, agentUsed: GUEST_AGENT_LIMIT, newsforgeUsed: GUEST_NEWSFORGE_LIMIT }
        saveUsage(next)
        set({ usage: next })
    },
}))

