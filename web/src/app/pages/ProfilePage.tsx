import { useEffect, useState, useMemo } from 'react'
import { Link, useSearchParams, useNavigate, useLocation } from 'react-router-dom'
import { getPreferences, updatePreferences, getSources, getAiUsage, updateProfile, changePassword, resendVerification, updateProfileFull, getMe, setStoredUser, deleteAccount, logout } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useThemeStore } from '../../store/themeStore'
import { useTranslation } from 'react-i18next'
import {
  User, Plus, X, Loader2, Shield, Tag, Rss, Check, Settings, Crown,
  Zap, Mail, Sparkles, BarChart3, Sun, Moon, Monitor, Globe,
  Lock, CheckCircle2, AlertCircle, Trash2, AlertTriangle
} from 'lucide-react'
import ReadingPreferencesPanel from '../components/ReadingPreferencesPanel'
import FeedbackWidget from '../components/FeedbackWidget'

interface Preferences {
  preferred_topics: string[]
  blocked_topics: string[]
  preferred_source_ids: string[]
  blocked_source_ids: string[]
  personalization_enabled: boolean
  min_trust_score: number
  prefer_streaming: boolean
}

interface SourceOption {
  id: string
  name: string | null
  url: string
}

interface UsageInfo {
  credits_balance: number
  ai_used: number
  qa_used: number
  credit_costs: Record<string, number>
  resets_at: string | null
}

const SUGGESTED_TOPICS = [
  'AI', 'Machine Learning', 'Robotics', 'Healthcare', 'Finance',
  'Climate', 'Science', 'Technology', 'Business', 'Education',
  'Security', 'Space', 'Energy', 'Politics', 'Startups',
]

export default function ProfilePage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const { theme, setTheme } = useThemeStore()
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [sources, setSources] = useState<SourceOption[]>([])
  const [usage, setUsage] = useState<UsageInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [newTopic, setNewTopic] = useState('')
  const [newBlockedTopic, setNewBlockedTopic] = useState('')
  const [editName, setEditName] = useState('')
  const [editingProfile, setEditingProfile] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [changingPassword, setChangingPassword] = useState(false)
  const [resendingVerification, setResendingVerification] = useState(false)
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null)
  const [searchParams] = useSearchParams()
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [showDeleteSection, setShowDeleteSection] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  // Derive active tab from URL path: /profile/preferences → 'preferences', /profile/plan → 'plan', else 'profile'
  const activeTab = useMemo((): 'profile' | 'preferences' | 'plan' => {
    if (location.pathname.endsWith('/preferences')) return 'preferences'
    if (location.pathname.endsWith('/plan')) return 'plan'
    return 'profile'
  }, [location.pathname])

  useEffect(() => {
    // Backward-compat: if redirected from checkout (?tab=plan), navigate to sub-path
    const tabParam = searchParams.get('tab')
    if (tabParam === 'plan') navigate('/profile/plan', { replace: true })

    Promise.all([
      getPreferences(),
      getSources().catch(() => []),
      getAiUsage().catch(() => null),
      // Always refresh user from server to pick up plan changes after checkout redirect
      getMe().catch(() => null),
    ]).then(([p, s, u, freshUser]) => {
      setPrefs(p)
      setSources(s.map((src: any) => ({ id: src.id, name: src.name, url: src.url })))
      setUsage(u)
      // Update user store + localStorage with latest server data
      if (freshUser) {
        setUser(freshUser)
        setStoredUser(freshUser)
      }
      setEditName(freshUser?.name || user?.name || '')
    }).finally(() => setLoading(false))
  }, [])

  const save = async (updates: Partial<Preferences>) => {
    setSaving(true)
    setSaved(false)
    try {
      const updated = await updatePreferences(updates)
      setPrefs(updated)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  const saveProfile = async () => {
    if (!editName.trim()) return
    try {
      const updated = await updateProfile({ name: editName.trim() })
      setUser({ ...user!, ...updated })
      setEditingProfile(false)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch { }
  }

  const addTopic = (topic: string) => {
    if (!prefs || !topic.trim()) return
    const trimmed = topic.trim()
    if (prefs.preferred_topics.includes(trimmed)) return
    save({ preferred_topics: [...prefs.preferred_topics, trimmed] })
    setNewTopic('')
  }

  const removeTopic = (topic: string) => {
    if (!prefs) return
    save({ preferred_topics: prefs.preferred_topics.filter((tp) => tp !== topic) })
  }

  const addBlockedTopic = (topic: string) => {
    if (!prefs || !topic.trim()) return
    const trimmed = topic.trim()
    if (prefs.blocked_topics.includes(trimmed)) return
    save({ blocked_topics: [...prefs.blocked_topics, trimmed] })
    setNewBlockedTopic('')
  }

  const removeBlockedTopic = (topic: string) => {
    if (!prefs) return
    save({ blocked_topics: prefs.blocked_topics.filter((tp) => tp !== topic) })
  }

  const toggleBlockedSource = (sourceId: string) => {
    if (!prefs) return
    const blocked = prefs.blocked_source_ids.includes(sourceId)
      ? prefs.blocked_source_ids.filter((id) => id !== sourceId)
      : [...prefs.blocked_source_ids, sourceId]
    save({ blocked_source_ids: blocked })
  }

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || newPassword.length < 8) return
    setChangingPassword(true)
    setPasswordMsg(null)
    try {
      await changePassword(currentPassword, newPassword)
      setPasswordMsg({ type: 'success', text: t('common.saved') })
      setCurrentPassword('')
      setNewPassword('')
    } catch (err: any) {
      setPasswordMsg({ type: 'error', text: err?.response?.data?.detail || t('common.error') })
    } finally {
      setChangingPassword(false)
    }
  }

  const handleResendVerification = async () => {
    setResendingVerification(true)
    setVerificationMsg(null)
    try {
      await resendVerification()
      setVerificationMsg(t('common.success'))
    } catch {
      setVerificationMsg(t('common.error'))
    } finally {
      setResendingVerification(false)
    }
  }

  const handleLanguageChange = (lang: string) => {
    i18n.changeLanguage(lang)
    updateProfileFull({ locale: lang }).catch(() => { })
  }

  const handleThemeChange = (newTheme: 'light' | 'dark' | 'system') => {
    setTheme(newTheme)
    updateProfileFull({ theme: newTheme }).catch(() => { })
  }

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== 'DELETE') return
    setDeletingAccount(true)
    try {
      await deleteAccount()
      logout()
      navigate('/login')
    } catch {
      setDeletingAccount(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--color-text-tertiary)]" />
      </div>
    )
  }

  const availableSuggestions = prefs
    ? SUGGESTED_TOPICS.filter((tp) => !prefs.preferred_topics.includes(tp) && !prefs.blocked_topics.includes(tp))
    : []

  return (
    <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)]">
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
      {/* Page header — aligned with Feed/Trends pattern */}
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 rounded-xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
          <User className="w-5 h-5 text-[var(--color-ai-accent)]" />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('profile.title')}</h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-0.5">{t('profile.subtitle')}</p>
        </div>
        {saved && (
          <span className="text-xs font-medium text-[var(--color-trust-high)] flex items-center gap-1 shrink-0">
            <Check className="w-3.5 h-3.5" /> {t('common.saved')}
          </span>
        )}
      </div>

      {/* Tab navigation — links to sub-paths */}
      <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-xl w-fit mb-6">
        {[
          { key: 'profile' as const, path: '/profile/account', label: t('profile.account'), icon: User },
          { key: 'preferences' as const, path: '/profile/preferences', label: t('profile.preferences'), icon: Settings },
          { key: 'plan' as const, path: '/profile/plan', label: t('profile.planUsage'), icon: Crown },
        ].map(({ key, path, label, icon: Icon }) => (
          <Link
            key={key}
            to={path}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-all duration-150 min-h-[36px] no-underline ${activeTab === key
                ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
              }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </Link>
        ))}
      </div>

      {/* ── ACCOUNT TAB ── */}
      {activeTab === 'profile' && (
        <div className="space-y-4">
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <div className="flex items-center gap-4 mb-4">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt="" className="w-16 h-16 rounded-full object-cover" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                  <User className="w-8 h-8 text-[var(--color-ai-accent)]" />
                </div>
              )}
              <div>
                <h2 className="font-semibold text-lg text-[var(--color-text-primary)]">
                  {user?.name || t('profile.anonymous')}
                </h2>
                <span className="text-sm text-[var(--color-text-tertiary)] flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> {user?.email}
                </span>
                {user?.auth_provider === 'google' && (
                  <span className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1 mt-0.5">
                    <Globe className="w-3 h-3" /> {t('profile.googleAccount')}
                  </span>
                )}
              </div>
            </div>

            {editingProfile ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveProfile()}
                  placeholder={t('profile.namePlaceholder')}
                  className="flex-1 px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                />
                <button onClick={saveProfile} className="px-3 py-2 text-sm font-medium bg-[var(--color-ai-accent)] text-white rounded-lg hover:bg-[var(--color-ai-accent)]/90">
                  {t('common.save')}
                </button>
                <button onClick={() => setEditingProfile(false)} className="px-3 py-2 text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]">
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <button
                onClick={() => { setEditName(user?.name || ''); setEditingProfile(true) }}
                className="text-sm text-[var(--color-ai-accent)] hover:underline"
              >
                {t('profile.editProfile')}
              </button>
            )}
          </div>

          {/* Email verification */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {user?.email_verified ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[var(--color-trust-high)]" />
                    <span className="text-sm font-medium text-[var(--color-trust-high)]">{t('profile.emailVerified')}</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-[var(--color-trust-low)]" />
                    <span className="text-sm font-medium text-[var(--color-trust-low)]">{t('profile.emailNotVerified')}</span>
                  </>
                )}
              </div>
              {!user?.email_verified && (
                <button
                  onClick={handleResendVerification}
                  disabled={resendingVerification}
                  className="text-xs text-[var(--color-ai-accent)] hover:underline disabled:opacity-50"
                >
                  {resendingVerification ? <Loader2 className="w-3 h-3 animate-spin" /> : t('profile.resendVerification')}
                </button>
              )}
            </div>
            {verificationMsg && (
              <p className="text-xs text-[var(--color-text-tertiary)] mt-2">{verificationMsg}</p>
            )}
          </div>

          {/* Password change (only for local accounts) */}
          {user?.auth_provider !== 'google' && (
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
              <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
                <Lock className="w-4 h-4" /> {t('profile.changePassword')}
              </h3>
              <div className="space-y-2">
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={t('profile.currentPassword')}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t('profile.newPassword')}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                />
                <button
                  onClick={handleChangePassword}
                  disabled={changingPassword || !currentPassword || newPassword.length < 8}
                  className="px-4 py-2 text-sm font-medium bg-[var(--color-ai-accent)] text-white rounded-lg hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50"
                >
                  {changingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : t('profile.changePassword')}
                </button>
                {passwordMsg && (
                  <p className={`text-xs ${passwordMsg.type === 'success' ? 'text-[var(--color-trust-high)]' : 'text-[var(--color-trust-low)]'}`}>
                    {passwordMsg.text}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Quick usage card */}
          {usage && (
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
              <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
                <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('profile.aiUsage')}
              </h3>
              <div className="text-2xl font-bold text-[var(--color-ai-accent)] mb-1">
                {usage.credits_balance} {t('profile.creditsUnit')}
              </div>
              <p className="text-xs text-[var(--color-text-tertiary)]">
                {t('profile.aiSummaries')}: {usage.ai_used} &middot; Q&amp;A: {usage.qa_used}
              </p>
              <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('profile.creditsResetMonthly')}</p>
              {usage.credits_balance <= 10 && (
                <Link to="/contact" state={{ fromApp: true }} className="mt-2 inline-block text-xs font-medium text-[var(--color-ai-accent)] hover:underline">
                  {t('profile.buyCredits')} &rarr;
                </Link>
              )}
            </div>
          )}

          {/* Danger Zone – Delete Account */}
          <div className="mt-4 pt-4 border-t border-[var(--color-border)]">
            <button
              onClick={() => setShowDeleteSection(!showDeleteSection)}
              className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] hover:underline"
            >
              <AlertTriangle className="w-4 h-4" />
              {t('profile.deleteAccount')}
            </button>

            {showDeleteSection && (
              <div className="mt-3 bg-[var(--color-trust-low)]/5 border border-[var(--color-trust-low)]/20 rounded-2xl p-5">
                <h3 className="font-semibold text-[var(--color-trust-low)] flex items-center gap-2 mb-2">
                  <Trash2 className="w-4 h-4" /> {t('profile.deleteAccount')}
                </h3>
                <p className="text-sm text-[var(--color-text-secondary)] mb-4">
                  {t('profile.deleteAccountDesc')}
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-[var(--color-text-tertiary)] mb-1 block">
                      {t('profile.deleteAccountConfirm')}
                    </label>
                    <input
                      type="text"
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      placeholder="DELETE"
                      className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-trust-low)]"
                    />
                  </div>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={deleteConfirm !== 'DELETE' || deletingAccount}
                    className="px-4 py-2 text-sm font-medium bg-[var(--color-trust-low)] text-white rounded-lg hover:opacity-90 disabled:opacity-40 flex items-center gap-2"
                  >
                    {deletingAccount ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> {t('profile.deleting')}</>
                    ) : (
                      <><Trash2 className="w-4 h-4" /> {t('profile.deleteAccountButton')}</>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── PREFERENCES TAB ── */}
      {activeTab === 'preferences' && prefs && (
        <div className="space-y-6">
          {/* Language selector */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <Globe className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('profile.language')}
            </h2>
            <div className="flex gap-2">
              {[
                { code: 'en', label: 'English' },
                { code: 'vi', label: 'Tiếng Việt' },
              ].map(({ code, label }) => (
                <button
                  key={code}
                  onClick={() => handleLanguageChange(code)}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${i18n.language === code
                    ? 'bg-[var(--color-ai-accent)] text-white'
                    : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Theme selector */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              {theme === 'dark' ? <Moon className="w-4 h-4 text-[var(--color-ai-accent)]" /> : <Sun className="w-4 h-4 text-[var(--color-ai-accent)]" />}
              {t('profile.theme')}
            </h2>
            <div className="flex gap-2">
              {[
                { key: 'light' as const, label: t('profile.themeLight'), icon: Sun },
                { key: 'dark' as const, label: t('profile.themeDark'), icon: Moon },
                { key: 'system' as const, label: t('profile.themeSystem'), icon: Monitor },
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => handleThemeChange(key)}
                  className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${theme === key
                    ? 'bg-[var(--color-ai-accent)] text-white'
                    : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                >
                  <Icon className="w-4 h-4" /> {label}
                </button>
              ))}
            </div>
          </div>

          {/* Reading Preferences (font size, density, layout, etc.) */}
          <div id="reading-preferences">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
              <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.sectionTitle')}
            </h2>
            <ReadingPreferencesPanel />
          </div>

          {/* Personalization toggle */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-[var(--color-text-primary)]">{t('profile.personalizedFeed')}</h2>
                <p className="text-sm text-[var(--color-text-tertiary)] mt-0.5">
                  {t('profile.personalizedDesc')}
                </p>
              </div>
              <button
                onClick={() => save({ personalization_enabled: !prefs.personalization_enabled })}
                className={`relative w-11 h-6 rounded-full transition-colors ${prefs.personalization_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`}
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs.personalization_enabled ? 'translate-x-5' : ''}`} />
              </button>
            </div>
          </div>

          {/* Streaming AI responses toggle */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-[var(--color-text-primary)]">{t('profile.streamingResponses')}</h2>
                <p className="text-sm text-[var(--color-text-tertiary)] mt-0.5">
                  {t('profile.streamingDesc')}
                </p>
              </div>
              <button
                onClick={() => save({ prefer_streaming: !prefs.prefer_streaming })}
                className={`relative w-11 h-6 rounded-full transition-colors ${prefs.prefer_streaming ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`}
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs.prefer_streaming ? 'translate-x-5' : ''}`} />
              </button>
            </div>
          </div>

          {/* Min trust score */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <Shield className="w-4 h-4 text-[var(--color-trust-high)]" /> {t('profile.minTrustScore')}
            </h2>
            <div className="flex items-center gap-3">
              <input
                type="range" min="0" max="100" step="5"
                value={Math.round(prefs.min_trust_score * 100)}
                onChange={(e) => {
                  const val = parseInt(e.target.value) / 100
                  setPrefs({ ...prefs, min_trust_score: val })
                }}
                onMouseUp={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
                onTouchEnd={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
                className="flex-1 accent-[var(--color-ai-accent)]"
              />
              <span className="text-sm font-semibold text-[var(--color-text-primary)] w-12 text-right">
                {Math.round(prefs.min_trust_score * 100)}%
              </span>
            </div>
            <p className="text-xs text-[var(--color-text-tertiary)] mt-2">
              {t('profile.minTrustDesc')}
            </p>
          </div>

          {/* Preferred topics */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <Tag className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('profile.preferredTopics')}
            </h2>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {prefs.preferred_topics.map((topic) => (
                <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]">
                  {topic}
                  <button onClick={() => removeTopic(topic)} className="hover:text-[var(--color-trust-low)]"><X className="w-3 h-3" /></button>
                </span>
              ))}
              {prefs.preferred_topics.length === 0 && (
                <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noPreferredTopics')}</span>
              )}
            </div>
            {availableSuggestions.length > 0 && (
              <div className="mb-3">
                <p className="text-xs text-[var(--color-text-tertiary)] mb-1.5">{t('preferences.suggestions')}</p>
                <div className="flex flex-wrap gap-1">
                  {availableSuggestions.map((topic) => (
                    <button key={topic} onClick={() => addTopic(topic)} className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)] transition-colors">
                      + {topic}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text" value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTopic(newTopic)}
                placeholder={t('preferences.addCustomTopic')}
                className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
              <button onClick={() => addTopic(newTopic)} className="p-1.5 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 rounded-lg">
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Blocked topics */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <X className="w-4 h-4 text-[var(--color-trust-low)]" /> {t('profile.blockedTopics')}
            </h2>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {prefs.blocked_topics.map((topic) => (
                <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]">
                  {topic}
                  <button onClick={() => removeBlockedTopic(topic)} className="hover:text-[var(--color-text-primary)]"><X className="w-3 h-3" /></button>
                </span>
              ))}
              {prefs.blocked_topics.length === 0 && (
                <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noBlockedTopics')}</span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text" value={newBlockedTopic}
                onChange={(e) => setNewBlockedTopic(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addBlockedTopic(newBlockedTopic)}
                placeholder={t('preferences.blockTopic')}
                className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
              <button onClick={() => addBlockedTopic(newBlockedTopic)} className="p-1.5 text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/8 rounded-lg">
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Source visibility */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <Rss className="w-4 h-4 text-[var(--color-text-tertiary)]" /> {t('profile.sourceVisibility')}
            </h2>
            <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('preferences.sourceVisibilityDesc')}</p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {sources.map((s) => {
                const blocked = prefs.blocked_source_ids.includes(s.id)
                return (
                  <div key={s.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--color-surface)]">
                    <span className={`text-sm ${blocked ? 'text-[var(--color-text-tertiary)] line-through' : 'text-[var(--color-text-primary)]'}`}>
                      {s.name || s.url}
                    </span>
                    <button
                      onClick={() => toggleBlockedSource(s.id)}
                      className={`text-xs px-2.5 py-1 rounded-md font-medium ${blocked ? 'bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]' : 'bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]'}`}
                    >
                      {blocked ? t('preferences.blocked') : t('preferences.visible')}
                    </button>
                  </div>
                )
              })}
              {sources.length === 0 && (
                <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noSources')}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── PLAN & USAGE TAB ── */}
      {activeTab === 'plan' && (
        <div className="space-y-6">
          {/* Credits balance */}
          {usage && (
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
              <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
                <BarChart3 className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('profile.currentUsage')}
              </h2>

              {/* Credits Balance */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                    <span className="text-sm font-medium text-[var(--color-text-primary)]">{t('profile.creditsBalance')}</span>
                  </div>
                  <Link
                    to="/contact"
                    state={{ fromApp: true }}
                    className="text-xs font-medium text-[var(--color-ai-accent)] hover:underline"
                  >
                    {t('profile.buyMore')}
                  </Link>
                </div>
                <div className="text-center py-3">
                  <div className={`text-4xl font-bold ${(usage.credits_balance ?? 0) <= 10 ? 'text-[var(--color-trust-low)]' : 'text-[var(--color-ai-accent)]'}`}>
                    {usage.credits_balance ?? 0}
                  </div>
                  <div className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('profile.creditsAvailable')}</div>
                </div>
              </div>

              {/* Credit costs */}
              {usage.credit_costs && (
                <div className="pt-3 border-t border-[var(--color-border)]">
                  <div className="text-xs text-[var(--color-text-tertiary)] mb-2">{t('profile.creditCosts')}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(usage.credit_costs as Record<string, number>).map(([action, cost]) => (
                      <div key={action} className="flex items-center justify-between px-3 py-1.5 bg-[var(--color-surface)] rounded-lg">
                        <span className="text-xs text-[var(--color-text-secondary)] capitalize">{action.replace('_', ' ')}</span>
                        <span className="text-xs font-semibold text-[var(--color-text-primary)]">{cost}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Usage stats */}
              <div className="pt-3 mt-3 border-t border-[var(--color-border)]">
                <div className="text-xs text-[var(--color-text-tertiary)] mb-2">{t('profile.thisMonth')}</div>
                <div className="flex gap-4">
                  <div className="text-center flex-1">
                    <div className="text-lg font-bold text-[var(--color-text-primary)]">{usage.ai_used ?? 0}</div>
                    <div className="text-xs text-[var(--color-text-tertiary)]">{t('profile.summaries')}</div>
                  </div>
                  <div className="text-center flex-1">
                    <div className="text-lg font-bold text-[var(--color-text-primary)]">{usage.qa_used ?? 0}</div>
                    <div className="text-xs text-[var(--color-text-tertiary)]">{t('profile.qaQuestions')}</div>
                  </div>
                </div>
              </div>

              <p className="text-xs text-[var(--color-text-tertiary)] mt-2">
                {usage.resets_at
                  ? t('profile.resets', { date: new Date(usage.resets_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) })
                  : t('profile.creditsResetMonthly')}
              </p>
            </div>
          )}

          {/* Buy credits link */}
          <div className="text-center">
            <Link
              to="/contact"
              state={{ fromApp: true }}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {t('profile.buyCredits')}
            </Link>
          </div>
        </div>
      )}

      {/* Send Feedback */}
      <FeedbackWidget />
    </div>
    </div>
  )
}
