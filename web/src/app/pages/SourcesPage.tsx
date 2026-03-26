import { useState, useEffect, useCallback, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  getSources, createSource, triggerIngestion, deleteSource, unsubscribeSource,
  updateSource, getSuggestedSources, getDiscoverySources,
  getSourceLimitStatus, SourceLimitStatus,
} from '../../lib/api'
import {
  Plus, Rss, Shield, AlertCircle, CheckCircle, RefreshCw,
  AlertTriangle, Globe, Clock, Zap, Trash2, ExternalLink, Edit2,
  X, Check, Pause, Play, Sparkles, Crown,
} from 'lucide-react'

interface Source {
  id: string
  url: string
  feed_url: string | null
  name: string | null
  health_score: number | null
  fetch_success_rate: number | null
  error_count: number
  paywall_flag: boolean
  is_active: boolean
  created_at: string
  last_fetched_at: string | null
  is_owner: boolean
  is_subscribed: boolean
  is_system?: boolean
}

function timeAgo(dateStr: string | null, t?: (key: string, options?: any) => string) {
  if (!dateStr) return t ? t('common.never') : 'never'
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (t) {
    if (mins < 1) return t('common.justNow')
    if (mins < 60) return t('common.minsAgo', { count: mins })
    const hours = Math.floor(mins / 60)
    if (hours < 24) return t('common.hoursAgo', { count: hours })
    return t('common.daysAgo', { count: Math.floor(hours / 24) })
  }
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

type DiscoverKind = 'network' | 'new'

interface DiscoverItem {
  _kind: DiscoverKind
  id: string
  name: string | null
  url: string
  feed_url?: string | null
  description?: string | null
  matched_topics: string[]
  health_score?: number | null
  article_count?: number
  quality_score?: number | null
  verified?: boolean
}

type SourceTab = 'all' | 'mine' | 'subscribed'

function HealthGauge({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="text-xs text-[var(--color-text-tertiary)]">—</span>
  const pct = Math.round(score * 100)
  const color = pct >= 80 ? 'var(--color-trust-high)' : pct >= 50 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)'
  const Icon = pct >= 80 ? Shield : AlertTriangle
  return (
    <div className="flex items-center gap-1.5">
      <Icon className="w-3.5 h-3.5" style={{ color }} />
      <div className="w-16 h-1.5 bg-[var(--color-surface)] rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-xs font-semibold" style={{ color }}>{pct}%</span>
    </div>
  )
}

interface EditState {
  name: string
  url: string
  feed_url: string
}

function toTitleCase(text: string): string {
  return text
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function sanitizeSourceName(input: string): string {
  return toTitleCase(
    input
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/[/?#].*$/, '')
      .replace(/\.(com|net|org|io|co|ai|news|vn|us|uk|tv|dev|app|info|biz)$/i, '')
      .replace(/[._+-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function deriveSourceNameFromUrl(rawUrl: string): string {
  const value = rawUrl.trim()
  if (!value) return ''
  try {
    const parsed = new URL(value.includes('://') ? value : `https://${value}`)
    return sanitizeSourceName(parsed.hostname)
  } catch {
    return sanitizeSourceName(value)
  }
}

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export default function SourcesPage() {
  const { t } = useTranslation()

  const [sources, setSources] = useState<Source[]>([])
  const [loadingSources, setLoadingSources] = useState(true)
  const [activeTab, setActiveTab] = useState<SourceTab>('all')
  const [limitStatus, setLimitStatus] = useState<SourceLimitStatus | null>(null)

  const [showAdd, setShowAdd] = useState(false)
  const [url, setUrl] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [name, setName] = useState('')
  const [nameEdited, setNameEdited] = useState(false)
  const [adding, setAdding] = useState(false)

  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const [ingesting, setIngesting] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editState, setEditState] = useState<EditState>({ name: '', url: '', feed_url: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  const [discoverItems, setDiscoverItems] = useState<DiscoverItem[]>([])
  const [discoverTopics, setDiscoverTopics] = useState<string[]>([])
  const [addingDiscover, setAddingDiscover] = useState<Set<string>>(new Set())

  const refreshLimitStatus = useCallback(async () => {
    getSourceLimitStatus().then(setLimitStatus).catch(() => { })
  }, [])

  const loadSources = useCallback(async () => {
    setLoadingSources(true)
    try {
      const data = await getSources()
      setSources(data)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoadingSources(false)
    }
  }, [])

  useEffect(() => {
    loadSources()
    refreshLimitStatus()
  }, [loadSources, refreshLimitStatus])

  useEffect(() => {
    Promise.allSettled([
      getSuggestedSources(5),
      getDiscoverySources(5),
    ]).then(([suggestResult, discoveryResult]) => {
      const merged: DiscoverItem[] = []
      const topics = new Set<string>()

      if (suggestResult.status === 'fulfilled') {
        for (const item of suggestResult.value.suggestions) {
          merged.push({
            _kind: 'network',
            id: `net-${item.id}`,
            name: item.name,
            url: item.url,
            matched_topics: item.matched_topics,
            health_score: item.health_score,
            article_count: item.article_count,
          })
        }
        suggestResult.value.based_on_topics.forEach((tp) => topics.add(tp))
      }

      if (discoveryResult.status === 'fulfilled') {
        for (const item of discoveryResult.value.sources) {
          merged.push({
            _kind: 'new',
            id: `disc-${item.id}`,
            name: item.name,
            url: item.url,
            feed_url: item.feed_url,
            description: item.description,
            matched_topics: item.matched_topics,
            quality_score: item.quality_score,
            verified: item.verified,
          })
        }
        discoveryResult.value.based_on_topics.forEach((tp) => topics.add(tp))
      }

      setDiscoverItems(merged)
      setDiscoverTopics(Array.from(topics).slice(0, 5))
    })
  }, [])

  const showErr = (msg: string) => { setError(msg); setTimeout(() => setError(''), 6000) }
  const showOk = (msg: string) => { setSuccess(msg); setTimeout(() => setSuccess(''), 5000) }

  const handleAddDiscover = async (item: DiscoverItem) => {
    setAddingDiscover((prev) => new Set(prev).add(item.id))
    try {
      const itemFeedUrl = item._kind === 'new' ? (item.feed_url ?? undefined) : undefined
      const source = await createSource(item.url, itemFeedUrl, item.name ?? undefined)
      setSources((prev) => [source, ...prev])
      setDiscoverItems((prev) => prev.filter((d) => d.id !== item.id))
      showOk(t('sources.added'))
      refreshLimitStatus()
    } catch (err: any) {
      if (err.message === 'SOURCE_LIMIT_REACHED') {
        showErr(t('sources.limitReached'))
      } else {
        showErr(err.message)
      }
    } finally {
      setAddingDiscover((prev) => { const next = new Set(prev); next.delete(item.id); return next })
    }
  }

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    setAdding(true)
    try {
      const autoName = deriveSourceNameFromUrl(url)
      const cleanedName = sanitizeSourceName(name || autoName)
      const source = await createSource(url, feedUrl || undefined, cleanedName || undefined)
      setSources((prev) => [source, ...prev])
      showOk(t('sources.added'))
      setUrl('')
      setFeedUrl('')
      setName('')
      setNameEdited(false)
      setShowAdd(false)
      refreshLimitStatus()
    } catch (err: any) {
      if (err.message === 'SOURCE_LIMIT_REACHED') {
        showErr(t('sources.limitReached'))
      } else {
        showErr(err.message)
      }
    } finally {
      setAdding(false)
    }
  }

  const handleIngest = async (sourceId: string) => {
    setIngesting((prev) => new Set(prev).add(sourceId))
    try {
      await triggerIngestion(sourceId)
      showOk(t('sources.ingestionTriggered'))
    } catch (err: any) {
      showErr(err.message)
    } finally {
      setIngesting((prev) => {
        const next = new Set(prev)
        next.delete(sourceId)
        return next
      })
    }
  }

  const handleDelete = async (sourceId: string) => {
    try {
      await deleteSource(sourceId)
      setSources((prev) => prev.filter((s) => s.id !== sourceId))
      setConfirmDelete(null)
      showOk(t('sources.deleted'))
      refreshLimitStatus()
    } catch (err: any) {
      showErr(err.message)
      setConfirmDelete(null)
    }
  }

  const handleUnsubscribe = async (sourceId: string) => {
    try {
      await unsubscribeSource(sourceId)
      setSources((prev) => prev.filter((s) => s.id !== sourceId))
      setConfirmDelete(null)
      showOk(t('sources.unsubscribed'))
      refreshLimitStatus()
    } catch (err: any) {
      showErr(err.message)
      setConfirmDelete(null)
    }
  }

  const startEdit = (source: Source) => {
    setEditingId(source.id)
    setEditState({
      name: source.name || '',
      url: source.url || '',
      feed_url: source.feed_url || '',
    })
  }

  const cancelEdit = () => { setEditingId(null) }

  const handleToggleActive = async (source: Source) => {
    const newActive = !source.is_active
    setSources((prev) => prev.map((s) => s.id === source.id ? { ...s, is_active: newActive } : s))
    try {
      await updateSource(source.id, { is_active: newActive })
      if (source.is_owner) {
        showOk(newActive ? t('sources.resumed') : t('sources.paused'))
      } else {
        showOk(newActive ? t('sources.visibleForYou') : t('sources.hiddenForYou'))
      }
    } catch (err: any) {
      setSources((prev) => prev.map((s) => s.id === source.id ? { ...s, is_active: source.is_active } : s))
      showErr(err.message)
    }
  }

  const handleSaveEdit = async (sourceId: string) => {
    setSavingEdit(true)
    try {
      const updated = await updateSource(sourceId, {
        name: editState.name || undefined,
        url: editState.url || undefined,
        feed_url: editState.feed_url || undefined,
      })
      setSources((prev) => prev.map((s) => s.id === sourceId ? { ...s, ...updated } : s))
      setEditingId(null)
      showOk(t('sources.updated'))
    } catch (err: any) {
      showErr(err.message)
    } finally {
      setSavingEdit(false)
    }
  }

  const openLink = (url: string) => {
    if (!isSafeExternalUrl(url)) return
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const isAtLimit = limitStatus?.at_limit ?? false
  const isFree = limitStatus?.is_free ?? true
  const mineCount = sources.filter((s) => s.is_owner).length
  const subscribedCount = sources.filter((s) => s.is_subscribed && !s.is_owner).length
  const filteredSources = activeTab === 'mine'
    ? sources.filter((s) => s.is_owner)
    : activeTab === 'subscribed'
      ? sources.filter((s) => s.is_subscribed && !s.is_owner)
      : sources

  const followedUrls = new Set(sources.map((s) => s.url?.trim().toLowerCase()))
  const filteredDiscoverItems = discoverItems.filter(
    (item) => !followedUrls.has(item.url?.trim().toLowerCase())
  )

  return (
    <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        {/* Header */}
        <div className="flex items-start justify-between mb-2">
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('sources.title')}</h1>
            <p className="text-sm text-[var(--color-text-tertiary)] mt-1">
              {isFree && limitStatus
                ? t('sources.limitBar', { count: limitStatus.count, limit: limitStatus.limit })
                : t('sources.unlimitedSources')}
            </p>
            {isFree && limitStatus && (
              <div className="mt-2 w-48 h-1.5 bg-[var(--color-surface)] rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((limitStatus.count / (limitStatus.limit ?? 10)) * 100))}%`,
                    backgroundColor: isAtLimit ? 'var(--color-trust-low)' : 'var(--color-trust-high)',
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Page description */}
        <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-6">
          {t('sources.pageDesc')}
        </p>

        <div className="mb-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-[var(--color-text-primary)] mb-2">{t('sources.quickGuideTitle')}</h2>
          <div className="space-y-1.5 text-xs text-[var(--color-text-secondary)]">
            <p>{t('sources.quickGuideStep1')}</p>
            <p>{t('sources.quickGuideStep2')}</p>
            <p>{t('sources.quickGuideStep3')}</p>
          </div>
          <p className="mt-3 text-xs text-[var(--color-text-tertiary)]">{t('sources.quickGuideDisableHint')}</p>
        </div>

        {/* Upgrade CTA */}
        {isAtLimit && (
          <div className="flex items-center gap-3 px-4 py-3 mb-5 rounded-xl bg-amber-50 border border-amber-100">
            <Crown className="w-4 h-4 text-amber-500 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-amber-800">{t('sources.limitReached')}</p>
              <p className="text-xs text-amber-600">{t('sources.limitReachedDesc')}</p>
            </div>
            <Link to="/contact" state={{ fromApp: true }} className="text-xs font-semibold text-amber-700 hover:underline shrink-0">
              {t('sources.contactForPro')}
            </Link>
          </div>
        )}

        {/* Notifications */}
        {success && (
          <div className="flex items-center gap-2 text-sm text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/6 border border-[var(--color-trust-high)]/15 p-4 rounded-xl mb-6" role="status">
            <CheckCircle className="w-4 h-4 shrink-0" /> {success}
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 border border-red-100 p-4 rounded-xl mb-6" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
            <button onClick={() => setError('')} className="ml-auto p-0.5 hover:opacity-70"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* Add button */}
        <div className="flex justify-end mb-4">
          <button
            onClick={() => setShowAdd(!showAdd)}
            disabled={isAtLimit}
            className="inline-flex items-center gap-2 px-4 py-2.5 !text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
          >
            <Plus className="w-4 h-4" /> {t('sources.add')}
          </button>
        </div>

        {/* Add source form */}
        {showAdd && !isAtLimit && (
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6 mb-6">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">{t('sources.addNew')}</h3>
            <p className="text-xs text-[var(--color-text-tertiary)] mb-5">{t('sources.autoDiscover')}</p>
            <form onSubmit={handleAdd} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('sources.siteUrl')}</label>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => {
                    const nextUrl = e.target.value
                    setUrl(nextUrl)
                    if (!nameEdited) {
                      setName(deriveSourceNameFromUrl(nextUrl))
                    }
                  }}
                  required
                  className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                  placeholder="https://example.com"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">
                  {t('sources.rssOptional')} <span className="text-[var(--color-text-tertiary)] font-normal">({t('sources.rssOptionalHint')})</span>
                </label>
                <input
                  type="url"
                  value={feedUrl}
                  onChange={(e) => setFeedUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                  placeholder="https://example.com/feed.xml"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">
                  {t('sources.displayName')} <span className="text-[var(--color-text-tertiary)] font-normal">({t('sources.displayNameHint')})</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    const nextName = e.target.value
                    setName(nextName)
                    setNameEdited(nextName.trim().length > 0)
                  }}
                  className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                  placeholder="My News Source"
                />
                {!nameEdited && name.trim().length > 0 && (
                  <p className="mt-1.5 text-xs text-[var(--color-text-tertiary)]">{t('sources.nameAutoFilledHint')}</p>
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={adding}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
                >
                  {adding ? t('sources.adding') : t('sources.add')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-5 py-2.5 text-sm font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] rounded-xl hover:bg-[var(--color-border)] transition-colors duration-150 min-h-[44px]"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Recommended sources section */}
        {filteredDiscoverItems.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="w-4 h-4 text-[var(--color-ai-accent)]" />
              <h2 className="text-base font-semibold text-[var(--color-text-primary)]">{t('sources.suggestedForYou')}</h2>
            </div>
            <p className="text-xs text-[var(--color-text-tertiary)] mb-1">{t('sources.suggestedForYouDesc')}</p>
            {discoverTopics.length > 0 && (
              <p className="text-xs text-[var(--color-text-tertiary)] mb-4">
                {t('sources.basedOn')}{' '}
                {discoverTopics.map((topic, i) => (
                  <span key={topic}>
                    <span className="font-medium text-[var(--color-ai-accent)]">{t(`topic.${topic}`, { defaultValue: topic })}</span>
                    {i < discoverTopics.length - 1 && ', '}
                  </span>
                ))}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredDiscoverItems.map((item) => {
                const isAdding = addingDiscover.has(item.id)
                const accentColor = item._kind === 'network' ? 'var(--color-ai-accent)' : 'var(--color-trust-high)'
                return (
                  <div
                    key={item.id}
                    className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 transition-all duration-150 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                          <Globe className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] shrink-0" />
                          <span className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                            {item.name || item.url}
                          </span>
                          <span
                            className="text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0"
                            style={{ color: accentColor, backgroundColor: `${accentColor}18` }}
                          >
                            {item._kind === 'network' ? t('sources.inOurNetwork') : t('sources.newBadge')}
                          </span>
                          {item._kind === 'new' && item.verified && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10 shrink-0">
                              {t('sources.verifiedBadge')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--color-text-tertiary)] truncate mb-2">{item.url}</p>
                        {item.description && (
                          <p className="text-xs text-[var(--color-text-tertiary)] line-clamp-2 mb-2">{item.description}</p>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          {item._kind === 'network'
                            ? <HealthGauge score={item.health_score} />
                            : item.quality_score != null && <HealthGauge score={item.quality_score} />
                          }
                          {item._kind === 'network' && item.article_count != null && (
                            <span className="text-[11px] text-[var(--color-text-tertiary)]">
                              {t('sources.articlesMatch', { count: item.article_count })}
                            </span>
                          )}
                        </div>
                        {item.matched_topics.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {item.matched_topics.slice(0, 4).map((topic) => (
                              <span
                                key={topic}
                                className="text-[10px] font-medium px-1.5 py-0.5 rounded-full"
                                style={{ color: accentColor, backgroundColor: `${accentColor}12` }}
                              >
                                {t(`topic.${topic}`, { defaultValue: topic })}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => handleAddDiscover(item)}
                        disabled={isAdding || isAtLimit}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 !text-xs font-medium text-white rounded-xl disabled:opacity-50 transition-colors min-h-[36px]"
                        style={{ backgroundColor: isAtLimit ? 'var(--color-text-tertiary)' : accentColor }}
                      >
                        {isAdding ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                        {t('sources.addSuggested')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Source tabs */}
        {sources.length > 0 && (
          <div className="flex items-center gap-1 mb-4 bg-[var(--color-surface)] rounded-xl p-1">
            {([
              ['all', t('sources.allTab'), sources.length],
              ['mine', t('sources.myTab'), mineCount],
              ['subscribed', t('sources.subscribedTab'), subscribedCount],
            ] as [SourceTab, string, number][]).map(([tab, label, count]) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 !text-xs font-medium py-2 px-3 rounded-lg transition-colors ${activeTab === tab
                  ? 'bg-[var(--color-surface-card)] text-[var(--color-text-primary)] shadow-sm'
                  : 'text-[var(--color-text-tertiary)] hover:!text-[var(--color-text-secondary)]'
                  }`}
              >
                {label}{count > 0 && <span className="ml-1 opacity-60">{count}</span>}
              </button>
            ))}
          </div>
        )}

        {/* Sources list */}
        {loadingSources ? (
          <div className="space-y-3" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 animate-pulse">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="h-4 bg-[var(--color-border)] rounded w-40 mb-2" />
                    <div className="h-3 bg-[var(--color-surface)] rounded w-56" />
                  </div>
                  <div className="h-4 bg-[var(--color-border)] rounded w-16" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredSources.length === 0 ? (
          <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
              <Rss className="w-8 h-8 text-[var(--color-ai-accent)]" />
            </div>
            <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('sources.noSources')}</h3>
            <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">
              {t('sources.noSourcesDesc')}
            </p>
            {activeTab === 'all' && (
              <button
                onClick={() => setShowAdd(true)}
                disabled={isAtLimit}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
              >
                <Plus className="w-4 h-4" /> {t('sources.addFirst')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSources.map((source) => (
              <div key={source.id} className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] hover:border-[var(--color-border-hover)] transition-all duration-150 p-5 sm:p-6">
                {editingId === source.id ? (
                  /* Inline edit form */
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">{t('sources.displayName')}</label>
                      <input
                        type="text"
                        value={editState.name}
                        onChange={(e) => setEditState((s) => ({ ...s, name: e.target.value }))}
                        className="w-full px-3 py-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]"
                        placeholder="Display name"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">{t('sources.siteUrl')}</label>
                      <input
                        type="url"
                        value={editState.url}
                        onChange={(e) => setEditState((s) => ({ ...s, url: e.target.value }))}
                        className="w-full px-3 py-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]"
                        placeholder="https://example.com"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1">{t('sources.rssOptional')}</label>
                      <input
                        type="url"
                        value={editState.feed_url}
                        onChange={(e) => setEditState((s) => ({ ...s, feed_url: e.target.value }))}
                        className="w-full px-3 py-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]"
                        placeholder="https://example.com/feed.xml"
                      />
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => handleSaveEdit(source.id)}
                        disabled={savingEdit}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[var(--color-ai-accent)] rounded-lg hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors min-h-[36px]"
                      >
                        <Check className="w-3.5 h-3.5" /> {savingEdit ? t('sources.saving') : t('sources.save')}
                      </button>
                      <button
                        onClick={cancelEdit}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] rounded-lg hover:bg-[var(--color-border)] transition-colors min-h-[36px]"
                      >
                        <X className="w-3.5 h-3.5" /> {t('sources.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <Globe className="w-4 h-4 text-[var(--color-text-tertiary)] shrink-0" />
                        <h3 className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                          {source.name || source.url}
                        </h3>
                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${source.is_active
                          ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8'
                          : 'text-[var(--color-text-tertiary)] bg-[var(--color-surface)]'
                          }`}>
                          {source.is_active ? t('sources.active') : t('sources.paused')}
                        </span>
                        {source.is_subscribed && !source.is_owner && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8">
                            {t('sources.shared')}
                          </span>
                        )}
                        {source.is_system && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)]">
                            {t('sources.system')}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => openLink(source.feed_url || source.url)}
                        className="flex items-center gap-1 text-xs text-[var(--color-ai-accent)] hover:underline truncate max-w-full mb-2"
                        title={source.feed_url || source.url}
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{source.feed_url || source.url}</span>
                      </button>
                      <div className="flex items-center gap-4 flex-wrap">
                        <HealthGauge score={source.health_score} />
                        <span className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {t('sources.lastFetched')} {timeAgo(source.last_fetched_at, t)}
                        </span>
                      </div>
                    </div>
                    <div className="w-full sm:w-auto sm:shrink-0">
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
                        <button
                          onClick={() => handleToggleActive(source)}
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 !text-xs font-medium rounded-lg transition-colors min-h-[40px] ${source.is_active
                            ? 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/8 hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-mid)]/15'
                            : 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8 hover:text-[var(--color-trust-high)] hover:bg-[var(--color-trust-high)]/15'
                            }`}
                          title={source.is_owner
                            ? source.is_active ? t('sources.pauseSource') : t('sources.resumeSource')
                            : source.is_active ? t('sources.disableForMe') : t('sources.enableForMe')
                          }
                        >
                          {source.is_active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {source.is_active ? t('sources.disable') : t('sources.enable')}
                        </button>
                        {source.is_owner && (
                          <button
                            onClick={() => startEdit(source)}
                            className="inline-flex items-center justify-center p-2 !text-[var(--color-text-tertiary)] hover:!text-[var(--color-text-primary)] hover:!bg-[var(--color-surface)] rounded-lg transition-colors min-h-[40px]"
                            title={t('sources.editSource')}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(source.is_owner || source.is_subscribed) && (
                          confirmDelete === source.id ? (
                            <>
                              <button
                                onClick={() => source.is_owner ? handleDelete(source.id) : handleUnsubscribe(source.id)}
                                className="inline-flex items-center justify-center px-2.5 py-2 !text-xs font-medium text-white bg-[var(--color-trust-low)] rounded-lg hover:bg-red-600 transition-colors min-h-[40px]"
                              >
                                {t('sources.confirm')}
                              </button>
                              <button
                                onClick={() => setConfirmDelete(null)}
                                className="inline-flex items-center justify-center px-2.5 py-2 !text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] rounded-lg hover:bg-[var(--color-border)] transition-colors min-h-[40px]"
                              >
                                {t('sources.cancel')}
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={() => setConfirmDelete(source.id)}
                              className="inline-flex items-center justify-center p-2 !text-[var(--color-text-tertiary)] hover:!text-[var(--color-trust-low)] hover:!bg-red-50 rounded-lg transition-colors min-h-[40px]"
                              title={source.is_owner ? t('sources.deleteSource') : t('sources.removeSource')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
