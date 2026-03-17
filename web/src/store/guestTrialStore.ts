/**
 * Guest trial tracking store.
 *
 * Tracks daily AI summary usage for unauthenticated users via localStorage.
 * Limits reset automatically at midnight (local time).
 *
 * Limits:
 *   - AI summaries: 3 per day (SUMMARY angle only)
 *
 * Multi-angle analysis, bookmarks, Q&A, and NewsForge require login.
 */

import { create } from 'zustand'

const LS_KEY = 'duki_guest_trial'
export const GUEST_SUMMARY_LIMIT = 3

interface DailyUsage {
    date: string      // 'YYYY-MM-DD'
    summariesUsed: number
}

function todayStr(): string {
    return new Date().toISOString().slice(0, 10)
}

function loadUsage(): DailyUsage {
    try {
        const raw = localStorage.getItem(LS_KEY)
        if (!raw) return { date: todayStr(), summariesUsed: 0 }
        const parsed = JSON.parse(raw) as DailyUsage
        // Auto-reset when a new day begins
        if (parsed.date !== todayStr()) return { date: todayStr(), summariesUsed: 0 }
        return parsed
    } catch {
        return { date: todayStr(), summariesUsed: 0 }
    }
}

function saveUsage(usage: DailyUsage) {
    localStorage.setItem(LS_KEY, JSON.stringify(usage))
}

interface GuestTrialState {
    usage: DailyUsage
    /** Refresh usage from localStorage (useful after storage events). */
    hydrate: () => void
    /** True when the guest still has free summaries left today. */
    canUseSummary: () => boolean
    /** Number of free summaries remaining today. */
    summaryRemaining: () => number
    /** Record one summary usage and persist to localStorage. */
    consumeSummary: () => void
    /** Mark today's limit as fully exhausted (called on backend 429). */
    exhaustToday: () => void
}

export const useGuestTrialStore = create<GuestTrialState>((set, get) => ({
    usage: loadUsage(),

    hydrate() {
        set({ usage: loadUsage() })
    },

    canUseSummary() {
        // Always read fresh to handle cross-tab usage
        return loadUsage().summariesUsed < GUEST_SUMMARY_LIMIT
    },

    summaryRemaining() {
        return Math.max(0, GUEST_SUMMARY_LIMIT - loadUsage().summariesUsed)
    },

    consumeSummary() {
        const next = { ...loadUsage(), summariesUsed: loadUsage().summariesUsed + 1 }
        saveUsage(next)
        set({ usage: next })
    },

    exhaustToday() {
        const next = { date: todayStr(), summariesUsed: GUEST_SUMMARY_LIMIT }
        saveUsage(next)
        set({ usage: next })
    },
}))
