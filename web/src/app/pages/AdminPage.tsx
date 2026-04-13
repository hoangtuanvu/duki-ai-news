import { useEffect, useState } from 'react'
import {
  adminGetSources, adminAddSource, adminDeleteSource,
  adminTriggerIngest, adminSeedSources, adminGetStats, makeAdmin,
  adminGetUsers, adminUpdateUser, adminDeleteUser, adminSendNotification, adminSendAiDigest,
  adminSendEmail, adminAdjustUserCredits, AdminCreditOperation, AdminEmailSendPayload,
} from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { setStoredUser } from '../../lib/api'
import { useTranslation } from 'react-i18next'
import {
  Shield, Plus, Loader2, Rss, Trash2, Zap, Database,
  Users, FileText, Activity, RefreshCw, AlertTriangle, Lock, KeyRound,
  Bell, Send, Search, Crown, Mail, CheckCircle, TrendingUp, BarChart3,
  Globe, DollarSign, Repeat2, ArrowUpRight, ArrowDownRight,
} from 'lucide-react'

interface AdminSource {
  id: string
  url: string
  feed_url: string | null
  name: string | null
  health_score: number
  fetch_success_rate: number | null
  last_fetched_at: string | null
  error_count: number
  paywall_flag: boolean
  is_active: boolean
  created_at: string
}

interface Stats {
  users: number
  sources: number
  active_sources: number
  articles: number
  // Growth
  new_users_7d: number
  new_users_30d: number
  // North Star
  war: number
  // Conversion
  pro_users: number
  free_users: number
  conversion_rate: number
  // Retention
  retention_7d: number | null
  cohort_pro_size: number
  // Language
  vi_users: number
  vi_pct: number
  // Revenue
  active_subscriptions: number
  estimated_mrr: number
  // Engagement
  reads_7d: number
}

export default function AdminPage() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [sources, setSources] = useState<AdminSource[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [newFeedUrl, setNewFeedUrl] = useState('')
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  const [seeding, setSeeding] = useState(false)
  const [ingestingIds, setIngestingIds] = useState<Set<string>>(new Set())
  const [activeTab, setActiveTab] = useState<'sources' | 'users' | 'notifications' | 'emails' | 'metrics'>('sources')

  // User management state
  const [adminUsers, setAdminUsers] = useState<any[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [usersLoading, setUsersLoading] = useState(false)
  const [deletingUserIds, setDeletingUserIds] = useState<Set<string>>(new Set())
  const [creditFormByUser, setCreditFormByUser] = useState<Record<string, {
    operation: AdminCreditOperation
    amount: string
    targetBalance: string
    reason: string
  }>>({})
  const [creditSubmittingIds, setCreditSubmittingIds] = useState<Set<string>>(new Set())

  // Notification state
  const [notifTitle, setNotifTitle] = useState('')
  const [notifBody, setNotifBody] = useState('')
  const [notifSending, setNotifSending] = useState(false)
  const [digestSending, setDigestSending] = useState(false)

  // Make-admin form state
  const [adminKey, setAdminKey] = useState('')
  const [makingAdmin, setMakingAdmin] = useState(false)
  const [makeAdminError, setMakeAdminError] = useState('')
  const [makeAdminSuccess, setMakeAdminSuccess] = useState('')

  // Email sender state
  const [emailType, setEmailType] = useState('welcome')
  const [emailToAddress, setEmailToAddress] = useState('')
  const [emailToName, setEmailToName] = useState('')
  const [emailMode, setEmailMode] = useState<'test' | 'broadcast'>('test')
  const [emailParams, setEmailParams] = useState<Record<string, string>>({})
  const [emailSending, setEmailSending] = useState(false)
  const [emailResult, setEmailResult] = useState<{ ok: boolean; message: string } | null>(null)

  const loadData = async () => {
    setLoading(true)
    setError('')
    try {
      const [srcData, statsData] = await Promise.all([
        adminGetSources(),
        adminGetStats(),
      ])
      setSources(srcData)
      setStats(statsData)
    } catch (err: any) {
      setError(err.message || t('admin.loadError'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (user?.is_admin) loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.is_admin])

  const handleMakeAdmin = async () => {
    if (!adminKey.trim()) return
    setMakingAdmin(true)
    setMakeAdminError('')
    setMakeAdminSuccess('')
    try {
      const updatedUser = await makeAdmin(adminKey.trim())
      // Update auth store + localStorage so admin nav appears immediately
      const next = { ...user!, is_admin: true }
      setUser(next)
      setStoredUser(next)
      setMakeAdminSuccess(t('admin.accessGranted'))
      setTimeout(() => window.location.reload(), 1000)
    } catch (err: any) {
      setMakeAdminError(err.message || t('admin.invalidKey'))
    } finally {
      setMakingAdmin(false)
    }
  }

  // Non-admin gate: show unlock form instead of 403
  if (!user?.is_admin) {
    return (
      <div className="max-w-md mx-auto mt-16">
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6 text-[var(--color-ai-accent)]" />
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text-primary)] mb-1">{t('admin.accessRequired')}</h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mb-6"
            dangerouslySetInnerHTML={{ __html: t('admin.unlockInstructions') }}
          />
          <div className="flex gap-2">
            <input
              type="password"
              value={adminKey}
              onChange={(e) => setAdminKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleMakeAdmin()}
              placeholder={t('admin.setupKeyPlaceholder')}
              className="flex-1 px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]"
            />
            <button
              onClick={handleMakeAdmin}
              disabled={makingAdmin || !adminKey.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40"
            >
              {makingAdmin ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              {t('admin.unlock')}
            </button>
          </div>
          {makeAdminError && (
            <p className="mt-3 text-sm text-[var(--color-trust-low)]">{makeAdminError}</p>
          )}
          {makeAdminSuccess && (
            <p className="mt-3 text-sm text-[var(--color-trust-high)]">{makeAdminSuccess}</p>
          )}
          <p className="mt-6 text-xs text-[var(--color-text-tertiary)]"
            dangerouslySetInnerHTML={{ __html: t('admin.keyHelpText') }}
          />
        </div>
      </div>
    )
  }

  const handleAdd = async () => {
    if (!newUrl.trim()) return
    setAdding(true)
    try {
      await adminAddSource(newUrl.trim(), newFeedUrl.trim() || undefined, newName.trim() || undefined)
      setNewUrl('')
      setNewFeedUrl('')
      setNewName('')
      await loadData()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setAdding(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm(t('admin.confirmDeactivate'))) return
    try {
      await adminDeleteSource(id)
      await loadData()
    } catch (err: any) {
      setError(err.message)
    }
  }

  const handleIngest = async (id: string) => {
    setIngestingIds((prev) => new Set(prev).add(id))
    try {
      await adminTriggerIngest(id)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIngestingIds((prev) => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  const handleSeed = async () => {
    setSeeding(true)
    try {
      await adminSeedSources()
      await loadData()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setSeeding(false)
    }
  }

  // User management
  const loadUsers = async (search?: string) => {
    setUsersLoading(true)
    try {
      const data = await adminGetUsers(search || undefined)
      setAdminUsers(data.users || [])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setUsersLoading(false)
    }
  }

  const handleUserPlanChange = async (userId: string, plan: string) => {
    try {
      await adminUpdateUser(userId, { plan })
      setAdminUsers((prev) => prev.map((u) => u.id === userId ? { ...u, plan } : u))
    } catch (err: any) {
      setError(err.message)
    }
  }

  const handleToggleUserAdmin = async (userId: string, isAdmin: boolean) => {
    try {
      await adminUpdateUser(userId, { is_admin: !isAdmin })
      setAdminUsers((prev) => prev.map((u) => u.id === userId ? { ...u, is_admin: !isAdmin } : u))
    } catch (err: any) {
      setError(err.message)
    }
  }

  const handleDeleteUser = async (userId: string) => {
    if (!confirm(t('admin.confirmDeleteUser'))) return
    setDeletingUserIds((prev) => new Set(prev).add(userId))
    try {
      await adminDeleteUser(userId)
      setAdminUsers((prev) => prev.filter((u) => u.id !== userId))
    } catch (err: any) {
      setError(err.message || t('admin.deleteUserFailed'))
    } finally {
      setDeletingUserIds((prev) => {
        const next = new Set(prev)
        next.delete(userId)
        return next
      })
    }
  }

  const ensureCreditForm = (userId: string) => {
    setCreditFormByUser((prev) => {
      if (prev[userId]) return prev
      return {
        ...prev,
        [userId]: {
          operation: 'add',
          amount: '',
          targetBalance: '',
          reason: '',
        },
      }
    })
  }

  const updateCreditForm = (userId: string, patch: Partial<{ operation: AdminCreditOperation; amount: string; targetBalance: string; reason: string }>) => {
    setCreditFormByUser((prev) => ({
      ...prev,
      [userId]: {
        operation: prev[userId]?.operation || 'add',
        amount: prev[userId]?.amount || '',
        targetBalance: prev[userId]?.targetBalance || '',
        reason: prev[userId]?.reason || '',
        ...patch,
      },
    }))
  }

  const handleAdjustCredits = async (u: any) => {
    const form = creditFormByUser[u.id] || {
      operation: 'add' as AdminCreditOperation,
      amount: '',
      targetBalance: '',
      reason: '',
    }
    const reason = form.reason.trim()
    if (!reason) {
      setError(t('admin.credits.reasonRequired'))
      return
    }

    const payload: {
      operation: AdminCreditOperation
      amount?: number
      target_balance?: number
      reason: string
    } = {
      operation: form.operation,
      reason,
    }

    if (form.operation === 'set') {
      const target = Number(form.targetBalance)
      if (!Number.isInteger(target) || target < 0) {
        setError(t('admin.credits.invalidTarget'))
        return
      }
      payload.target_balance = target
    } else {
      const amount = Number(form.amount)
      if (!Number.isInteger(amount)) {
        setError(t('admin.credits.invalidAmount'))
        return
      }
      if (form.operation === 'add' && amount <= 0) {
        setError(t('admin.credits.addPositive'))
        return
      }
      if (form.operation === 'adjust' && amount === 0) {
        setError(t('admin.credits.adjustNonZero'))
        return
      }
      payload.amount = amount
    }

    setCreditSubmittingIds((prev) => new Set(prev).add(u.id))
    try {
      const res = await adminAdjustUserCredits(u.id, payload)
      setAdminUsers((prev) => prev.map((x) => (
        x.id === u.id ? { ...x, credits_balance: res.balance_after } : x
      )))
      setCreditFormByUser((prev) => ({
        ...prev,
        [u.id]: {
          operation: form.operation,
          amount: '',
          targetBalance: '',
          reason: '',
        },
      }))
      setError('')
    } catch (err: any) {
      setError(err.message || t('admin.credits.applyFailed'))
    } finally {
      setCreditSubmittingIds((prev) => {
        const next = new Set(prev)
        next.delete(u.id)
        return next
      })
    }
  }

  // Notifications
  const handleSendNotification = async () => {
    if (!notifTitle.trim() || !notifBody.trim()) return
    setNotifSending(true)
    try {
      await adminSendNotification({ title: notifTitle.trim(), body: notifBody.trim(), type: 'system' })
      setNotifTitle('')
      setNotifBody('')
      setError('')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setNotifSending(false)
    }
  }

  const handleSendDigest = async () => {
    setDigestSending(true)
    try {
      await adminSendAiDigest()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setDigestSending(false)
    }
  }

  const handleSendEmail = async () => {
    setEmailSending(true)
    setEmailResult(null)
    try {
      const payload: AdminEmailSendPayload = {
        email_type: emailType,
        params: Object.fromEntries(
          Object.entries(emailParams).map(([k, v]) => [k, v])
        ),
      }
      if (emailMode === 'test') {
        if (!emailToAddress.trim()) {
          setEmailResult({ ok: false, message: t('admin.email.toRequired') })
          return
        }
        payload.to_email = emailToAddress.trim()
        payload.to_name = emailToName.trim() || undefined
      } else {
        payload.broadcast_all = true
      }
      const res = await adminSendEmail(payload)
      setEmailResult({
        ok: true,
        message: t('admin.email.success', {
          count: res.recipients ?? 1,
          status: res.status,
        }),
      })
    } catch (err: any) {
      setEmailResult({ ok: false, message: err.message || t('common.error') })
    } finally {
      setEmailSending(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--color-text-tertiary)]" />
      </div>
    )
  }

  if (error && !sources.length) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-red-50 text-[var(--color-trust-low)] p-5 rounded-2xl border border-red-100 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight flex items-center gap-2">
            <Shield className="w-6 h-6 text-[var(--color-ai-accent)]" /> {t('admin.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mt-1">{t('admin.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={handleSeed} disabled={seeding} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg bg-[var(--color-surface-card)] border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] disabled:opacity-40">
            {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
            {t('admin.seedDefaults')}
          </button>
          <button onClick={loadData} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg bg-[var(--color-surface-card)] border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]">
            <RefreshCw className="w-3.5 h-3.5" /> {t('admin.refresh')}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 text-sm text-[var(--color-trust-low)] bg-red-50 p-3 rounded-xl border border-red-100">
          {error}
        </div>
      )}

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { label: t('admin.users'), value: stats.users, icon: Users, color: 'var(--color-ai-accent)' },
            { label: t('admin.sourceList'), value: stats.sources, icon: Rss, color: 'var(--color-trust-high)' },
            { label: t('admin.active'), value: stats.active_sources, icon: Activity, color: 'var(--color-trust-mid)' },
            { label: t('admin.articles'), value: stats.articles, icon: FileText, color: 'var(--color-text-primary)' },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4 text-center">
              <Icon className="w-5 h-5 mx-auto mb-1" style={{ color }} />
              <div className="text-xl font-bold text-[var(--color-text-primary)]">{value}</div>
              <div className="text-xs text-[var(--color-text-tertiary)]">{label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Tab navigation */}
      <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-xl w-fit mb-6 flex-wrap">
        {([
          { key: 'metrics' as const, label: t('admin.metrics'), icon: BarChart3 },
          { key: 'sources' as const, label: t('admin.sourceList'), icon: Rss },
          { key: 'users' as const, label: t('admin.userManagement'), icon: Users },
          { key: 'notifications' as const, label: t('admin.notifications'), icon: Bell },
          { key: 'emails' as const, label: t('admin.emails'), icon: Mail },
        ]).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => {
              setActiveTab(key)
              if (key === 'users' && adminUsers.length === 0) loadUsers()
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-all duration-150 min-h-[36px] ${activeTab === key
              ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
              : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
              }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* ── METRICS TAB (Product Strategy Dashboard) ── */}
      {activeTab === 'metrics' && stats && (
        <div className="space-y-6">
          {/* North Star Section */}
          <div className="bg-gradient-to-br from-[var(--color-ai-accent)]/10 to-transparent rounded-2xl border border-[var(--color-ai-accent)]/20 p-5">
            <div className="flex items-center gap-2 mb-1">
              <TrendingUp className="w-4 h-4 text-[var(--color-ai-accent)]" />
              <span className="text-xs font-bold text-[var(--color-ai-accent)] uppercase tracking-widest">{t('admin.metrics.northStarLabel')}</span>
            </div>
            <div className="flex items-end gap-4">
              <div>
                <div className="text-4xl font-black text-[var(--color-text-primary)] tabular-nums">{stats.war.toLocaleString()}</div>
                <div className="text-sm font-medium text-[var(--color-text-secondary)] mt-0.5">{t('admin.metrics.war')}</div>
                <div className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('admin.metrics.warDesc')}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="text-xl font-bold text-[var(--color-text-primary)] tabular-nums">{stats.reads_7d.toLocaleString()}</div>
                <div className="text-xs text-[var(--color-text-tertiary)]">{t('admin.metrics.reads7d')}</div>
              </div>
            </div>
          </div>

          {/* 2×2 Strategy Metrics Grid */}
          <div className="grid grid-cols-2 gap-3">
            {/* Conversion Rate */}
            <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4">
              <div className="flex items-center gap-2 mb-2">
                <ArrowUpRight className="w-4 h-4 text-[var(--color-trust-high)]" />
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{t('admin.metrics.conversion')}</span>
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">{stats.conversion_rate}%</div>
              <div className="text-[11px] text-[var(--color-text-tertiary)] mt-1">
                {stats.pro_users} Pro / {stats.free_users} Free · {t('admin.metrics.target')}: 8–12%
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-[var(--color-surface)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--color-trust-high)]"
                  style={{ width: `${Math.min(stats.conversion_rate / 12 * 100, 100)}%` }}
                />
              </div>
            </div>

            {/* 7-day Retention */}
            <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4">
              <div className="flex items-center gap-2 mb-2">
                <Repeat2 className="w-4 h-4 text-[var(--color-trust-mid)]" />
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{t('admin.metrics.retention7d')}</span>
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">
                {stats.retention_7d !== null ? `${stats.retention_7d}%` : '—'}
              </div>
              <div className="text-[11px] text-[var(--color-text-tertiary)] mt-1">
                {stats.cohort_pro_size > 0
                  ? `${stats.cohort_pro_size} ${t('admin.metrics.cohortSize')} · ${t('admin.metrics.target')}: ≥60%`
                  : t('admin.metrics.cohortEmpty')}
              </div>
              {stats.retention_7d !== null && (
                <div className="mt-2 h-1.5 rounded-full bg-[var(--color-surface)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--color-trust-mid)]"
                    style={{ width: `${Math.min(stats.retention_7d / 60 * 100, 100)}%` }}
                  />
                </div>
              )}
            </div>

            {/* Estimated MRR */}
            <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4">
              <div className="flex items-center gap-2 mb-2">
                <DollarSign className="w-4 h-4 text-[var(--color-trust-high)]" />
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{t('admin.metrics.mrr')}</span>
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">
                ${stats.estimated_mrr.toLocaleString()}
              </div>
              <div className="text-[11px] text-[var(--color-text-tertiary)] mt-1">
                {stats.active_subscriptions} {t('admin.metrics.activeSubscriptions')} · $9 {t('admin.metrics.avgArpu')}
              </div>
            </div>

            {/* Vietnamese % */}
            <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] p-4">
              <div className="flex items-center gap-2 mb-2">
                <Globe className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{t('admin.metrics.viPct')}</span>
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums">{stats.vi_pct}%</div>
              <div className="text-[11px] text-[var(--color-text-tertiary)] mt-1">
                {stats.vi_users} VI / {stats.users} {t('admin.metrics.totalUsers')} · {t('admin.metrics.target')}: ≥35%
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-[var(--color-surface)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--color-ai-accent)]"
                  style={{ width: `${Math.min(stats.vi_pct / 35 * 100, 100)}%` }}
                />
              </div>
            </div>
          </div>

          {/* User Growth */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-4">{t('admin.metrics.growth')}</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="text-center">
                <div className="text-xl font-bold text-[var(--color-text-primary)] tabular-nums">{stats.users.toLocaleString()}</div>
                <div className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('admin.metrics.totalUsers')}</div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-[var(--color-trust-high)] tabular-nums">+{stats.new_users_7d}</div>
                <div className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('admin.metrics.newUsers7d')}</div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-[var(--color-ai-accent)] tabular-nums">+{stats.new_users_30d}</div>
                <div className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('admin.metrics.newUsers30d')}</div>
              </div>
            </div>
          </div>
        </div>
      )}
      {activeTab === 'metrics' && !stats && (
        <div className="text-center py-12 text-sm text-[var(--color-text-tertiary)]">{t('admin.metrics.noData')}</div>
      )}

      {/* ── SOURCES TAB ── */}
      {activeTab === 'sources' && (
        <>
          {/* Add source form */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 mb-6">
            <h2 className="font-semibold text-[var(--color-text-primary)] mb-3">{t('admin.addSource')}</h2>
            <div className="grid gap-2 sm:grid-cols-3 mb-3">
              <input
                type="text" value={newUrl} onChange={(e) => setNewUrl(e.target.value)}
                placeholder={t('admin.siteUrlPlaceholder')}
                className="px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
              <input
                type="text" value={newFeedUrl} onChange={(e) => setNewFeedUrl(e.target.value)}
                placeholder={t('admin.feedUrlPlaceholder')}
                className="px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
              <input
                type="text" value={newName} onChange={(e) => setNewName(e.target.value)}
                placeholder={t('admin.displayNamePlaceholder')}
                className="px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
            </div>
            <button onClick={handleAdd} disabled={adding || !newUrl.trim()} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40">
              {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {t('admin.addSource')}
            </button>
          </div>

          {/* Source list */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--color-border)]">
              <h2 className="font-semibold text-[var(--color-text-primary)]">{t('admin.sourcesCount', { count: sources.length })}</h2>
            </div>
            <div className="divide-y divide-[var(--color-border)]">
              {sources.map((s) => {
                const healthPct = Math.round((s.health_score || 0) * 100)
                const healthColor = healthPct >= 80 ? 'var(--color-trust-high)' : healthPct >= 50 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)'
                return (
                  <div key={s.id} className="px-5 py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`font-medium text-sm ${s.is_active ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-tertiary)] line-through'}`}>
                          {s.name || s.url}
                        </span>
                        {!s.is_active && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]">{t('admin.inactive')}</span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--color-text-tertiary)] truncate">{s.url}</div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-[var(--color-text-tertiary)]">
                        <span style={{ color: healthColor }}>{t('admin.health', { pct: healthPct })}</span>
                        {s.error_count > 0 && <span className="text-[var(--color-trust-low)]">{t('admin.errors', { count: s.error_count })}</span>}
                        {s.last_fetched_at && <span>{t('admin.lastFetch', { date: new Date(s.last_fetched_at).toLocaleString() })}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleIngest(s.id)}
                        disabled={ingestingIds.has(s.id)}
                        className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-ai-accent)] disabled:opacity-40"
                        title={t('admin.triggerIngestion')}
                      >
                        {ingestingIds.has(s.id) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => handleDelete(s.id)}
                        className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-trust-low)]"
                        title={t('admin.deactivateSource')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
              {sources.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[var(--color-text-tertiary)]">
                  {t('admin.noSourcesHint')}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ── USERS TAB ── */}
      {activeTab === 'users' && (
        <div>
          <div className="mb-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-text-tertiary)]" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => { setUserSearch(e.target.value); loadUsers(e.target.value) }}
                placeholder={t('admin.searchUsers')}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
            </div>
          </div>

          {usersLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--color-text-tertiary)]" />
            </div>
          ) : (
            <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--color-border)]">
                <h2 className="font-semibold text-[var(--color-text-primary)]">{t('admin.users')} ({adminUsers.length})</h2>
              </div>
              <div className="divide-y divide-[var(--color-border)]">
                {adminUsers.map((u) => (
                  <div key={u.id} className="px-5 py-3 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-[var(--color-text-primary)]">{u.name || t('admin.noName')}</span>
                        {u.is_admin && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] font-medium">Admin</span>
                        )}
                        {u.plan !== 'free' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)] font-medium flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" /> {u.plan}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--color-text-tertiary)]">{u.email}</div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">
                        AI: {u.ai_usage_count || 0} · Q&A: {u.qa_usage_count || 0} · {t('admin.joined', { date: new Date(u.created_at).toLocaleDateString() })}
                      </div>
                      <div className="!text-[11px] text-[var(--color-text-tertiary)] mt-1">
                        {t('admin.credits.currentBalance', { count: u.credits_balance || 0 })}
                      </div>

                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-[120px_110px_1fr_auto] gap-2 items-center" onFocus={() => ensureCreditForm(u.id)}>
                        <select
                          value={creditFormByUser[u.id]?.operation || 'add'}
                          onChange={(e) => updateCreditForm(u.id, { operation: e.target.value as AdminCreditOperation })}
                          className="!text-xs px-2 py-1.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)]"
                        >
                          <option value="add">{t('admin.credits.operation.add')}</option>
                          <option value="adjust">{t('admin.credits.operation.adjust')}</option>
                          <option value="set">{t('admin.credits.operation.set')}</option>
                        </select>

                        {(creditFormByUser[u.id]?.operation || 'add') === 'set' ? (
                          <input
                            type="number"
                            value={creditFormByUser[u.id]?.targetBalance || ''}
                            onChange={(e) => updateCreditForm(u.id, { targetBalance: e.target.value })}
                            placeholder={t('admin.credits.targetPlaceholder')}
                            className="!text-xs px-2 py-1.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)]"
                          />
                        ) : (
                          <input
                            type="number"
                            value={creditFormByUser[u.id]?.amount || ''}
                            onChange={(e) => updateCreditForm(u.id, { amount: e.target.value })}
                            placeholder={t('admin.credits.amountPlaceholder')}
                            className="!text-xs px-2 py-1.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)]"
                          />
                        )}

                        <input
                          type="text"
                          value={creditFormByUser[u.id]?.reason || ''}
                          onChange={(e) => updateCreditForm(u.id, { reason: e.target.value })}
                          placeholder={t('admin.credits.reasonPlaceholder')}
                          className="!text-xs px-2 py-1.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)]"
                        />

                        <button
                          onClick={() => handleAdjustCredits(u)}
                          disabled={creditSubmittingIds.has(u.id)}
                          className="inline-flex items-center justify-center px-3 py-1.5 !text-xs font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40"
                        >
                          {creditSubmittingIds.has(u.id) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t('admin.credits.apply')}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={u.plan || 'free'}
                        onChange={(e) => handleUserPlanChange(u.id, e.target.value)}
                        className="!text-xs px-2 py-1 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)]"
                      >
                        <option value="free">Free</option>
                        <option value="pro">Plus</option>
                        <option value="enterprise">Pro</option>
                      </select>
                      <button
                        onClick={() => handleToggleUserAdmin(u.id, u.is_admin)}
                        className={`text-xs px-2 py-1 rounded-lg font-medium ${u.is_admin ? 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]' : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)]'}`}
                      >
                        <Shield className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteUser(u.id)}
                        disabled={deletingUserIds.has(u.id) || u.id === user?.id}
                        className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-trust-low)] disabled:opacity-40"
                        title={u.id === user?.id ? t('admin.deleteSelfBlocked') : t('admin.deleteUser')}
                      >
                        {deletingUserIds.has(u.id)
                          ? <Loader2 className="w-4 h-4 animate-spin" />
                          : <Trash2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                ))}
                {adminUsers.length === 0 && (
                  <div className="px-5 py-8 text-center text-sm text-[var(--color-text-tertiary)]">{t('admin.noUsersFound')}</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── NOTIFICATIONS TAB ── */}
      {activeTab === 'notifications' && (
        <div className="space-y-6">
          {/* Send broadcast notification */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
              <Send className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('admin.sendNotification')}
            </h2>
            <div className="space-y-3">
              <input
                type="text"
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder={t('admin.notifTitlePlaceholder')}
                className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              />
              <textarea
                value={notifBody}
                onChange={(e) => setNotifBody(e.target.value)}
                placeholder={t('admin.notifBodyPlaceholder')}
                rows={3}
                className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)] resize-none"
              />
              <button
                onClick={handleSendNotification}
                disabled={notifSending || !notifTitle.trim() || !notifBody.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40"
              >
                {notifSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {t('admin.sendNotification')}
              </button>
            </div>
          </div>

          {/* Send AI digest */}
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-2">
              <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('admin.sendDigest')}
            </h2>
            <p className="text-sm text-[var(--color-text-tertiary)] mb-4">
              {t('admin.digestDesc')}
            </p>
            <button
              onClick={handleSendDigest}
              disabled={digestSending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-elevated)] disabled:opacity-40"
            >
              {digestSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
              {t('admin.sendDigest')}
            </button>
          </div>
        </div>
      )}

      {/* ── EMAILS TAB ── */}
      {activeTab === 'emails' && (
        <div className="space-y-6">
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
              <Mail className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('admin.email.title')}
            </h2>
            <p className="text-sm text-[var(--color-text-tertiary)] mb-5">{t('admin.email.desc')}</p>

            {/* Email type */}
            <div className="mb-4">
              <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">{t('admin.email.typeLabel')}</label>
              <select
                value={emailType}
                onChange={(e) => { setEmailType(e.target.value); setEmailParams({}); setEmailResult(null) }}
                className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              >
                <option value="welcome">{t('admin.email.types.welcome')}</option>
                <option value="announcement">{t('admin.email.types.announcement')}</option>
                <option value="digest">{t('admin.email.types.digest')}</option>
                <option value="usage_warning">{t('admin.email.types.usage_warning')}</option>
                <option value="credits">{t('admin.email.types.credits')}</option>
                <option value="streak">{t('admin.email.types.streak')}</option>
                <option value="weekly_report">{t('admin.email.types.weekly_report')}</option>
                <option value="breaking_news">{t('admin.email.types.breaking_news')}</option>
                <option value="broadcast">{t('admin.email.types.broadcast')}</option>
              </select>
            </div>

            {/* Mode */}
            <div className="mb-4">
              <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">{t('admin.email.modeLabel')}</label>
              <div className="flex gap-2">
                {(['test', 'broadcast'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setEmailMode(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${emailMode === m
                      ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)]'
                      : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)]'
                      }`}
                  >
                    {t(`admin.email.mode.${m}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Test recipient */}
            {emailMode === 'test' && (
              <div className="mb-4 grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">{t('admin.email.toEmail')} *</label>
                  <input
                    type="email"
                    value={emailToAddress}
                    onChange={(e) => setEmailToAddress(e.target.value)}
                    placeholder="test@example.com"
                    className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">{t('admin.email.toName')}</label>
                  <input
                    type="text"
                    value={emailToName}
                    onChange={(e) => setEmailToName(e.target.value)}
                    placeholder={t('admin.email.toNamePlaceholder')}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                  />
                </div>
              </div>
            )}

            {emailMode === 'broadcast' && (
              <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                ⚠️ {t('admin.email.broadcastWarning')}
              </div>
            )}

            {/* Type-specific params */}
            {emailType === 'announcement' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'feature_title', label: t('admin.email.param.featureTitle'), placeholder: 'Multi-Angle Analysis', required: true },
                  { key: 'feature_description', label: t('admin.email.param.featureDesc'), placeholder: 'See every story from 4 perspectives…', required: true },
                  { key: 'cta_text', label: t('admin.email.param.ctaText'), placeholder: 'Try It Now' },
                  { key: 'cta_url', label: t('admin.email.param.ctaUrl'), placeholder: 'https://…' },
                ].map(({ key, label, placeholder, required }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}{required ? ' *' : ''}</label>
                    <input
                      type="text"
                      value={emailParams[key] || ''}
                      onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                    />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'usage_warning' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'usage_type', label: t('admin.email.param.usageType'), placeholder: 'summaries' },
                  { key: 'used', label: t('admin.email.param.used'), placeholder: '45' },
                  { key: 'limit', label: t('admin.email.param.limit'), placeholder: '50' },
                  { key: 'plan', label: t('admin.email.param.plan'), placeholder: 'free' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input
                      type="text"
                      value={emailParams[key] || ''}
                      onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                    />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'credits' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'credits_added', label: t('admin.email.param.creditsAdded'), placeholder: '100' },
                  { key: 'total_credits', label: t('admin.email.param.totalCredits'), placeholder: '250' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input type="text" value={emailParams[key] || ''} onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]" />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'streak' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'streak_days', label: t('admin.email.param.streakDays'), placeholder: '7' },
                  { key: 'total_articles', label: t('admin.email.param.totalArticles'), placeholder: '42' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input type="text" value={emailParams[key] || ''} onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]" />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'weekly_report' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'articles_read', label: t('admin.email.param.articlesRead'), placeholder: '20' },
                  { key: 'reading_minutes', label: t('admin.email.param.readingMinutes'), placeholder: '35' },
                  { key: 'top_topics', label: t('admin.email.param.topTopics'), placeholder: 'AI, Finance, Startups' },
                  { key: 'unseen_count', label: t('admin.email.param.unseenCount'), placeholder: '12' },
                  { key: 'current_streak', label: t('admin.email.param.currentStreak'), placeholder: '5' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input type="text" value={emailParams[key] || ''} onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]" />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'breaking_news' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'article_title', label: t('admin.email.param.articleTitle'), placeholder: 'Breaking: OpenAI cuts prices by 40%' },
                  { key: 'source_name', label: t('admin.email.param.sourceName'), placeholder: 'Reuters' },
                  { key: 'article_id', label: t('admin.email.param.articleId'), placeholder: 'uuid or demo' },
                  { key: 'trust_score', label: t('admin.email.param.trustScore'), placeholder: '0.94' },
                  { key: 'topics', label: t('admin.email.param.topics'), placeholder: 'AI, Finance' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input type="text" value={emailParams[key] || ''} onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]" />
                  </div>
                ))}
              </div>
            )}

            {emailType === 'broadcast' && (
              <div className="mb-4 space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-secondary)]">{t('admin.email.params')}</p>
                {[
                  { key: 'subject', label: t('admin.email.param.subject'), placeholder: 'Important update from DukiNews' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{label}</label>
                    <input type="text" value={emailParams[key] || ''} onChange={(e) => setEmailParams((p) => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]" />
                  </div>
                ))}
                <div>
                  <label className="block text-xs text-[var(--color-text-tertiary)] mb-1">{t('admin.email.param.messageHtml')}</label>
                  <textarea
                    value={emailParams['message_html'] || ''}
                    onChange={(e) => setEmailParams((p) => ({ ...p, message_html: e.target.value }))}
                    placeholder="<p>Hello from DukiNews! ...</p>"
                    rows={4}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)] resize-none font-mono"
                  />
                </div>
              </div>
            )}

            {/* Result feedback */}
            {emailResult && (
              <div className={`mb-4 flex items-start gap-2 p-3 rounded-lg text-sm ${emailResult.ok
                ? 'bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-300 border border-green-200 dark:border-green-800'
                : 'bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'
                }`}>
                {emailResult.ok
                  ? <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                }
                {emailResult.message}
              </div>
            )}

            <button
              onClick={handleSendEmail}
              disabled={emailSending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40"
            >
              {emailSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {emailMode === 'test' ? t('admin.email.sendTest') : t('admin.email.sendBroadcast')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
