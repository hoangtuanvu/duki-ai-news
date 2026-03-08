import { useState, useEffect, FormEvent } from 'react'
import { generateDraft, getGenerationJob, reviewGenerationJob, publishGenerationJob } from '../../lib/api'
import {
  Sparkles, Loader2, CheckCircle, XCircle, Send, PenTool,
  AlertCircle, ChevronDown, ChevronUp
} from 'lucide-react'

interface GenerationJob {
  id: string
  status: string
  prompt: string
  generated_headline: string | null
  generated_body: string | null
  ai_watermark: boolean
  provenance_note: string | null
  created_at: string
}

export default function NewsForgePage() {
  const [prompt, setPrompt] = useState('')
  const [articleIds, setArticleIds] = useState('')
  const [loading, setLoading] = useState(false)
  const [job, setJob] = useState<GenerationJob | null>(null)
  const [error, setError] = useState('')
  const [polling, setPolling] = useState(false)
  const [showProvenance, setShowProvenance] = useState(false)

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setJob(null)
    setLoading(true)
    try {
      const ids = articleIds
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const result = await generateDraft(prompt, ids.length > 0 ? ids : undefined)
      setJob(result)
      setPolling(true)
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

  const handleReview = async (approved: boolean) => {
    if (!job) return
    try {
      const updated = await reviewGenerationJob(job.id, approved ? 'approve' : 'reject')
      setJob(updated)
    } catch (err: any) {
      setError(err.message)
    }
  }

  const handlePublish = async () => {
    if (!job) return
    try {
      const updated = await publishGenerationJob(job.id)
      setJob(updated)
    } catch (err: any) {
      setError(err.message)
    }
  }

  const statusConfig: Record<string, { label: string; color: string }> = {
    pending: { label: 'Generating', color: 'text-[var(--color-trust-mid)] bg-[var(--color-trust-mid)]/8' },
    generated: { label: 'Generated', color: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/8' },
    in_review: { label: 'In Review', color: 'text-[var(--color-unseen-dot)] bg-[var(--color-unseen-dot)]/8' },
    approved: { label: 'Approved', color: 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8' },
    published: { label: 'Published', color: 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8' },
    rejected: { label: 'Rejected', color: 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8' },
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">NewsForge</h1>
        <p className="text-sm text-[var(--color-text-tertiary)] mt-1">
          Generate AI-assisted news drafts with full provenance tracking
        </p>
      </div>

      {/* Wizard step 1: Prompt (one decision per step) */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6 mb-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center">
            <span className="text-xs font-bold text-white">1</span>
          </div>
          <span className="text-sm font-semibold text-[var(--color-text-primary)]">Define your article</span>
        </div>
        <form onSubmit={handleGenerate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">What should this article cover?</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              required
              rows={3}
              className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent resize-none transition-shadow"
              placeholder="Describe the topic, angle, and key points you want covered..."
              style={{ lineHeight: '1.6' }}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">
              Source Article IDs <span className="text-[var(--color-text-tertiary)] font-normal">(optional, comma-separated)</span>
            </label>
            <input
              type="text"
              value={articleIds}
              onChange={(e) => setArticleIds(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
              placeholder="uuid1, uuid2"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 transition-colors duration-150 min-h-[44px]"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? 'Generating...' : 'Generate Draft'}
          </button>
        </form>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 border border-red-100 p-4 rounded-xl mb-6" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Result card */}
      {job && (
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)] flex items-center justify-center">
                <span className="text-xs font-bold text-white">2</span>
              </div>
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">Review & Publish</span>
            </div>
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${statusConfig[job.status]?.color || 'text-[var(--color-text-tertiary)] bg-[var(--color-surface)]'}`}>
              {statusConfig[job.status]?.label || job.status}
            </span>
          </div>

          {job.status === 'pending' && (
            <div className="flex flex-col items-center gap-3 py-12">
              <Loader2 className="w-6 h-6 text-[var(--color-ai-accent)] animate-spin" />
              <p className="text-sm text-[var(--color-text-tertiary)]">Generating your draft...</p>
            </div>
          )}

          {job.generated_headline && (
            <h3 className="text-xl font-bold text-[var(--color-text-primary)] mb-3 leading-tight" style={{ lineHeight: '1.2' }}>
              {job.generated_headline}
            </h3>
          )}

          {job.generated_body && (
            <div className="text-[15px] text-[var(--color-text-primary)] whitespace-pre-wrap mb-5" style={{ lineHeight: '1.7', fontFamily: 'var(--font-serif)', maxWidth: '65ch' }}>
              {job.generated_body}
            </div>
          )}

          {/* AI watermark — always-on, prominent, per scientific UX spec */}
          {job.ai_watermark && (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/6 px-3 py-1.5 rounded-lg mb-4" aria-label="AI-generated content">
              <Sparkles className="w-3.5 h-3.5" /> AI Generated — Full Provenance Tracked
            </div>
          )}

          {/* Provenance panel — collapsed by default, per progressive disclosure */}
          {job.provenance_note && (
            <div className="mb-4">
              <button
                onClick={() => setShowProvenance(!showProvenance)}
                className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors min-h-[36px]"
                aria-expanded={showProvenance}
              >
                Provenance Details
                {showProvenance ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {showProvenance && (
                <div className="mt-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4">
                  <p className="text-xs text-[var(--color-text-secondary)]" style={{ lineHeight: '1.6' }}>{job.provenance_note}</p>
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2 pt-5 border-t border-[var(--color-surface)]">
            {job.status === 'generated' && (
              <>
                <button
                  onClick={() => handleReview(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/8 rounded-xl hover:bg-[var(--color-trust-high)]/15 transition-colors duration-150 min-h-[44px]"
                >
                  <CheckCircle className="w-4 h-4" /> Approve
                </button>
                <button
                  onClick={() => handleReview(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/8 rounded-xl hover:bg-[var(--color-trust-low)]/15 transition-colors duration-150 min-h-[44px]"
                >
                  <XCircle className="w-4 h-4" /> Reject
                </button>
              </>
            )}
            {job.status === 'approved' && (
              <button
                onClick={handlePublish}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors duration-150 min-h-[44px]"
              >
                <Send className="w-4 h-4" /> Publish
              </button>
            )}
            {job.status === 'published' && (
              <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-trust-high)]">
                <CheckCircle className="w-4 h-4" /> Published Successfully
              </span>
            )}
            {job.status === 'rejected' && (
              <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-trust-low)]">
                <XCircle className="w-4 h-4" /> Draft Rejected
              </span>
            )}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!job && !loading && (
        <div className="text-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-ai-accent)]/8 flex items-center justify-center mx-auto mb-5">
            <PenTool className="w-8 h-8 text-[var(--color-ai-accent)]" />
          </div>
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">No active generation</h3>
          <p className="text-[var(--color-text-tertiary)] text-sm max-w-xs mx-auto">
            Enter a prompt above to generate an AI-assisted news article with full provenance tracking.
          </p>
        </div>
      )}
    </div>
  )
}
