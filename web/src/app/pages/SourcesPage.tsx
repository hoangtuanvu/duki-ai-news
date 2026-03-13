import { useState, useEffect, useCallback, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { getSources, createSource, triggerIngestion, deleteSource, unsubscribeSource, updateSource } from '../../lib/api'
import {
  Plus, Rss, Shield, AlertCircle, CheckCircle, RefreshCw,
  AlertTriangle, Globe, Clock, Zap, Trash2, ExternalLink, Edit2, X, Check, Pause, Play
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
}

function timeAgo(dateStr: string | null) {
  if (!dateStr) return 'never'
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function HealthGauge({ score }: { score: number | null }) {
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

export default function SourcesPage() {
  const { t } = useTranslation()
  const [sources, setSources] = useState<Source[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [url, setUrl] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadingSources, setLoadingSources] = useState(true)
  const [ingesting, setIngesting] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editState, setEditState] = useState<EditState>({ name: '', url: '', feed_url: '' })
  const [savingEdit, setSavingEdit] = useState(false)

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

  useEffect(() => { loadSources() }, [loadSources])

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const source = await createSource(url, feedUrl || undefined, name || undefined)
      setSources((prev) => [source, ...prev])
      setSuccess(t('sources.added'))
      setUrl('')
      setFeedUrl('')
      setName('')
      setShowAdd(false)
      setTimeout(() => setSuccess(''), 5000)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleIngest = async (sourceId: string) => {
    setIngesting((prev) => new Set(prev).add(sourceId))
    try {
      await triggerIngestion(sourceId)
      setSuccess(t('sources.ingestionTriggered'))
      setTimeout(() => setSuccess(''), 5000)
    } catch (err: any) {
      setError(err.message)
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
      setSuccess(t('sources.deleted'))
      setTimeout(() => setSuccess(''), 5000)
    } catch (err: any) {
      setError(err.message)
      setConfirmDelete(null)
    }
  }

  const handleUnsubscribe = async (sourceId: string) => {
    try {
      await unsubscribeSource(sourceId)
      setSources((prev) => prev.filter((s) => s.id !== sourceId))
      setConfirmDelete(null)
      setSuccess(t('sources.unsubscribed'))
      setTimeout(() => setSuccess(''), 5000)
    } catch (err: any) {
      setError(err.message)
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

  const cancelEdit = () => {
    setEditingId(null)
  }

  const handleToggleActive = async (source: Source) => {
    const newActive = !source.is_active
    setSources((prev) => prev.map((s) => s.id === source.id ? { ...s, is_active: newActive } : s))
    try {
      await updateSource(source.id, { is_active: newActive })
      setSuccess(newActive ? t('sources.resumed') : t('sources.paused'))
      setTimeout(() => setSuccess(''), 4000)
    } catch (err: any) {
      // Revert on failure
      setSources((prev) => prev.map((s) => s.id === source.id ? { ...s, is_active: source.is_active } : s))
      setError(err.message)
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
      setSuccess(t('sources.updated'))
      setTimeout(() => setSuccess(''), 4000)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setSavingEdit(false)
    }
  }

  const openLink = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-end justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('sources.title')}</h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mt-1">
            {sources.length === 1 ? t('sources.configuredOne') : t('sources.configured', { count: sources.length })}
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors duration-150 min-h-[44px]"
        >
          <Plus className="w-4 h-4" /> {t('sources.add')}
        </button>
      </div>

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

      {/* Add source form */}
      {showAdd && (
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6 mb-6">
          <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">{t('sources.addNew')}</h3>
          <p className="text-xs text-[var(--color-text-tertiary)] mb-5">{t('sources.autoDiscover')}</p>
          <form onSubmit={handleAdd} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('sources.siteUrl')}</label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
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
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                placeholder="My News Source"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
              >
                {loading ? t('sources.adding') : t('sources.add')}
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
      ) : sources.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
            <Rss className="w-8 h-8 text-[var(--color-ai-accent)]" />
          </div>
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('sources.noSources')}</h3>
          <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto mb-6">
            {t('sources.noSourcesDesc')}
          </p>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors duration-150 min-h-[44px]"
          >
            <Plus className="w-4 h-4" /> {t('sources.addFirst')}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {sources.map((source) => (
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
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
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
                        <Clock className="w-3 h-3" /> {t('sources.lastFetched')} {timeAgo(source.last_fetched_at)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => handleIngest(source.id)}
                      disabled={ingesting.has(source.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 rounded-lg hover:bg-[var(--color-ai-accent)]/12 transition-colors duration-150 disabled:opacity-50 min-h-[36px]"
                      title="Fetch new articles now"
                    >
                      {ingesting.has(source.id) ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                      Fetch
                    </button>
                    {source.is_owner && (
                      <button
                        onClick={() => handleToggleActive(source)}
                        className={`p-2 rounded-lg transition-colors ${
                          source.is_active
                            ? 'text-[var(--color-trust-mid)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-mid)]/8'
                            : 'text-[var(--color-trust-high)] hover:text-[var(--color-trust-high)] hover:bg-[var(--color-trust-high)]/8'
                        }`}
                        title={source.is_active ? t('sources.pauseSource') : t('sources.resumeSource')}
                      >
                        {source.is_active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    {source.is_owner && (
                      <button
                        onClick={() => startEdit(source)}
                        className="p-2 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] rounded-lg transition-colors"
                        title={t('sources.editSource')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {confirmDelete === source.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => source.is_owner ? handleDelete(source.id) : handleUnsubscribe(source.id)}
                          className="px-2.5 py-1.5 text-xs font-medium text-white bg-[var(--color-trust-low)] rounded-lg hover:bg-red-600 transition-colors min-h-[36px]"
                        >
                          {t('sources.confirm')}
                        </button>
                        <button
                          onClick={() => setConfirmDelete(null)}
                          className="px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] rounded-lg hover:bg-[var(--color-border)] transition-colors min-h-[36px]"
                        >
                          {t('sources.cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(source.id)}
                        className="p-2 text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-red-50 rounded-lg transition-colors"
                        title={source.is_owner ? t('sources.deleteSource') : t('sources.removeSource')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
