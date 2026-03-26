import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useAuthStore } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'
import { logout, getUnreadNotificationCount, getNotifications, markAllNotificationsRead, markNotificationRead, deleteNotification, clearAllNotifications, getUnseenCount, getSuggestedTopics, getPreferences, updatePreferences } from '../lib/api'
import { useTranslation } from 'react-i18next'
import { Newspaper, Rss, LogOut, Bookmark, User, Shield, ChevronDown, Settings, Sun, Moon, Monitor, Globe, Bell, Zap, AlertTriangle, TrendingUp, Gift, Star, RotateCcw, ArrowLeft, X, Trash2, Bot, BarChart3, PenTool, Brain, Microscope, Info, Sparkles, Plus, Check } from 'lucide-react'
// FeedbackWidget moved to ProfilePage

const AgentModal = lazy(() => import('./pages/AgentModal'))

const SUGGESTED_TOPICS_LAST_SHOWN_KEY = 'duki_suggested_topics_last_shown_at'
const SUGGESTED_TOPICS_REMINDER_INTERVAL_MS = 1000 * 60 * 60 * 24 * 3 // 3 days
const SUGGESTED_TOPICS_REMINDER_CHANCE = 0.35

function notifTimeAgo(dateStr: string, t: (key: string, options?: any) => string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return t('common.justNow')
  if (mins < 60) return t('common.minsAgo', { count: mins })
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t('common.hoursAgo', { count: hours })
  const days = Math.floor(hours / 24)
  if (days < 7) return t('common.daysAgo', { count: days })
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function NotifIcon({ type }: { type: string }) {
  const cfg: Record<string, { icon: React.ReactNode; bg: string; color: string }> = {
    ai_news_digest: { icon: <Zap className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-ai-accent)]/10', color: 'text-[var(--color-ai-accent)]' },
    breaking_news: { icon: <TrendingUp className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-low)]/10', color: 'text-[var(--color-trust-low)]' },
    usage_warning: { icon: <AlertTriangle className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-mid)]/10', color: 'text-[var(--color-trust-mid)]' },
    plan_update: { icon: <Gift className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-high)]/10', color: 'text-[var(--color-trust-high)]' },
    welcome: { icon: <Star className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-ai-accent)]/10', color: 'text-[var(--color-ai-accent)]' },
    streak: { icon: <Star className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-ai-accent)]/10', color: 'text-[var(--color-ai-accent)]' },
    re_engagement: { icon: <RotateCcw className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-ai-accent)]/10', color: 'text-[var(--color-ai-accent)]' },
  }
  const c = cfg[type] ?? { icon: <Bell className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-surface)]', color: 'text-[var(--color-text-tertiary)]' }
  return (
    <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${c.bg} ${c.color}`}>
      {c.icon}
    </div>
  )
}

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export default function Layout() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const { theme, setTheme } = useThemeStore()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [profileOpen, setProfileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [unseenCount, setUnseenCount] = useState(0)
  const [notifications, setNotifications] = useState<any[]>([])
  const [selectedNotif, setSelectedNotif] = useState<any | null>(null)
  const [agentModalOpen, setAgentModalOpen] = useState(false)
  const [agentPulse, setAgentPulse] = useState(true)
  const [suggestedTopics, setSuggestedTopics] = useState<{ topic: string; read_count: number }[]>([])
  const [addedTopics, setAddedTopics] = useState<Set<string>>(new Set())
  const [suggestionsVisible, setSuggestionsVisible] = useState(true)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)
  const notifPanelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProfileOpen(false)
      }
      if (
        notifRef.current && !notifRef.current.contains(e.target as Node) &&
        (!notifPanelRef.current || !notifPanelRef.current.contains(e.target as Node))
      ) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Stop the FAB discovery pulse after 8s
  useEffect(() => {
    const timer = setTimeout(() => setAgentPulse(false), 8000)
    return () => clearTimeout(timer)
  }, [])

  const handleAgentOpen = () => {
    setAgentPulse(false)
    setAgentModalOpen(true)
  }

  // Poll unread notification count
  useEffect(() => {
    const load = () => getUnreadNotificationCount().then(setUnreadCount).catch(() => { })
    load()
    const interval = setInterval(load, 60000)
    return () => clearInterval(interval)
  }, [])

  // Poll unseen article count (auth only)
  useEffect(() => {
    if (!user) return
    const load = () => getUnseenCount().then(setUnseenCount).catch(() => { })
    load()
    const interval = setInterval(load, 120000)
    return () => clearInterval(interval)
  }, [user])

  const shouldShowSuggestedTopicsReminder = () => {
    const lastShownRaw = localStorage.getItem(SUGGESTED_TOPICS_LAST_SHOWN_KEY)
    const lastShown = lastShownRaw ? Number(lastShownRaw) : 0
    const now = Date.now()
    if (lastShown && now - lastShown < SUGGESTED_TOPICS_REMINDER_INTERVAL_MS) {
      return false
    }
    return Math.random() < SUGGESTED_TOPICS_REMINDER_CHANCE
  }

  const openNotifications = async () => {
    setNotifOpen(!notifOpen)
    if (!notifOpen) {
      const showSuggestionReminder = shouldShowSuggestedTopicsReminder()
      setSuggestionsVisible(showSuggestionReminder)
      setAddedTopics(new Set())
      try {
        const requests = [getNotifications(10, 0)] as const
        const [data] = await Promise.all(requests)
        setNotifications(Array.isArray(data) ? data : [])

        if (showSuggestionReminder) {
          const sugg = await getSuggestedTopics().catch(() => null)
          if (sugg?.suggestions?.length) {
            setSuggestedTopics(sugg.suggestions)
            localStorage.setItem(SUGGESTED_TOPICS_LAST_SHOWN_KEY, String(Date.now()))
          } else {
            setSuggestionsVisible(false)
            setSuggestedTopics([])
          }
        } else {
          setSuggestedTopics([])
        }
      } catch { }
    }
  }

  const handleAddSuggestedTopic = async (topic: string) => {
    try {
      const currentPrefs = await getPreferences()
      const existing: string[] = currentPrefs.preferred_topics ?? []
      if (!existing.includes(topic)) {
        const priorities = { ...(currentPrefs.topic_priorities ?? {}), [topic]: 2 }
        await updatePreferences({ preferred_topics: [...existing, topic], topic_priorities: priorities })
      }
      setAddedTopics((prev) => new Set([...prev, topic]))
    } catch { }
  }

  const handleDismissSuggestions = () => {
    setSuggestionsVisible(false)
    localStorage.setItem(SUGGESTED_TOPICS_LAST_SHOWN_KEY, String(Date.now()))
  }

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead()
      setUnreadCount(0)
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch { }
  }

  const handleNotifClick = async (notif: any) => {
    setSelectedNotif(notif)
    if (!notif.is_read) {
      try {
        await markNotificationRead(notif.id)
        setUnreadCount((c) => Math.max(0, c - 1))
        setNotifications((prev) => prev.map((n) => n.id === notif.id ? { ...n, is_read: true } : n))
        setSelectedNotif({ ...notif, is_read: true })
      } catch { }
    }
  }

  const handleDismissNotif = async (notifId: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    try {
      await deleteNotification(notifId)
      setNotifications((prev) => prev.filter((n) => n.id !== notifId))
      // If we were viewing this notification, go back to list
      if (selectedNotif?.id === notifId) setSelectedNotif(null)
    } catch { }
  }

  const handleClearAll = async () => {
    try {
      await clearAllNotifications()
      setNotifications([])
      setUnreadCount(0)
      setSelectedNotif(null)
    } catch { }
  }

  const handleNotifAction = (url: string, options?: { openModal?: boolean }) => {
    setNotifOpen(false)
    setSelectedNotif(null)
    // Internal paths use navigate, external URLs open in new tab
    if (url.startsWith('/')) {
      if (options?.openModal && url.startsWith('/article/')) {
        navigate(url, { state: { backgroundLocation: location } })
      } else {
        navigate(url)
      }
    } else {
      if (isSafeExternalUrl(url)) {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    }
  }

  const handleLogout = () => {
    logout()
    setUser(null)
    navigate('/login')
  }

  const toggleLang = () => {
    const next = i18n.language?.startsWith('vi') ? 'en' : 'vi'
    i18n.changeLanguage(next)
  }

  const cycleTheme = () => {
    const order: Array<'light' | 'dark' | 'system'> = ['light', 'dark', 'system']
    const idx = order.indexOf(theme)
    setTheme(order[(idx + 1) % 3])
  }

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor

  const navLink = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-150 ${isActive
      ? 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]'
      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)]'
    }`

  // AI Agent gets a special bordered-chip style to signal it as the hero feature
  const agentNavLink = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all duration-150 border ${isActive
      ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/40'
      : 'text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/25 hover:bg-[var(--color-ai-accent)]/5 hover:border-[var(--color-ai-accent)]/50'
    }`

  // About pill — subtle outlined style for guest discovery
  const aboutNavLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 border ${isActive
      ? 'bg-[var(--color-surface-elevated)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
      : 'border-[var(--color-border)]/50 text-[var(--color-text-tertiary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]/60'
    }`

  return (
    <div className="min-h-dvh bg-[var(--color-surface)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[1000] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--color-surface-card)] focus:text-[var(--color-text-primary)] focus:border focus:border-[var(--color-border)]"
      >
        Skip to main content
      </a>
      {/* Top nav — glassmorphism floating pill */}
      <header className="sticky top-0 z-40 flex items-center justify-center px-3 sm:px-4 pt-2 sm:pt-3 pb-1" style={{ height: '60px' }}>
        <div
          className="flex h-11 sm:h-12 items-center justify-between w-full max-w-screen-xl px-3 sm:px-4 rounded-2xl gap-3 sm:gap-4"
          style={{
            background: 'var(--color-surface-glass)',
            backdropFilter: 'blur(24px) saturate(1.2)',
            WebkitBackdropFilter: 'blur(24px) saturate(1.2)',
            border: '1px solid var(--color-surface-glass-border)',
            boxShadow: 'var(--shadow-nav)',
          }}
        >
          {/* Left: Brand + nav */}
          <div className="flex items-center gap-6 min-w-0">
            <NavLink to="/feeds" className="flex items-center gap-2 group shrink-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex items-center justify-center shadow-sm group-hover:shadow-md group-hover:scale-105 transition-all duration-200">
                <Newspaper className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="font-bold text-sm text-[var(--color-text-primary)] tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
                Duki<span className="text-[var(--color-ai-accent)]">News</span>
              </span>
            </NavLink>
            <nav className="hidden sm:flex items-center gap-0.5" role="navigation" aria-label="Main">
              <NavLink to="/feeds" className={navLink} end>
                <Newspaper className="w-3.5 h-3.5" /> {t('nav.feed')}
              </NavLink>
              <NavLink to="/trends" className={navLink}>
                <TrendingUp className="w-3.5 h-3.5" /> {t('nav.trends')}
              </NavLink>
              <NavLink to="/newsforge" className={navLink} aria-label={t('nav.newsforge')}>
                <PenTool className="w-3.5 h-3.5" /> <span className="hidden md:inline">{t('nav.newsforge')}</span>
              </NavLink>
              {/* Deep Analysis — visible to all; guest gate shown inside the page */}
              <NavLink to="/deep-analysis" className={navLink} aria-label={t('nav.deepAnalysis')}>
                <Microscope className="w-3.5 h-3.5" /> <span className="hidden lg:inline">{t('nav.deepAnalysis')}</span>
              </NavLink>
              {/* About — only for guests; styled as a subtle discovery pill */}
              <NavLink to="/landing" className={aboutNavLinkClass}>
                <Info className="w-3 h-3" /> {t('nav.about')}
              </NavLink>
            </nav>
          </div>

          {/* Right: controls */}
          <div className="flex items-center gap-0.5 shrink-0">
            {/* Unseen count badge — auth only, only outside feed page */}
            {user && unseenCount > 0 && !location.pathname.startsWith('/feeds') && (
              <NavLink
                to="/feeds"
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--color-ai-accent)]/10 hover:bg-[var(--color-ai-accent)]/16 border border-[var(--color-ai-accent)]/25 text-xs font-semibold text-[var(--color-ai-accent)] transition-colors mr-1"
              >
                {unseenCount} {t('nav.newArticles')}
              </NavLink>
            )}
            {/* Language toggle */}
            <button
              onClick={toggleLang}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors cursor-pointer"
              title={i18n.language?.startsWith('vi') ? t('lang.switchToEnglish') : t('lang.switchToVietnamese')}
              aria-label={i18n.language?.startsWith('vi') ? t('lang.switchToEnglish') : t('lang.switchToVietnamese')}
            >
              <Globe className="w-4 h-4" />
            </button>

            {/* Theme toggle */}
            <button
              onClick={cycleTheme}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors cursor-pointer"
              title={`${t('profile.theme')}: ${t(`profile.theme${theme.charAt(0).toUpperCase() + theme.slice(1)}`)}`}
              aria-label={`${t('profile.theme')}: ${t(`profile.theme${theme.charAt(0).toUpperCase() + theme.slice(1)}`)}`}
            >
              <ThemeIcon className="w-4 h-4" />
            </button>

            {/* Notification bell — auth only */}
            {user && <div className="relative" ref={notifRef}>
              <button
                onClick={openNotifications}
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-elevated)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors relative cursor-pointer"
                aria-label={t('notifications.title')}
                aria-haspopup="true"
                aria-expanded={notifOpen}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center bg-[var(--color-trust-low)] text-white text-[10px] font-bold rounded-full leading-none">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            </div>}

            {/* Profile dropdown (auth) / Sign in button (anon) */}
            {user ? (
              <div className="relative ml-1" ref={dropdownRef}>
                <button
                  onClick={() => setProfileOpen(!profileOpen)}
                  className="flex items-center gap-1.5 px-1.5 py-1 rounded-xl hover:bg-[var(--color-surface-elevated)] transition-colors cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--color-ai-accent)]/20 to-[var(--color-ai-accent-dark)]/20 border border-[var(--color-ai-accent)]/20 flex items-center justify-center overflow-hidden">
                    {user?.avatar_url ? (
                      <img src={user.avatar_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <User className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                    )}
                  </div>
                  <ChevronDown className={`w-3 h-3 text-[var(--color-text-tertiary)] hidden sm:block transition-transform ${profileOpen ? 'rotate-180' : ''}`} />
                </button>

                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-[var(--color-surface-card)] border border-[var(--color-border)]/60 rounded-2xl py-1.5 z-50" style={{ boxShadow: 'var(--shadow-elevated)' }}>
                    {/* User header */}
                    <div className="px-3 py-2.5 border-b border-[var(--color-border)]/60 mb-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[var(--color-text-primary)] truncate">{user?.name || t('layout.user')}</p>
                        {user?.plan && user.plan !== 'free' && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wide shrink-0 ${user.plan === 'enterprise'
                            ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                            : 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                            }`}>{user.plan}</span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--color-text-tertiary)] truncate mt-0.5">{user?.email}</p>
                    </div>
                    {/* My Library section */}
                    <div className="px-3 pt-0.5 pb-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)]">{t('nav.myLibrary')}</p>
                    </div>
                    <button
                      onClick={() => { setProfileOpen(false); navigate('/bookmarks') }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    >
                      <Bookmark className="w-4 h-4" /> {t('nav.saved')}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); navigate('/sources') }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    >
                      <Rss className="w-4 h-4" /> {t('nav.sources')}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); navigate('/dashboard') }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    >
                      <BarChart3 className="w-4 h-4" /> {t('nav.dashboard')}
                    </button>
                    {/* Account section */}
                    <div className="border-t border-[var(--color-border)]/60 mt-1 pt-1">
                      <button
                        onClick={() => { setProfileOpen(false); navigate('/profile') }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                      >
                        <Settings className="w-4 h-4" /> {t('nav.profile')}
                      </button>
                      {user?.is_admin && (
                        <button
                          onClick={() => { setProfileOpen(false); navigate('/admin') }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                        >
                          <Shield className="w-4 h-4" /> {t('nav.admin')}
                        </button>
                      )}
                    </div>
                    {/* Sign out */}
                    <div className="border-t border-[var(--color-border)]/60 mt-1">
                      <button
                        onClick={() => { setProfileOpen(false); handleLogout() }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/5 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" /> {t('nav.signout')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <NavLink
                to="/login"
                className="flex items-center gap-1.5 ml-1 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] rounded-xl hover:opacity-90 transition-opacity"
                style={{ boxShadow: '0 2px 10px -2px rgba(99,102,241,0.4)' }}
              >
                {t('nav.signin')}
              </NavLink>
            )}
          </div>
        </div>
      </header>

      {/* ── Floating AI Agent FAB ── */}
      <div className="fixed z-30 right-4 sm:right-6 bottom-24 sm:bottom-8 flex flex-col items-end gap-2.5 fab-enter">
        {/* Desktop discovery tooltip — shows briefly then hides */}
        {agentPulse && !agentModalOpen && (
          <div
            className="hidden sm:flex items-center gap-1.5 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] whitespace-nowrap pointer-events-none select-none"
            style={{ boxShadow: 'var(--shadow-card)' }}
            aria-hidden="true"
          >
            <Sparkles className="w-3 h-3 text-[var(--color-ai-accent)] shrink-0" />
            {t('nav.agentHint')}
          </div>
        )}

        <div className="relative flex items-center justify-center">
          {/* Discovery pulse ring — limited iterations, respects reduced-motion */}
          {agentPulse && !agentModalOpen && (
            <span
              className="absolute -inset-1.5 rounded-full motion-reduce:hidden animate-ping sm:hidden opacity-20 pointer-events-none"
              style={{
                background: 'var(--color-ai-accent)',
                animationDuration: '1.8s',
                animationIterationCount: 4,
              }}
              aria-hidden="true"
            />
          )}

          {/* FAB button — fixed 56px circle on all breakpoints */}
          <button
            onClick={handleAgentOpen}
            className="relative flex items-center justify-center w-14 h-14 rounded-full text-white cursor-pointer hover:scale-105 active:scale-90 transition-all duration-200"
            style={{
              background: 'linear-gradient(135deg, var(--color-ai-accent) 0%, var(--color-ai-accent-dark) 100%)',
              boxShadow: agentModalOpen
                ? '0 4px 16px -4px rgba(99,102,241,0.35)'
                : '0 8px 32px -4px rgba(99,102,241,0.55), 0 4px 12px rgba(0,0,0,0.12)',
            }}
            aria-label={t('nav.agent')}
            aria-expanded={agentModalOpen}
            title={t('nav.agent')}
          >
            <Bot className="w-6 h-6 shrink-0" />
          </button>
        </div>
      </div>

      {/* Agent Chat Modal — lazy loaded only when opened to keep initial bundle lighter */}
      {agentModalOpen && (
        <Suspense fallback={null}>
          <AgentModal isOpen={agentModalOpen} onClose={() => { setAgentModalOpen(false) }} />
        </Suspense>
      )}

      {/* Mobile bottom nav — glass, safe area aware */}
      <nav
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 px-2"
        style={{
          background: 'var(--color-surface-glass)',
          backdropFilter: 'blur(24px) saturate(1.2)',
          WebkitBackdropFilter: 'blur(24px) saturate(1.2)',
          borderTop: '1px solid var(--color-surface-glass-border)',
          paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))',
        }}
        role="navigation"
        aria-label="Mobile navigation"
      >
        <div className="flex justify-around items-center pt-1.5 pb-0.5">
          {(user ? [
            { to: '/feeds', icon: Newspaper, label: t('nav.feed'), end: true },
            { to: '/trends', icon: TrendingUp, label: t('nav.trends') },
            { to: '/newsforge', icon: PenTool, label: t('nav.newsforge') },
            { to: '/deep-analysis', icon: Microscope, label: t('nav.deepAnalysisShort') },
            { to: '/bookmarks', icon: Bookmark, label: t('nav.saved') },
          ] : [
            { to: '/feeds', icon: Newspaper, label: t('nav.feed'), end: true },
            { to: '/trends', icon: TrendingUp, label: t('nav.trends') },
            { to: '/newsforge', icon: PenTool, label: t('nav.newsforge') },
            { to: '/deep-analysis', icon: Microscope, label: t('nav.deepAnalysisShort') },
            { to: '/login', icon: LogOut, label: t('nav.signin') },
          ] as Array<{ to: string; icon: React.ElementType; label: string; end?: boolean }>).map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-w-[44px] min-h-[44px] transition-colors duration-200 active:scale-95 ${isActive ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)]'}`
              }
              aria-label={label}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[56px] text-center leading-tight">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Content area — each page manages its own layout */}
      <main id="main-content" className="pb-16 sm:pb-0">
        <Outlet />
      </main>

      {/* Notification panel — rendered via portal to escape backdrop-filter containing block */}
      {notifOpen && user && createPortal(
        <>
          {/* Mobile backdrop */}
          <div
            className="sm:hidden fixed inset-0 z-[998] bg-black/40"
            style={{ backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)' }}
            onClick={() => setNotifOpen(false)}
            aria-hidden="true"
          />

          {/* Notification panel — bottom sheet on mobile, fixed dropdown on desktop */}
          <div
            ref={notifPanelRef}
            className="fixed inset-x-0 bottom-0 z-[999] flex flex-col rounded-t-2xl overflow-hidden sm:inset-auto sm:bottom-auto sm:right-4 sm:top-[66px] sm:w-[360px] sm:rounded-2xl"
            style={{
              maxHeight: 'calc(100dvh - 80px)',
              background: 'var(--color-surface-card)',
              border: '1px solid rgba(var(--color-border-rgb, 0,0,0), 0.12)',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            {/* Mobile drag handle */}
            <div className="sm:hidden flex-none flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-[var(--color-border)]" />
            </div>

            {selectedNotif ? (
              /* Detail view */
              <>
                <div className="flex items-center gap-2 px-4 py-3.5 sm:py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/50 shrink-0">
                  <button
                    onClick={() => setSelectedNotif(null)}
                    className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    aria-label={t('notifications.back')}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <NotifIcon type={selectedNotif.type} />
                    <span className="text-sm font-semibold text-[var(--color-text-primary)] truncate">{selectedNotif.title}</span>
                  </div>
                  <button
                    onClick={() => setNotifOpen(false)}
                    className="sm:hidden p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] transition-colors cursor-pointer"
                    aria-label={t('common.close')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="overflow-y-auto p-4 space-y-3 flex-1 min-h-0" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
                  {selectedNotif.type !== 'ai_news_digest' && (
                    <>
                      <p className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1.5 flex-wrap">
                        <span className="capitalize font-medium text-[var(--color-text-secondary)]">
                          {t(`notifications.type.${selectedNotif.type}`, { defaultValue: selectedNotif.type?.replace(/_/g, ' ') })}
                        </span>
                        <span>·</span>
                        <span>{notifTimeAgo(selectedNotif.created_at, t)}</span>
                      </p>
                      <p className="text-sm text-[var(--color-text-primary)] whitespace-pre-wrap leading-relaxed">{selectedNotif.body}</p>
                    </>
                  )}
                  {selectedNotif.type === 'ai_news_digest' && Array.isArray(selectedNotif.metadata?.articles) && selectedNotif.metadata.articles.length > 0 && (
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/40 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-tertiary)] mb-2">
                        {t('notifications.digestArticles')}
                      </p>
                      <div className="space-y-1.5">
                        {selectedNotif.metadata.articles.slice(0, 5).map((item: any, idx: number) => (
                          <button
                            key={`${item.id || idx}`}
                            onClick={() => handleNotifAction(item.url || `/article/${item.id}`, { openModal: true })}
                            className="w-full text-left rounded-lg px-2.5 py-2 hover:bg-[var(--color-surface)] transition-colors"
                          >
                            <p className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2">
                              {idx + 1}. {item.title}
                            </p>
                            {item.source_name && (
                              <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5 line-clamp-1">
                                {item.source_name}
                              </p>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      onClick={() => handleDismissNotif(selectedNotif.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10 px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> {t('layout.dismiss')}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              /* List view */
              <>
                <div className="flex items-center justify-between px-4 py-3.5 sm:py-3 border-b border-[var(--color-border)] shrink-0 bg-[var(--color-surface)]/50">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[var(--color-ai-accent)]" />
                    <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('notifications.title')}</span>
                    {unreadCount > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--color-ai-accent)] text-white min-w-[18px] text-center">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    {unreadCount > 0 && (
                      <button onClick={handleMarkAllRead} className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors cursor-pointer whitespace-nowrap">
                        {t('notifications.markAllRead')}
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button onClick={handleClearAll} className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors cursor-pointer whitespace-nowrap">
                        {t('layout.clearAll')}
                      </button>
                    )}
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="sm:hidden p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] transition-colors cursor-pointer -mr-1"
                      aria-label={t('common.close')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="overflow-y-auto flex-1 min-h-0" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>

                  {/* Topic Suggestions Card */}
                  {suggestionsVisible && suggestedTopics.length > 0 && (
                    <div className="mx-3 mt-3 mb-1 p-3 rounded-xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-br from-[var(--color-ai-accent)]/5 to-transparent">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                          <span className="text-xs font-semibold text-[var(--color-text-primary)]">{t('notifications.suggestedTopics')}</span>
                        </div>
                        <button
                          onClick={handleDismissSuggestions}
                          className="!text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors cursor-pointer"
                        >
                          {t('notifications.dismissSuggestions')}
                        </button>
                      </div>
                      <p className="text-[11px] text-[var(--color-text-tertiary)] mb-2.5">{t('notifications.suggestedTopicsDesc')}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {suggestedTopics.map(({ topic, read_count }) => {
                          const added = addedTopics.has(topic)
                          return (
                            <button
                              key={topic}
                              onClick={() => !added && handleAddSuggestedTopic(topic)}
                              disabled={added}
                              className={`inline-flex items-center gap-1 !text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${added
                                ? 'border-[var(--color-trust-high)]/30 bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)] cursor-default'
                                : 'border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-accent)]/6 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/15'
                                }`}
                            >
                              {added ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              {topic}
                              <span className="text-[10px] opacity-50">{read_count}×</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {notifications.length === 0 && !(suggestionsVisible && suggestedTopics.length > 0) ? (
                    <div className="px-4 py-12 text-center">
                      <div className="w-12 h-12 rounded-full bg-[var(--color-surface)] flex items-center justify-center mx-auto mb-3">
                        <Bell className="w-6 h-6 text-[var(--color-text-tertiary)]" />
                      </div>
                      <p className="text-sm font-medium text-[var(--color-text-secondary)]">{t('notifications.empty')}</p>
                      <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('notifications.emptyHint')}</p>
                    </div>
                  ) : (
                    // Sort: unread first by relevance type, then by date
                    [...notifications]
                      .sort((a, b) => {
                        // Priority: breaking_news > ai_news_digest > usage_warning > others
                        const priority: Record<string, number> = { breaking_news: 4, ai_news_digest: 3, usage_warning: 2, plan_update: 1 }
                        if (!a.is_read && b.is_read) return -1
                        if (a.is_read && !b.is_read) return 1
                        const ap = priority[a.type] ?? 0
                        const bp = priority[b.type] ?? 0
                        if (ap !== bp) return bp - ap
                        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                      })
                      .map((notif) => (
                        <button
                          key={notif.id}
                          onClick={() => handleNotifClick(notif)}
                          className={`group w-full text-left px-4 py-3.5 sm:py-3 border-b border-[var(--color-border)]/60 hover:bg-[var(--color-surface)] transition-colors last:border-0 cursor-pointer ${!notif.is_read ? 'bg-[var(--color-ai-accent)]/[0.04]' : ''}`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 shrink-0">
                              <NotifIcon type={notif.type} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <p className={`text-sm leading-snug line-clamp-1 ${!notif.is_read ? 'font-semibold text-[var(--color-text-primary)]' : 'font-medium text-[var(--color-text-secondary)]'}`}>
                                  {notif.title}
                                </p>
                                <span className="text-[10px] text-[var(--color-text-tertiary)] shrink-0 mt-0.5">{notifTimeAgo(notif.created_at, t)}</span>
                              </div>
                              {notif.body && (
                                <p className="text-xs text-[var(--color-text-tertiary)] line-clamp-2 mt-0.5 leading-relaxed">{notif.body}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0 ml-1">
                              {!notif.is_read && (
                                <span className="w-2 h-2 rounded-full bg-[var(--color-ai-accent)] shrink-0" />
                              )}
                              <button
                                onClick={(e) => handleDismissNotif(notif.id, e)}
                                className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                                title={t('layout.dismiss')}
                                aria-label={t('layout.dismiss')}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </button>
                      ))
                  )}
                </div>
              </>
            )}
          </div>
        </>,
        document.body
      )}

    </div>
  )
}
