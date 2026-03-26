import { useEffect, useState, useMemo } from 'react'
import { Link, useSearchParams, useNavigate, useLocation } from 'react-router-dom'
import { getPreferences, updatePreferences, getSources, getAiUsage, updateProfile, changePassword, resendVerification, updateProfileFull, getMe, setStoredUser, deleteAccount, logout, getMyReferralCode, redeemReferralCode } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useThemeStore } from '../../store/themeStore'
import { useTranslation } from 'react-i18next'
import {
  User, Plus, X, Loader2, Shield, Tag, Rss, Check, Crown,
  Zap, Mail, Sparkles, BarChart3, Sun, Moon, Monitor, Globe,
  Lock, CheckCircle2, AlertCircle, Trash2, AlertTriangle, Eye, EyeOff,
  ChevronDown, ChevronUp, Sliders, Bell, BellOff, BarChart2, Share2, Gift, Copy, Users,
} from 'lucide-react'
import ReadingPreferencesPanel from '../components/ReadingPreferencesPanel'
import InterestProfilerPanel from '../components/InterestProfilerPanel'
import FeedbackWidget from '../components/FeedbackWidget'
import { trackReferral } from '../../lib/analytics'

interface Preferences {
  preferred_topics: string[]
  blocked_topics: string[]
  preferred_source_ids: string[]
  blocked_source_ids: string[]
  personalization_enabled: boolean
  min_trust_score: number
  prefer_streaming: boolean
  // Email notification preferences
  email_digest_enabled: boolean
  email_digest_hour: number
  email_breaking_news_enabled: boolean
  email_streak_alerts_enabled: boolean
  email_weekly_report_enabled: boolean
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

  // Derive active tab from URL path: /profile/preferences → 'preferences', /profile/plan → 'plan', /profile/referral → 'referral', else 'profile'
  const activeTab = useMemo((): 'profile' | 'preferences' | 'plan' | 'referral' => {
    if (location.pathname.endsWith('/preferences')) return 'preferences'
    if (location.pathname.endsWith('/plan')) return 'plan'
    if (location.pathname.endsWith('/referral')) return 'referral'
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

  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-3.5rem)]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-[var(--color-ai-accent)]" />
          <p className="text-sm text-[var(--color-text-tertiary)]">{t('common.loading')}</p>
        </div>
      </div>
    )
  }

  const availableSuggestions = prefs
    ? SUGGESTED_TOPICS.filter((tp) => !prefs.preferred_topics.includes(tp) && !prefs.blocked_topics.includes(tp))
    : []

  /** Accessible toggle switch */
  const Toggle = ({ checked, onChange, ariaLabel }: { checked: boolean; onChange: () => void; ariaLabel: string }) => (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={`relative inline-flex w-11 h-6 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ai-accent)] focus-visible:ring-offset-2 ${checked ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition-transform duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`}
      />
    </button>
  )

  /** Setting row with toggle */
  const SettingRow = ({
    title, desc, checked, onChange, ariaLabel,
  }: { title: string; desc: string; checked: boolean; onChange: () => void; ariaLabel: string }) => (
    <div className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--color-text-primary)] leading-snug">{title}</p>
        <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{desc}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} ariaLabel={ariaLabel} />
    </div>
  )

  const planLabel = (user?.plan ?? 'free').charAt(0).toUpperCase() + (user?.plan ?? 'free').slice(1)
  const planColors: Record<string, string> = {
    free: 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)]',
    pro: 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20',
    enterprise: 'bg-amber-500/10 text-amber-600 border border-amber-500/20 dark:text-amber-400',
  }
  const planColor = planColors[user?.plan ?? 'free'] ?? planColors.free

  return (
    <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)]">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-16">

        {/* ── Profile Hero Card ── */}
        <div className="relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] mb-6 shadow-[var(--shadow-card)]">
          {/* Gradient header band */}
          <div className="h-[68px] bg-gradient-to-br from-[var(--color-ai-accent)]/20 via-purple-500/10 to-transparent">
            <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[var(--color-ai-accent)] via-purple-500 to-[var(--color-ai-accent)]/40 rounded-t-2xl" />
          </div>

          <div className="px-5 pb-5 -mt-8">
            <div className="flex items-end gap-4 mb-4">
              {/* Avatar — elevated over the gradient band */}
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.name ?? ''}
                  className="w-16 h-16 rounded-2xl object-cover ring-4 ring-[var(--color-surface-card)] shrink-0 shadow-md"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--color-ai-accent)] to-purple-600 flex items-center justify-center text-white text-2xl font-bold shrink-0 ring-4 ring-[var(--color-surface-card)] shadow-md">
                  {(user?.name || user?.email || '?').charAt(0).toUpperCase()}
                </div>
              )}

              {/* Info */}
              <div className="flex-1 min-w-0 pb-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-lg font-bold text-[var(--color-text-primary)] truncate">
                    {user?.name || t('profile.anonymous')}
                  </h1>
                  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${planColor}`}>
                    {user?.plan === 'pro' || user?.plan === 'enterprise' ? <Crown className="w-3 h-3" /> : null}
                    {planLabel}
                  </span>
                </div>
                <p className="text-sm text-[var(--color-text-tertiary)] flex items-center gap-1.5 mt-0.5 truncate">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  {user?.email}
                </p>
                {user?.auth_provider === 'google' && (
                  <p className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1 mt-0.5">
                    <Globe className="w-3 h-3" /> {t('profile.googleAccount')}
                  </p>
                )}
              </div>

              {/* Saved indicator */}
              {saved && (
                <span className="shrink-0 self-end mb-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8 px-2.5 py-1 rounded-full">
                  <Check className="w-3.5 h-3.5" /> {t('common.saved')}
                </span>
              )}
            </div>

            {/* Usage quick stats */}
            {usage && (
              <div className="pt-4 border-t border-[var(--color-border)] grid grid-cols-3 divide-x divide-[var(--color-border)]">
                <div className="text-center px-3 first:pl-0 last:pr-0">
                  <p className={`text-2xl font-bold tabular-nums leading-tight ${(usage.credits_balance ?? 0) <= 10 ? 'text-[var(--color-trust-low)]' : 'text-[var(--color-ai-accent)]'}`}>{usage.credits_balance ?? 0}</p>
                  <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5 font-medium">{t('profile.creditsUnit')}</p>
                </div>
                <div className="text-center px-3">
                  <p className="text-2xl font-bold tabular-nums leading-tight text-[var(--color-text-primary)]">{usage.ai_used ?? 0}</p>
                  <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5 font-medium">{t('profile.summaries')}</p>
                </div>
                <div className="text-center px-3 first:pl-0 last:pr-0">
                  <p className="text-2xl font-bold tabular-nums leading-tight text-[var(--color-text-primary)]">{usage.qa_used ?? 0}</p>
                  <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5 font-medium">{t('profile.qaQuestions')}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Tab Navigation ── */}
        <div className="flex p-1 bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] mb-6 shadow-[var(--shadow-card)]">
          {[
            { key: 'profile' as const, path: '/profile/account', label: t('profile.account'), icon: User },
            { key: 'preferences' as const, path: '/profile/preferences', label: t('profile.preferences'), icon: Sliders },
            { key: 'plan' as const, path: '/profile/plan', label: t('profile.planUsage'), icon: BarChart3 },
            { key: 'referral' as const, path: '/profile/referral', label: t('profile.referral'), icon: Gift },
          ].map(({ key, path, label, icon: Icon }) => (
            <Link
              key={key}
              to={path}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-all duration-150 min-h-[36px] no-underline ${activeTab === key
                ? 'bg-[var(--color-ai-accent)] text-white shadow-sm'
                : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </Link>
          ))}
        </div>

        {/* ── ACCOUNT TAB ── */}
        {activeTab === 'profile' && (
          <div className="space-y-4">

            {/* Profile identity card */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-4">
                <User className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.editProfile')}</h2>
              </div>

              {editingProfile ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-[var(--color-text-secondary)] block mb-1">
                      {t('login.name')}
                    </label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && saveProfile()}
                      placeholder={t('profile.namePlaceholder')}
                      autoFocus
                      className="w-full px-3 py-2.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-colors"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={saveProfile}
                      className="flex-1 px-4 py-2 text-sm font-medium bg-[var(--color-ai-accent)] text-white rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors cursor-pointer"
                    >
                      {t('common.save')}
                    </button>
                    <button
                      onClick={() => setEditingProfile(false)}
                      className="px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-[var(--color-text-primary)]">{user?.name || t('profile.anonymous')}</p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('login.name')}</p>
                  </div>
                  <button
                    onClick={() => { setEditName(user?.name || ''); setEditingProfile(true) }}
                    className="text-xs font-medium text-[var(--color-ai-accent)] hover:underline cursor-pointer"
                  >
                    {t('profile.editProfile')}
                  </button>
                </div>
              )}

              {/* Email row */}
              <div className="mt-4 pt-4 border-t border-[var(--color-border)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  {user?.email_verified ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--color-trust-high)] shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[var(--color-trust-low)] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">{user?.email}</p>
                    <p className={`text-xs mt-0.5 ${user?.email_verified ? 'text-[var(--color-trust-high)]' : 'text-[var(--color-trust-low)]'}`}>
                      {user?.email_verified ? t('profile.emailVerified') : t('profile.emailNotVerified')}
                    </p>
                  </div>
                </div>
                {!user?.email_verified && (
                  <button
                    onClick={handleResendVerification}
                    disabled={resendingVerification}
                    className="text-xs text-[var(--color-ai-accent)] hover:underline disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    {resendingVerification ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : t('profile.resendVerification')}
                  </button>
                )}
              </div>
              {verificationMsg && (
                <p className="text-xs text-[var(--color-text-tertiary)] mt-2">{verificationMsg}</p>
              )}
            </div>

            {/* Password change (only for local accounts) */}
            {user?.auth_provider !== 'google' && (
              <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-2 mb-4">
                  <Lock className="w-4 h-4 text-[var(--color-ai-accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.changePassword')}</h2>
                </div>
                <div className="space-y-3">
                  {/* Current password */}
                  <div>
                    <label className="text-xs font-medium text-[var(--color-text-secondary)] block mb-1">
                      {t('profile.currentPassword')}
                    </label>
                    <div className="relative">
                      <input
                        type={showCurrentPassword ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                        className="w-full px-3 py-2.5 pr-10 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                        aria-label={showCurrentPassword ? t('profile.hidePassword') : t('profile.showPassword')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] cursor-pointer"
                      >
                        {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* New password */}
                  <div>
                    <label className="text-xs font-medium text-[var(--color-text-secondary)] block mb-1">
                      {t('profile.newPassword')}
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t('profile.passwordMinLength')}
                        autoComplete="new-password"
                        className="w-full px-3 py-2.5 pr-10 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        aria-label={showNewPassword ? t('profile.hidePassword') : t('profile.showPassword')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {newPassword.length > 0 && newPassword.length < 8 && (
                      <p className="text-xs text-[var(--color-trust-low)] mt-1">{t('profile.passwordMinLength')}</p>
                    )}
                  </div>

                  <button
                    onClick={handleChangePassword}
                    disabled={changingPassword || !currentPassword || newPassword.length < 8}
                    className="w-full px-4 py-2.5 text-sm font-medium bg-[var(--color-ai-accent)] text-white rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {changingPassword ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> {t('common.loading')}</>
                    ) : t('profile.changePassword')}
                  </button>

                  {passwordMsg && (
                    <div className={`flex items-center gap-2 text-xs px-3 py-2 rounded-lg ${passwordMsg.type === 'success' ? 'bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]' : 'bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]'}`}>
                      {passwordMsg.type === 'success' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                      {passwordMsg.text}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Danger Zone */}
            <div className="rounded-2xl border border-[var(--color-border)] overflow-hidden shadow-[var(--shadow-card)]">
              <button
                onClick={() => setShowDeleteSection(!showDeleteSection)}
                className="w-full flex items-center justify-between px-5 py-4 bg-[var(--color-surface-card)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-sm font-medium text-[var(--color-trust-low)]">
                  <AlertTriangle className="w-4 h-4" />
                  {t('profile.dangerZone')}
                </span>
                {showDeleteSection ? <ChevronUp className="w-4 h-4 text-[var(--color-trust-low)]" /> : <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />}
              </button>

              {showDeleteSection && (
                <div className="bg-[var(--color-trust-low)]/5 border-t border-[var(--color-trust-low)]/20 p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--color-trust-low)] flex items-center gap-2">
                      <Trash2 className="w-4 h-4" /> {t('profile.deleteAccount')}
                    </h3>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-1.5 leading-relaxed">
                      {t('profile.deleteAccountDesc')}
                    </p>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--color-text-tertiary)] block mb-1.5">
                      {t('profile.deleteAccountConfirm')}
                    </label>
                    <input
                      type="text"
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      placeholder="DELETE"
                      className="w-full px-3 py-2.5 text-sm bg-[var(--color-surface)] border border-[var(--color-trust-low)]/30 rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-trust-low)]/30 focus:border-[var(--color-trust-low)] transition-colors"
                    />
                  </div>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={deleteConfirm !== 'DELETE' || deletingAccount}
                    className="w-full px-4 py-2.5 text-sm font-medium bg-[var(--color-trust-low)] text-white rounded-xl hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {deletingAccount ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> {t('profile.deleting')}</>
                    ) : (
                      <><Trash2 className="w-4 h-4" /> {t('profile.deleteAccountButton')}</>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── PREFERENCES TAB ── */}
        {activeTab === 'preferences' && prefs && (
          <div className="space-y-4">

            {/* Appearance: Language + Theme */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-4">
                <Globe className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.language')}</h2>
              </div>
              <div className="flex gap-2">
                {[
                  { code: 'en', label: 'English', flag: '🇬🇧' },
                  { code: 'vi', label: 'Tiếng Việt', flag: '🇻🇳' },
                ].map(({ code, label, flag }) => (
                  <button
                    key={code}
                    onClick={() => handleLanguageChange(code)}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium rounded-xl border transition-all duration-150 cursor-pointer ${i18n.language === code
                      ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                      : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-text-primary)]'
                      }`}
                  >
                    <span className="text-base">{flag}</span>
                    {label}
                    {i18n.language === code && <Check className="w-3.5 h-3.5 ml-auto opacity-80" />}
                  </button>
                ))}
              </div>

              <div className="mt-4 pt-4 border-t border-[var(--color-border)]">
                <div className="flex items-center gap-2 mb-3">
                  {theme === 'dark' ? <Moon className="w-4 h-4 text-[var(--color-ai-accent)]" /> : <Sun className="w-4 h-4 text-[var(--color-ai-accent)]" />}
                  <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.theme')}</h2>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { key: 'light' as const, label: t('profile.themeLight'), icon: Sun },
                    { key: 'dark' as const, label: t('profile.themeDark'), icon: Moon },
                    { key: 'system' as const, label: t('profile.themeSystem'), icon: Monitor },
                  ].map(({ key, label, icon: Icon }) => (
                    <button
                      key={key}
                      onClick={() => handleThemeChange(key)}
                      className={`flex flex-col items-center gap-1.5 px-3 py-3 text-xs font-medium rounded-xl border transition-all duration-150 cursor-pointer ${theme === key
                        ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                        : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-text-primary)]'
                        }`}
                    >
                      <Icon className="w-4 h-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Reading Preferences */}
            <div id="reading-preferences" className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-4">
                <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('readingPrefs.sectionTitle')}</h2>
              </div>
              <ReadingPreferencesPanel />
            </div>

            {/* Feed Intelligence Settings */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.feedIntelligence')}</h2>
              </div>
              <div className="divide-y divide-[var(--color-border)]">
                <SettingRow
                  title={t('profile.personalizedFeed')}
                  desc={t('profile.personalizedDesc')}
                  checked={prefs.personalization_enabled}
                  onChange={() => save({ personalization_enabled: !prefs.personalization_enabled })}
                  ariaLabel={t('profile.personalizedFeed')}
                />
                <SettingRow
                  title={t('profile.streamingResponses')}
                  desc={t('profile.streamingDesc')}
                  checked={prefs.prefer_streaming ?? true}
                  onChange={() => save({ prefer_streaming: !prefs.prefer_streaming })}
                  ariaLabel={t('profile.streamingResponses')}
                />
              </div>

              {/* Trust score slider */}
              <div className="mt-4 pt-4 border-t border-[var(--color-border)]">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-[var(--color-trust-high)]" />
                    {t('profile.minTrustScore')}
                  </label>
                  <span className={`text-sm font-bold tabular-nums px-2 py-0.5 rounded-lg ${prefs.min_trust_score >= 0.7 ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8' : prefs.min_trust_score >= 0.4 ? 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/8' : 'text-[var(--color-text-secondary)] bg-[var(--color-surface)]'}`}>
                    {Math.round(prefs.min_trust_score * 100)}%
                  </span>
                </div>
                <input
                  type="range" min="0" max="100" step="5"
                  value={Math.round(prefs.min_trust_score * 100)}
                  onChange={(e) => {
                    const val = parseInt(e.target.value) / 100
                    setPrefs({ ...prefs, min_trust_score: val })
                  }}
                  onMouseUp={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
                  onTouchEnd={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
                  className="w-full accent-[var(--color-ai-accent)] h-1.5 rounded-full cursor-pointer"
                />
                <p className="text-xs text-[var(--color-text-tertiary)] mt-2">{t('profile.minTrustDesc')}</p>
              </div>
            </div>

            {/* AI Interest Profiler */}
            <InterestProfilerPanel
              onAddTopic={addTopic}
              onRemoveTopic={removeTopic}
            />

            {/* Topics */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-4">
                <Tag className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.preferredTopics')}</h2>
              </div>

              {/* Preferred topics chips */}
              <div className="flex flex-wrap gap-1.5 mb-3 min-h-[28px]">
                {prefs.preferred_topics.map((topic) => (
                  <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20">
                    {topic}
                    <button
                      onClick={() => removeTopic(topic)}
                      aria-label={`Remove ${topic}`}
                      className="hover:text-[var(--color-trust-low)] transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {prefs.preferred_topics.length === 0 && (
                  <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noPreferredTopics')}</span>
                )}
              </div>

              {/* Suggestions */}
              {availableSuggestions.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-[var(--color-text-tertiary)] mb-1.5">{t('preferences.suggestions')}</p>
                  <div className="flex flex-wrap gap-1">
                    {availableSuggestions.slice(0, 10).map((topic) => (
                      <button
                        key={topic}
                        onClick={() => addTopic(topic)}
                        className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)] transition-colors cursor-pointer"
                      >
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
                  className="flex-1 px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] transition-colors"
                />
                <button
                  onClick={() => addTopic(newTopic)}
                  aria-label={t('preferences.addCustomTopic')}
                  className="p-2 text-white bg-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/90 rounded-xl transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Blocked topics */}
              <div className="mt-4 pt-4 border-t border-[var(--color-border)]">
                <div className="flex items-center gap-2 mb-3">
                  <X className="w-4 h-4 text-[var(--color-trust-low)]" />
                  <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.blockedTopics')}</h3>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-3 min-h-[28px]">
                  {prefs.blocked_topics.map((topic) => (
                    <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)] border border-[var(--color-trust-low)]/20">
                      {topic}
                      <button
                        onClick={() => removeBlockedTopic(topic)}
                        aria-label={`Unblock ${topic}`}
                        className="hover:opacity-70 transition-opacity cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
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
                    className="flex-1 px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-trust-low)]/30 focus:border-[var(--color-trust-low)] transition-colors"
                  />
                  <button
                    onClick={() => addBlockedTopic(newBlockedTopic)}
                    aria-label={t('preferences.blockTopic')}
                    className="p-2 text-white bg-[var(--color-trust-low)] hover:opacity-90 rounded-xl transition-opacity cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Source visibility */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-1">
                <Rss className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.sourceVisibility')}</h2>
              </div>
              <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('preferences.sourceVisibilityDesc')}</p>
              <div className="space-y-1 max-h-64 overflow-y-auto -mx-1 px-1">
                {sources.map((s) => {
                  const blocked = prefs.blocked_source_ids.includes(s.id)
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between py-2 px-3 rounded-xl transition-colors ${blocked ? 'bg-[var(--color-trust-low)]/5' : 'hover:bg-[var(--color-surface)]'}`}
                    >
                      <span className={`text-sm truncate mr-3 ${blocked ? 'text-[var(--color-text-tertiary)] line-through' : 'text-[var(--color-text-primary)]'}`}>
                        {s.name || s.url}
                      </span>
                      <button
                        onClick={() => toggleBlockedSource(s.id)}
                        className={`!text-[11px] font-medium px-2.5 py-1 rounded-lg shrink-0 transition-colors cursor-pointer ${blocked ? 'bg-[var(--color-trust-low)]/10 text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/20' : 'bg-[var(--color-trust-high)]/10 text-[var(--color-trust-high)] hover:bg-[var(--color-trust-high)]/20'}`}
                      >
                        {blocked ? t('preferences.blocked') : t('preferences.visible')}
                      </button>
                    </div>
                  )
                })}
                {sources.length === 0 && (
                  <p className="text-xs text-[var(--color-text-tertiary)] py-2">{t('preferences.noSources')}</p>
                )}
              </div>
            </div>

            {/* Email Notifications */}
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 mb-1">
                <Mail className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('emailPrefs.sectionTitle')}</h2>
              </div>
              <p className="text-xs text-[var(--color-text-tertiary)] mb-4">{t('emailPrefs.sectionDesc')}</p>
              <div className="divide-y divide-[var(--color-border)]">

                {/* Daily Digest */}
                <div className="flex items-start justify-between gap-4 py-4 first:pt-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 shrink-0" /> {t('emailPrefs.dailyDigest')}
                    </p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{t('emailPrefs.dailyDigestDesc')}</p>
                    {prefs.email_digest_enabled && (
                      <div className="flex items-center gap-2 mt-2">
                        <label className="text-xs text-[var(--color-text-secondary)]">{t('emailPrefs.digestTime')}</label>
                        <select
                          value={prefs.email_digest_hour}
                          onChange={(e) => save({ email_digest_hour: Number(e.target.value) })}
                          className="!text-xs px-2 py-1 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/30 focus:border-[var(--color-ai-accent)] cursor-pointer"
                        >
                          {Array.from({ length: 24 }, (_, h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00 UTC
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <Toggle
                    checked={prefs.email_digest_enabled}
                    onChange={() => save({ email_digest_enabled: !prefs.email_digest_enabled })}
                    ariaLabel={t('emailPrefs.dailyDigest')}
                  />
                </div>

                {/* Streak Alerts */}
                <div className="flex items-start justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                      <span aria-hidden="true">🔥</span> {t('emailPrefs.streakAlerts')}
                    </p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{t('emailPrefs.streakAlertsDesc')}</p>
                  </div>
                  <Toggle
                    checked={prefs.email_streak_alerts_enabled}
                    onChange={() => save({ email_streak_alerts_enabled: !prefs.email_streak_alerts_enabled })}
                    ariaLabel={t('emailPrefs.streakAlerts')}
                  />
                </div>

                {/* Breaking News */}
                <div className="flex items-start justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                      <BellOff className="w-3.5 h-3.5 shrink-0" /> {t('emailPrefs.breakingNews')}
                    </p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{t('emailPrefs.breakingNewsDesc')}</p>
                  </div>
                  <Toggle
                    checked={prefs.email_breaking_news_enabled}
                    onChange={() => save({ email_breaking_news_enabled: !prefs.email_breaking_news_enabled })}
                    ariaLabel={t('emailPrefs.breakingNews')}
                  />
                </div>

                {/* Weekly Report */}
                <div className="flex items-start justify-between gap-4 py-4 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                      <BarChart2 className="w-3.5 h-3.5 shrink-0" /> {t('emailPrefs.weeklyReport')}
                    </p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{t('emailPrefs.weeklyReportDesc')}</p>
                  </div>
                  <Toggle
                    checked={prefs.email_weekly_report_enabled}
                    onChange={() => save({ email_weekly_report_enabled: !prefs.email_weekly_report_enabled })}
                    ariaLabel={t('emailPrefs.weeklyReport')}
                  />
                </div>

              </div>
            </div>
          </div>
        )}

        {/* ── PLAN & USAGE TAB ── */}
        {activeTab === 'plan' && (
          <div className="space-y-4">

            {/* Current Plan Card */}
            <div className={`relative overflow-hidden bg-[var(--color-surface-card)] rounded-2xl border shadow-[var(--shadow-card)] ${user?.plan === 'enterprise' ? 'border-amber-500/30' :
              user?.plan === 'pro' ? 'border-[var(--color-ai-accent)]/30' :
                'border-[var(--color-border)]'
              }`}>
              <div className={`absolute inset-x-0 top-0 h-[3px] rounded-t-2xl ${user?.plan === 'enterprise' ? 'bg-gradient-to-r from-amber-400 via-amber-500 to-amber-300/40' :
                user?.plan === 'pro' ? 'bg-gradient-to-r from-[var(--color-ai-accent)] via-purple-500 to-[var(--color-ai-accent)]/40' :
                  'bg-gradient-to-r from-[var(--color-border)] to-transparent'
                }`} />
              <div className="p-5 pt-6">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${user?.plan === 'enterprise' ? 'bg-amber-500/10 text-amber-500 dark:text-amber-400' :
                      user?.plan === 'pro' ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' :
                        'bg-[var(--color-surface)] text-[var(--color-text-secondary)]'
                      }`}>
                      {(user?.plan === 'pro' || user?.plan === 'enterprise') ? <Crown className="w-5 h-5" /> : <Zap className="w-5 h-5" />}
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider mb-0.5">{t('pricing.currentPlan')}</p>
                      <h2 className="text-xl font-bold text-[var(--color-text-primary)] leading-none">{planLabel}</h2>
                    </div>
                  </div>
                  {(!user?.plan || user?.plan === 'free') && (
                    <Link
                      to="/pricing"
                      className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors shadow-sm"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {t('profile.upgrade')}
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* Credits Balance + Progress */}
            {usage && (
              <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)]" />
                    <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.creditsBalance')}</h2>
                  </div>
                  <Link
                    to="/pricing"
                    className="text-xs font-medium px-3 py-1.5 rounded-lg bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/20 transition-colors"
                  >
                    {t('profile.topUpCredits')}
                  </Link>
                </div>

                {/* Big credit number */}
                <div className="flex items-baseline gap-2 mb-4">
                  <span className={`text-5xl font-bold tabular-nums leading-none ${(usage.credits_balance ?? 0) <= 10 ? 'text-[var(--color-trust-low)]' : 'text-[var(--color-ai-accent)]'
                    }`}>
                    {usage.credits_balance ?? 0}
                  </span>
                  <span className="text-sm text-[var(--color-text-tertiary)]">{t('profile.creditsAvailable')}</span>
                </div>

                {/* Progress bar visible for free plan */}
                {(!user?.plan || user?.plan === 'free') && (
                  <div className="space-y-1.5 mb-3">
                    <div className="w-full h-2 rounded-full bg-[var(--color-surface)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${(usage.credits_balance ?? 0) <= 10
                          ? 'bg-[var(--color-trust-low)]'
                          : 'bg-gradient-to-r from-[var(--color-ai-accent)] to-purple-500'
                          }`}
                        style={{ width: `${Math.min(100, Math.max(2, ((usage.credits_balance ?? 0) / 50) * 100))}%` }}
                      />
                    </div>
                    <p className="text-xs text-[var(--color-text-tertiary)]">
                      {t('profile.freeCreditsMonth', { total: 50 })}
                    </p>
                  </div>
                )}

                {(usage.credits_balance ?? 0) <= 10 && (
                  <p className="text-xs font-medium text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 px-3 py-1.5 rounded-lg inline-block mb-3">
                    {t('profile.lowCredits')}
                  </p>
                )}

                <p className="text-xs text-[var(--color-text-tertiary)]">
                  {usage.resets_at
                    ? t('profile.resets', { date: new Date(usage.resets_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) })
                    : t('profile.creditsResetMonthly')}
                </p>
              </div>
            )}

            {/* Usage this month */}
            {usage && (
              <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="w-4 h-4 text-[var(--color-ai-accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.thisMonth')}</h2>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[var(--color-surface)] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                      <span className="text-xs font-medium text-[var(--color-text-tertiary)]">{t('profile.summaries')}</span>
                    </div>
                    <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">{usage.ai_used ?? 0}</div>
                  </div>
                  <div className="bg-[var(--color-surface)] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Zap className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                      <span className="text-xs font-medium text-[var(--color-text-tertiary)]">{t('profile.qaQuestions')}</span>
                    </div>
                    <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">{usage.qa_used ?? 0}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Credit costs reference table */}
            {usage?.credit_costs && (
              <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-2 mb-4">
                  <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('profile.creditCosts')}</h2>
                </div>
                <div className="space-y-1">
                  {Object.entries(usage.credit_costs as Record<string, number>).map(([action, cost]) => (
                    <div key={action} className="flex items-center justify-between py-2.5 px-3 bg-[var(--color-surface)] rounded-xl">
                      <span className="text-sm text-[var(--color-text-secondary)] capitalize">{action.replace(/_/g, ' ')}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-[var(--color-text-primary)] tabular-nums">{cost}</span>
                        <span className="text-xs text-[var(--color-text-tertiary)]">{t('profile.creditsUnit')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Top-up CTA */}
            <Link
              to="/pricing"
              className="flex items-center justify-center gap-2 w-full py-3.5 px-4 text-sm font-semibold rounded-2xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              {t('profile.buyCredits')}
            </Link>
          </div>
        )}

        {/* ── REFERRAL TAB ── */}
        {activeTab === 'referral' && (
          <div className="space-y-4">
            <ReferralPanel />
          </div>
        )}
      </div>
    </div>
  )
}

function ReferralPanel() {
  const { t } = useTranslation()
  const [code, setCode] = useState<string | null>(null)
  const [referralCount, setReferralCount] = useState(0)
  const [bonusPerReferral, setBonusPerReferral] = useState(50)
  const [urlCopied, setUrlCopied] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)
  const [redeemCode, setRedeemCode] = useState('')
  const [redeeming, setRedeeming] = useState(false)
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getMyReferralCode()
      .then((d) => {
        setCode(d.referral_code)
        setReferralCount(d.referral_count)
        setBonusPerReferral(d.bonus_per_referral)
      })
      .catch(() => { })
      .finally(() => setLoading(false))
  }, [])

  const inviteUrl = code ? `${window.location.origin}/join?ref=${code}` : ''

  /** Map structured backend error codes to i18n strings */
  const mapApiError = (err: any): string => {
    const detail = err?.response?.data?.detail || err?.message || ''
    if (detail === 'already_referred') return t('referral.alreadyReferred')
    if (detail === 'self_referral') return t('referral.selfReferral')
    if (detail === 'invalid_code') return t('referral.invalidCode')
    return t('referral.redeemError')
  }

  const handleCopyUrl = () => {
    if (!inviteUrl) return
    navigator.clipboard.writeText(inviteUrl).then(() => {
      setUrlCopied(true)
      setTimeout(() => setUrlCopied(false), 2000)
      trackReferral('copy')
    }).catch(() => { })
  }

  const handleCopyCode = () => {
    if (!code) return
    navigator.clipboard.writeText(code).then(() => {
      setCodeCopied(true)
      setTimeout(() => setCodeCopied(false), 2000)
      trackReferral('copy')
    }).catch(() => { })
  }

  const handleShare = () => {
    if (!inviteUrl) return
    trackReferral('share')
    if (navigator.share) {
      navigator.share({
        title: 'Join me on DukiNews',
        text: t('referral.shareText', { credits: bonusPerReferral }),
        url: inviteUrl,
      }).catch(() => { })
    } else {
      handleCopyUrl()
    }
  }

  const handleRedeem = async () => {
    const trimmed = redeemCode.trim()
    if (!trimmed) return
    setRedeeming(true)
    setRedeemMsg(null)
    try {
      const result = await redeemReferralCode(trimmed)
      setRedeemMsg({ ok: true, text: t('referral.redeemSuccess', { credits: result.bonus_credits, name: result.referrer_name }) })
      setRedeemCode('')
    } catch (err: any) {
      setRedeemMsg({ ok: false, text: mapApiError(err) })
    } finally {
      setRedeeming(false)
    }
  }

  if (loading) return null

  return (
    <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] overflow-hidden">
      {/* Header */}
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-center gap-2 mb-1">
          <Gift className="w-4 h-4 text-[var(--color-ai-accent)]" />
          <h2 className="text-sm font-bold text-[var(--color-text-primary)]">{t('referral.title')}</h2>
        </div>
        <p className="text-xs text-[var(--color-text-tertiary)]">
          {t('referral.subtitle', { credits: bonusPerReferral })}
        </p>
      </div>

      {code && (
        <>
          {/* Code display */}
          <div className="px-5 pb-4">
            <p className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-2 uppercase tracking-wide">
              {t('referral.yourCode')}
            </p>
            <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
              <span className="flex-1 text-xl font-mono font-bold tracking-[0.2em] text-[var(--color-ai-accent)] select-all">
                {code}
              </span>
              <button
                onClick={handleCopyCode}
                title={t('referral.copyCode')}
                className="p-2 rounded-lg hover:bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] transition-colors"
              >
                {codeCopied ? <Check className="w-4 h-4 text-[var(--color-trust-high)]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>

            {referralCount > 0 && (
              <div className="flex items-center gap-1.5 mt-2">
                <Users className="w-3.5 h-3.5 text-[var(--color-trust-high)]" />
                <p className="text-xs text-[var(--color-trust-high)] font-medium">
                  {t('referral.referralCount', { count: referralCount })}
                </p>
              </div>
            )}
          </div>

          {/* Share actions */}
          <div className="px-5 pb-4 flex gap-2">
            <button
              onClick={handleCopyUrl}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium rounded-xl border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
            >
              {urlCopied ? <Check className="w-3.5 h-3.5 text-[var(--color-trust-high)]" /> : <Copy className="w-3.5 h-3.5" />}
              {urlCopied ? t('referral.copied') : t('referral.copyLink')}
            </button>
            <button
              onClick={handleShare}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              {t('referral.shareButton')}
            </button>
          </div>

          {/* Divider */}
          <div className="mx-5 border-t border-[var(--color-border)]" />
        </>
      )}

      {/* Redeem code */}
      <div className="px-5 py-4">
        <p className="!text-[11px] font-semibold text-[var(--color-text-secondary)] mb-2 uppercase tracking-wide">
          {t('referral.redeemTitle')}
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={redeemCode}
            onChange={(e) => setRedeemCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && handleRedeem()}
            placeholder={t('referral.redeemPlaceholder')}
            maxLength={8}
            className="flex-1 px-3 py-2 !text-sm font-mono bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)] uppercase"
          />
          <button
            onClick={handleRedeem}
            disabled={redeeming || redeemCode.trim().length < 4}
            className="px-4 py-2 !text-sm font-semibold rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40 flex items-center gap-1.5 transition-colors"
          >
            {redeeming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            {t('referral.redeemCta')}
          </button>
        </div>
        {redeemMsg && (
          <div className={`flex items-start gap-1.5 mt-2.5 !text-xs font-medium ${redeemMsg.ok ? 'text-[var(--color-trust-high)]' : 'text-[var(--color-trust-low)]'}`}>
            {redeemMsg.ok
              ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
            <span>{redeemMsg.text}</span>
          </div>
        )}
      </div>
    </div>
  )
}
