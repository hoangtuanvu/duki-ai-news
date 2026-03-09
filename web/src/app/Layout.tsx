import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useState, useRef, useEffect } from 'react'
import { useAuthStore } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'
import { logout, getUnreadNotificationCount, getNotifications, markAllNotificationsRead, markNotificationRead } from '../lib/api'
import { useTranslation } from 'react-i18next'
import { Newspaper, Rss, PenTool, LogOut, Bookmark, User, Shield, ChevronDown, Settings, Sun, Moon, Monitor, Globe, Bell } from 'lucide-react'

export default function Layout() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const { theme, setTheme } = useThemeStore()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [profileOpen, setProfileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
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

  // Poll unread count
  useEffect(() => {
    const load = () => getUnreadNotificationCount().then(setUnreadCount).catch(() => { })
    load()
    const interval = setInterval(load, 60000)
    return () => clearInterval(interval)
  }, [])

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

  return (
    <div className="min-h-screen bg-[var(--color-surface)]">
      {/* Top nav */}
      <header className="sticky top-0 z-40 bg-[var(--color-surface-card)]/95 backdrop-blur-sm border-b border-[var(--color-border)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex h-14 items-center justify-between">
            {/* Left: Brand + nav */}
            <div className="flex items-center gap-8">
              <NavLink to="/" className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-[var(--color-ai-accent)] flex items-center justify-center shadow-sm">
                  <Newspaper className="w-4 h-4 text-white" />
                </div>
                <span className="font-bold text-base text-[var(--color-text-primary)] tracking-tight">
                  Duki<span className="text-[var(--color-ai-accent)]">News</span>
                </span>
              </NavLink>
              <nav className="hidden sm:flex items-center gap-0.5" role="navigation" aria-label="Main">
                <NavLink to="/" className={navLink} end>
                  <Newspaper className="w-4 h-4" /> {t('nav.feed')}
                </NavLink>
                <NavLink to="/sources" className={navLink}>
                  <Rss className="w-4 h-4" /> {t('nav.sources')}
                </NavLink>
                <NavLink to="/bookmarks" className={navLink}>
                  <Bookmark className="w-4 h-4" /> {t('nav.saved')}
                </NavLink>
                <NavLink to="/newsforge" className={navLink}>
                  <PenTool className="w-4 h-4" /> {t('nav.newsforge')}
                </NavLink>
                {user?.is_admin && (
                  <NavLink to="/admin" className={navLink}>
                    <Shield className="w-4 h-4" /> {t('nav.admin')}
                  </NavLink>
                )}
              </nav>
            </div>

            {/* Right: controls */}
            <div className="flex items-center gap-1">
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

              {/* Notification bell */}
              <div className="relative" ref={notifRef}>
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
                  <div className="absolute right-0 mt-1 w-80 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-lg z-50 max-h-96 overflow-hidden flex flex-col">
                    {selectedNotif ? (
                      /* Detail view */
                      <>
                        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-[var(--color-border)]">
                          <button
                            onClick={() => setSelectedNotif(null)}
                            className="p-1 rounded hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] transition-colors"
                            aria-label="Back to notifications"
                          >
                            &#8592;
                          </button>
                          <span className="text-sm font-semibold text-[var(--color-text-primary)] flex-1 truncate">{selectedNotif.title}</span>
                        </div>
                        <div className="overflow-y-auto p-4 space-y-3">
                          <p className="text-xs text-[var(--color-text-tertiary)]">
                            {new Date(selectedNotif.created_at).toLocaleString()}
                          </p>
                          <p className="text-sm text-[var(--color-text-primary)] whitespace-pre-wrap leading-relaxed">{selectedNotif.body}</p>
                          {selectedNotif.action_url && (
                            <a
                              href={selectedNotif.action_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-block text-xs text-[var(--color-ai-accent)] hover:underline mt-1"
                            >
                              View details &rarr;
                            </a>
                          )}
                        </div>
                      </>
                    ) : (
                      /* List view */
                      <>
                        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)] shrink-0">
                          <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('notifications.title')}</span>
                          {unreadCount > 0 && (
                            <button onClick={handleMarkAllRead} className="text-xs text-[var(--color-ai-accent)] hover:underline">
                              {t('notifications.markAllRead')}
                            </button>
                          )}
                        </div>
                        <div className="overflow-y-auto max-h-72">
                          {notifications.length === 0 ? (
                            <div className="px-4 py-8 text-center text-sm text-[var(--color-text-tertiary)]">
                              {t('notifications.empty')}
                            </div>
                          ) : (
                            notifications.map((notif) => (
                              <button
                                key={notif.id}
                                onClick={() => handleNotifClick(notif)}
                                className={`w-full text-left px-4 py-3 border-b border-[var(--color-border)] hover:bg-[var(--color-surface)] transition-colors ${!notif.is_read ? 'bg-[var(--color-ai-accent)]/[0.03]' : ''
                                  }`}
                              >
                                <div className="flex items-start gap-2">
                                  {!notif.is_read && <span className="w-2 h-2 mt-1.5 bg-[var(--color-ai-accent)] rounded-full shrink-0" />}
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">{notif.title}</p>
                                    <p className="text-xs text-[var(--color-text-tertiary)] line-clamp-2 mt-0.5">{notif.body}</p>
                                    <p className="text-[10px] text-[var(--color-text-tertiary)] mt-1">
                                      {new Date(notif.created_at).toLocaleString()}
                                    </p>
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
              </div>

              {/* Profile dropdown */}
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
                  <div className="absolute right-0 mt-1 w-48 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-lg py-1 z-50">
                    <div className="px-3 py-2 border-b border-[var(--color-border)]">
                      <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">{user?.name || 'User'}</p>
                      <p className="text-xs text-[var(--color-text-tertiary)] truncate">{user?.email}</p>
                    </div>
                    <button
                      onClick={() => { setProfileOpen(false); navigate('/profile') }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                    >
                      <Settings className="w-4 h-4" /> {t('nav.profile')}
                    </button>
                    {user?.is_admin && (
                      <button
                        onClick={() => { setProfileOpen(false); navigate('/admin') }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                      >
                        <Shield className="w-4 h-4" /> {t('nav.admin')}
                      </button>
                    )}
                    <div className="border-t border-[var(--color-border)] mt-1">
                      <button
                        onClick={() => { setProfileOpen(false); handleLogout() }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-[var(--color-trust-low)] hover:bg-[var(--color-surface)] transition-colors"
                      >
                        <LogOut className="w-4 h-4" /> {t('nav.signout')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile bottom nav */}
      <nav
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--color-surface-card)]/95 backdrop-blur-sm border-t border-[var(--color-border)] px-2 pb-safe"
        role="navigation"
        aria-label="Mobile navigation"
      >
        <div className="flex justify-around py-1.5">
          {[
            { to: '/', icon: Newspaper, label: t('nav.feed'), end: true },
            { to: '/sources', icon: Rss, label: t('nav.sources') },
            { to: '/bookmarks', icon: Bookmark, label: t('nav.saved') },
            { to: '/newsforge', icon: PenTool, label: 'Forge' },
            { to: '/profile', icon: Settings, label: t('nav.settings') },
          ].map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-w-[48px] min-h-[48px] rounded-lg transition-colors duration-150 ${isActive ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)]'
                }`
              }
              aria-label={label}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Content area */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-8">
        <Outlet />
      </main>
    </div>
  )
}
