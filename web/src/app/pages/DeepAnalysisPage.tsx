import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuthStore } from '../../store/authStore'
import {
  createAnalysisJob,
  getAnalysisJobs,
  getAnalysisJob,
  retryAnalysisJob,
  exportAnalysisJob,
  deleteAnalysisJob,
  getAnalysisTemplates,
} from '../../lib/api'
import {
  Plus,
  Trash2,
  Loader2,
  Brain,
  Globe,
  Zap,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  Link2,
  BarChart3,
  Users,
  MapPin,
  Tag,
  TrendingUp,
  Lightbulb,
  Target,
  RefreshCw,
  Clock,
  X,
  Copy,
  Search,
  ShieldCheck,
  FileText,
  Layers,
  Activity,
  ExternalLink,
  Maximize2,
  ArrowRight,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'

const MARKDOWN_CLASSES = [
  'text-[var(--color-text-primary)] leading-relaxed text-sm',
  '[&_p]:my-1.5 [&_p]:leading-relaxed',
  '[&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)]',
  '[&_a]:text-[var(--color-ai-accent)] [&_a]:underline [&_a]:hover:opacity-80',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1.5 [&_ul]:space-y-1',
  '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1.5 [&_ol]:space-y-1',
  '[&_li]:leading-relaxed [&_li]:pl-0.5',
  '[&_h1]:text-base [&_h1]:font-bold [&_h1]:mt-3 [&_h1]:mb-1.5',
  '[&_h2]:text-sm [&_h2]:font-bold [&_h2]:mt-2.5 [&_h2]:mb-1',
  '[&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2 [&_h3]:mb-0.5',
  '[&_code]:bg-[var(--color-surface)] [&_code]:border [&_code]:border-[var(--color-border)] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs [&_code]:font-mono',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ai-accent)] [&_blockquote]:pl-3 [&_blockquote]:py-0.5 [&_blockquote]:my-2 [&_blockquote]:italic [&_blockquote]:text-[var(--color-text-secondary)]',
].join(' ')

interface AnalysisJob {
  id: string
  title?: string
  status: string
  input_urls: string[]
  input_article_ids?: string[]
  input_topic?: string
  template?: string
  user_prompt?: string
  fetched_content?: { url: string; title: string; author: string; hostname: string }[]
  entities?: { people: string[]; organizations: string[]; locations: string[]; topics: string[] }
  analysis?: { url: string; title: string; topic_category: string; sentiment: string; importance_score: number; key_claims: string[] }[]
  cross_references?: { claim: string; sources_supporting: string[]; sources_conflicting: string[]; verdict: string; confidence: number }[]
  insights?: {
    title: string
    executive_summary: string
    key_takeaways: string[]
    market_impact: string
    technology_implications: string
    recommendations: string[]
    confidence_score: number
  }
  current_step?: string
  steps_completed: number
  total_steps: number
  error_message?: string
  created_at?: string
  completed_at?: string
}

interface AnalysisTemplate {
  id: string
  label: string
  prompt: string
}

const PIPELINE_STEPS = [
  { key: 'fetching', icon: Globe, label: 'reasoning.step.fetching' },
  { key: 'extracting_entities', icon: Users, label: 'reasoning.step.entities' },
  { key: 'analyzing', icon: BarChart3, label: 'reasoning.step.analyzing' },
  { key: 'deduplicating', icon: Target, label: 'reasoning.step.dedup' },
  { key: 'cross_referencing', icon: ShieldCheck, label: 'reasoning.step.crossRef' },
  { key: 'generating_insights', icon: Lightbulb, label: 'reasoning.step.insights' },
]

const STATUS_FILTERS = ['all', 'completed', 'pending', 'failed'] as const

function timeAgo(dateStr?: string): string {
  if (!dateStr) return ''
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  return days < 30 ? `${days}d` : `${Math.floor(days / 30)}mo`
}

const SENTIMENT_COLORS: Record<string, string> = {
  positive: 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10',
  negative: 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/10',
  neutral: 'text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)]',
  mixed: 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/10',
}

export default function DeepAnalysisPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const language = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  // Read navigation state (e.g. from Trends sidebar "Deep Analyze" button, or BookmarksPage "Analyze" button)
  const navTopic = (location.state as any)?.analysisTopic as string | undefined
  const navArticleUrl = (location.state as any)?.navArticleUrl as string | undefined
  const navFromBookmarks = !!(location.state as any)?.showForm && !!navArticleUrl

  // State
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('duki_deep_sidebar') === '1')
  const toggleSidebar = () => setSidebarCollapsed(prev => {
    const next = !prev
    localStorage.setItem('duki_deep_sidebar', next ? '1' : '0')
    return next
  })
  const [jobs, setJobs] = useState<AnalysisJob[]>([])
  const [selectedJob, setSelectedJob] = useState<AnalysisJob | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [jobsLoading, setJobsLoading] = useState(false)
  const [templates, setTemplates] = useState<AnalysisTemplate[]>([])
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null)

  // New job form
  const [showForm, setShowForm] = useState(() => !!navTopic || navFromBookmarks)
  const [urlInputs, setUrlInputs] = useState<string[]>(() => navArticleUrl ? [navArticleUrl] : [''])
  const [topicInput, setTopicInput] = useState(() => navTopic ?? '')
  const [promptInput, setPromptInput] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [mobileJobsOpen, setMobileJobsOpen] = useState(false)

  const pollRef = useRef<NodeJS.Timeout | null>(null)

  // Load jobs and templates on mount
  useEffect(() => {
    if (user) {
      loadJobs()
      loadTemplates()
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [user])

  // Reload jobs when filter changes
  useEffect(() => {
    if (user) loadJobs()
  }, [statusFilter])

  const loadJobs = async () => {
    setJobsLoading(true)
    try {
      const filter = statusFilter === 'all' ? undefined : statusFilter
      const data = await getAnalysisJobs(50, 0, filter)
      setJobs(Array.isArray(data) ? data : [])
    } catch { /* ignore */ }
    setJobsLoading(false)
  }

  const loadTemplates = async () => {
    try {
      const data = await getAnalysisTemplates()
      setTemplates(Array.isArray(data) ? data : [])
    } catch { /* ignore */ }
  }

  const selectJob = async (jobId: string) => {
    setIsLoading(true)
    setShowForm(false)
    try {
      const data = await getAnalysisJob(jobId)
      setSelectedJob(data)
      if (data.status === 'pending' || data.status === 'fetching' || data.status === 'analyzing') {
        startPolling(jobId)
      } else {
        stopPolling()
      }
    } catch { /* ignore */ }
    setIsLoading(false)
  }

  const startPolling = (jobId: string) => {
    stopPolling()
    pollRef.current = setInterval(async () => {
      try {
        const data = await getAnalysisJob(jobId)
        setSelectedJob(data)
        if (data.status === 'completed' || data.status === 'failed') {
          stopPolling()
          loadJobs()
        }
      } catch { stopPolling() }
    }, 2000)
  }

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }

  const handleAddUrl = () => {
    if (urlInputs.length < 10) {
      setUrlInputs([...urlInputs, ''])
    }
  }

  const handleRemoveUrl = (index: number) => {
    setUrlInputs(urlInputs.filter((_, i) => i !== index))
  }

  const handleUrlChange = (index: number, value: string) => {
    const updated = [...urlInputs]
    updated[index] = value
    setUrlInputs(updated)
  }

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplate(templateId)
    // Do NOT copy the English template prompt into the textarea — it's an internal
    // AI instruction managed by the backend. The user's custom focus question stays separate.
  }

  const handleSubmit = async () => {
    const urls = urlInputs.filter(u => u.trim()).map(u => u.trim())
    const topic = topicInput.trim() || undefined
    if (urls.length === 0 && !topic) return

    setSubmitting(true)
    try {
      const result = await createAnalysisJob(
        urls, [], promptInput || undefined, language,
        topic, selectedTemplate || undefined,
      )
      setShowForm(false)
      setUrlInputs([''])
      setTopicInput('')
      setPromptInput('')
      setSelectedTemplate('')
      loadJobs()
      selectJob(result.id)
    } catch { /* handle error */ }
    setSubmitting(false)
  }

  const handleRetry = async (jobId: string) => {
    try {
      await retryAnalysisJob(jobId)
      selectJob(jobId)
      loadJobs()
    } catch { /* ignore */ }
  }

  const handleExport = async (jobId: string) => {
    try {
      const data = await exportAnalysisJob(jobId)
      if (data?.markdown) {
        await navigator.clipboard.writeText(data.markdown)
        setCopiedJobId(jobId)
        setTimeout(() => setCopiedJobId((prev) => (prev === jobId ? null : prev)), 2000)
      }
    } catch { /* ignore */ }
  }

  const handleDraftNewsForge = () => {
    if (!selectedJob) return
    navigate('/newsforge', {
      state: {
        fromInsights: {
          summary: selectedJob.insights?.executive_summary ?? '',
          topic: selectedJob.input_topic ?? selectedJob.title ?? '',
        },
      },
    })
  }

  const handleDelete = async (jobId: string) => {
    try {
      await deleteAnalysisJob(jobId)
      if (selectedJob?.id === jobId) setSelectedJob(null)
      loadJobs()
    } catch { /* ignore */ }
  }

  const isRunning = (status: string) =>
    ['pending', 'fetching', 'analyzing'].includes(status)

  const statusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle2 className="w-4 h-4 text-[var(--color-trust-high)]" />
      case 'failed': return <XCircle className="w-4 h-4 text-[var(--color-trust-low)]" />
      default: return <Loader2 className="w-4 h-4 text-[var(--color-ai-accent)] animate-spin" />
    }
  }

  // ── Guest gate ─────────────────────────────────────────────
  if (!user) {
    const FEATURES = [
      { icon: <Users className="w-4 h-4" />, label: t('guestGate.deepAnalysis.f1') },
      { icon: <ShieldCheck className="w-4 h-4" />, label: t('guestGate.deepAnalysis.f2') },
      { icon: <Lightbulb className="w-4 h-4" />, label: t('guestGate.deepAnalysis.f3') },
      { icon: <FileText className="w-4 h-4" />, label: t('guestGate.deepAnalysis.f4') },
    ]
    const PIPELINE_PREVIEW = [
      { icon: Globe, label: t('reasoning.step.fetching') },
      { icon: Users, label: t('reasoning.step.entities') },
      { icon: BarChart3, label: t('reasoning.step.analyzing') },
      { icon: ShieldCheck, label: t('reasoning.step.crossRef') },
      { icon: Lightbulb, label: t('reasoning.step.insights') },
    ]
    return (
      <div className="min-h-screen">
        {/* Page header */}
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-card)]">
          <div className="max-w-screen-xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex items-center justify-center shrink-0">
              <Brain className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[var(--color-text-primary)] leading-tight">{t('nav.deepAnalysis')}</h1>
              <p className="text-[11px] text-[var(--color-text-tertiary)]">{t('guestGate.deepAnalysis.badge')}</p>
            </div>
          </div>
        </div>

        {/* Gate content */}
        <div className="max-w-2xl mx-auto px-4 py-12 sm:py-20">
          <div className="text-center mb-10">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex items-center justify-center mx-auto mb-4 shadow-xl" style={{ boxShadow: '0 8px 32px -8px rgba(99,102,241,0.45)' }}>
              <Brain className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-3" style={{ fontFamily: 'var(--font-display)' }}>
              {t('guestGate.deepAnalysis.title')}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed max-w-md mx-auto">
              {t('guestGate.deepAnalysis.desc')}
            </p>
          </div>

          {/* Pipeline preview */}
          <div className="relative mb-8 rounded-2xl overflow-hidden border border-[var(--color-border)] select-none pointer-events-none">
            <div className="absolute inset-0 z-10 flex items-center justify-center backdrop-blur-sm bg-[var(--color-surface)]/60 rounded-2xl">
              <div className="flex items-center gap-2 px-4 py-2 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-full shadow-md">
                <Brain className="w-4 h-4 text-[var(--color-ai-accent)]" />
                <span className="text-sm font-medium text-[var(--color-text-secondary)]">{t('guestGate.previewLocked')}</span>
              </div>
            </div>
            <div className="p-5 bg-[var(--color-surface-card)]">
              <div className="h-12 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] mb-4 opacity-60" />
              <div className="flex items-center gap-1.5 flex-wrap">
                {PIPELINE_PREVIEW.map((step, i) => {
                  const Icon = step.icon
                  return (
                    <div key={i} className="flex items-center gap-1">
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--color-surface)] border border-[var(--color-border)] opacity-50">
                        <Icon className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                        <span className="text-[var(--color-text-tertiary)]">{step.label}</span>
                      </div>
                      {i < PIPELINE_PREVIEW.length - 1 && <ChevronRight className="w-3 h-3 text-[var(--color-text-tertiary)] opacity-40" />}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Feature grid */}
          <div className="grid grid-cols-2 gap-3 mb-8">
            {FEATURES.map((feat, i) => (
              <div key={i} className="flex items-start gap-3 p-3.5 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]/60">
                <div className="w-8 h-8 rounded-lg bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] flex items-center justify-center shrink-0">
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
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-xl bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer shadow-lg"
              style={{ boxShadow: '0 4px 20px -4px rgba(99,102,241,0.45)' }}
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
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* ── Left sidebar: Jobs list (collapsible) ── */}
      <aside className={`shrink-0 border-r border-[var(--color-border)] bg-[var(--color-bg)] hidden lg:flex flex-col overflow-hidden transition-all duration-300 ease-in-out ${sidebarCollapsed ? 'w-0 !border-r-0' : 'w-72'}`}>
        {/* Sidebar header */}
        <div className="p-4 border-b border-[var(--color-border)] min-w-[18rem]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-[var(--color-ai-accent)]/10">
                <Brain className="w-4 h-4 text-[var(--color-ai-accent)]" />
              </div>
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                {t('reasoning.welcomeTitle')}
              </span>
            </div>
            <button
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] transition-colors"
              title={t('feed.collapseSidebar')}
              aria-label={t('feed.collapseSidebar')}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
          <button
            onClick={() => { setShowForm(true); setSelectedJob(null) }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--color-ai-accent)] text-white font-medium text-sm hover:opacity-90 active:scale-[0.98] transition-all duration-150 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('reasoning.newAnalysis')}
          </button>
        </div>

        {/* Jobs list */}
        <div className="flex-1 overflow-y-auto">
          {jobsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--color-text-secondary)]" />
            </div>
          ) : jobs.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 px-4 text-center">
              <Activity className="w-8 h-8 text-[var(--color-border)]" />
              <p className="text-xs text-[var(--color-text-secondary)]">{t('reasoning.noJobs')}</p>
            </div>
          ) : (
            <div className="py-1">
              {jobs.map(job => (
                <div
                  key={job.id}
                  onClick={() => selectJob(job.id)}
                  className={`group relative flex items-start gap-2.5 px-3 py-3 cursor-pointer border-b border-[var(--color-border)]/40 hover:bg-[var(--color-surface)] transition-colors duration-150 ${selectedJob?.id === job.id ? 'bg-[var(--color-surface)]' : ''}`}
                >
                  {/* Left accent bar for selected */}
                  {selectedJob?.id === job.id && (
                    <span className="absolute left-0 top-0 bottom-0 w-0.5 bg-[var(--color-ai-accent)] rounded-r" />
                  )}
                  <div className="mt-0.5 shrink-0">{statusIcon(job.status)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate leading-snug">
                      {job.title || job.input_topic || job.input_urls?.[0] || t('reasoning.untitled')}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-secondary)] mt-0.5 flex-wrap">
                      {job.input_topic ? (
                        <span className="flex items-center gap-0.5">
                          <Search className="w-2.5 h-2.5" />
                          {t('reasoning.topicLabel')}
                        </span>
                      ) : (
                        <span className="flex items-center gap-0.5">
                          <Link2 className="w-2.5 h-2.5" />
                          {job.input_urls?.length || 0} URL{(job.input_urls?.length || 0) !== 1 ? 's' : ''}
                        </span>
                      )}
                      {job.template && (
                        <span className="px-1.5 py-0 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] font-medium">
                          {job.template}
                        </span>
                      )}
                      <span className="text-[var(--color-border)]">·</span>
                      <span>{timeAgo(job.created_at)}</span>
                    </div>
                    {isRunning(job.status) && (
                      <div className="mt-1.5 h-1 bg-[var(--color-border)]/60 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent)]/70 rounded-full transition-all duration-700"
                          style={{ width: `${Math.max(8, (job.steps_completed / job.total_steps) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(job.id) }}
                    aria-label="Delete analysis"
                    className="opacity-0 group-hover:opacity-100 shrink-0 p-1.5 hover:bg-[var(--color-trust-low)]/10 rounded-lg transition-all duration-150 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-trust-low)]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Sidebar expand strip — shown when collapsed (desktop only) */}
      {sidebarCollapsed && (
        <button
          onClick={toggleSidebar}
          className="hidden lg:flex items-center justify-center w-8 shrink-0 border-r border-[var(--color-border)] bg-[var(--color-bg)] hover:bg-[var(--color-surface-card)] transition-colors cursor-pointer group"
          title={t('feed.expandSidebar')}
          aria-label={t('feed.expandSidebar')}
        >
          <PanelLeftOpen className="w-4 h-4 text-[var(--color-text-tertiary)] group-hover:text-[var(--color-ai-accent)] transition-colors" />
        </button>
      )}

      {/* ── Main content ── */}
      <main className="flex-1 overflow-y-auto bg-[var(--color-bg)]">
        {/* Mobile header — new analysis + my jobs buttons */}
        <div className="lg:hidden sticky top-0 z-10 px-4 py-2.5 border-b border-[var(--color-border)]/60 bg-[var(--color-bg)]/95 backdrop-blur-sm flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[var(--color-ai-accent)]/10">
              <Brain className="w-4 h-4 text-[var(--color-ai-accent)]" />
            </div>
            <span className="!text-sm font-bold text-[var(--color-text-primary)]">{t('reasoning.welcomeTitle')}</span>
          </div>
          <div className="flex items-center gap-2">
            {jobs.length > 0 && (
              <button
                onClick={() => setMobileJobsOpen(true)}
                className="relative inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-medium rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)] min-h-[36px] cursor-pointer"
                aria-label={t('reasoning.myJobs')}
              >
                <Clock className="w-3.5 h-3.5" />
                {t('reasoning.myJobs')}
                <span className="inline-flex items-center justify-center w-4 h-4 !text-[10px] font-bold rounded-full bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]">
                  {jobs.length > 9 ? '9+' : jobs.length}
                </span>
              </button>
            )}
            <button
              onClick={() => { setShowForm(true); setSelectedJob(null) }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 !text-xs font-semibold rounded-lg bg-[var(--color-ai-accent)] text-white hover:opacity-90 min-h-[36px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('reasoning.newAnalysis')}
            </button>
          </div>
        </div>
        {showForm ? (
          <NewAnalysisForm
            t={t}
            urlInputs={urlInputs}
            topicInput={topicInput}
            promptInput={promptInput}
            selectedTemplate={selectedTemplate}
            templates={templates}
            submitting={submitting}
            onAddUrl={handleAddUrl}
            onRemoveUrl={handleRemoveUrl}
            onUrlChange={handleUrlChange}
            onTopicChange={setTopicInput}
            onPromptChange={setPromptInput}
            onSelectTemplate={handleSelectTemplate}
            onSubmit={handleSubmit}
            onCancel={() => setShowForm(false)}
          />
        ) : selectedJob ? (
          <JobDetail
            job={selectedJob}
            t={t}
            isLoading={isLoading}
            onRetry={handleRetry}
            onExport={handleExport}
            onDraftNewsForge={handleDraftNewsForge}
            copied={copiedJobId === selectedJob?.id}
          />
        ) : (
          <EmptyState t={t} onNew={() => setShowForm(true)} onQuickStart={(prompt) => { setTopicInput(prompt); setShowForm(true) }} />
        )}
      </main>

      {/* Mobile Jobs Bottom Sheet */}
      {mobileJobsOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileJobsOpen(false)} />
          <div className="relative bg-[var(--color-surface-card)] rounded-t-2xl max-h-[72vh] flex flex-col shadow-2xl">
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-8 h-1 rounded-full bg-[var(--color-border)]" />
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--color-border)] shrink-0">
              <div className="flex items-center gap-2">
                <Brain className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t('reasoning.myJobs')}</span>
                {jobs.length > 0 && <span className="text-xs text-[var(--color-text-tertiary)]">{jobs.length}</span>}
              </div>
              <button
                onClick={() => setMobileJobsOpen(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 py-1">
              {jobsLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--color-text-secondary)]" />
                </div>
              ) : jobs.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 px-4 text-center">
                  <Activity className="w-8 h-8 text-[var(--color-border)]" />
                  <p className="text-sm text-[var(--color-text-secondary)]">{t('reasoning.noJobs')}</p>
                </div>
              ) : jobs.map(job => (
                <div
                  key={job.id}
                  onClick={() => { selectJob(job.id); setMobileJobsOpen(false) }}
                  className={`group relative flex items-start gap-2.5 px-3 py-3 cursor-pointer border-b border-[var(--color-border)]/40 hover:bg-[var(--color-surface)] transition-colors duration-150 ${selectedJob?.id === job.id ? 'bg-[var(--color-surface)]' : ''}`}
                >
                  {selectedJob?.id === job.id && (
                    <span className="absolute left-0 top-0 bottom-0 w-0.5 bg-[var(--color-ai-accent)] rounded-r" />
                  )}
                  <div className="mt-0.5 shrink-0">{statusIcon(job.status)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate leading-snug">
                      {job.title || job.input_topic || job.input_urls?.[0] || t('reasoning.untitled')}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-secondary)] mt-0.5 flex-wrap">
                      {job.input_topic
                        ? <span className="flex items-center gap-0.5"><Search className="w-2.5 h-2.5" />{t('reasoning.topicLabel')}</span>
                        : <span className="flex items-center gap-0.5"><Link2 className="w-2.5 h-2.5" />{job.input_urls?.length || 0} URL{(job.input_urls?.length || 0) !== 1 ? 's' : ''}</span>
                      }
                      <span className="text-[var(--color-border)]">·</span>
                      <span>{timeAgo(job.created_at)}</span>
                    </div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(job.id) }}
                    aria-label="Delete"
                    className="shrink-0 p-1.5 hover:bg-[var(--color-trust-low)]/10 rounded-lg transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-trust-low)]" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── New Analysis Form ─────────────────────────────────────────────

function NewAnalysisForm({
  t, urlInputs, topicInput, promptInput, selectedTemplate, templates, submitting,
  onAddUrl, onRemoveUrl, onUrlChange, onTopicChange, onPromptChange, onSelectTemplate, onSubmit, onCancel,
}: {
  t: (key: string) => string
  urlInputs: string[]
  topicInput: string
  promptInput: string
  selectedTemplate: string
  templates: AnalysisTemplate[]
  submitting: boolean
  onAddUrl: () => void
  onRemoveUrl: (i: number) => void
  onUrlChange: (i: number, v: string) => void
  onTopicChange: (v: string) => void
  onPromptChange: (v: string) => void
  onSelectTemplate: (id: string) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<'topic' | 'urls'>('topic')

  const hasValidUrls = urlInputs.some(u => u.trim().startsWith('http'))
  const hasTopic = topicInput.trim().length >= 2
  const canSubmit = mode === 'topic' ? hasTopic : hasValidUrls

  const TEMPLATE_ICONS: Record<string, React.ElementType> = {
    market: BarChart3,
    competitor: Target,
    tech_review: Brain,
    risk: ShieldCheck,
    trend: TrendingUp,
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
        {/* Header */}
        <div className="flex items-start justify-between mb-5 sm:mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
              <Brain className="w-5 h-5 text-[var(--color-ai-accent)]" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--color-text-primary)]">{t('reasoning.formTitle')}</h1>
              <p className="text-sm text-[var(--color-text-secondary)] mt-0.5">{t('reasoning.formSubtitle')}</p>
            </div>
          </div>
          <button
            onClick={onCancel}
            aria-label="Close form"
            className="p-2 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] mb-6">
          <button
            onClick={() => setMode('topic')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer ${mode === 'topic'
              ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-text-primary)] border border-[var(--color-border)]'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'}`}
          >
            <Search className="w-4 h-4" />
            {t('reasoning.modeTopicSearch')}
          </button>
          <button
            onClick={() => setMode('urls')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer ${mode === 'urls'
              ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-text-primary)] border border-[var(--color-border)]'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'}`}
          >
            <Link2 className="w-4 h-4" />
            {t('reasoning.modeUrlAnalysis')}
          </button>
        </div>

        {/* Input area */}
        <div className="mb-6">
          {mode === 'topic' ? (
            <div>
              <input
                type="text"
                value={topicInput}
                onChange={(e) => onTopicChange(e.target.value)}
                placeholder={t('reasoning.topicSearchPlaceholder')}
                maxLength={500}
                autoFocus
                className="w-full px-4 py-3 text-sm rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/40 focus:border-[var(--color-ai-accent)]/50 transition-all duration-150"
              />
              <p className="text-xs text-[var(--color-text-secondary)] mt-1.5 ml-1">{t('reasoning.topicSearchHint')}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {urlInputs.map((url, i) => (
                <div key={i} className="flex gap-2">
                  <div className="flex-1 flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] focus-within:ring-2 focus-within:ring-[var(--color-ai-accent)]/40 focus-within:border-[var(--color-ai-accent)]/50 transition-all duration-150">
                    <Globe className="w-4 h-4 text-[var(--color-text-secondary)] shrink-0" />
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => onUrlChange(i, e.target.value)}
                      placeholder={t('reasoning.urlPlaceholder')}
                      className="flex-1 bg-transparent text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none"
                    />
                  </div>
                  {urlInputs.length > 1 && (
                    <button
                      onClick={() => onRemoveUrl(i)}
                      aria-label="Remove URL"
                      className="p-3 hover:bg-[var(--color-trust-low)]/10 rounded-xl transition-colors duration-150 cursor-pointer"
                    >
                      <X className="w-4 h-4 text-[var(--color-trust-low)]" />
                    </button>
                  )}
                </div>
              ))}
              {urlInputs.length < 10 && (
                <button
                  onClick={onAddUrl}
                  className="flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)] hover:opacity-80 transition-opacity py-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('reasoning.addUrl')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Templates */}
        {templates.length > 0 && (
          <div className="mb-6">
            <p className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3">
              {t('reasoning.templateLabel')}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {templates.map(tpl => {
                const Icon = (TEMPLATE_ICONS[tpl.id] || FileText) as React.ElementType
                const isActive = selectedTemplate === tpl.id
                return (
                  <button
                    key={tpl.id}
                    onClick={() => onSelectTemplate(isActive ? '' : tpl.id)}
                    className={`flex flex-col items-center gap-2 p-3 rounded-xl border text-xs font-medium transition-all duration-150 cursor-pointer ${isActive
                      ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/40 shadow-sm'
                      : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]'}`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="text-center leading-tight">{t(`reasoning.template.${tpl.id}`)}</span>
                  </button>
                )
              })}
            </div>
            {/* Selected template description */}
            {selectedTemplate && (
              <div className="mt-3 flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/20">
                <Lightbulb className="w-3.5 h-3.5 text-[var(--color-ai-accent)] mt-0.5 shrink-0" />
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                  {t(`reasoning.template.desc.${selectedTemplate}`)}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Optional focus question */}
        <div className="mb-6">
          <details className="group" open={!!selectedTemplate}>
            <summary className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer hover:text-[var(--color-text-primary)] list-none select-none transition-colors duration-150">
              <Lightbulb className="w-3.5 h-3.5" />
              {t('reasoning.promptLabel')}
              <ChevronDown className="w-3.5 h-3.5 ml-auto group-open:rotate-180 transition-transform duration-200" />
            </summary>
            <textarea
              value={promptInput}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder={
                selectedTemplate
                  ? t(`reasoning.template.placeholder.${selectedTemplate}`)
                  : t('reasoning.promptPlaceholder')
              }
              rows={3}
              maxLength={1000}
              className="mt-3 w-full px-4 py-3 text-sm rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/40 focus:border-[var(--color-ai-accent)]/50 resize-none transition-all duration-150"
            />
          </details>
        </div>

        {/* Pipeline preview */}
        <div className="mb-6 p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
          <p className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3">
            {t('reasoning.pipelinePreview')}
          </p>
          <div className="flex items-center gap-0.5 overflow-x-auto pb-1">
            {PIPELINE_STEPS.map((step, i) => (
              <div key={step.key} className="flex items-center gap-0.5 shrink-0">
                <div className="flex flex-col items-center gap-1">
                  <div className="w-7 h-7 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                    <step.icon className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                  </div>
                  <span className="text-[9px] text-[var(--color-text-secondary)] text-center whitespace-nowrap px-0.5">
                    {t(step.label)}
                  </span>
                </div>
                {i < PIPELINE_STEPS.length - 1 && (
                  <div className="w-6 h-px bg-[var(--color-border)] mx-0.5 mb-3 shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            className="px-5 py-3 text-sm rounded-xl border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] transition-all duration-150 cursor-pointer"
          >
            {t('reasoning.cancel')}
          </button>
          <button
            onClick={onSubmit}
            disabled={!canSubmit || submitting}
            className="flex-1 flex items-center justify-center gap-2 py-3 text-sm rounded-xl bg-[var(--color-ai-accent)] text-white font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            {t('reasoning.startAnalysis')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Job Detail View ────────────────────────────────────────────────

type DetailTab = 'overview' | 'sources' | 'entities' | 'factcheck' | 'articles'

function JobDetail({ job, t, isLoading, onRetry, onExport, onDraftNewsForge, copied }: {
  job: AnalysisJob; t: (key: string) => string; isLoading: boolean;
  onRetry: (id: string) => void; onExport: (id: string) => void;
  onDraftNewsForge: () => void; copied: boolean;
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview')

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ai-accent)]" />
      </div>
    )
  }

  const isRunning = ['pending', 'fetching', 'analyzing'].includes(job.status)
  const confidencePct = job.insights?.confidence_score !== undefined
    ? Math.round(job.insights.confidence_score * 100)
    : null

  const tabs: { id: DetailTab; label: string; icon: React.ElementType; count?: number; hidden?: boolean }[] = [
    { id: 'overview' as DetailTab, label: t('reasoning.tab.overview'), icon: Lightbulb, hidden: !job.insights },
    { id: 'sources' as DetailTab, label: t('reasoning.tab.sources'), icon: Globe, count: job.fetched_content?.length, hidden: !job.fetched_content?.length },
    { id: 'entities' as DetailTab, label: t('reasoning.tab.entities'), icon: Tag, hidden: !job.entities },
    { id: 'factcheck' as DetailTab, label: t('reasoning.tab.factCheck'), icon: ShieldCheck, count: job.cross_references?.length, hidden: !job.cross_references?.length },
    { id: 'articles' as DetailTab, label: t('reasoning.tab.articles'), icon: FileText, count: job.analysis?.length, hidden: !job.analysis?.length },
  ].filter(tab => !tab.hidden)

  // Default to first available tab
  const effectiveTab = tabs.find(t => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'overview')

  return (
    <div className="flex flex-col h-full">
      {/* ── Sticky header ── */}
      <div className="sticky top-14 lg:top-0 z-10 bg-[var(--color-bg)] border-b border-[var(--color-border)]">
        <div className="px-4 sm:px-6 pt-3 sm:pt-5 pb-0">
          {/* Title row */}
          <div className="flex items-start gap-2.5 mb-2">
            <div className="hidden sm:flex mt-0.5 shrink-0 w-9 h-9 rounded-xl bg-[var(--color-ai-accent)]/10 items-center justify-center">
              <Brain className="w-4.5 h-4.5 text-[var(--color-ai-accent)]" style={{ width: '1.125rem', height: '1.125rem' }} />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-sm sm:text-base font-bold text-[var(--color-text-primary)] leading-snug">
                {job.insights?.title || job.title || t('reasoning.untitled')}
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-[var(--color-text-secondary)] mt-1 overflow-x-auto pb-0.5 scrollbar-hide flex-nowrap">
                <span className="flex items-center gap-1 shrink-0">
                  <Clock className="w-3 h-3" />
                  {job.created_at ? new Date(job.created_at).toLocaleString() : ''}
                </span>
                {job.input_topic && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] shrink-0">
                    <Search className="w-2.5 h-2.5" />
                    {job.input_topic}
                  </span>
                )}
                {job.template && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20 font-medium shrink-0">
                    {job.template}
                  </span>
                )}
                {confidencePct !== null && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--color-trust-high)]/10 text-[var(--color-trust-high)] border border-[var(--color-trust-high)]/20 font-medium shrink-0">
                    <Activity className="w-2.5 h-2.5" />
                    {confidencePct}%
                  </span>
                )}
              </div>
            </div>
            {/* Desktop action buttons */}
            <div className="hidden sm:flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {(job.status === 'failed' || job.status === 'completed') && (
                <button
                  onClick={() => onRetry(job.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border border-amber-500/30 bg-amber-500/8 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 transition-colors duration-150 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('reasoning.retry')}
                </button>
              )}
              {job.status === 'completed' && (
                <button
                  onClick={() => onExport(job.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border transition-colors duration-150 cursor-pointer ${copied
                    ? 'border-[var(--color-trust-high)]/30 bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]'
                    : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'
                    }`}
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? t('reasoning.copied') : t('reasoning.copyMarkdown')}
                </button>
              )}
              {job.status === 'completed' && job.insights && (
                <button
                  onClick={onDraftNewsForge}
                  className="flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/15 transition-colors duration-150 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {t('reasoning.draftWithNewsForge')}
                </button>
              )}
            </div>
          </div>
          {/* Mobile action buttons row */}
          <div className="flex sm:hidden items-center gap-2 mb-3 overflow-x-auto pb-1 scrollbar-hide">
            {(job.status === 'failed' || job.status === 'completed') && (
              <button
                onClick={() => onRetry(job.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border border-amber-500/30 bg-amber-500/8 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('reasoning.retry')}
              </button>
            )}
            {job.status === 'completed' && (
              <button
                onClick={() => onExport(job.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap ${copied
                  ? 'border-[var(--color-trust-high)]/30 bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]'
                  : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'
                  }`}
              >
                {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? t('reasoning.copied') : t('reasoning.copyMd')}
              </button>
            )}
            {job.status === 'completed' && job.insights && (
              <button
                onClick={onDraftNewsForge}
                className="flex items-center gap-1.5 px-3 py-1.5 !text-xs rounded-lg border border-[var(--color-ai-accent)]/25 bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/15 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                {t('reasoning.draftShort')}
              </button>
            )}
          </div>

          {/* Pipeline progress — desktop: full box; mobile: compact bar when running, error chip when failed, hidden when done */}
          <div className="hidden sm:block">
            <PipelineProgress job={job} t={t} isRunning={isRunning} />
          </div>
          {isRunning && (
            <div className="sm:hidden mb-2 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-ai-accent)] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[var(--color-ai-accent)] truncate">
                    {t(`reasoning.step.${job.current_step || 'fetching'}`)}
                  </span>
                  <span className="text-[11px] text-[var(--color-text-secondary)] shrink-0 ml-2">
                    {job.steps_completed}/{job.total_steps}
                  </span>
                </div>
                <div className="h-1.5 bg-[var(--color-border)] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent)]/70 rounded-full transition-all duration-700"
                    style={{ width: `${Math.max(8, (job.steps_completed / job.total_steps) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          )}
          {!isRunning && job.status === 'failed' && (
            <div className="sm:hidden mb-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-trust-low)] shrink-0" />
              <span className="text-xs text-[var(--color-trust-low)]">{t('reasoning.failed')}</span>
            </div>
          )}

          {/* Tabs */}
          {tabs.length > 1 && (
            <div className="flex gap-0.5 mt-3 sm:mt-4 -mb-px overflow-x-auto scrollbar-hide">
              {tabs.map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 !text-xs font-medium border-b-2 transition-all duration-150 cursor-pointer whitespace-nowrap ${effectiveTab === tab.id
                    ? 'border-[var(--color-ai-accent)] text-[var(--color-ai-accent)]'
                    : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'}`}
                >
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className={`!text-[10px] px-1.5 py-0 rounded-full font-semibold ${effectiveTab === tab.id ? 'bg-[var(--color-ai-accent)]/15 text-[var(--color-ai-accent)]' : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)]'}`}>
                      {/* {tab.count} */}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Tab content ── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          {/* Error */}
          {job.error_message && (
            <div className="p-4 rounded-xl bg-[var(--color-trust-low)]/8 border border-[var(--color-trust-low)]/20 text-[var(--color-trust-low)] text-sm flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium mb-0.5">{t('reasoning.failed')}</p>
                <p className="text-xs opacity-80">{job.error_message}</p>
              </div>
            </div>
          )}

          {/* User prompt */}
          {job.user_prompt && (
            <div className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
              <p className="text-[10px] font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-1.5">
                {t('reasoning.yourQuestion')}
              </p>
              <p className="text-sm text-[var(--color-text-primary)] italic">"{job.user_prompt}"</p>
            </div>
          )}

          {/* ── Overview tab ── */}
          {effectiveTab === 'overview' && job.insights && (
            <div className="space-y-5">
              {/* Executive Summary — hero card */}
              {job.insights.executive_summary && (
                <div className="rounded-xl border border-[var(--color-ai-accent)]/25 overflow-hidden">
                  <div className="px-4 py-3 bg-[var(--color-ai-accent)]/6 border-b border-[var(--color-ai-accent)]/15 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--color-ai-accent)] uppercase tracking-wider flex items-center gap-2">
                      <Brain className="w-3.5 h-3.5" />
                      {t('reasoning.executiveSummary')}
                    </span>
                    {confidencePct !== null && (
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--color-trust-high)] transition-all duration-700"
                            style={{ width: `${confidencePct}%` }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-[var(--color-trust-high)]">{confidencePct}%</span>
                      </div>
                    )}
                  </div>
                  <div className="p-4">
                    <div className={MARKDOWN_CLASSES}>
                      <Markdown remarkPlugins={[remarkGfm]}>{job.insights.executive_summary}</Markdown>
                    </div>
                  </div>
                </div>
              )}

              {/* Key Takeaways */}
              {job.insights.key_takeaways?.length > 0 && (
                <div className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <h3 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3">
                    {t('reasoning.keyTakeaways')}
                  </h3>
                  <ul className="space-y-2.5">
                    {job.insights.key_takeaways.map((item, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center text-[10px] font-bold text-[var(--color-ai-accent)] mt-0.5">
                          {i + 1}
                        </span>
                        <div className={MARKDOWN_CLASSES + ' flex-1'}>
                          <Markdown remarkPlugins={[remarkGfm]}>{item}</Markdown>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Market Impact + Tech Implications */}
              <div className="grid md:grid-cols-2 gap-4">
                {job.insights.market_impact && (
                  <div className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                    <h3 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                      {t('reasoning.marketImpact')}
                    </h3>
                    <div className={MARKDOWN_CLASSES}>
                      <Markdown remarkPlugins={[remarkGfm]}>{job.insights.market_impact}</Markdown>
                    </div>
                  </div>
                )}
                {job.insights.technology_implications && (
                  <div className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                    <h3 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                      {t('reasoning.techImplications')}
                    </h3>
                    <div className={MARKDOWN_CLASSES}>
                      <Markdown remarkPlugins={[remarkGfm]}>{job.insights.technology_implications}</Markdown>
                    </div>
                  </div>
                )}
              </div>

              {/* Recommendations */}
              {job.insights.recommendations?.length > 0 && (
                <div className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <h3 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider mb-3">
                    {t('reasoning.recommendations')}
                  </h3>
                  <ul className="space-y-2.5">
                    {job.insights.recommendations.map((item, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <Target className="w-4 h-4 text-[var(--color-trust-high)] shrink-0 mt-0.5" />
                        <div className={MARKDOWN_CLASSES + ' flex-1'}>
                          <Markdown remarkPlugins={[remarkGfm]}>{item}</Markdown>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* ── Sources tab ── */}
          {effectiveTab === 'sources' && job.fetched_content && (
            <SourcesList items={job.fetched_content} t={t} />
          )}

          {/* ── Entities tab ── */}
          {effectiveTab === 'entities' && job.entities && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <EntityGroup icon={Users} label={t('reasoning.people')} items={job.entities.people} colorClass="text-blue-500 bg-blue-500/8 border-blue-500/20" />
              <EntityGroup icon={TrendingUp} label={t('reasoning.organizations')} items={job.entities.organizations} colorClass="text-purple-500 bg-purple-500/8 border-purple-500/20" />
              <EntityGroup icon={MapPin} label={t('reasoning.locations')} items={job.entities.locations} colorClass="text-emerald-500 bg-emerald-500/8 border-emerald-500/20" />
              <EntityGroup icon={Tag} label={t('reasoning.topics')} items={job.entities.topics} colorClass="text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8 border-[var(--color-ai-accent)]/20" />
            </div>
          )}

          {/* ── Fact Check tab ── */}
          {effectiveTab === 'factcheck' && job.cross_references && (
            <div className="space-y-3">
              {job.cross_references.map((xr, i) => {
                const verdictStyle = xr.verdict === 'verified'
                  ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10 border-[var(--color-trust-high)]/20'
                  : xr.verdict === 'disputed'
                    ? 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/10 border-[var(--color-trust-low)]/20'
                    : 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/10 border-[var(--color-trust-mid)]/20'
                return (
                  <div key={i} className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <p className="text-sm text-[var(--color-text-primary)] flex-1 leading-snug">{xr.claim}</p>
                      <span className={`text-[11px] px-2 py-1 rounded-lg border font-semibold shrink-0 whitespace-nowrap ${verdictStyle}`}>
                        {t(`reasoning.verdict.${xr.verdict}`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      {xr.sources_supporting?.length > 0 && (
                        <span className="text-xs px-2 py-1 rounded-lg bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)] border border-[var(--color-trust-high)]/15 font-medium">
                          +{xr.sources_supporting.length} {t('reasoning.supporting')}
                        </span>
                      )}
                      {xr.sources_conflicting?.length > 0 && (
                        <span className="text-xs px-2 py-1 rounded-lg bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)] border border-[var(--color-trust-low)]/15 font-medium">
                          -{xr.sources_conflicting.length} {t('reasoning.conflicting')}
                        </span>
                      )}
                      <span className="text-xs text-[var(--color-text-secondary)] ml-auto">
                        {t('reasoning.confidence')}: {Math.round((xr.confidence || 0) * 100)}%
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* ── Articles tab ── */}
          {effectiveTab === 'articles' && job.analysis && (
            <div className="space-y-3">
              {job.analysis.map((a, i) => (
                <div key={i} className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <div className="flex items-start justify-between gap-3 mb-2.5">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)] flex-1 leading-snug">
                      {a.title || a.url}
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`text-[11px] px-2 py-0.5 rounded-lg border font-medium ${SENTIMENT_COLORS[a.sentiment] || 'text-[var(--color-text-secondary)] bg-[var(--color-bg)] border-[var(--color-border)]'}`}>
                        {t(`reasoning.sentiment.${a.sentiment}`)}
                      </span>
                      <span className="text-xs font-bold text-[var(--color-ai-accent)]">
                        {Math.round(a.importance_score * 100)}%
                      </span>
                    </div>
                  </div>
                  {a.topic_category && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/15">
                      {a.topic_category}
                    </span>
                  )}
                  {a.key_claims?.length > 0 && (
                    <ul className="mt-2.5 space-y-1.5">
                      {a.key_claims.map((claim, ci) => (
                        <li key={ci} className="text-xs text-[var(--color-text-secondary)] flex items-start gap-2">
                          <span className="text-[var(--color-ai-accent)] mt-0.5 shrink-0">•</span>
                          {claim}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Pipeline Progress ──────────────────────────────────────────────

function PipelineProgress({ job, t, isRunning }: { job: AnalysisJob; t: (key: string) => string; isRunning: boolean }) {
  return (
    <div className="p-3.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[10px] font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider">
          {t('reasoning.pipeline')}
        </span>
        <span className="flex items-center gap-1.5 text-[11px]">
          {isRunning ? (
            <><Loader2 className="w-3 h-3 animate-spin text-[var(--color-ai-accent)]" />
              <span className="text-[var(--color-ai-accent)]">{t(`reasoning.step.${job.current_step || 'fetching'}`)}</span></>
          ) : job.status === 'failed' ? (
            <><AlertTriangle className="w-3 h-3 text-[var(--color-trust-low)]" />
              <span className="text-[var(--color-trust-low)]">{t('reasoning.failed')}</span></>
          ) : (
            <><CheckCircle2 className="w-3 h-3 text-[var(--color-trust-high)]" />
              <span className="text-[var(--color-trust-high)]">{t('reasoning.filter.completed')}</span></>
          )}
        </span>
      </div>
      <div className="flex items-center gap-1">
        {PIPELINE_STEPS.map((step, i) => {
          const done = job.steps_completed > i
          const active = job.steps_completed === i && isRunning
          return (
            <div key={step.key} className="flex items-center gap-1 flex-1">
              <div
                title={t(step.label)}
                className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg flex-1 text-[10px] font-medium transition-all duration-300 ${done
                  ? 'bg-[var(--color-trust-high)]/10 text-[var(--color-trust-high)]'
                  : active
                    ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] animate-pulse'
                    : 'bg-[var(--color-bg)] text-[var(--color-text-secondary)]'
                  }`}
              >
                {done ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                ) : active ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <step.icon className="w-3 h-3 shrink-0" />
                )}
                <span className="hidden md:inline truncate">{t(step.label)}</span>
              </div>
              {i < PIPELINE_STEPS.length - 1 && (
                <ChevronRight className="w-2.5 h-2.5 text-[var(--color-border)] shrink-0" />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Entity Group Component ─────────────────────────────────────────

function EntityGroup({ icon: Icon, label, items, colorClass }: {
  icon: React.ElementType; label: string; items?: string[]
  colorClass: string
}) {
  if (!items?.length) return null
  return (
    <div className="p-3.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
      <p className={`text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1.5 mb-2.5 px-1.5 py-1 rounded-lg border w-fit ${colorClass}`}>
        <Icon className="w-3 h-3" /> {label}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item, i) => (
          <span
            key={i}
            className="text-xs px-2 py-1 rounded-lg bg-[var(--color-bg)] text-[var(--color-text-primary)] border border-[var(--color-border)] hover:border-[var(--color-text-secondary)] transition-colors duration-100"
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Empty State ────────────────────────────────────────────────────

function EmptyState({ t, onNew, onQuickStart }: { t: (key: string) => string; onNew: () => void; onQuickStart: (prompt: string) => void }) {
  const features = [
    { icon: Globe, label: t('reasoning.step.fetching') },
    { icon: Users, label: t('reasoning.step.entities') },
    { icon: BarChart3, label: t('reasoning.step.analyzing') },
    { icon: ShieldCheck, label: t('reasoning.step.crossRef') },
    { icon: Lightbulb, label: t('reasoning.step.insights') },
  ]

  const prompts = [
    t('reasoning.prompt1'),
    t('reasoning.prompt2'),
    t('reasoning.prompt3'),
  ]

  return (
    <div className="flex flex-col items-center justify-center min-h-full text-center px-6 py-12">
      {/* Icon */}
      <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center mb-5 ring-4 ring-[var(--color-ai-accent)]/5">
        <Brain className="w-8 h-8 text-[var(--color-ai-accent)]" />
      </div>

      <p className="text-sm text-[var(--color-text-secondary)] max-w-md leading-relaxed mb-8">
        {t('reasoning.welcomeDesc')}
      </p>

      {/* Pipeline preview */}
      <div className="flex items-center gap-1.5 mb-8 flex-wrap justify-center">
        {features.map((f, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)]">
              <f.icon className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
              {f.label}
            </div>
            {i < features.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-[var(--color-border)]" />}
          </div>
        ))}
      </div>

      {/* Quick-start prompts */}
      <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-3 uppercase tracking-wide">{t('reasoning.quickStart')}</p>
      <div className="flex flex-col gap-2 mb-6 w-full max-w-sm">
        {prompts.map((prompt, i) => (
          <button
            key={i}
            onClick={() => onQuickStart(prompt)}
            className="text-left px-4 py-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)]/30 hover:text-[var(--color-text-primary)] hover:bg-[var(--color-ai-accent)]/4 transition-all duration-150 cursor-pointer"
          >
            <span className="text-[var(--color-ai-accent)] mr-2">→</span>{prompt}
          </button>
        ))}
      </div>

      <button
        onClick={onNew}
        className="flex items-center gap-2 px-6 py-3 rounded-xl bg-[var(--color-ai-accent)] text-white font-semibold text-sm hover:opacity-90 active:scale-[0.98] transition-all duration-150 cursor-pointer"
      >
        <Zap className="w-4 h-4" />
        {t('reasoning.startFirst')}
      </button>
    </div>
  )
}

// ── In-App Source Reader ───────────────────────────────────────────

function InAppReader({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<'loading' | 'loaded' | 'blocked'>('loading')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // Timeout fallback — if iframe doesn't load within 8s assume blocked
    timerRef.current = setTimeout(() => setStatus('blocked'), 8000)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [url])

  const handleLoad = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setStatus('loaded')
  }

  const handleError = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setStatus('blocked')
  }

  // Close on Escape
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative flex flex-col w-full max-w-5xl mx-auto my-4 h-[calc(100vh-2rem)] bg-[var(--color-bg)] rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] shrink-0">
          <Globe className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0" />
          <p className="flex-1 text-sm font-medium text-[var(--color-text-primary)] truncate">{title}</p>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={t('reasoning.openExternal')}
            className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)] transition-colors"
            onClick={e => e.stopPropagation()}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
          <button
            onClick={onClose}
            aria-label="Close reader"
            className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 relative overflow-hidden">
          {status === 'loading' && (
            <div className="absolute inset-0 flex items-center justify-center bg-[var(--color-bg)]">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--color-ai-accent)]" />
            </div>
          )}
          {status === 'blocked' ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
              <AlertTriangle className="w-10 h-10 text-[var(--color-trust-mid)]" />
              <p className="text-sm font-medium text-[var(--color-text-primary)]">{t('reasoning.siteBlocksEmbed')}</p>
              <p className="text-xs text-[var(--color-text-secondary)] max-w-xs">{t('reasoning.siteBlocksEmbedDesc')}</p>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--color-ai-accent)] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                <ExternalLink className="w-4 h-4" />
                {t('reasoning.openInBrowser')}
              </a>
            </div>
          ) : (
            <iframe
              src={url}
              title={title}
              className="w-full h-full border-0"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              onLoad={handleLoad}
              onError={handleError}
            />
          )}
        </div>
      </div>
    </div>
  )
}

// ── Sources List with in-app reader ───────────────────────────────

function SourcesList({ items, t }: { items: { url: string; title: string; hostname: string }[]; t: (k: string) => string }) {
  const [readerUrl, setReaderUrl] = useState<string | null>(null)
  const [readerTitle, setReaderTitle] = useState('')

  const openReader = (url: string, title: string) => {
    setReaderUrl(url)
    setReaderTitle(title || url)
  }

  return (
    <>
      <div className="space-y-2">
        {items.map((item, i) => (
          <div
            key={i}
            className="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/30 transition-all duration-150 group"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4 text-[var(--color-text-secondary)]" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                {item.title || item.hostname || item.url}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] truncate mt-0.5">{item.hostname || item.url}</p>
            </div>
            {/* In-app reader button */}
            <button
              onClick={() => openReader(item.url, item.title || item.hostname || item.url)}
              title={t('reasoning.openInApp')}
              className="shrink-0 p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 transition-colors duration-150 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            {/* Open in new tab button */}
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              title={t('reasoning.openExternal')}
              className="shrink-0 p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)] transition-colors duration-150"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ))}
      </div>
      {readerUrl && (
        <InAppReader
          url={readerUrl}
          title={readerTitle}
          onClose={() => setReaderUrl(null)}
        />
      )}
    </>
  )
}
