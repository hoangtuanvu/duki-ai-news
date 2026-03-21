import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuthStore } from '../../store/authStore'
import GuestTrialModal from '../components/GuestTrialModal'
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
  ArrowRight,
  X,
  Copy,
  Download,
  Search,
  Filter,
  ShieldCheck,
  FileText,
} from 'lucide-react'

const MARKDOWN_CLASSES = [
  'text-[var(--color-text-primary)] leading-relaxed text-sm',
  '[&_p]:my-1 [&_p]:leading-relaxed',
  '[&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)]',
  '[&_a]:text-[var(--color-ai-accent)] [&_a]:underline [&_a]:hover:opacity-80',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ul]:space-y-0.5',
  '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_ol]:space-y-0.5',
  '[&_li]:leading-relaxed [&_li]:pl-0.5',
  '[&_h1]:text-base [&_h1]:font-bold [&_h1]:mt-3 [&_h1]:mb-1',
  '[&_h2]:text-sm [&_h2]:font-bold [&_h2]:mt-2 [&_h2]:mb-1',
  '[&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2 [&_h3]:mb-0.5',
  '[&_code]:bg-[var(--color-surface)] [&_code]:border [&_code]:border-[var(--color-border)] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ai-accent)] [&_blockquote]:pl-3 [&_blockquote]:py-0.5 [&_blockquote]:my-2 [&_blockquote]:italic',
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

export default function ReasoningPage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const language = i18n.language?.startsWith('vi') ? 'vi' : 'en'
  const [guestModal, setGuestModal] = useState(false)

  // State
  const [jobs, setJobs] = useState<AnalysisJob[]>([])
  const [selectedJob, setSelectedJob] = useState<AnalysisJob | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [jobsLoading, setJobsLoading] = useState(false)
  const [templates, setTemplates] = useState<AnalysisTemplate[]>([])
  const [statusFilter, setStatusFilter] = useState<string>('all')

  // New job form
  const [showForm, setShowForm] = useState(false)
  const [urlInputs, setUrlInputs] = useState<string[]>([''])
  const [topicInput, setTopicInput] = useState('')
  const [promptInput, setPromptInput] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)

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
    const tpl = templates.find(t => t.id === templateId)
    if (tpl) setPromptInput(tpl.prompt)
  }

  const handleSubmit = async () => {
    const urls = urlInputs.filter(u => u.trim()).map(u => u.trim())
    const topic = topicInput.trim() || undefined
    if (urls.length === 0 && !topic) return

    // Gate: require sign-in for reasoning (deep pipeline requires user_id)
    if (!user) {
      setGuestModal(true)
      return
    }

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
      }
    } catch { /* ignore */ }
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

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden">
      {guestModal && <GuestTrialModal variant="reasoning" onClose={() => setGuestModal(false)} />}
      {/* ── Left sidebar: Jobs list ── */}
      <aside className="w-72 shrink-0 border-r border-[var(--color-border)] bg-[var(--color-bg)] flex flex-col">
        <div className="p-3 border-b border-[var(--color-border)] space-y-2">
          <button
            onClick={() => { setShowForm(true); setSelectedJob(null) }}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[var(--color-ai-accent)] text-white font-medium text-sm hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            {t('reasoning.newAnalysis')}
          </button>
          {/* Status filter */}
          <div className="flex gap-1">
            {STATUS_FILTERS.map(f => (
              <button
                key={f}
                onClick={() => setStatusFilter(f)}
                className={`flex-1 text-xs py-1 rounded transition-colors ${statusFilter === f ? 'bg-[var(--color-ai-accent)]/20 text-[var(--color-ai-accent)] font-medium' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'}`}
              >
                {t(`reasoning.filter.${f}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {jobsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--color-text-secondary)]" />
            </div>
          ) : jobs.length === 0 ? (
            <p className="text-center text-[var(--color-text-secondary)] text-xs py-8">{t('reasoning.noJobs')}</p>
          ) : (
            <div className="py-1">
              {jobs.map(job => (
                <div
                  key={job.id}
                  onClick={() => selectJob(job.id)}
                  className={`group flex items-start gap-2 px-3 py-2.5 cursor-pointer border-b border-[var(--color-border)]/50 hover:bg-[var(--color-surface)] transition-colors ${selectedJob?.id === job.id ? 'bg-[var(--color-surface)]' : ''}`}
                >
                  <div className="mt-0.5">{statusIcon(job.status)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                      {job.title || job.input_topic || job.input_urls?.[0] || t('reasoning.untitled')}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] mt-0.5">
                      {job.input_topic ? (
                        <span className="flex items-center gap-0.5"><Search className="w-3 h-3" />{t('reasoning.topicLabel')}</span>
                      ) : (
                        <span>{job.input_urls?.length || 0} URL{(job.input_urls?.length || 0) !== 1 ? 's' : ''}</span>
                      )}
                      {job.template && <span className="px-1 py-0 rounded bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">{job.template}</span>}
                      <span>·</span>
                      <span>{timeAgo(job.created_at)}</span>
                    </div>
                    {isRunning(job.status) && (
                      <div className="mt-1.5 h-1 bg-[var(--color-border)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[var(--color-ai-accent)] rounded-full transition-all duration-500"
                          style={{ width: `${(job.steps_completed / job.total_steps) * 100}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(job.id) }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-[var(--color-trust-low)]/10 rounded transition-all"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-trust-low)]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* ── Main content ── */}
      <main className="flex-1 overflow-y-auto bg-[var(--color-bg)]">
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
          />
        ) : (
          <EmptyState t={t} onNew={() => setShowForm(true)} />
        )}
      </main>
    </div>
  )
}

// ── New Analysis Form (no-code UI) ─────────────────────────────────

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
  const hasValidUrls = urlInputs.some(u => u.trim().startsWith('http'))
  const hasTopic = topicInput.trim().length >= 2
  const canSubmit = hasValidUrls || hasTopic

  return (
    <div className="max-w-2xl mx-auto p-6">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 rounded-lg bg-[var(--color-ai-accent)]/10">
          <Brain className="w-6 h-6 text-[var(--color-ai-accent)]" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--color-text-primary)]">{t('reasoning.formTitle')}</h1>
          <p className="text-sm text-[var(--color-text-secondary)]">{t('reasoning.formSubtitle')}</p>
        </div>
      </div>

      {/* Topic search */}
      <div className="mb-5">
        <label className="block text-sm font-medium text-[var(--color-text-primary)] mb-1.5">
          <Search className="w-4 h-4 inline mr-1.5" />
          {t('reasoning.topicSearchLabel')}
        </label>
        <input
          type="text"
          value={topicInput}
          onChange={(e) => onTopicChange(e.target.value)}
          placeholder={t('reasoning.topicSearchPlaceholder')}
          maxLength={500}
          className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50"
        />
        <p className="text-xs text-[var(--color-text-secondary)] mt-1">{t('reasoning.topicSearchHint')}</p>
      </div>

      {/* Divider */}
      <div className="flex items-center gap-3 mb-5">
        <div className="flex-1 h-px bg-[var(--color-border)]" />
        <span className="text-xs text-[var(--color-text-secondary)] uppercase">{t('reasoning.orLabel')}</span>
        <div className="flex-1 h-px bg-[var(--color-border)]" />
      </div>

      {/* URL inputs */}
      <div className="space-y-3 mb-5">
        <label className="block text-sm font-medium text-[var(--color-text-primary)]">
          <Link2 className="w-4 h-4 inline mr-1.5" />
          {t('reasoning.urlsLabel')}
        </label>
        {urlInputs.map((url, i) => (
          <div key={i} className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(e) => onUrlChange(i, e.target.value)}
              placeholder={t('reasoning.urlPlaceholder')}
              className="flex-1 px-3 py-2 text-sm rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50"
            />
            {urlInputs.length > 1 && (
              <button
                onClick={() => onRemoveUrl(i)}
                className="p-2 hover:bg-[var(--color-trust-low)]/10 rounded-lg transition-colors"
              >
                <X className="w-4 h-4 text-[var(--color-trust-low)]" />
              </button>
            )}
          </div>
        ))}
        {urlInputs.length < 10 && (
          <button
            onClick={onAddUrl}
            className="flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> {t('reasoning.addUrl')}
          </button>
        )}
      </div>

      {/* Templates */}
      {templates.length > 0 && (
        <div className="mb-5">
          <label className="block text-sm font-medium text-[var(--color-text-primary)] mb-2">
            <FileText className="w-4 h-4 inline mr-1.5" />
            {t('reasoning.templateLabel')}
          </label>
          <div className="flex flex-wrap gap-2">
            {templates.map(tpl => (
              <button
                key={tpl.id}
                onClick={() => onSelectTemplate(selectedTemplate === tpl.id ? '' : tpl.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${selectedTemplate === tpl.id
                  ? 'bg-[var(--color-ai-accent)]/20 text-[var(--color-ai-accent)] border-[var(--color-ai-accent)]/40'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                  }`}
              >
                {t(`reasoning.template.${tpl.id}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Optional prompt */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-[var(--color-text-primary)] mb-1.5">
          <Lightbulb className="w-4 h-4 inline mr-1.5" />
          {t('reasoning.promptLabel')}
        </label>
        <textarea
          value={promptInput}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder={t('reasoning.promptPlaceholder')}
          rows={3}
          maxLength={1000}
          className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)]/50 resize-none"
        />
      </div>

      {/* Pipeline preview */}
      <div className="mb-6 p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
        <p className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-3">
          {t('reasoning.pipelinePreview')}
        </p>
        <div className="flex items-center gap-1 flex-wrap">
          {PIPELINE_STEPS.map((step, i) => (
            <div key={step.key} className="flex items-center gap-1">
              <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[var(--color-bg)] text-xs text-[var(--color-text-secondary)]">
                <step.icon className="w-3.5 h-3.5" />
                {t(step.label)}
              </div>
              {i < PIPELINE_STEPS.length - 1 && (
                <ArrowRight className="w-3 h-3 text-[var(--color-text-secondary)]" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
        >
          {t('reasoning.cancel')}
        </button>
        <button
          onClick={onSubmit}
          disabled={!canSubmit || submitting}
          className="flex items-center gap-2 px-5 py-2 text-sm rounded-lg bg-[var(--color-ai-accent)] text-white font-medium hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
          {t('reasoning.startAnalysis')}
        </button>
      </div>
    </div>
  )
}

// ── Job Detail View ────────────────────────────────────────────────

function JobDetail({ job, t, isLoading, onRetry, onExport }: {
  job: AnalysisJob; t: (key: string) => string; isLoading: boolean;
  onRetry: (id: string) => void; onExport: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const toggleSection = (key: string) => {
    setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ai-accent)]" />
      </div>
    )
  }

  const isRunning = ['pending', 'fetching', 'analyzing'].includes(job.status)

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[var(--color-ai-accent)]/10">
            <Brain className="w-6 h-6 text-[var(--color-ai-accent)]" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[var(--color-text-primary)]">
              {job.insights?.title || job.title || t('reasoning.untitled')}
            </h1>
            <div className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] mt-0.5">
              <Clock className="w-3 h-3" />
              {job.created_at ? new Date(job.created_at).toLocaleString() : ''}
              {job.input_topic && (
                <>
                  <span>·</span>
                  <span className="flex items-center gap-0.5"><Search className="w-3 h-3" />{job.input_topic}</span>
                </>
              )}
              {job.template && (
                <>
                  <span>·</span>
                  <span className="px-1.5 py-0 rounded bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">{job.template}</span>
                </>
              )}
              {job.insights?.confidence_score !== undefined && (
                <>
                  <span>·</span>
                  <span className="text-[var(--color-ai-accent)]">
                    {t('reasoning.confidence')}: {Math.round(job.insights.confidence_score * 100)}%
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
        {/* Action buttons */}
        <div className="flex items-center gap-2">
          {(job.status === 'failed' || job.status === 'completed') && (
            <button
              onClick={() => onRetry(job.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
              title={t('reasoning.retry')}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('reasoning.retry')}
            </button>
          )}
          {job.status === 'completed' && (
            <button
              onClick={() => onExport(job.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
              title={t('reasoning.copyMarkdown')}
            >
              <Copy className="w-3.5 h-3.5" />
              {t('reasoning.copyMarkdown')}
            </button>
          )}
        </div>
      </div>

      {/* Pipeline progress */}
      <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide">
            {t('reasoning.pipeline')}
          </span>
          {isRunning && (
            <span className="flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)]">
              <Loader2 className="w-3 h-3 animate-spin" />
              {t(`reasoning.step.${job.current_step || 'fetching'}`)}
            </span>
          )}
          {job.status === 'failed' && (
            <span className="flex items-center gap-1 text-xs text-[var(--color-trust-low)]">
              <AlertTriangle className="w-3 h-3" />
              {t('reasoning.failed')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {PIPELINE_STEPS.map((step, i) => {
            const done = job.steps_completed > i
            const active = job.steps_completed === i && isRunning
            return (
              <div key={step.key} className="flex items-center gap-1 flex-1">
                <div className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded flex-1 text-xs font-medium transition-all ${done ? 'bg-[var(--color-trust-high)]/10 text-[var(--color-trust-high)]' : active ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] animate-pulse' : 'bg-[var(--color-bg)] text-[var(--color-text-secondary)]'}`}>
                  {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : active ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <step.icon className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{t(step.label)}</span>
                </div>
                {i < PIPELINE_STEPS.length - 1 && (
                  <ChevronRight className="w-3 h-3 text-[var(--color-text-secondary)] shrink-0" />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Error message */}
      {job.error_message && (
        <div className="p-3 rounded-lg bg-[var(--color-trust-low)]/10 border border-[var(--color-trust-low)]/20 text-[var(--color-trust-low)] text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          {job.error_message}
        </div>
      )}

      {/* User prompt */}
      {job.user_prompt && (
        <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
          <p className="text-xs font-medium text-[var(--color-text-secondary)] mb-1">{t('reasoning.yourQuestion')}</p>
          <p className="text-sm text-[var(--color-text-primary)]">{job.user_prompt}</p>
        </div>
      )}

      {/* Fetched content */}
      {job.fetched_content && job.fetched_content.length > 0 && (
        <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
          <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2">
            {t('reasoning.fetchedSources')} ({job.fetched_content.length})
          </h3>
          <div className="space-y-2">
            {job.fetched_content.map((item, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <Globe className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--color-ai-accent)] hover:underline truncate"
                >
                  {item.title || item.hostname || item.url}
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Entities */}
      {job.entities && (
        <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
          <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-3">
            {t('reasoning.entities')}
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <EntityGroup icon={Users} label={t('reasoning.people')} items={job.entities.people} color="text-[var(--color-ai-accent)]" />
            <EntityGroup icon={TrendingUp} label={t('reasoning.organizations')} items={job.entities.organizations} color="text-[var(--color-ai-accent)]" />
            <EntityGroup icon={MapPin} label={t('reasoning.locations')} items={job.entities.locations} color="text-[var(--color-ai-accent)]" />
            <EntityGroup icon={Tag} label={t('reasoning.topics')} items={job.entities.topics} color="text-[var(--color-ai-accent)]" />
          </div>
        </div>
      )}

      {/* Article analyses */}
      {job.analysis && job.analysis.length > 0 && (
        <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
          <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-3">
            {t('reasoning.articleAnalysis')}
          </h3>
          <div className="space-y-3">
            {job.analysis.map((a, i) => (
              <div key={i} className="p-3 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)]">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-sm font-medium text-[var(--color-text-primary)]">{a.title || a.url}</p>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-xs px-1.5 py-0.5 rounded ${SENTIMENT_COLORS[a.sentiment] || 'text-gray-400 bg-gray-500/10'}`}>
                      {a.sentiment}
                    </span>
                    <span className="text-xs text-[var(--color-ai-accent)] font-medium">
                      {Math.round(a.importance_score * 100)}%
                    </span>
                  </div>
                </div>
                {a.topic_category && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">
                    {a.topic_category}
                  </span>
                )}
                {a.key_claims?.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {a.key_claims.map((claim, ci) => (
                      <li key={ci} className="text-xs text-[var(--color-text-secondary)] flex items-start gap-1.5">
                        <span className="text-[var(--color-ai-accent)] mt-0.5">•</span> {claim}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cross-references / Fact verification */}
      {job.cross_references && job.cross_references.length > 0 && (
        <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
          <button
            onClick={() => toggleSection('crossRef')}
            className="w-full flex items-center justify-between text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2"
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              {t('reasoning.crossReferences')} ({job.cross_references.length})
            </span>
            {collapsed.crossRef ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {!collapsed.crossRef && (
            <div className="space-y-2">
              {job.cross_references.map((xr, i) => {
                const verdictColor = xr.verdict === 'verified' ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10'
                  : xr.verdict === 'disputed' ? 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/10'
                    : 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/10'
                return (
                  <div key={i} className="p-2.5 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm text-[var(--color-text-primary)] flex-1">{xr.claim}</p>
                      <span className={`text-xs px-1.5 py-0.5 rounded font-medium shrink-0 ${verdictColor}`}>
                        {t(`reasoning.verdict.${xr.verdict}`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-[var(--color-text-secondary)]">
                      {xr.sources_supporting?.length > 0 && (
                        <span className="text-[var(--color-trust-high)]">+{xr.sources_supporting.length} {t('reasoning.supporting')}</span>
                      )}
                      {xr.sources_conflicting?.length > 0 && (
                        <span className="text-[var(--color-trust-low)]">-{xr.sources_conflicting.length} {t('reasoning.conflicting')}</span>
                      )}
                      <span>{Math.round((xr.confidence || 0) * 100)}%</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Insights */}
      {job.insights && (
        <div className="space-y-4">
          {/* Executive Summary */}
          {job.insights.executive_summary && (
            <div className="p-4 rounded-lg bg-[var(--color-ai-accent)]/5 border border-[var(--color-ai-accent)]/20">
              <h3 className="text-xs font-medium text-[var(--color-ai-accent)] uppercase tracking-wide mb-2">
                {t('reasoning.executiveSummary')}
              </h3>
              <div className={MARKDOWN_CLASSES}>
                <Markdown remarkPlugins={[remarkGfm]}>{job.insights.executive_summary}</Markdown>
              </div>
            </div>
          )}

          {/* Key Takeaways */}
          {job.insights.key_takeaways?.length > 0 && (
            <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
              <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2">
                {t('reasoning.keyTakeaways')}
              </h3>
              <ul className="space-y-1.5">
                {job.insights.key_takeaways.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-[var(--color-text-primary)]">
                    <Zap className="w-3.5 h-3.5 text-[var(--color-ai-accent)] mt-0.5 shrink-0" />
                    <div className={MARKDOWN_CLASSES}><Markdown remarkPlugins={[remarkGfm]}>{item}</Markdown></div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Market Impact & Tech Implications side by side */}
          <div className="grid md:grid-cols-2 gap-4">
            {job.insights.market_impact && (
              <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5" />
                  {t('reasoning.marketImpact')}
                </h3>
                <div className={MARKDOWN_CLASSES}>
                  <Markdown remarkPlugins={[remarkGfm]}>{job.insights.market_impact}</Markdown>
                </div>
              </div>
            )}
            {job.insights.technology_implications && (
              <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5" />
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
            <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
              <h3 className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wide mb-2">
                {t('reasoning.recommendations')}
              </h3>
              <ul className="space-y-1.5">
                {job.insights.recommendations.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-[var(--color-text-primary)]">
                    <Target className="w-3.5 h-3.5 text-[var(--color-trust-high)] mt-0.5 shrink-0" />
                    <div className={MARKDOWN_CLASSES}><Markdown remarkPlugins={[remarkGfm]}>{item}</Markdown></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Entity Group Component ─────────────────────────────────────────

function EntityGroup({ icon: Icon, label, items, color }: {
  icon: React.ElementType; label: string; items?: string[]; color: string
}) {
  if (!items?.length) return null
  return (
    <div>
      <p className={`text-xs font-medium ${color} flex items-center gap-1 mb-1.5`}>
        <Icon className="w-3 h-3" /> {label}
      </p>
      <div className="flex flex-wrap gap-1">
        {items.map((item, i) => (
          <span key={i} className="text-xs px-1.5 py-0.5 rounded bg-[var(--color-bg)] text-[var(--color-text-primary)] border border-[var(--color-border)]">
            {item}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Empty State ────────────────────────────────────────────────────

function EmptyState({ t, onNew }: { t: (key: string) => string; onNew: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center p-6">
      <div className="p-4 rounded-2xl bg-[var(--color-ai-accent)]/10 mb-4">
        <Brain className="w-10 h-10 text-[var(--color-ai-accent)]" />
      </div>
      <h2 className="text-lg font-bold text-[var(--color-text-primary)] mb-2">{t('reasoning.welcomeTitle')}</h2>
      <p className="text-sm text-[var(--color-text-secondary)] max-w-md mb-6">{t('reasoning.welcomeDesc')}</p>
      <button
        onClick={onNew}
        className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--color-ai-accent)] text-white font-medium text-sm hover:opacity-90 transition-opacity"
      >
        <Zap className="w-4 h-4" />
        {t('reasoning.startFirst')}
      </button>
    </div>
  )
}
