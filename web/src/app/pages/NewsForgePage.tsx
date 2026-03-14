import { useState, useEffect, useRef, FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { generateDraft, getGenerationJob, listGenerationJobs, getBookmarks, deleteGenerationJob } from '../../lib/api'
import Markdown from 'react-markdown'
import {
  Sparkles, Loader2, PenTool,
  AlertCircle, ChevronDown, ChevronUp, Newspaper, TrendingUp,
  Globe, Lightbulb, History, Edit3, Eye, Copy, Check, Search, X, Bookmark, Trash2
} from 'lucide-react'

interface GenerationJob {
  id: string
  status: string
  prompt: string
  draft: string | null
  ai_watermark: boolean
  model: string | null
  temperature: number | null
  source_article_ids: string[] | null
  created_at: string
  published_at: string | null
}

const PROMPT_TEMPLATES = [
  { icon: Newspaper, labelKey: 'newsforge.tplBreaking', promptDescKey: 'newsforge.tplBreakingDesc', promptTextKey: 'newsforge.tplBreakingPrompt' },
  { icon: TrendingUp, labelKey: 'newsforge.tplAnalysis', promptDescKey: 'newsforge.tplAnalysisDesc', promptTextKey: 'newsforge.tplAnalysisPrompt' },
  { icon: Globe, labelKey: 'newsforge.tplRoundup', promptDescKey: 'newsforge.tplRoundupDesc', promptTextKey: 'newsforge.tplRoundupPrompt' },
  { icon: Lightbulb, labelKey: 'newsforge.tplOpinion', promptDescKey: 'newsforge.tplOpinionDesc', promptTextKey: 'newsforge.tplOpinionPrompt' },
]

export default function NewsForgePage() {
  const { t } = useTranslation()
  const [prompt, setPrompt] = useState('')
  const [selectedArticles, setSelectedArticles] = useState<{ id: string; title: string; source_name?: string }[]>([])
  const [articleSearch, setArticleSearch] = useState('')
  const [showResults, setShowResults] = useState(false)
  const [allBookmarks, setAllBookmarks] = useState<{ id: string; title: string; source_name?: string }[]>([])
  const searchRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const [job, setJob] = useState<GenerationJob | null>(null)
  const [error, setError] = useState('')
  const [polling, setPolling] = useState(false)
  const [showProvenance, setShowProvenance] = useState(false)
  const [history, setHistory] = useState<GenerationJob[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [showHistory, setShowHistory] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [editedDraft, setEditedDraft] = useState('')
  const [copied, setCopied] = useState(false)

  // Load history + bookmarks on mount
  useEffect(() => {
    listGenerationJobs(20)
      .then(setHistory)
      .catch(() => { })
      .finally(() => setHistoryLoading(false))
    getBookmarks(100)
      .then((data: any) => setAllBookmarks(
        (data.articles || []).map((a: any) => ({ id: a.id, title: a.title, source_name: a.source_name }))
      ))
      .catch(() => {})
  }, [])

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setJob(null)
    setLoading(true)
    setEditMode(false)
    try {
      const ids = selectedArticles.map((a) => a.id)
      const result = await generateDraft(prompt, ids.length > 0 ? ids : undefined)
      setJob(result)
      setPolling(true)
      // Refresh history
      listGenerationJobs(10).then(setHistory).catch(() => { })
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!polling || !job) return
    if (job.status !== 'pending') {
      setPolling(false)
      return
    }
    const timer = setInterval(async () => {
      try {
        const updated = await getGenerationJob(job.id)
        setJob(updated)
        if (updated.status !== 'pending') setPolling(false)
      } catch {
        setPolling(false)
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [polling, job])

  // Close search results on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setShowResults(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const addArticle = (article: { id: string; title: string; source_name?: string }) => {
    setSelectedArticles((prev) => [...prev, article])
    setArticleSearch('')
    setShowResults(false)
  }

  const removeArticle = (id: string) => {
    setSelectedArticles((prev) => prev.filter((a) => a.id !== id))
  }

  const handleNewDraft = () => {
    setJob(null)
    setPrompt('')
    setSelectedArticles([])
    setError('')
    setEditMode(false)
  }

  const handleCopyDraft = () => {
    const text = editMode ? editedDraft : (job?.draft || '')
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => { })
  }

  const handleDeleteJob = async (jobId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await deleteGenerationJob(jobId)
      setHistory((prev) => prev.filter((h) => h.id !== jobId))
      if (job?.id === jobId) setJob(null)
    } catch {}
  }

  const statusConfig: Record<string, { labelKey: string; color: string }> = {
    pending:   { labelKey: 'newsforge.statusPending',  color: 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/8' },
    generated: { labelKey: 'newsforge.statusDraft',    color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' },
    in_review: { labelKey: 'newsforge.statusDraft',    color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' },
    approved:  { labelKey: 'newsforge.statusDraft',    color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' },
    published: { labelKey: 'newsforge.statusDraft',    color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' },
    rejected:  { labelKey: 'newsforge.statusDiscarded', color: 'text-[var(--color-text-tertiary)] bg-[var(--color-surface)]' },
  }

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return t('common.justNow')
    if (diffMins < 60) return t('common.minsAgo', { count: diffMins })
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return t('common.hoursAgo', { count: diffHours })
    return d.toLocaleDateString()
  }

  // Bookmarks filtered by search query (instant, client-side)
  const pickerItems = allBookmarks.filter(
    (b) =>
      !selectedArticles.some((s) => s.id === b.id) &&
      (!articleSearch.trim() || b.title.toLowerCase().includes(articleSearch.trim().toLowerCase()))
  )

  return (
    <div className="max-w-3xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">{t('newsforge.title')}</h1>
            <p className="text-sm text-[var(--color-text-tertiary)] mt-1">
              {t('newsforge.subtitle')}
            </p>
          </div>
          {history.length > 0 && (
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl hover:bg-[var(--color-surface-card)] transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              {t('newsforge.history')} ({history.length})
            </button>
          )}
        </div>
      </div>

      {/* Quick-start templates */}
      {!job && !loading && (
        <div className="grid grid-cols-2 gap-3 mb-6">
          {PROMPT_TEMPLATES.map((tpl, i) => (
            <button
              key={i}
              onClick={() => setPrompt(t(tpl.promptTextKey))}
              className="flex items-start gap-3 p-4 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/[0.02] transition-all text-left group"
            >
              <div className="w-8 h-8 rounded-lg bg-[var(--color-ai-accent)]/8 flex items-center justify-center shrink-0 group-hover:bg-[var(--color-ai-accent)]/15 transition-colors">
                <tpl.icon className="w-4 h-4 text-[var(--color-ai-accent)]" />
              </div>
              <div>
                <span className="text-sm font-medium text-[var(--color-text-primary)]">{t(tpl.labelKey)}</span>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 line-clamp-1">{t(tpl.promptDescKey)}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Compose form */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6 mb-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center">
            <span className="text-xs font-bold text-white">1</span>
          </div>
          <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('newsforge.define')}</span>
        </div>
        <form onSubmit={handleGenerate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('newsforge.promptLabel')}</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              required
              rows={3}
              className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent resize-none transition-shadow"
              placeholder={t('newsforge.promptPlaceholder')}
              style={{ lineHeight: '1.6' }}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">
              {t('newsforge.sourceIds')}
            </label>
            {/* Selected articles chips */}
            {selectedArticles.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {selectedArticles.map((a) => (
                  <span key={a.id} className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20 rounded-lg max-w-[280px]">
                    <span className="truncate">{a.title}</span>
                    <button onClick={() => removeArticle(a.id)} className="shrink-0 hover:text-[var(--color-trust-low)] transition-colors" aria-label="Remove">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {/* Bookmark picker: instant client-side filter */}
            <div className="relative" ref={searchRef}>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
                <input
                  type="text"
                  value={articleSearch}
                  onChange={(e) => { setArticleSearch(e.target.value); setShowResults(true) }}
                  onFocus={() => setShowResults(true)}
                  className="w-full pl-8 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                  placeholder={t('newsforge.searchBookmarks')}
                />
              </div>

              {showResults && (
                <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-lg max-h-[280px] overflow-y-auto">
                  {allBookmarks.length === 0 ? (
                    <p className="px-3.5 py-4 text-xs text-[var(--color-text-tertiary)] text-center">{t('newsforge.noBookmarks')}</p>
                  ) : pickerItems.length > 0 ? (
                    <>
                      <div className="flex items-center gap-1.5 px-3.5 pt-2.5 pb-1">
                        <Bookmark className="w-3 h-3 text-[var(--color-ai-accent)]" />
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-tertiary)]">{t('newsforge.sectionBookmarks')}</span>
                      </div>
                      {pickerItems.map((b) => (
                        <button
                          key={b.id}
                          onMouseDown={(e) => { e.preventDefault(); addArticle(b) }}
                          className="w-full text-left px-3.5 py-2.5 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors border-t border-[var(--color-border)] first:border-t-0"
                        >
                          <span className="line-clamp-1">{b.title}</span>
                          {b.source_name && <span className="block text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{b.source_name}</span>}
                        </button>
                      ))}
                    </>
                  ) : (
                    <p className="px-3.5 py-3 text-xs text-[var(--color-text-tertiary)] text-center">{t('newsforge.noResults')}</p>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? t('newsforge.generating') : t('newsforge.generate')}
          </button>
        </form>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 p-4 rounded-xl mb-6" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Result card */}
      {job && (
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6 mb-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center">
                <span className="text-xs font-bold text-white">2</span>
              </div>
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('newsforge.review')}</span>
            </div>
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${statusConfig[job.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface)]'}`}>
              {t(statusConfig[job.status]?.labelKey || job.status)}
            </span>
          </div>

          {job.status === 'pending' && (
            <div className="flex flex-col items-center gap-3 py-12">
              <Loader2 className="w-6 h-6 text-[var(--color-ai-accent)] animate-spin" />
              <p className="text-sm text-[var(--color-text-tertiary)]">{t('newsforge.generating')}</p>
            </div>
          )}

          {job.draft && (
            <div className="mb-5">
              {/* Draft toolbar */}
              <div className="flex items-center justify-end gap-1.5 mb-3">
                <button
                  onClick={() => {
                    if (!editMode) setEditedDraft(job.draft || '')
                    setEditMode(!editMode)
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition-colors ${editMode ? 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'}`}
                >
                  {editMode ? <Eye className="w-3 h-3" /> : <Edit3 className="w-3 h-3" />}
                  {editMode ? t('newsforge.preview') : t('newsforge.edit')}
                </button>
                <button
                  onClick={handleCopyDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] rounded-lg transition-colors"
                >
                  {copied ? <Check className="w-3 h-3 text-[var(--color-trust-high)]" /> : <Copy className="w-3 h-3" />}
                  {copied ? t('article.copied') : t('article.copy')}
                </button>
              </div>

              {editMode ? (
                <textarea
                  value={editedDraft}
                  onChange={(e) => setEditedDraft(e.target.value)}
                  rows={16}
                  className="w-full px-4 py-3 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent resize-y transition-shadow"
                  style={{ lineHeight: '1.7', fontFamily: 'var(--font-mono, monospace)' }}
                />
              ) : (
                <div
                  className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_p]:leading-[1.7] [&_li]:leading-[1.7] [&_a]:text-[var(--color-ai-accent)] [&_blockquote]:border-l-[var(--color-ai-accent)] [&_blockquote]:text-[var(--color-text-secondary)]"
                  style={{ fontFamily: 'var(--font-sans)' }}
                >
                  <Markdown>{job.draft}</Markdown>
                </div>
              )}
            </div>
          )}

          {/* AI watermark */}
          {job.ai_watermark && (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 px-3 py-1.5 rounded-lg mb-4" aria-label="AI-generated content">
              <Sparkles className="w-3.5 h-3.5" /> {t('newsforge.watermark')}
            </div>
          )}

          {/* Provenance panel */}
          {(job.model || job.temperature != null) && (
            <div className="mb-4">
              <button
                onClick={() => setShowProvenance(!showProvenance)}
                className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors min-h-[36px]"
                aria-expanded={showProvenance}
              >
                {t('newsforge.provenance')}
                {showProvenance ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {showProvenance && (
                <div className="mt-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-1.5">
                  {job.model && <p className="text-xs text-[var(--color-text-secondary)]"><strong>{t('newsforge.model')}:</strong> {job.model}</p>}
                  {job.temperature != null && <p className="text-xs text-[var(--color-text-secondary)]"><strong>{t('newsforge.temperature')}:</strong> {job.temperature}</p>}
                  {job.source_article_ids && job.source_article_ids.length > 0 && (
                    <p className="text-xs text-[var(--color-text-secondary)]"><strong>{t('newsforge.sourceArticles')}:</strong> {job.source_article_ids.length}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2 pt-5 border-t border-[var(--color-surface)]">
            {job.draft && (
              <button
                onClick={handleNewDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl hover:bg-[var(--color-surface-card)] transition-colors duration-150 min-h-[44px]"
              >
                <Sparkles className="w-4 h-4" /> {t('newsforge.newDraft')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* History panel */}
      {showHistory && history.length > 0 && (
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5 mb-6">
          <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-4 flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--color-text-tertiary)]" />
            {t('newsforge.myDrafts')}
          </h3>
          <div className="space-y-2">
            {history.map((h) => (
              <div
                key={h.id}
                className={`flex items-center justify-between p-3 rounded-xl transition-colors ${job?.id === h.id ? 'bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/20' : 'hover:bg-[var(--color-surface)] border border-transparent'}`}
              >
                <button
                  onClick={() => { setJob(h); setShowHistory(false); setEditMode(false) }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-sm text-[var(--color-text-primary)] truncate">{h.prompt}</p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{formatDate(h.created_at)}</p>
                </button>
                <div className="flex items-center gap-1.5 shrink-0 ml-3">
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${statusConfig[h.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface)]'}`}>
                    {t(statusConfig[h.status]?.labelKey || h.status)}
                  </span>
                  <button
                    onClick={(e) => handleDeleteJob(h.id, e)}
                    className="p-1 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
                    title={t('common.delete')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!job && !loading && (
        <div className="text-center py-16">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
            <PenTool className="w-8 h-8 text-[var(--color-ai-accent)]" />
          </div>
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{t('newsforge.noActive')}</h3>
          <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto">
            {t('newsforge.noActiveDesc')}
          </p>
        </div>
      )}
    </div>
  )
}
