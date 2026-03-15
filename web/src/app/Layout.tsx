import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useState, useRef, useEffect } from 'react'
import { useAuthStore } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'
import { logout, getUnreadNotificationCount, getNotifications, markAllNotificationsRead, markNotificationRead, deleteNotification, clearAllNotifications, getUnseenCount } from '../lib/api'
import { useTranslation } from 'react-i18next'
import { Newspaper, Rss, LogOut, Bookmark, User, Shield, ChevronDown, Settings, Sun, Moon, Monitor, Globe, Bell, Zap, AlertTriangle, TrendingUp, Gift, Star, RotateCcw, ArrowLeft, X, Trash2, Bot, BarChart3, PenTool } from 'lucide-react'
// FeedbackWidget moved to ProfilePage

function notifTimeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function NotifIcon({ type }: { type: string }) {
  const cfg: Record<string, { icon: React.ReactNode; bg: string; color: string }> = {
    ai_news_digest: { icon: <Zap className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-ai-accent)]/10', color: 'text-[var(--color-ai-accent)]' },
    breaking_news: { icon: <TrendingUp className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-low)]/10', color: 'text-[var(--color-trust-low)]' },
    usage_warning: { icon: <AlertTriangle className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-mid)]/10', color: 'text-[var(--color-trust-mid)]' },
    plan_update: { icon: <Gift className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-trust-high)]/10', color: 'text-[var(--color-trust-high)]' },
    welcome: { icon: <Star className="w-3.5 h-3.5" />, bg: 'bg-yellow-400/10', color: 'text-yellow-500' },
    streak: { icon: <Star className="w-3.5 h-3.5" />, bg: 'bg-orange-400/10', color: 'text-orange-500' },
    re_engagement: { icon: <RotateCcw className="w-3.5 h-3.5" />, bg: 'bg-purple-400/10', color: 'text-purple-500' },
  }
  const c = cfg[type] ?? { icon: <Bell className="w-3.5 h-3.5" />, bg: 'bg-[var(--color-surface)]', color: 'text-[var(--color-text-tertiary)]' }
  return (
    <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${c.bg} ${c.color}`}>
      {c.icon}
    </div>
  )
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
  const dropdownRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProfileOpen(false)
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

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

  const openNotifications = async () => {
    setNotifOpen(!notifOpen)
    if (!notifOpen) {
      try {
        const data = await getNotifications(10, 0)
        setNotifications(Array.isArray(data) ? data : [])
      } catch { }
    }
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

  const handleNotifAction = (url: string) => {
    setNotifOpen(false)
    setSelectedNotif(null)
    // Internal paths use navigate, external URLs open in new tab
    if (url.startsWith('/')) {
      navigate(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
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

  return (
    <div className="min-h-screen bg-[var(--color-surface)]">
      {/* Top nav */}
      <header className="sticky top-0 z-40 bg-[var(--color-surface-card)]/80 backdrop-blur-xl border-b border-[var(--color-border)]/60" style={{ boxShadow: 'var(--shadow-nav)' }}>
        <div className="px-4 sm:px-6">
          <div className="flex h-14 items-center justify-between">
            {/* Left: Brand + nav */}
            <div className="flex items-center gap-8">
              <NavLink to="/feeds" className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--color-ai-accent)] to-blue-600 flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow">
                  <Newspaper className="w-4 h-4 text-white" />
                </div>
                <span className="font-bold text-base text-[var(--color-text-primary)] tracking-tight">
                  Duki<span className="text-[var(--color-ai-accent)]">News</span>
                </span>
              </NavLink>
              <nav className="hidden sm:flex items-center gap-1" role="navigation" aria-label="Main">
                <NavLink to="/feeds" className={navLink} end>
                  <Newspaper className="w-4 h-4" /> {t('nav.feed')}
                </NavLink>
                <NavLink to="/trends" className={navLink}>
                  <TrendingUp className="w-4 h-4" /> {t('nav.trends')}
                </NavLink>
                {user && (
                  <NavLink to="/agent" className={agentNavLink}>
                    <Bot className="w-4 h-4" /> {t('nav.agent')}
                  </NavLink>
                )}
                {user && (
                  <NavLink to="/newsforge" className={navLink}>
                    <PenTool className="w-4 h-4" /> {t('nav.newsforge')}
                  </NavLink>
                )}
                {!user && (
                  <NavLink to="/landing" className={navLink}>
                    <Zap className="w-4 h-4" /> About
                  </NavLink>
                )}
              </nav>
            </div>

            {/* Right: controls */}
            <div className="flex items-center gap-1">
              {/* Unseen count badge — auth only, only outside feed page */}
              {user && unseenCount > 0 && !location.pathname.startsWith('/feeds') && (
                <NavLink
                  to="/feeds"
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--color-ai-accent)]/8 hover:bg-[var(--color-ai-accent)]/14 border border-[var(--color-ai-accent)]/20 text-xs font-semibold text-[var(--color-ai-accent)] transition-colors mr-1"
                >
                  <Zap className="w-3 h-3" />
                  {unseenCount > 99 ? '99+' : unseenCount} {t('nav.unseen')}
                </NavLink>
              )}
              {/* Language toggle */}
              <button
                onClick={toggleLang}
                className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
                title={i18n.language?.startsWith('vi') ? 'English' : 'Tiếng Việt'}
              >
                <Globe className="w-4 h-4" />
              </button>

              {/* Theme toggle */}
              <button
                onClick={cycleTheme}
                className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
                title={`${t('profile.theme')}: ${t(`profile.theme${theme.charAt(0).toUpperCase() + theme.slice(1)}`)}`}
              >
                <ThemeIcon className="w-4 h-4" />
              </button>

              {/* Notification bell — auth only */}
              {user && <div className="relative" ref={notifRef}>
                <button
                  onClick={openNotifications}
                  className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors relative"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 bg-[var(--color-trust-low)] rounded-full" />
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-1 w-[360px] bg-[var(--color-surface-card)] border border-[var(--color-border)]/60 rounded-2xl z-50 overflow-hidden flex flex-col" style={{ maxHeight: '480px', boxShadow: 'var(--shadow-elevated)' }}>
                    {selectedNotif ? (
                      /* Detail view */
                      <>
                        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/50 shrink-0">
                          <button
                            onClick={() => setSelectedNotif(null)}
                            className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors"
                            aria-label="Back to notifications"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <NotifIcon type={selectedNotif.type} />
                            <span className="text-sm font-semibold text-[var(--color-text-primary)] truncate">{selectedNotif.title}</span>
                          </div>
                        </div>
                        <div className="overflow-y-auto p-4 space-y-3 flex-1">
                          <p className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1">
                            <span className="capitalize font-medium text-[var(--color-text-secondary)]">{selectedNotif.type?.replace(/_/g, ' ')}</span>
                            <span>·</span>
                            <span>{notifTimeAgo(selectedNotif.created_at)}</span>
                          </p>
                          <p className="text-sm text-[var(--color-text-primary)] whitespace-pre-wrap leading-relaxed">{selectedNotif.body}</p>
                          <div className="flex items-center gap-2 mt-2">
                            {selectedNotif.action_url && (
                              <button
                                onClick={() => handleNotifAction(selectedNotif.action_url)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/90 px-3 py-1.5 rounded-lg transition-colors"
                              >
                                View details &rarr;
                              </button>
                            )}
                            <button
                              onClick={() => handleDismissNotif(selectedNotif.id)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10 px-3 py-1.5 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-3 h-3" /> {t('layout.dismiss')}
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      /* List view */
                      <>
                        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)] shrink-0 bg-[var(--color-surface)]/50">
                          <div className="flex items-center gap-2">
                            <Bell className="w-4 h-4 text-[var(--color-ai-accent)]" />
                            <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('notifications.title')}</span>
                            {unreadCount > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--color-ai-accent)] text-white min-w-[18px] text-center">
                                {unreadCount > 99 ? '99+' : unreadCount}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {unreadCount > 0 && (
                              <button onClick={handleMarkAllRead} className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors">
                                {t('notifications.markAllRead')}
                              </button>
                            )}
                            {notifications.length > 0 && (
                              <button onClick={handleClearAll} className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors">
                                {t('layout.clearAll')}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="overflow-y-auto flex-1">
                          {notifications.length === 0 ? (
                            <div className="px-4 py-10 text-center">
                              <div className="w-10 h-10 rounded-full bg-[var(--color-surface)] flex items-center justify-center mx-auto mb-3">
                                <Bell className="w-5 h-5 text-[var(--color-text-tertiary)]" />
                              </div>
                              <p className="text-sm text-[var(--color-text-tertiary)]">{t('notifications.empty')}</p>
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
                                  className={`group w-full text-left px-4 py-3 border-b border-[var(--color-border)]/60 hover:bg-[var(--color-surface)] transition-colors last:border-0 ${!notif.is_read ? 'bg-[var(--color-ai-accent)]/[0.04]' : ''}`}
                                >
                                  <div className="flex items-start gap-3">
                                    <div className="mt-0.5">
                                      <NotifIcon type={notif.type} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-start justify-between gap-2">
                                        <p className={`text-sm leading-snug line-clamp-1 ${!notif.is_read ? 'font-semibold text-[var(--color-text-primary)]' : 'font-medium text-[var(--color-text-secondary)]'}`}>
                                          {notif.title}
                                        </p>
                                        <span className="text-[10px] text-[var(--color-text-tertiary)] shrink-0 mt-0.5">{notifTimeAgo(notif.created_at)}</span>
                                      </div>
                                      {notif.body && (
                                        <p className="text-xs text-[var(--color-text-tertiary)] line-clamp-2 mt-0.5 leading-relaxed">{notif.body}</p>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {!notif.is_read && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]" />
                                      )}
                                      <button
                                        onClick={(e) => handleDismissNotif(notif.id, e)}
                                        className="p-1 rounded hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-colors opacity-0 group-hover:opacity-100"
                                        title={t('layout.dismiss')}
                                      >
                                        <X className="w-3 h-3" />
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
                )}
              </div>}

              {/* Profile dropdown (auth) / Sign in button (anon) (auth) / Sign in button (anon) */}
              {user ? (
                <div className="relative" ref={dropdownRef}>
                  <button
                    onClick={() => setProfileOpen(!profileOpen)}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--color-surface)] transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center overflow-hidden">
                      {user?.avatar_url ? (
                        <img src={user.avatar_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <User className="w-4 h-4 text-[var(--color-ai-accent)]" />
                      )}
                    </div>
                    <span className="text-sm text-[var(--color-text-secondary)] hidden sm:block max-w-[120px] truncate">
                      {user?.name || user?.email}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-[var(--color-text-tertiary)] hidden sm:block transition-transform ${profileOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {profileOpen && (
                    <div className="absolute right-0 mt-1 w-56 bg-[var(--color-surface-card)] border border-[var(--color-border)]/60 rounded-xl py-1.5 z-50" style={{ boxShadow: 'var(--shadow-elevated)' }}>
                      {/* User header */}
                      <div className="px-3 py-2.5 border-b border-[var(--color-border)]/60 mb-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-[var(--color-text-primary)] truncate">{user?.name || t('layout.user')}</p>
                          {user?.plan && user.plan !== 'free' && (
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wide shrink-0 ${user.plan === 'enterprise'
                                ? 'bg-orange-500/10 text-orange-500'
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
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors"
                      >
                        <Bookmark className="w-4 h-4" /> {t('nav.saved')}
                      </button>
                      <button
                        onClick={() => { setProfileOpen(false); navigate('/sources') }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors"
                      >
                        <Rss className="w-4 h-4" /> {t('nav.sources')}
                      </button>
                      <button
                        onClick={() => { setProfileOpen(false); navigate('/dashboard') }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors"
                      >
                        <BarChart3 className="w-4 h-4" /> {t('nav.dashboard')}
                      </button>
                      {/* Account section */}
                      <div className="border-t border-[var(--color-border)]/60 mt-1 pt-1">
                        <button
                          onClick={() => { setProfileOpen(false); navigate('/profile') }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors"
                        >
                          <Settings className="w-4 h-4" /> {t('nav.profile')}
                        </button>
                        {user?.is_admin && (
                          <button
                            onClick={() => { setProfileOpen(false); navigate('/admin') }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-colors"
                          >
                            <Shield className="w-4 h-4" /> {t('nav.admin')}
                          </button>
                        )}
                      </div>
                      {/* Sign out */}
                      <div className="border-t border-[var(--color-border)]/60 mt-1">
                        <button
                          onClick={() => { setProfileOpen(false); handleLogout() }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/5 transition-colors"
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
                  className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg hover:opacity-90 transition-opacity"
                >
                  <LogOut className="w-4 h-4 rotate-180" /> Sign in
                </NavLink>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Floating AI Agent button — desktop bottom-right, above mobile nav */}
      {user && !location.pathname.startsWith('/agent') && (
        <button
          onClick={() => navigate('/agent')}
          className="fixed bottom-20 right-4 sm:bottom-6 sm:right-6 z-30 w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--color-ai-accent)] to-blue-600 text-white flex items-center justify-center shadow-lg hover:opacity-90 hover:scale-105 transition-all duration-200"
          style={{ boxShadow: '0 4px 20px -4px rgba(37,99,235,0.5)' }}
          aria-label={t('nav.agent')}
          title={t('nav.agent')}
        >
          <Bot className="w-5 h-5" />
        </button>
      )}

      {/* Mobile bottom nav */}
      <nav
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--color-surface-card)]/95 backdrop-blur-sm border-t border-[var(--color-border)] px-2 pb-safe"
        role="navigation"
        aria-label="Mobile navigation"
      >
        <div className="flex justify-around py-1 items-end">
          {(user ? [
            { to: '/feeds', icon: Newspaper, label: t('nav.feed'), end: true, featured: false },
            { to: '/trends', icon: TrendingUp, label: t('nav.trends'), featured: false },
            { to: '/agent', icon: Bot, label: t('nav.agent'), featured: true },
            { to: '/bookmarks', icon: Bookmark, label: t('nav.saved'), featured: false },
            { to: '/profile', icon: Settings, label: t('nav.settings'), featured: false },
          ] : [
            { to: '/feeds', icon: Newspaper, label: t('nav.feed'), end: true, featured: false },
            { to: '/trends', icon: TrendingUp, label: t('nav.trends'), featured: false },
            { to: '/agent', icon: Bot, label: t('nav.agent'), featured: true },
            { to: '/landing', icon: Zap, label: 'About', featured: false },
            { to: '/login', icon: LogOut, label: 'Sign in', featured: false },
          ] as Array<{ to: string; icon: React.ElementType; label: string; end?: boolean; featured: boolean }>).map(({ to, icon: Icon, label, end, featured }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                featured
                  ? `flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold min-w-[52px] min-h-[52px] rounded-lg transition-all duration-150 ${isActive ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-ai-accent)]/80'
                  }`
                  : `flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-w-[48px] min-h-[48px] rounded-lg transition-colors duration-150 ${isActive ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)]'
                  }`
              }
              aria-label={label}
            >
              {featured ? (
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-gradient-to-br from-[var(--color-ai-accent)] to-blue-600 shadow-md mb-0.5" style={{ boxShadow: '0 4px 14px -4px rgba(37,99,235,0.45)' }}>
                  <Icon className="w-[18px] h-[18px] text-white" />
                </div>
              ) : (
                <Icon className="w-5 h-5" />
              )}
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Content area — full-width, no padding; each page manages its own layout */}
      <main className="pb-16 sm:pb-0">
        <Outlet />
      </main>

    </div>
  )
}
