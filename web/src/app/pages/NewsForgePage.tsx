import { useState, useEffect, useRef, FormEvent, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, Link } from 'react-router-dom'
import { generateDraft, getGenerationJob, listGenerationJobs, getBookmarks, deleteGenerationJob, reviewGenerationJob } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import Markdown from 'react-markdown'
import {
  Sparkles, Loader2, PenTool, Save,
  AlertCircle, ChevronDown, ChevronUp, Newspaper, TrendingUp,
  Globe, Lightbulb, History, Edit3, Eye, Copy, Check, Search, X, Bookmark, Trash2,
  Download, RotateCcw, Clock, FileText, PanelLeftClose, PanelLeftOpen, Zap, ArrowRight, ShieldCheck, FileEdit, Link as LinkIcon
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
  { icon: Newspaper, color: 'text-sky-500', bg: 'bg-sky-500/10 group-hover:bg-sky-500/18', labelKey: 'newsforge.tplBreaking', promptDescKey: 'newsforge.tplBreakingDesc', promptTextKey: 'newsforge.tplBreakingPrompt' },
  { icon: TrendingUp, color: 'text-violet-500', bg: 'bg-violet-500/10 group-hover:bg-violet-500/18', labelKey: 'newsforge.tplAnalysis', promptDescKey: 'newsforge.tplAnalysisDesc', promptTextKey: 'newsforge.tplAnalysisPrompt' },
  { icon: Globe, color: 'text-emerald-500', bg: 'bg-emerald-500/10 group-hover:bg-emerald-500/18', labelKey: 'newsforge.tplRoundup', promptDescKey: 'newsforge.tplRoundupDesc', promptTextKey: 'newsforge.tplRoundupPrompt' },
  { icon: Lightbulb, color: 'text-amber-500', bg: 'bg-amber-500/10 group-hover:bg-amber-500/18', labelKey: 'newsforge.tplOpinion', promptDescKey: 'newsforge.tplOpinionDesc', promptTextKey: 'newsforge.tplOpinionPrompt' },
]

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0
}

function estimateReadTime(text: string): number {
  return Math.max(1, Math.ceil(countWords(text) / 200))
}

export default function NewsForgePage() {
  const { t } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const [prompt, setPrompt] = useState(() => {
    const ins = (location.state as any)?.fromInsights
    if (!ins?.summary) return ''
    const topicPart = ins.topic ? `"${ins.topic}" — ` : ''
    return `${topicPart}${ins.summary}`.slice(0, 800)
  })
  const [selectedArticles, setSelectedArticles] = useState<{ id: string; title: string; source_name?: string }[]>([])
  const [articleSearch, setArticleSearch] = useState('')
  const [allBookmarks, setAllBookmarks] = useState<{ id: string; title: string; source_name?: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [job, setJob] = useState<GenerationJob | null>(null)
  const [error, setError] = useState('')
  const [polling, setPolling] = useState(false)
  const [showProvenance, setShowProvenance] = useState(false)
  const [history, setHistory] = useState<GenerationJob[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [showHistory, setShowHistory] = useState(true)
  const [editMode, setEditMode] = useState(false)
  const [editedDraft, setEditedDraft] = useState('')
  const [saving, setSaving] = useState(false)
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
      .catch(() => { })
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
      listGenerationJobs(20).then(setHistory).catch(() => { })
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

  const addArticle = useCallback((article: { id: string; title: string; source_name?: string }) => {
    setSelectedArticles((prev) => [...prev, article])
    setArticleSearch('')
  }, [])

  const removeArticle = useCallback((id: string) => {
    setSelectedArticles((prev) => prev.filter((a) => a.id !== id))
  }, [])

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

  const handleDownloadDraft = () => {
    const text = editMode ? editedDraft : (job?.draft || '')
    const blob = new Blob([text], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `newsforge-draft-${Date.now()}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleDeleteJob = async (jobId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await deleteGenerationJob(jobId)
      setHistory((prev) => prev.filter((h) => h.id !== jobId))
      if (job?.id === jobId) setJob(null)
    } catch { }
  }

  const handleSaveDraft = async () => {
    if (!job?.id || !editedDraft.trim()) return
    setSaving(true)
    try {
      await reviewGenerationJob(job.id, 'modify', editedDraft)
      setJob({ ...job, draft: editedDraft })
      setHistory(prev => prev.map(h => h.id === job.id ? { ...h, draft: editedDraft } : h))
      setEditMode(false)
    } catch {
      // Save failed silently; user keeps editing
    } finally {
      setSaving(false)
    }
  }

  const statusConfig: Record<string, { labelKey: string; color: string }> = {
    pending: { labelKey: 'newsforge.statusPending', color: 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/10' },
    generated: { labelKey: 'newsforge.statusDraft', color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10' },
    in_review: { labelKey: 'newsforge.statusInReview', color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10' },
    approved: { labelKey: 'newsforge.statusApproved', color: 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10' },
    published: { labelKey: 'newsforge.statusPublished', 'color': 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10' },
    rejected: { labelKey: 'newsforge.statusDiscarded', color: 'text-[var(--color-text-tertiary)] bg-[var(--color-surface-dark)]' },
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

  const pickerItems = allBookmarks.filter(
    (b) =>
      !selectedArticles.some((s) => s.id === b.id) &&
      (!articleSearch.trim() || b.title.toLowerCase().includes(articleSearch.trim().toLowerCase()))
  )

  const draftText = editMode ? editedDraft : (job?.draft || '')
  const draftWords = countWords(draftText)
  const draftReadTime = estimateReadTime(draftText)
  const promptCharCount = prompt.length
  const hasOutput = !!(job && (job.status !== 'pending' || loading))

  // ── Guest gate ─────────────────────────────────────────────
  if (!user) {
    const FEATURES = [
      { icon: <Zap className="w-4 h-4" />, label: t('guestGate.newsforge.f1') },
      { icon: <LinkIcon className="w-4 h-4" />, label: t('guestGate.newsforge.f2') },
      { icon: <ShieldCheck className="w-4 h-4" />, label: t('guestGate.newsforge.f3') },
      { icon: <FileEdit className="w-4 h-4" />, label: t('guestGate.newsforge.f4') },
    ]
    const TEMPLATES_PREVIEW = [
      { icon: Newspaper, label: t('newsforge.tplBreaking'), color: 'text-sky-500', bg: 'bg-sky-500/10' },
      { icon: TrendingUp, label: t('newsforge.tplAnalysis'), color: 'text-violet-500', bg: 'bg-violet-500/10' },
      { icon: Globe, label: t('newsforge.tplRoundup'), color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    ]
    return (
      <div className="min-h-screen">
        {/* Page header */}
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-card)]">
          <div className="max-w-screen-xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[var(--color-text-primary)] leading-tight">{t('nav.newsforge')}</h1>
              <p className="text-[11px] text-[var(--color-text-tertiary)]">{t('guestGate.newsforge.badge')}</p>
            </div>
          </div>
        </div>

        {/* Gate content */}
        <div className="max-w-2xl mx-auto px-4 py-12 sm:py-20">
          <div className="text-center mb-10">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center mx-auto mb-4 shadow-xl" style={{ boxShadow: '0 8px 32px -8px rgba(124,58,237,0.45)' }}>
              <PenTool className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-3" style={{ fontFamily: 'var(--font-display)' }}>
              {t('guestGate.newsforge.title')}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed max-w-md mx-auto">
              {t('guestGate.newsforge.desc')}
            </p>
          </div>

          {/* Blurred compose-form preview */}
          <div className="relative mb-8 rounded-2xl overflow-hidden border border-[var(--color-border)] select-none pointer-events-none">
            <div className="absolute inset-0 z-10 flex items-center justify-center backdrop-blur-sm bg-[var(--color-surface)]/60 rounded-2xl">
              <div className="flex items-center gap-2 px-4 py-2 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-full shadow-md">
                <Sparkles className="w-4 h-4 text-violet-500" />
                <span className="text-sm font-medium text-[var(--color-text-secondary)]">{t('guestGate.previewLocked')}</span>
              </div>
            </div>
            <div className="p-5 space-y-3 bg-[var(--color-surface-card)]">
              <div className="h-20 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] opacity-60" />
              <div className="flex gap-2 flex-wrap">
                {TEMPLATES_PREVIEW.map((tpl, i) => {
                  const Icon = tpl.icon
                  return (
                    <div key={i} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium opacity-50 ${tpl.bg} ${tpl.color}`}>
                      <Icon className="w-3.5 h-3.5" />
                      {tpl.label}
                    </div>
                  )
                })}
              </div>
              <div className="h-9 rounded-xl bg-gradient-to-r from-violet-500/40 to-purple-600/40 opacity-60" />
            </div>
          </div>

          {/* Feature grid */}
          <div className="grid grid-cols-2 gap-3 mb-8">
            {FEATURES.map((feat, i) => (
              <div key={i} className="flex items-start gap-3 p-3.5 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/60">
                <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0">
                  {feat.icon}
                </div>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed pt-0.5">{feat.label}</p>
              </div>
            ))}
          </div>

          {/* CTA */}
          <div className="space-y-3 text-center">
            <Link
              to="/login"
              state={{ mode: 'register' }}
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer shadow-lg"
              style={{ boxShadow: '0 4px 20px -4px rgba(124,58,237,0.45)' }}
            >
              {t('guestTrial.signUpFree')}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="text-xs text-[var(--color-text-tertiary)]">{t('guestGate.noCard')}</p>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              {t('guestTrial.alreadyHave')}{' '}
              <Link to="/login" className="text-[var(--color-ai-accent)] hover:underline font-medium cursor-pointer">
                {t('nav.signin')}
              </Link>
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* ── Page Header ───────────────────────────────── */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-card)] shrink-0 z-20">
        <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Icon badge */}
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.18) 0%, rgba(67,56,202,0.10) 100%)', boxShadow: '0 2px 10px -3px rgba(99,102,241,0.25)' }}
            >
              <PenTool className="w-4 h-4 text-[var(--color-ai-accent)]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-[var(--color-text-primary)] leading-tight">{t('newsforge.title')}</h1>
              <p className="text-[11px] text-[var(--color-text-tertiary)] hidden sm:block truncate">{t('newsforge.subtitle')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* History toggle */}
            <button
              onClick={() => setShowHistory(!showHistory)}
              aria-label={t('newsforge.history')}
              aria-pressed={showHistory}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium rounded-lg border transition-all duration-150 min-h-[36px] cursor-pointer ${showHistory
                ? 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 border-[var(--color-ai-accent)]/25'
                : 'text-[var(--color-text-secondary)] bg-[var(--color-surface)] border-[var(--color-border)] hover:bg-[var(--color-surface-dark)] hover:border-[var(--color-border-hover)]'
                }`}
            >
              {showHistory ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{t('newsforge.history')}</span>
              {!historyLoading && history.length > 0 && (
                <span className="inline-flex items-center justify-center w-4 h-4 !text-[10px] font-bold rounded-full bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]">
                  {history.length > 9 ? '9+' : history.length}
                </span>
              )}
            </button>

            {/* New draft button (visible when a job is active) */}
            {job && (
              <button
                onClick={handleNewDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-surface-dark)] transition-colors min-h-[36px] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('newsforge.newDraft')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Main Layout ───────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── History Sidebar ──────────────────────────────── */}
        <aside
          className={`shrink-0 border-r border-[var(--color-border)] bg-[var(--color-surface-card)] hidden lg:flex flex-col overflow-hidden transition-all duration-300 ease-in-out ${showHistory ? 'w-72' : 'w-0 !border-r-0'}`}
        >
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between min-w-[18rem]">
            <div className="flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
              <span className="text-xs font-semibold text-[var(--color-text-primary)]">{t('newsforge.myDrafts')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-[var(--color-text-tertiary)]">{history.length}</span>
              <button
                onClick={() => setShowHistory(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                title={t('feed.collapseSidebar')}
                aria-label={t('feed.collapseSidebar')}
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {historyLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-4 h-4 text-[var(--color-ai-accent)] animate-spin" />
              </div>
            ) : history.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <FileText className="w-6 h-6 text-[var(--color-text-tertiary)] mx-auto mb-2 opacity-50" />
                <p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noActive')}</p>
              </div>
            ) : (
              history.map((h) => (
                <div
                  key={h.id}
                  className={`group mx-2 my-0.5 rounded-lg transition-colors ${job?.id === h.id
                    ? 'bg-[var(--color-ai-accent)]/8 ring-1 ring-[var(--color-ai-accent)]/20'
                    : 'hover:bg-[var(--color-surface)]'
                    }`}
                >
                  <div className="flex items-start gap-1 px-2 py-2.5">
                    <button
                      onClick={() => { setJob(h); setEditMode(false) }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2 leading-snug">{h.prompt}</p>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${statusConfig[h.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface-dark)]'}`}>
                          {t(statusConfig[h.status]?.labelKey || h.status)}
                        </span>
                        <span className="text-[10px] text-[var(--color-text-tertiary)]">{formatDate(h.created_at)}</span>
                      </div>
                    </button>
                    <button
                      onClick={(e) => handleDeleteJob(h.id, e)}
                      className="shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10 cursor-pointer"
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Sidebar expand strip — shown when closed (desktop only) */}
        {!showHistory && (
          <button
            onClick={() => setShowHistory(true)}
            className="hidden lg:flex items-center justify-center w-8 shrink-0 border-r border-[var(--color-border)] bg-[var(--color-surface-card)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer group"
            title={t('feed.expandSidebar')}
            aria-label={t('feed.expandSidebar')}
          >
            <PanelLeftOpen className="w-4 h-4 text-[var(--color-text-tertiary)] group-hover:text-[var(--color-ai-accent)] transition-colors" />
          </button>
        )}

        {/* ── Center: Compose + Output ───────────────── */}
        <div className="flex-1 min-w-0 overflow-y-auto flex flex-col lg:flex-row">

          {/* Compose panel */}
          <div className={`lg:border-r border-[var(--color-border)] ${hasOutput ? 'lg:w-[44%]' : 'w-full max-w-2xl mx-auto'} px-4 sm:px-6 py-6 flex flex-col gap-5`}>

            {/* Templates */}
            {!job && !loading && (
              <section>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-3">{t('newsforge.quickStart')}</p>
                <div className="grid grid-cols-2 gap-2">
                  {PROMPT_TEMPLATES.map((tpl, i) => (
                    <button
                      key={i}
                      onClick={() => setPrompt(t(tpl.promptTextKey))}
                      className="group flex items-start gap-2.5 p-3 bg-[var(--color-surface)] border border-[var(--color-border)]/70 rounded-xl hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/[0.03] transition-all duration-150 text-left cursor-pointer"
                    >
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors ${tpl.bg}`}>
                        <tpl.icon className={`w-3.5 h-3.5 ${tpl.color}`} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-[var(--color-text-primary)] block leading-snug">{t(tpl.labelKey)}</span>
                        <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5 line-clamp-2 leading-snug">{t(tpl.promptDescKey)}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Compose form */}
            <section className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] overflow-hidden">
              {/* Section label */}
              <div className="px-5 py-3.5 border-b border-[var(--color-border)] flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center shrink-0">
                  <span className="text-[10px] font-bold text-white leading-none">1</span>
                </div>
                <span className="text-xs font-semibold text-[var(--color-text-primary)]">{t('newsforge.define')}</span>
              </div>

              <form onSubmit={handleGenerate} className="p-5 space-y-4">
                {/* Prompt textarea */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[var(--color-text-secondary)]">{t('newsforge.promptLabel')}</label>
                    <span
                      className={`text-[10px] tabular-nums transition-colors ${promptCharCount > 700 ? 'text-[var(--color-trust-mid)]' : 'text-[var(--color-text-tertiary)]'}`}
                      aria-live="polite"
                    >
                      {promptCharCount} / 800
                    </span>
                  </div>
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value.slice(0, 800))}
                    required
                    rows={4}
                    className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 focus:border-[var(--color-ai-accent)]/50 resize-none transition-shadow"
                    placeholder={t('newsforge.promptPlaceholder')}
                    style={{ lineHeight: '1.65' }}
                  />
                </div>

                {/* Source bookmarks picker */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <Bookmark className="w-3 h-3 text-[var(--color-text-tertiary)]" />
                      <label className="text-xs font-medium text-[var(--color-text-secondary)]">{t('newsforge.sourceIds')}</label>
                    </div>
                    {allBookmarks.length > 0 && (
                      <span className="text-[10px] text-[var(--color-text-tertiary)]">
                        {t('newsforge.bookmarkCount', { count: allBookmarks.length })}
                      </span>
                    )}
                  </div>

                  {/* Selected chips */}
                  {selectedArticles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {selectedArticles.map((a) => (
                        <span
                          key={a.id}
                          className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 text-[11px] font-medium bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20 rounded-lg max-w-[240px]"
                        >
                          <span className="truncate">{a.title}</span>
                          <button
                            type="button"
                            onClick={() => removeArticle(a.id)}
                            className="shrink-0 w-4 h-4 flex items-center justify-center rounded hover:bg-[var(--color-trust-low)]/15 hover:text-[var(--color-trust-low)] transition-colors cursor-pointer"
                            aria-label={t('common.remove')}
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Inline bookmarks panel */}
                  {allBookmarks.length === 0 ? (
                    <div className="flex items-center gap-2 px-3.5 py-3.5 rounded-xl border border-[var(--color-border)]/60 bg-[var(--color-surface)]">
                      <Bookmark className="w-4 h-4 text-[var(--color-text-tertiary)] opacity-40 shrink-0" />
                      <p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noBookmarks')}</p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--color-border)] overflow-hidden">
                      {/* Search inside panel */}
                      <div className="relative border-b border-[var(--color-border)]">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--color-text-tertiary)] pointer-events-none" />
                        <input
                          type="text"
                          value={articleSearch}
                          onChange={(e) => setArticleSearch(e.target.value)}
                          className="w-full pl-8 pr-8 py-2.5 bg-[var(--color-surface)] text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--color-ai-accent)]/30"
                          placeholder={t('newsforge.searchBookmarks')}
                        />
                        {articleSearch && (
                          <button
                            type="button"
                            onClick={() => setArticleSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer"
                            aria-label={t('common.remove')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      {/* Scrollable list — always visible, no dropdown */}
                      <div className="max-h-60 overflow-y-auto bg-[var(--color-surface-card)] divide-y divide-[var(--color-border)]/50">
                        {pickerItems.length > 0 ? (
                          pickerItems.map((b) => (
                            <button
                              type="button"
                              key={b.id}
                              onClick={() => addArticle(b)}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                            >
                              <span className="text-sm text-[var(--color-text-primary)] line-clamp-1 leading-snug">{b.title}</span>
                              {b.source_name && <span className="block text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{b.source_name}</span>}
                            </button>
                          ))
                        ) : (
                          <div className="px-3.5 py-5 text-center">
                            <p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noResults')}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Error */}
                {error && (
                  <div className="flex items-center gap-2 text-xs text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20 px-3 py-2.5 rounded-xl" role="alert">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {error}
                  </div>
                )}

                {/* Generate button */}
                <button
                  type="submit"
                  disabled={loading || !prompt.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white rounded-xl transition-all duration-150 min-h-[46px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 focus:ring-offset-2"
                  style={{
                    background: loading || !prompt.trim()
                      ? undefined
                      : 'linear-gradient(135deg, var(--color-ai-accent) 0%, var(--color-ai-accent-dark) 100%)',
                    backgroundColor: loading || !prompt.trim() ? 'var(--color-ai-accent)' : undefined,
                    boxShadow: loading || !prompt.trim() ? 'none' : '0 4px 16px -4px rgba(99,102,241,0.45)',
                  }}
                >
                  {loading ? (
                    <><Loader2 className="w-4 h-4 animate-spin" />{t('newsforge.generating')}</>
                  ) : (
                    <><Zap className="w-4 h-4" />{t('newsforge.generate')}</>
                  )}
                </button>
              </form>
            </section>

            {/* History (inline on smaller screens when sidebar hidden) */}
            {!showHistory && history.length > 0 && !hasOutput && (
              <section className="lg:hidden">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-2">{t('newsforge.recentDrafts')}</p>
                <div className="bg-[var(--color-surface-card)] rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                  {history.slice(0, 5).map((h) => (
                    <button
                      key={h.id}
                      onClick={() => { setJob(h); setEditMode(false) }}
                      className="w-full flex items-center gap-3 px-3.5 py-3 hover:bg-[var(--color-surface)] transition-colors text-left cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--color-text-primary)] truncate">{h.prompt}</p>
                        <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{formatDate(h.created_at)}</p>
                      </div>
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${statusConfig[h.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface-dark)]'}`}>
                        {t(statusConfig[h.status]?.labelKey || h.status)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* ── Output panel ─────────────────────────────────── */}
          <div className={`flex-1 min-w-0 px-4 sm:px-6 py-6 ${hasOutput ? '' : 'hidden lg:flex lg:items-center lg:justify-center'}`}>

            {/* Loading state */}
            {loading || (job?.status === 'pending' && polling) ? (
              <div className="flex flex-col items-center gap-5 py-16 text-center">
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center"
                  style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.15) 0%, rgba(67,56,202,0.08) 100%)', boxShadow: '0 4px 20px -6px rgba(99,102,241,0.3)' }}
                >
                  <Sparkles className="w-7 h-7 text-[var(--color-ai-accent)] animate-pulse" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('newsforge.generating')}</p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('newsforge.generatingDesc')}</p>
                </div>
                <div className="flex gap-1.5 mt-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)] animate-bounce"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
              </div>
            ) : job?.draft ? (
              /* Draft output */
              <div className="max-w-2xl">
                {/* Output header */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center shrink-0">
                      <span className="text-[10px] font-bold text-white leading-none">2</span>
                    </div>
                    <span className="text-xs font-semibold text-[var(--color-text-primary)]">{t('newsforge.review')}</span>
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${statusConfig[job.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface-dark)]'}`}>
                      {t(statusConfig[job.status]?.labelKey || job.status)}
                    </span>
                  </div>

                  {/* Stats */}
                  {draftWords > 0 && (
                    <div className="flex items-center gap-3 text-[10px] text-[var(--color-text-tertiary)] tabular-nums">
                      <span className="flex items-center gap-1">
                        <FileText className="w-3 h-3" />{t('newsforge.wordCount', { count: draftWords })}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />{t('newsforge.readTime', { count: draftReadTime })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Draft card */}
                <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] overflow-hidden">
                  {/* Toolbar */}
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)] bg-[var(--color-surface)]/60">
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => {
                          if (!editMode) setEditedDraft(job.draft || '')
                          setEditMode(!editMode)
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs rounded-lg transition-colors cursor-pointer ${editMode
                          ? 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10 font-medium'
                          : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-dark)]'
                          }`}
                      >
                        {editMode ? <Eye className="w-3 h-3" /> : <Edit3 className="w-3 h-3" />}
                        {editMode ? t('newsforge.preview') : t('newsforge.edit')}
                      </button>
                      {editMode && (
                        <button
                          onClick={handleSaveDraft}
                          disabled={saving}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs rounded-lg font-medium bg-[var(--color-ai-accent)] text-white hover:opacity-90 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                          {saving ? t('newsforge.saving') : t('newsforge.save')}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={handleCopyDraft}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-dark)] rounded-lg transition-colors cursor-pointer"
                        title={t('article.copy')}
                      >
                        {copied ? <Check className="w-3 h-3 text-[var(--color-trust-high)]" /> : <Copy className="w-3 h-3" />}
                        <span className="hidden sm:inline">{copied ? t('article.copied') : t('article.copy')}</span>
                      </button>
                      <button
                        onClick={handleDownloadDraft}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-dark)] rounded-lg transition-colors cursor-pointer"
                        title={t('newsforge.download')}
                      >
                        <Download className="w-3 h-3" />
                        <span className="hidden sm:inline">{t('newsforge.download')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Content */}
                  <div className="p-5 sm:p-6">
                    {editMode ? (
                      <textarea
                        value={editedDraft}
                        onChange={(e) => setEditedDraft(e.target.value)}
                        rows={20}
                        className="w-full px-4 py-3 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 focus:border-[var(--color-ai-accent)]/50 resize-y transition-shadow"
                        style={{ lineHeight: '1.7', fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace', minHeight: '400px' }}
                        aria-label={t('newsforge.edit')}
                      />
                    ) : (
                      <div
                        className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-[var(--color-text-primary)] [&_h1]:leading-tight [&_h1]:mb-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-[var(--color-text-primary)] [&_h2]:mt-6 [&_h2]:mb-3 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-4 [&_h3]:mb-2 [&_p]:leading-[1.75] [&_p]:text-[var(--color-text-secondary)] [&_li]:leading-[1.75] [&_li]:text-[var(--color-text-secondary)] [&_a]:text-[var(--color-ai-accent)] [&_a]:no-underline [&_a:hover]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ai-accent)]/40 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-[var(--color-text-secondary)] [&_strong]:text-[var(--color-text-primary)] [&_strong]:font-semibold [&_code]:text-[11px] [&_code]:bg-[var(--color-surface-dark)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_hr]:border-[var(--color-border)]"
                        style={{ fontFamily: 'var(--font-sans)' }}
                      >
                        <Markdown>{job.draft}</Markdown>
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-5 pb-5 flex flex-wrap items-center gap-2">
                    {job.ai_watermark && (
                      <div
                        className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/12 px-2.5 py-1 rounded-full"
                        aria-label="AI-generated content"
                      >
                        <Sparkles className="w-3 h-3" /> {t('newsforge.watermark')}
                      </div>
                    )}

                    {/* Provenance toggle */}
                    {(job.model || job.temperature != null) && (
                      <button
                        onClick={() => setShowProvenance(!showProvenance)}
                        className="inline-flex items-center gap-1 text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors cursor-pointer"
                        aria-expanded={showProvenance}
                      >
                        {t('newsforge.provenance')}
                        {showProvenance ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    )}
                  </div>

                  {/* Provenance panel */}
                  {showProvenance && (
                    <div className="mx-5 mb-5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-1.5">
                      {job.model && (
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          <strong className="text-[var(--color-text-primary)] font-medium">{t('newsforge.model')}: </strong>{job.model}
                        </p>
                      )}
                      {job.temperature != null && (
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          <strong className="text-[var(--color-text-primary)] font-medium">{t('newsforge.temperature')}: </strong>{job.temperature}
                        </p>
                      )}
                      {job.source_article_ids && job.source_article_ids.length > 0 && (
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          <strong className="text-[var(--color-text-primary)] font-medium">{t('newsforge.sourceArticles')}: </strong>{job.source_article_ids.length}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Empty / no output state */
              <div className="flex flex-col items-center justify-center text-center py-16 px-6 max-w-sm mx-auto">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                  style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.10) 0%, rgba(67,56,202,0.05) 100%)', boxShadow: '0 4px 20px -8px rgba(99,102,241,0.20)' }}
                >
                  <PenTool className="w-8 h-8 text-[var(--color-ai-accent)] opacity-60" />
                </div>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">{t('newsforge.noActive')}</h3>
                <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed mb-3">{t('newsforge.noActiveDesc')}</p>
                <p className="text-[11px] text-[var(--color-ai-accent)] font-medium mb-5">{t('newsforge.persona')}</p>
                {/* Example output preview */}
                <div className="w-full text-left bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3 opacity-60 pointer-events-none select-none">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]" />
                    <span className="text-[10px] font-semibold text-[var(--color-ai-accent)] uppercase tracking-wide">AI Draft Preview</span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)] mb-1 line-clamp-1">Vietnam's EV Market Accelerates in Q1 2025</p>
                  <p className="text-[11px] text-[var(--color-text-tertiary)] line-clamp-3 leading-relaxed">Electric vehicle registrations in Vietnam surged 43% year-on-year in Q1 2025, driven by local manufacturer VinFast and favorable government incentives. Analysts cite improved charging infrastructure and falling battery costs as key tailwinds…</p>
                </div>
              </div>
            )}
          </div>

        </div>{/* end center compose+output */}
      </div>{/* end main layout */}

      {/* Mobile Draft History Bottom Sheet */}
      {showHistory && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowHistory(false)} />
          <div className="relative bg-[var(--color-surface-card)] rounded-t-2xl max-h-[72vh] flex flex-col shadow-2xl">
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-8 h-1 rounded-full bg-[var(--color-border)]" />
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)] shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
                <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('newsforge.myDrafts')}</span>
                {history.length > 0 && <span className="text-xs text-[var(--color-text-tertiary)]">{history.length}</span>}
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 py-1">
              {historyLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="w-5 h-5 text-[var(--color-ai-accent)] animate-spin" />
                </div>
              ) : history.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <FileText className="w-6 h-6 text-[var(--color-text-tertiary)] mx-auto mb-2 opacity-50" />
                  <p className="text-sm text-[var(--color-text-tertiary)]">{t('newsforge.noActive')}</p>
                </div>
              ) : history.map((h) => (
                <div
                  key={h.id}
                  className={`group mx-2 my-0.5 rounded-lg transition-colors ${job?.id === h.id ? 'bg-[var(--color-ai-accent)]/8 ring-1 ring-[var(--color-ai-accent)]/20' : 'hover:bg-[var(--color-surface)]'}`}
                >
                  <div className="flex items-start gap-1 px-2 py-3">
                    <button
                      onClick={() => { setJob(h); setEditMode(false); setShowHistory(false) }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-sm font-medium text-[var(--color-text-primary)] line-clamp-2 leading-snug">{h.prompt}</p>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${statusConfig[h.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface-dark)]'}`}>
                          {t(statusConfig[h.status]?.labelKey || h.status)}
                        </span>
                        <span className="text-[10px] text-[var(--color-text-tertiary)]">{formatDate(h.created_at)}</span>
                      </div>
                    </button>
                    <button
                      onClick={(e) => handleDeleteJob(h.id, e)}
                      className="shrink-0 p-1.5 rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10 cursor-pointer"
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
