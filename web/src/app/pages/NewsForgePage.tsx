import { useState, useEffect, useRef, FormEvent, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, Link } from 'react-router-dom'
import { generateDraft, guestGenerateDraft, getGenerationJob, listGenerationJobs, getBookmarks, deleteGenerationJob, reviewGenerationJob, publishGenerationJob, suggestNewsforgeTitles, searchArticlesForNewsforge, suggestNewsforgeSeoDescript } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useGuestTrialStore, GUEST_NEWSFORGE_LIMIT } from '../../store/guestTrialStore'
import GuestTrialModal from '../components/GuestTrialModal'
import Markdown from 'react-markdown'
import {
  Sparkles, Loader2, PenTool, Save,
  AlertCircle, ChevronDown, ChevronUp, Newspaper, TrendingUp,
  Globe, Lightbulb, History, Edit3, Eye, Copy, Check, Search, X, Bookmark, Trash2,
  Download, RotateCcw, Clock, FileText, PanelLeftClose, PanelLeftOpen, Zap, ArrowRight, ShieldCheck, FileEdit, Link as LinkIcon,
  ThumbsUp, ThumbsDown, Send, Wand2, Tag, Target, Code2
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

/** Simple Flesch-Kincaid readability grade estimate */
function readabilityGrade(text: string): string {
  const sentences = (text.match(/[.!?]+/g) || []).length || 1
  const words = countWords(text)
  const syllables = text.replace(/[^a-zA-Z]/g, ' ').split(/\s+/).reduce((acc, w) => {
    return acc + Math.max(1, (w.toLowerCase().match(/[aeiou]{1,2}/g) || []).length)
  }, 0)
  if (words < 20) return ''
  const score = 0.39 * (words / sentences) + 11.8 * (syllables / words) - 15.59
  if (score < 6) return 'Elementary'
  if (score < 9) return 'Middle School'
  if (score < 12) return 'High School'
  if (score < 16) return 'College'
  return 'Expert'
}

export default function NewsForgePage() {
  const { t } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const guestStore = useGuestTrialStore()
  const [guestModal, setGuestModal] = useState(false)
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
  const [showMobileHistory, setShowMobileHistory] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [editedDraft, setEditedDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  // Source picker: tab between bookmarks and article search
  const [sourceTab, setSourceTab] = useState<'bookmarks' | 'search'>('bookmarks')
  const [articleSearchResults, setArticleSearchResults] = useState<{ id: string; title: string; source_name: string | null; published_at: string | null }[]>([])
  const [articleSearchLoading, setArticleSearchLoading] = useState(false)
  const articleSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Title suggestions
  const [titleSuggestions, setTitleSuggestions] = useState<string[]>([])
  const [titlesLoading, setTitlesLoading] = useState(false)
  const [titleApplied, setTitleApplied] = useState(false)
  // SEO description
  const [seoDesc, setSeoDesc] = useState('')
  const [seoLoading, setSeoLoading] = useState(false)
  const [showSeoPanel, setShowSeoPanel] = useState(false)
  // Editorial workflow
  const [approving, setApproving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [workflowSuccess, setWorkflowSuccess] = useState('')

  // Load history + bookmarks on mount (auth users only for history)
  useEffect(() => {
    if (user) {
      listGenerationJobs(20)
        .then(setHistory)
        .catch(() => { })
        .finally(() => setHistoryLoading(false))
      getBookmarks(100)
        .then((data: any) => setAllBookmarks(
          (data.articles || []).map((a: any) => ({ id: a.id, title: a.title, source_name: a.source_name }))
        ))
        .catch(() => { })
    } else {
      setHistoryLoading(false)
    }
  }, [user])

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setJob(null)
    setLoading(true)
    setEditMode(false)

    if (!user) {
      if (!guestStore.canUseNewsforge()) {
        setGuestModal(true)
        setLoading(false)
        return
      }
      // Guest path: call guest API, no DB storage
      try {
        const ids = selectedArticles.map((a) => a.id)
        const result = await guestGenerateDraft(prompt, ids)
        guestStore.consumeNewsforge()
        // Adapt the guest response to look like a job for rendering
        setJob({
          id: 'guest-' + Date.now(),
          status: result.draft ? 'generated' : 'rejected',
          prompt: result.prompt,
          draft: result.draft,
          ai_watermark: false,
          model: null,
          temperature: null,
          source_article_ids: result.source_article_ids,
          created_at: result.generated_at,
          published_at: null,
        })
      } catch (err: any) {
        if (err.code === 'GUEST_LIMIT') {
          setGuestModal(true)
        } else {
          setError(err.message || t('newsforge.error'))
        }
      } finally {
        setLoading(false)
      }
      return
    }

    // Auth user path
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

  const handleToggleHistory = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setShowMobileHistory(true)
      return
    }
    setShowHistory(!showHistory)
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

  const handleSuggestTitles = async () => {
    const text = editMode ? editedDraft : (job?.draft || '')
    if (!text || text.length < 50) return
    setTitlesLoading(true)
    setTitleSuggestions([])
    try {
      const result = await suggestNewsforgeTitles(text)
      setTitleSuggestions(result.titles || [])
    } catch {
      // silently ignore
    } finally {
      setTitlesLoading(false)
    }
  }

  const handleApplyTitle = (title: string) => {
    const current = editMode ? editedDraft : (job?.draft || '')
    // Prepend the title as an H1 if the draft doesn't start with one, else replace the first heading
    const withTitle = current.replace(/^#+ .+\n?/, '') 
    const newDraft = `# ${title}\n\n${withTitle.trimStart()}`
    setEditedDraft(newDraft)
    if (!editMode) setEditMode(true)
    setTitleApplied(true)
    setTimeout(() => setTitleApplied(false), 2000)
  }

  const handleSuggestSeo = async () => {
    const text = editMode ? editedDraft : (job?.draft || '')
    if (!text || text.length < 50) return
    setSeoLoading(true)
    try {
      const result = await suggestNewsforgeSeoDescript(text)
      setSeoDesc(result.description || '')
      setShowSeoPanel(true)
    } catch {
      // silently ignore
    } finally {
      setSeoLoading(false)
    }
  }

  const handleApprove = async () => {
    if (!job?.id) return
    setApproving(true)
    try {
      await reviewGenerationJob(job.id, 'approve')
      const updated = { ...job, status: 'approved' }
      setJob(updated as any)
      setHistory(prev => prev.map(h => h.id === job.id ? { ...h, status: 'approved' } : h))
      setWorkflowSuccess(t('newsforge.approveSuccess'))
      setTimeout(() => setWorkflowSuccess(''), 3000)
    } catch {
      // ignore
    } finally {
      setApproving(false)
    }
  }

  const handlePublish = async () => {
    if (!job?.id) return
    setPublishing(true)
    try {
      await publishGenerationJob(job.id)
      const updated = { ...job, status: 'published', published_at: new Date().toISOString() }
      setJob(updated as any)
      setHistory(prev => prev.map(h => h.id === job.id ? { ...h, status: 'published' } : h))
      setWorkflowSuccess(t('newsforge.publishSuccess'))
      setTimeout(() => setWorkflowSuccess(''), 4000)
    } catch {
      // ignore
    } finally {
      setPublishing(false)
    }
  }

  const handleReject = async () => {
    if (!job?.id) return
    setRejecting(true)
    try {
      await reviewGenerationJob(job.id, 'reject')
      const updated = { ...job, status: 'rejected' }
      setJob(updated as any)
      setHistory(prev => prev.map(h => h.id === job.id ? { ...h, status: 'rejected' } : h))
    } catch {
      // ignore
    } finally {
      setRejecting(false)
    }
  }

  const handleExportHtml = () => {
    const text = editMode ? editedDraft : (job?.draft || '')
    // Convert basic Markdown to a minimal self-contained HTML document
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    // Very basic md→html — wraps each line, handles headers and bold
    const htmlBody = escaped
      .replace(/^# (.+)$/gm, '<h1>$1</h1>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/^- (.+)$/gm, '<li>$1</li>')
      .replace(/(<li>[\s\S]+?<\/li>)/gm, '<ul>$1</ul>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/^(?!<[huplb])(.+)$/gm, '$1')
    const html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>NewsForge Draft</title>\n<style>body{font-family:Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.75;color:#111}h1,h2,h3{font-family:-apple-system,sans-serif}h1{font-size:2em;margin-bottom:0.5em}h2{font-size:1.4em;margin-top:2em}blockquote{border-left:3px solid #6366f1;padding-left:1em;color:#555}</style>\n</head>\n<body>\n<p>${htmlBody}</p>\n</body>\n</html>`
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `newsforge-draft-${Date.now()}.html`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Debounced article search for source picker
  const handleArticleSearch = (q: string) => {
    setArticleSearch(q)
    if (sourceTab !== 'search') return
    if (articleSearchTimer.current) clearTimeout(articleSearchTimer.current)
    if (!q.trim()) {
      setArticleSearchResults([])
      return
    }
    articleSearchTimer.current = setTimeout(async () => {
      setArticleSearchLoading(true)
      try {
        const results = await searchArticlesForNewsforge(q.trim(), 12)
        setArticleSearchResults(results)
      } catch {
        setArticleSearchResults([])
      } finally {
        setArticleSearchLoading(false)
      }
    }, 350)
  }

  // Trigger search when switching to search tab
  const handleSourceTabChange = (tab: 'bookmarks' | 'search') => {
    setSourceTab(tab)
    setArticleSearch('')
    setArticleSearchResults([])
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
  const draftReadability = readabilityGrade(draftText)
  const promptCharCount = prompt.length
  const hasOutput = !!(job && (job.status !== 'pending' || loading))
  // Can approve only if draft exists and not yet approved/published/rejected
  const canApprove = job && ['generated', 'in_review'].includes(job.status)
  const canPublish = job && job.status === 'approved'
  const canReject = job && ['generated', 'in_review', 'approved'].includes(job.status)

  return (
    <div className="duki-page-shell flex flex-col h-[calc(100vh-3.5rem)] overflow-hidden">
      {guestModal && <GuestTrialModal variant="newsforge" onClose={() => setGuestModal(false)} />}
      {/* ── Page Header ───────────────────────────────── */}
      <div className="duki-page-topbar shrink-0 z-20">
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
              <h1 className="duki-page-title">{t('newsforge.title')}</h1>
              <p className="duki-page-subtitle hidden sm:block truncate">{t('newsforge.subtitle')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Guest counter badge */}
            {!user && (
              <span className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs text-[var(--color-text-tertiary)] border border-[var(--color-border)] rounded-lg bg-[var(--color-surface)]">
                <Zap className="w-3 h-3 text-[var(--color-ai-accent)]" />
                {t('guestTrial.newsforgeCounter', { remaining: guestStore.newsforgeRemaining(), limit: GUEST_NEWSFORGE_LIMIT })}
                {' · '}
                <Link to="/signup" className="text-[var(--color-ai-accent)] hover:underline font-medium">{t('guestTrial.signUpFree')}</Link>
              </span>
            )}
            {/* History toggle — auth users only */}
            {user && (
            <button
              onClick={handleToggleHistory}
              aria-label={t('newsforge.history')}
              aria-pressed={showHistory}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium rounded-lg border transition-all duration-150 min-h-[44px] cursor-pointer ${showHistory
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
            )}

            {/* New draft button (visible when a job is active) */}
            {job && (
              <button
                onClick={handleNewDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium text-[var(--color-text-secondary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-surface-dark)] transition-colors min-h-[44px] cursor-pointer"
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
                      className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded opacity-0 group-hover:opacity-100 transition-opacity text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/10 cursor-pointer"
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

                {/* Source article picker */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3 h-3 text-[var(--color-text-tertiary)]" />
                      <label className="text-xs font-medium text-[var(--color-text-secondary)]">{t('newsforge.sourceIds')}</label>
                    </div>
                    {selectedArticles.length > 0 && (
                      <span className="text-[10px] text-[var(--color-ai-accent)] font-medium">{selectedArticles.length} {t('newsforge.selected')}</span>
                    )}
                  </div>

                  {/* Source tab bar — only for auth users */}
                  {user && (
                    <div className="flex rounded-lg border border-[var(--color-border)] overflow-hidden mb-2 bg-[var(--color-surface)]">
                      <button
                        type="button"
                        onClick={() => handleSourceTabChange('bookmarks')}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 !text-xs font-medium transition-colors cursor-pointer ${sourceTab === 'bookmarks' ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-dark)]'}`}
                      >
                        <Bookmark className="w-3 h-3" />
                        {t('newsforge.bookmarks')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSourceTabChange('search')}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 !text-xs font-medium transition-colors cursor-pointer ${sourceTab === 'search' ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-dark)]'}`}
                      >
                        <Search className="w-3 h-3" />
                        {t('newsforge.allArticles')}
                      </button>
                    </div>
                  )}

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
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded hover:bg-[var(--color-trust-low)]/15 hover:text-[var(--color-trust-low)] transition-colors cursor-pointer"
                            aria-label={t('common.remove')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Bookmarks panel */}
                  {(sourceTab === 'bookmarks' || !user) && (
                    allBookmarks.length === 0 ? (
                      <div className="flex items-center gap-2 px-3.5 py-3.5 rounded-xl border border-[var(--color-border)]/60 bg-[var(--color-surface)]">
                        <Bookmark className="w-4 h-4 text-[var(--color-text-tertiary)] opacity-40 shrink-0" />
                        <p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noBookmarks')}</p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[var(--color-border)] overflow-hidden">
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
                            <button type="button" onClick={() => setArticleSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer" aria-label={t('common.remove')}>
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="max-h-48 overflow-y-auto bg-[var(--color-surface-card)] divide-y divide-[var(--color-border)]/50">
                          {pickerItems.length > 0 ? pickerItems.map((b) => (
                            <button type="button" key={b.id} onClick={() => addArticle(b)} className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-surface)] transition-colors cursor-pointer">
                              <span className="text-sm text-[var(--color-text-primary)] line-clamp-1 leading-snug">{b.title}</span>
                              {b.source_name && <span className="block text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{b.source_name}</span>}
                            </button>
                          )) : (
                            <div className="px-3.5 py-5 text-center"><p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noResults')}</p></div>
                          )}
                        </div>
                      </div>
                    )
                  )}

                  {/* All Articles search panel */}
                  {sourceTab === 'search' && user && (
                    <div className="rounded-xl border border-[var(--color-border)] overflow-hidden">
                      <div className="relative border-b border-[var(--color-border)]">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--color-text-tertiary)] pointer-events-none" />
                        <input
                          type="text"
                          value={articleSearch}
                          onChange={(e) => handleArticleSearch(e.target.value)}
                          className="w-full pl-8 pr-8 py-2.5 bg-[var(--color-surface)] text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--color-ai-accent)]/30"
                          placeholder={t('newsforge.searchAllArticles')}
                          autoFocus
                        />
                        {articleSearch && (
                          <button type="button" onClick={() => { setArticleSearch(''); setArticleSearchResults([]) }} className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer" aria-label={t('common.remove')}>
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="max-h-48 overflow-y-auto bg-[var(--color-surface-card)] divide-y divide-[var(--color-border)]/50">
                        {articleSearchLoading ? (
                          <div className="flex items-center justify-center py-6"><Loader2 className="w-4 h-4 text-[var(--color-ai-accent)] animate-spin" /></div>
                        ) : !articleSearch.trim() ? (
                          <div className="px-3.5 py-5 text-center"><p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.typeToSearch')}</p></div>
                        ) : articleSearchResults.length > 0 ? articleSearchResults.filter(r => !selectedArticles.some(s => s.id === r.id)).map((r) => (
                          <button type="button" key={r.id} onClick={() => addArticle({ id: r.id, title: r.title, source_name: r.source_name || undefined })} className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--color-surface)] transition-colors cursor-pointer">
                            <span className="text-sm text-[var(--color-text-primary)] line-clamp-1 leading-snug">{r.title}</span>
                            {r.source_name && <span className="block text-[10px] text-[var(--color-text-tertiary)] mt-0.5">{r.source_name}</span>}
                          </button>
                        )) : (
                          <div className="px-3.5 py-5 text-center"><p className="text-xs text-[var(--color-text-tertiary)]">{t('newsforge.noResults')}</p></div>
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
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 !text-sm font-semibold text-white rounded-xl transition-all duration-150 min-h-[46px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 focus:ring-offset-2"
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
          <div className={`flex-1 min-w-0 px-4 sm:px-6 py-6 ${hasOutput ? '' : 'hidden'}`}>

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
                      {draftReadability && (
                        <span className="flex items-center gap-1">
                          <Target className="w-3 h-3" />{draftReadability}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Editorial workflow success banner */}
                {workflowSuccess && (
                  <div className="flex items-center gap-2 text-xs text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8 border border-[var(--color-trust-high)]/20 px-3 py-2.5 rounded-xl mb-4" role="status">
                    <Check className="w-3.5 h-3.5 shrink-0" /> {workflowSuccess}
                  </div>
                )}

                {/* Title suggestions panel */}
                {user && job.draft && (
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-[var(--color-text-secondary)] flex items-center gap-1.5">
                        <Tag className="w-3 h-3" />{t('newsforge.titleSuggestions')}
                      </span>
                      <button
                        type="button"
                        onClick={handleSuggestTitles}
                        disabled={titlesLoading}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 !text-xs font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/20 rounded-lg hover:bg-[var(--color-ai-accent)]/15 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {titlesLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                        {titlesLoading ? t('newsforge.suggestingTitles') : t('newsforge.suggestTitles')}
                      </button>
                    </div>
                    {titleSuggestions.length > 0 && (
                      <div className="space-y-1.5">
                        {titleSuggestions.map((title, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => handleApplyTitle(title)}
                            className="group w-full text-left px-3 py-2 text-xs text-[var(--color-text-primary)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/4 transition-all cursor-pointer"
                          >
                            <span className="text-[10px] text-[var(--color-text-tertiary)] mr-2">{i + 1}.</span>
                            {title}
                            <span className="ml-2 text-[10px] text-[var(--color-ai-accent)] opacity-0 group-hover:opacity-100 transition-opacity">{t('newsforge.clickToUse')}</span>
                          </button>
                        ))}
                        {titleApplied && <p className="text-[10px] text-[var(--color-trust-high)] text-center">{t('newsforge.titleApplied')}</p>}
                      </div>
                    )}
                  </div>
                )}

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
                      {/* SEO Button */}
                      {user && (
                        <button
                          onClick={handleSuggestSeo}
                          disabled={seoLoading}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 rounded-lg transition-colors cursor-pointer"
                          title={t('newsforge.seoPanel')}
                        >
                          {seoLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                          <span className="hidden sm:inline">{t('newsforge.seoShort')}</span>
                        </button>
                      )}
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
                        <span className="hidden sm:inline">.md</span>
                      </button>
                      <button
                        onClick={handleExportHtml}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 !text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-dark)] rounded-lg transition-colors cursor-pointer"
                        title={t('newsforge.exportHtml')}
                      >
                        <Code2 className="w-3 h-3" />
                        <span className="hidden sm:inline">.html</span>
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
                  <div className="px-5 pb-4 space-y-3">
                    {/* SEO meta description panel */}
                    {showSeoPanel && seoDesc && (
                      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider flex items-center gap-1">
                            <Globe className="w-3 h-3" />{t('newsforge.seoPanel')}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[10px] tabular-nums ${seoDesc.length > 150 ? 'text-[var(--color-trust-mid)]' : 'text-[var(--color-trust-high)]'}`}>{seoDesc.length}/160</span>
                            <button onClick={() => setShowSeoPanel(false)} className="w-6 h-6 inline-flex items-center justify-center rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer"><X className="w-3 h-3" /></button>
                          </div>
                        </div>
                        <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">{seoDesc}</p>
                        <button
                          onClick={() => { navigator.clipboard.writeText(seoDesc).catch(() => {}) }}
                          className="mt-2 inline-flex items-center gap-1 text-[10px] text-[var(--color-ai-accent)] hover:underline cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />{t('article.copy')}
                        </button>
                      </div>
                    )}

                    {/* AI Watermark + provenance toggle */}
                    <div className="flex flex-wrap items-center gap-2">
                      {job.ai_watermark && (
                        <div
                          className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/12 px-2.5 py-1 rounded-full"
                          aria-label={t('newsforge.aiGeneratedContentAria')}
                        >
                          <Sparkles className="w-3 h-3" /> {t('newsforge.watermark')}
                        </div>
                      )}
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
                      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 space-y-1.5">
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

                    {/* Editorial workflow buttons — only for authenticated users */}
                    {user && (canApprove || canPublish || canReject) && (
                      <div className="flex items-center gap-2 pt-1 border-t border-[var(--color-border)]">
                        <span className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider shrink-0">{t('newsforge.workflow')}</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {canApprove && (
                            <button
                              onClick={handleApprove}
                              disabled={approving}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10 border border-[var(--color-trust-high)]/25 rounded-lg hover:bg-[var(--color-trust-high)]/18 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {approving ? <Loader2 className="w-3 h-3 animate-spin" /> : <ThumbsUp className="w-3 h-3" />}
                              {t('newsforge.approve')}
                            </button>
                          )}
                          {canPublish && (
                            <button
                              onClick={handlePublish}
                              disabled={publishing}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                              style={{ background: 'linear-gradient(135deg, var(--color-ai-accent) 0%, var(--color-ai-accent-dark) 100%)' }}
                            >
                              {publishing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                              {t('newsforge.publish')}
                            </button>
                          )}
                          {canReject && (
                            <button
                              onClick={handleReject}
                              disabled={rejecting}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20 rounded-lg hover:bg-[var(--color-trust-low)]/15 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {rejecting ? <Loader2 className="w-3 h-3 animate-spin" /> : <ThumbsDown className="w-3 h-3" />}
                              {t('newsforge.reject')}
                            </button>
                          )}
                          {job.status === 'published' && job.published_at && (
                            <span className="text-[10px] text-[var(--color-trust-high)] flex items-center gap-1">
                              <Check className="w-3 h-3" />{t('newsforge.publishedSuccess')} · {formatDate(job.published_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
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
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">{t('newsforge.emptyTitle')}</h3>
                <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed mb-4">{t('newsforge.emptyDesc')}</p>
                {/* Feature chips */}
                <div className="flex flex-wrap items-center justify-center gap-2 mb-5">
                  {[t('newsforge.featureMultiSource'), t('newsforge.featureTitles'), t('newsforge.featureSeo'), t('newsforge.featurePublish')].map((f) => (
                    <span key={f} className="text-[10px] font-medium px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/15">{f}</span>
                  ))}
                </div>
                {/* Example output preview */}
                <div className="w-full text-left bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3 opacity-60 pointer-events-none select-none">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]" />
                    <span className="text-[10px] font-semibold text-[var(--color-ai-accent)] uppercase tracking-wide">{t('newsforge.previewBadge')}</span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)] mb-1 line-clamp-1">{t('newsforge.previewExampleTitle')}</p>
                  <p className="text-[11px] text-[var(--color-text-tertiary)] line-clamp-3 leading-relaxed">{t('newsforge.previewExampleBody')}</p>
                </div>
              </div>
            )}
          </div>

        </div>{/* end center compose+output */}
      </div>{/* end main layout */}

      {/* Mobile Draft History Bottom Sheet */}
      {showMobileHistory && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowMobileHistory(false)} />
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
                onClick={() => setShowMobileHistory(false)}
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
                      onClick={() => { setJob(h); setEditMode(false); setShowMobileHistory(false) }}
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
