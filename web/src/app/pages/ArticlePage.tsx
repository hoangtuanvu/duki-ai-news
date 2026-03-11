import { useEffect, useState, useRef } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { getArticle, getArticleSummary, getArticleSummaryStream, getArticleAnchors, markSeen, toggleBookmark, askAboutArticle, askAboutArticleStream, reportDwellTime, getPreferences, getRelatedArticles, getSuggestedQuestions } from '../../lib/api'
import Markdown from 'react-markdown'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft, Shield, Clock, Eye, Anchor as AnchorIcon,
  Sparkles, AlertTriangle, ChevronDown, ChevronUp, BookOpen,
  Bookmark, BookmarkCheck, Globe, ExternalLink, MessageCircle, Send, Loader2, FileText,
  Copy, Check, User as UserIcon, Bot, Languages, MoreHorizontal, Share2, Download
} from 'lucide-react'

const ANGLES = ['summary', 'context', 'implications', 'counterpoint'] as const
const ANGLE_LABELS: Record<string, string> = {
  summary: 'Summary',
  context: 'Context',
  implications: 'Implications',
  counterpoint: 'Counterpoint',
}
const ANGLE_DESCRIPTIONS: Record<string, string> = {
  summary: 'Key points from the article',
  context: 'Background a reader needs',
  implications: 'What this means and why it matters',
  counterpoint: 'Alternative or opposing perspective',
}

interface ArticleData {
  id: string
  title: string | null
  url: string
  canonical_url: string | null
  plaintext: string | null
  source_name: string | null
  author: string | null
  published_at: string | null
  trust_score: number | null
  is_paywalled: boolean
  extractive_summary: string | null
  thumbnail_url: string | null
  reading_time_minutes: number | null
  is_bookmarked: boolean
  angles_available: string[]
}

interface SummaryData {
  id: string
  angle: string
  text: string
  model: string | null
  confidence: number | null
}

interface AnchorData {
  id: string
  sentence_index: number
  snippet: string | null
  confidence: number | null
}

function TrustGauge({ score }: { score: number }) {
  const pct = Math.round(score * 100)
  const color = pct >= 80 ? 'var(--color-trust-high)' : pct >= 50 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)'
  const Icon = pct >= 80 ? Shield : AlertTriangle
  return (
    <div className="flex items-center gap-2">
      <Icon className="w-4 h-4" style={{ color }} />
      <div className="flex items-center gap-2">
        <div className="w-24 h-1.5 bg-[var(--color-surface)] rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
        </div>
        <span className="text-xs font-semibold" style={{ color }}>{pct}%</span>
      </div>
    </div>
  )
}

/** Format extractive summary into bullet points or structured key facts */
function FormalizedSummary({ text }: { text: string }) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10)
  if (sentences.length <= 2) {
    return (
      <p className="text-sm text-[var(--color-text-primary)]" style={{ lineHeight: '1.7', fontFamily: 'var(--font-serif)' }}>
        {text}
      </p>
    )
  }
  return (
    <ul className="space-y-2.5">
      {sentences.map((sentence, i) => (
        <li key={i} className="flex gap-2.5 text-sm text-[var(--color-text-primary)]" style={{ lineHeight: '1.7', fontFamily: 'var(--font-serif)' }}>
          <span className="text-[var(--color-ai-accent)] font-bold mt-0.5 shrink-0">•</span>
          <span>{sentence.trim()}</span>
        </li>
      ))}
    </ul>
  )
}

type ViewTab = 'summary' | 'original'

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => { })
  }
  return (
    <button
      onClick={handleCopy}
      className="absolute -bottom-6 right-0 opacity-0 group-hover:opacity-100 flex items-center gap-1 text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-all"
      title="Copy response"
    >
      {copied ? <Check className="w-3 h-3 text-[var(--color-trust-high)]" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function SummaryActions({ text, title, articleId }: { text: string; title: string; articleId: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const shareUrl = `${window.location.origin}/article/${articleId}`

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => { setCopied(false); setOpen(false) }, 1200)
    }).catch(() => { })
  }

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title, text: title, url: shareUrl })
      } catch { /* user cancelled */ }
    } else {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopied(true)
        setTimeout(() => { setCopied(false); setOpen(false) }, 1200)
      }).catch(() => { })
    }
    setOpen(false)
  }

  const handleExportPDF = () => {
    const win = window.open('', '_blank')
    if (!win) return
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Georgia,serif;max-width:680px;margin:40px auto;padding:0 20px;color:#222;line-height:1.8}h1{font-size:1.4em;margin-bottom:.5em}p{margin:.8em 0}strong{font-weight:700}ul{padding-left:1.2em}li{margin:.4em 0}@media print{body{margin:20px}}</style></head><body><h1>${title}</h1>${text.split('\n').map(l => `<p>${l}</p>`).join('')}<script>window.print()</script></body></html>`)
    win.document.close()
    setOpen(false)
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
        aria-label="Summary actions"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-lg py-1.5 z-50 min-w-[160px]">
          <button onClick={handleCopy} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
            {copied ? <Check className="w-3.5 h-3.5 text-[var(--color-trust-high)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t('article.copied') : t('article.copy')}
          </button>
          <button onClick={handleShare} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
            <Share2 className="w-3.5 h-3.5" />
            {t('article.share')}
          </button>
          <button onClick={handleExportPDF} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
            <Download className="w-3.5 h-3.5" />
            {t('article.exportPDF')}
          </button>
        </div>
      )}
    </div>
  )
}

export default function ArticlePage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const [article, setArticle] = useState<ArticleData | null>(null)
  const [activeAngle, setActiveAngle] = useState<string>('summary')
  const [summaries, setSummaries] = useState<Record<string, SummaryData>>({})
  const [anchors, setAnchors] = useState<AnchorData[]>([])
  const [loading, setLoading] = useState(true)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [error, setError] = useState('')
  const [showAnchors, setShowAnchors] = useState(false)
  const [viewTab, setViewTab] = useState<ViewTab>('summary')
  const [bookmarked, setBookmarked] = useState(false)
  const [qaMessages, setQaMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([])
  const [qaInput, setQaInput] = useState('')
  const [qaLoading, setQaLoading] = useState(false)
  const [usageLimitHit, setUsageLimitHit] = useState(false)
  const [preferStreaming, setPreferStreaming] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [relatedArticles, setRelatedArticles] = useState<any[]>([])
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([])
  const [summaryLang, setSummaryLang] = useState(i18n.language?.startsWith('vi') ? 'vi' : 'en')
  const qaBottomRef = useRef<HTMLDivElement>(null)

  // Auto-scroll chat to bottom whenever messages change
  useEffect(() => {
    qaBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [qaMessages])

  // iframe state: 'loading' | 'loaded' | 'blocked'
  const [iframeState, setIframeState] = useState<'loading' | 'loaded' | 'blocked'>('loading')
  const iframeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load streaming preference
  useEffect(() => {
    getPreferences().then((p: any) => {
      if (p.prefer_streaming) setPreferStreaming(true)
    }).catch(() => { })
  }, [])

  useEffect(() => {
    if (!id) return
    setLoading(true)
    Promise.all([
      getArticle(id),
      getArticleAnchors(id).catch(() => []),
    ])
      .then(([data, anchorData]) => {
        setArticle(data)
        setAnchors(anchorData)
        setBookmarked(data.is_bookmarked ?? false)
        markSeen(id, 'web').catch(() => { })
        // Load related articles and suggested questions in parallel (non-blocking)
        getRelatedArticles(id, 5).then(setRelatedArticles).catch(() => { })
        getSuggestedQuestions(id).then(setSuggestedQuestions).catch(() => { })
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [id])

  // Track dwell time for personalization
  const dwellStartRef = useRef<number>(Date.now())
  const dwellReportedRef = useRef(false)

  // Auto-load summary when article is available (all news are AI-summarized)
  const autoLoadedRef = useRef(false)
  useEffect(() => {
    if (article && !autoLoadedRef.current && !summaries['summary'] && !summaryLoading) {
      autoLoadedRef.current = true
      loadSummary('summary')
    }
  }, [article, summaryLang])
  useEffect(() => {
    if (!id) return
    dwellStartRef.current = Date.now()
    dwellReportedRef.current = false
    return () => {
      if (dwellReportedRef.current) return
      dwellReportedRef.current = true
      const seconds = Math.round((Date.now() - dwellStartRef.current) / 1000)
      if (seconds >= 5) {
        reportDwellTime(id, Math.min(seconds, 7200)).catch(() => { })
      }
    }
  }, [id])

  const loadSummary = async (angle: string) => {
    if (!id || summaries[angle]) {
      setActiveAngle(angle)
      return
    }
    setSummaryLoading(true)
    setActiveAngle(angle)
    setStreamingText('')
    try {
      if (preferStreaming) {
        let accumulated = ''
        await getArticleSummaryStream(
          id, angle,
          (chunk) => { accumulated += chunk; setStreamingText(accumulated) },
          () => {
            setSummaries((prev) => ({ ...prev, [angle]: { id: '', angle, text: accumulated, model: null, confidence: null } as SummaryData }))
            setStreamingText('')
          },
          (error) => {
            if (error.includes('limit') || error.includes('429')) setUsageLimitHit(true)
          },
          summaryLang,
        )
      } else {
        const data = await getArticleSummary(id, angle, summaryLang)
        setSummaries((prev) => ({ ...prev, [angle]: data }))
      }
    } catch (err: any) {
      if (err?.message?.includes('429') || err?.message?.toLowerCase().includes('limit')) {
        setUsageLimitHit(true)
      }
    } finally {
      setSummaryLoading(false)
    }
  }

  const handleToggleBookmark = async () => {
    if (!id) return
    setBookmarked((prev) => !prev)
    try { await toggleBookmark(id) } catch { setBookmarked((prev) => !prev) }
  }

  const handleAskQuestion = async () => {
    if (!id || !qaInput.trim() || qaLoading) return
    const question = qaInput.trim()
    setQaMessages((prev) => [...prev, { role: 'user', text: question }])
    setQaInput('')
    setQaLoading(true)

    // Always attempt streaming first; fall back to non-streaming if the stream endpoint is unavailable
    let streamSucceeded = false
    try {
      // Add an empty placeholder that will be filled chunk-by-chunk
      setQaMessages((prev) => [...prev, { role: 'assistant', text: '' }])
      let accumulated = ''
      await askAboutArticleStream(
        id, question,
        (chunk) => {
          accumulated += chunk
          streamSucceeded = true
          setQaMessages((prev) => {
            const updated = [...prev]
            updated[updated.length - 1] = { role: 'assistant', text: accumulated }
            return updated
          })
        },
        () => {
          // onDone — nothing extra needed; accumulated is already in state
        },
        (error) => {
          if (error.includes('limit') || error.includes('429')) {
            setUsageLimitHit(true)
            setQaMessages((prev) => {
              const updated = [...prev]
              updated[updated.length - 1] = { role: 'assistant', text: 'You\'ve reached your AI usage limit for this month. Upgrade your plan for more.' }
              return updated
            })
          } else {
            setQaMessages((prev) => {
              const updated = [...prev]
              updated[updated.length - 1] = { role: 'assistant', text: 'Sorry, I couldn\'t answer that. Please try again.' }
              return updated
            })
          }
        },
        summaryLang,
      )
    } catch (err: any) {
      // If stream endpoint failed entirely (e.g. 404/503), fall back to non-streaming
      if (!streamSucceeded) {
        try {
          const data = await askAboutArticle(id, question, summaryLang)
          setQaMessages((prev) => {
            const updated = [...prev]
            // Replace the empty placeholder with the full response
            updated[updated.length - 1] = { role: 'assistant', text: data.answer }
            return updated
          })
        } catch (fallbackErr: any) {
          const msg = fallbackErr?.message || ''
          const isLimit = msg.includes('429') || msg.toLowerCase().includes('limit')
          if (isLimit) setUsageLimitHit(true)
          setQaMessages((prev) => {
            const updated = [...prev]
            updated[updated.length - 1] = {
              role: 'assistant',
              text: isLimit
                ? 'You\'ve reached your AI usage limit for this month. Upgrade your plan for more.'
                : msg.includes('503') ? 'AI service is temporarily unavailable. Please try again later.'
                  : 'Sorry, I couldn\'t answer that. Please try again.',
            }
            return updated
          })
        }
      }
    } finally {
      setQaLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto animate-pulse" aria-busy="true">
        <div className="h-4 bg-[var(--color-border)] rounded w-24 mb-8" />
        <div className="h-8 bg-[var(--color-border)] rounded w-3/4 mb-4" />
        <div className="h-4 bg-[var(--color-surface)] rounded w-full mb-2" />
        <div className="h-4 bg-[var(--color-surface)] rounded w-full mb-2" />
        <div className="h-4 bg-[var(--color-surface)] rounded w-2/3" />
      </div>
    )
  }

  if (error || !article) {
    return (
      <div className="max-w-2xl mx-auto">
        <Link to="/feeds" className="text-sm text-[var(--color-ai-accent)] flex items-center gap-1 mb-6 hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to feed
        </Link>
        <div className="text-[var(--color-trust-low)] bg-red-50 p-5 rounded-2xl border border-red-100" role="alert">
          {error || 'Article not found'}
        </div>
      </div>
    )
  }

  const hasAngles = article.angles_available.length > 0
  const currentSummary = summaries[activeAngle]

  return (
    <div className="max-w-2xl mx-auto">
      {/* Back + bookmark bar */}
      <div className="flex items-center justify-between mb-6">
        <Link to="/feeds" className="inline-flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to feed
        </Link>
        <button onClick={handleToggleBookmark} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg transition-colors" title={bookmarked ? 'Remove bookmark' : 'Save for later'}>
          {bookmarked ? (
            <><BookmarkCheck className="w-4 h-4 text-[var(--color-ai-accent)]" /><span className="text-[var(--color-ai-accent)] font-medium">Saved</span></>
          ) : (
            <><Bookmark className="w-4 h-4 text-[var(--color-text-tertiary)]" /><span className="text-[var(--color-text-tertiary)]">Save</span></>
          )}
        </button>
      </div>

      {/* Hero thumbnail */}
      {article.thumbnail_url && (
        <div className="mb-6 rounded-2xl overflow-hidden bg-[var(--color-surface)]">
          <img src={article.thumbnail_url} alt="" className="w-full h-48 sm:h-56 object-cover" loading="lazy" />
        </div>
      )}

      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm mb-3">
          <span className="font-semibold text-[var(--color-ai-accent)]">{article.source_name}</span>
          {article.author && (<><span className="text-[var(--color-border-hover)]">·</span><span className="text-[var(--color-text-secondary)]">{article.author}</span></>)}
          {article.published_at && (
            <><span className="text-[var(--color-border-hover)]">·</span><span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{new Date(article.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</span></>
          )}
          {article.reading_time_minutes != null && (
            <><span className="text-[var(--color-border-hover)]">·</span><span className="text-[var(--color-text-tertiary)] flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" />{article.reading_time_minutes} min read</span></>
          )}
        </div>

        <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--color-text-primary)] tracking-tight leading-tight mb-4" style={{ lineHeight: '1.15' }}>
          {article.title || 'Untitled'}
        </h1>

        {article.trust_score != null && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-[var(--color-text-tertiary)]">{t('article.sourceTrust')}</span>
            <TrustGauge score={article.trust_score} />
          </div>
        )}
      </div>

      {/* View mode tabs: Summary | Original */}
      <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-xl w-fit mb-6">
        {([
          { key: 'summary' as ViewTab, icon: Sparkles, label: t('article.summary') },
          { key: 'original' as ViewTab, icon: Globe, label: t('article.original') },
        ]).map(({ key, icon: Icon, label }) => (
          <button key={key} onClick={() => {
            setViewTab(key)
            if (key === 'original') setIframeState('loading')
          }} className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-all duration-150 min-h-[36px] ${viewTab === key ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`} aria-pressed={viewTab === key}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* ── SUMMARY VIEW ── */}
      {viewTab === 'summary' && (
        <div className="mb-8">
          {/* Angle sub-tabs + language selector */}
          <div className="flex items-center justify-between gap-2 mb-3">
            {hasAngles && (
              <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-xl w-fit">
                {ANGLES.filter((a) => article.angles_available.includes(a)).map((angle) => (
                  <button key={angle} onClick={() => loadSummary(angle)} className={`px-3.5 py-2 text-xs font-medium rounded-lg capitalize transition-all duration-150 min-h-[36px] ${activeAngle === angle ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`} aria-pressed={activeAngle === angle}>
                    {ANGLE_LABELS[angle] || t(`article.${angle}`)}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Languages className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
              <select
                value={summaryLang}
                onChange={(e) => {
                  setSummaryLang(e.target.value)
                  setSummaries({})
                  setStreamingText('')
                  autoLoadedRef.current = false
                }}
                className="text-xs bg-[var(--color-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)] rounded-lg px-2 py-1.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
              >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
                <option value="zh">中文 (简体)</option>
                <option value="zh-TW">中文 (繁體)</option>
                <option value="ja">日本語</option>
                <option value="ko">한국어</option>
                <option value="es">Español</option>
                <option value="fr">Français</option>
                <option value="de">Deutsch</option>
                <option value="pt">Português</option>
                <option value="ru">Русский</option>
                <option value="ar">العربية</option>
                <option value="hi">हिन्दी</option>
                <option value="th">ไทย</option>
                <option value="id">Bahasa Indonesia</option>
                <option value="it">Italiano</option>
                <option value="nl">Nederlands</option>
                <option value="pl">Polski</option>
                <option value="tr">Türkçe</option>
                <option value="uk">Українська</option>
              </select>
            </div>
          </div>

          {/* Summary card */}
          <div className="bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/10 rounded-2xl p-5">
            {summaryLoading ? (
              <div className="py-4">
                {streamingText ? (
                  <div>
                    <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-[1.7] [&_li]:leading-[1.7] [&_a]:text-[var(--color-ai-accent)]" style={{ fontFamily: 'var(--font-serif)' }}>
                      <Markdown>{streamingText}</Markdown>
                    </div>
                    <div className="flex items-center gap-2 mt-3 text-xs text-[var(--color-ai-accent)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t('article.generating')}</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--color-ai-accent)]" />
                    <span className="text-sm text-[var(--color-text-tertiary)]">{t('article.generatingSummary')}</span>
                  </div>
                )}
              </div>
            ) : currentSummary ? (
              <div>
                <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-sm [&_p]:leading-[1.7] [&_li]:leading-[1.7] [&_a]:text-[var(--color-ai-accent)]" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Markdown>{currentSummary.text}</Markdown>
                </div>
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-[var(--color-ai-accent)]/10">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span className="font-medium">{t('article.aiSummary')}</span>
                    <span className="text-[var(--color-text-tertiary)]">· {t(`article.summaryAngleDesc.${activeAngle}`)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {currentSummary.confidence != null && (
                      <span className="text-[10px] text-[var(--color-text-tertiary)]">
                        {Math.round(currentSummary.confidence * 100)}% confidence
                      </span>
                    )}
                    <SummaryActions text={currentSummary.text} title={article?.title || ''} articleId={id || ''} />
                  </div>
                </div>
              </div>
            ) : usageLimitHit ? (
              <div className="text-center py-3">
                <AlertTriangle className="w-5 h-5 text-[var(--color-trust-mid)] mx-auto mb-2" />
                <p className="text-sm font-medium text-[var(--color-text-primary)] mb-1">{t('article.usageLimitReached')}</p>
                <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('article.upgradeForMore')}</p>
                <button onClick={() => navigate('/pricing?reason=summary_limit')} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium">{t('article.viewPricing')}</button>
              </div>
            ) : article.extractive_summary ? (
              <div>
                <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] mb-3">
                  <FileText className="w-3.5 h-3.5" />
                  <span className="font-medium">{t('article.keyFacts')}</span>
                </div>
                <FormalizedSummary text={article.extractive_summary} />
                <div className="flex items-center gap-2 mt-4 pt-3 border-t border-[var(--color-ai-accent)]/10">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-ai-accent)]" />
                  <span className="text-xs text-[var(--color-text-tertiary)]">{t('article.generatingSummary')}</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 justify-center py-4">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--color-ai-accent)]" />
                <span className="text-sm text-[var(--color-text-tertiary)]">{t('article.generatingSummary')}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ORIGINAL VIEW (iframe with fallback) ── */}
      {viewTab === 'original' && (
        <div className="mb-8">
          {/* Always-visible redirect bar */}
          <div className="flex items-center justify-between px-4 py-2.5 mb-3 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
            <div className="flex items-center gap-2 min-w-0">
              <Globe className="w-4 h-4 text-[var(--color-text-tertiary)] shrink-0" />
              <span className="text-xs text-[var(--color-text-tertiary)] truncate">{article.canonical_url || article.url}</span>
            </div>
            <a
              href={article.canonical_url || article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/90 px-3 py-1.5 rounded-lg shrink-0 ml-3 transition-colors"
            >
              <ExternalLink className="w-3 h-3" /> {t('article.openSource')}
            </a>
          </div>

          <div className="bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-2xl overflow-hidden relative">
            {/* Loading state */}
            {iframeState === 'loading' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--color-surface-card)] z-10 gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--color-ai-accent)]" />
                <p className="text-sm text-[var(--color-text-tertiary)]">{t('article.loadingSource')}</p>
              </div>
            )}

            {/* Blocked state — shown when iframe fails or times out */}
            {iframeState === 'blocked' && (
              <div className="flex flex-col items-center justify-center py-16 px-6 text-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-[var(--color-trust-mid)]/10 flex items-center justify-center">
                  <ExternalLink className="w-7 h-7 text-[var(--color-trust-mid)]" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[var(--color-text-primary)] mb-1">
                    {t('article.cantDisplayInline')}
                  </h3>
                  <p className="text-sm text-[var(--color-text-secondary)] max-w-xs mx-auto leading-relaxed">
                    {t('article.siteBlocksEmbed')}
                  </p>
                </div>
                <a
                  href={article.canonical_url || article.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/90 rounded-xl transition-colors shadow-sm"
                >
                  <ExternalLink className="w-4 h-4" /> {t('article.openBrowser')}
                </a>
                <p className="text-[11px] text-[var(--color-text-tertiary)]">
                  Source: <span className="font-medium">{article.source_name}</span>
                </p>
              </div>
            )}

            {/* iframe — hidden while blocked, shown after loaded */}
            {iframeState !== 'blocked' && (
              <iframe
                key={article.url}
                src={article.canonical_url || article.url}
                title={article.title || 'Original article'}
                className={`w-full border-0 transition-opacity duration-300 ${iframeState === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
                style={{ height: '70vh' }}
                sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
                loading="lazy"
                onLoad={() => {
                  if (iframeTimeoutRef.current) clearTimeout(iframeTimeoutRef.current)
                  // Try to detect blank frame (blocked by CSP/X-Frame-Options)
                  setIframeState('loaded')
                }}
                onError={() => {
                  if (iframeTimeoutRef.current) clearTimeout(iframeTimeoutRef.current)
                  setIframeState('blocked')
                }}
                ref={(el) => {
                  if (el && iframeState === 'loading') {
                    // Timeout: if iframe doesn't fire onLoad in 10s, assume blocked
                    iframeTimeoutRef.current = setTimeout(() => {
                      setIframeState('blocked')
                    }, 10_000)
                  }
                }}
              />
            )}
          </div>

          {iframeState === 'loaded' && (
            <p className="text-center text-[11px] text-[var(--color-text-tertiary)] mt-2">
              {t('article.displayingOriginal')} <a href={article.canonical_url || article.url} target="_blank" rel="noopener noreferrer" className="text-[var(--color-ai-accent)] hover:underline">{t('article.openFullPage')}</a>
            </p>
          )}
        </div>
      )}

      {/* Anchors (collapsible) */}
      {anchors.length > 0 && (
        <div className="mb-8">
          <button onClick={() => setShowAnchors(!showAnchors)} className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)] mb-3 hover:text-[var(--color-ai-accent)] transition-colors min-h-[44px]" aria-expanded={showAnchors}>
            <AnchorIcon className="w-4 h-4 text-[var(--color-ai-accent)]" />
            {t('article.sourceAnchors')}
            <span className="text-xs font-normal text-[var(--color-text-tertiary)]">({anchors.length} {t('article.sources')})</span>
            {showAnchors ? <ChevronUp className="w-4 h-4 text-[var(--color-text-tertiary)]" /> : <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />}
          </button>
          {showAnchors && (
            <div className="space-y-2">
              {anchors.map((anchor) => (
                <div key={anchor.id} className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4">
                  <p className="text-sm text-[var(--color-text-secondary)] italic" style={{ lineHeight: '1.6' }}>"{anchor.snippet}"</p>
                  {anchor.confidence != null && <p className="text-[11px] text-[var(--color-text-tertiary)] mt-2">Confidence: {Math.round(anchor.confidence * 100)}%</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Q&A Section — AI Chat */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-7 h-7 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
            <MessageCircle className="w-4 h-4 text-[var(--color-ai-accent)]" />
          </div>
          <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('article.askQuestion')}</span>
          <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md font-medium uppercase tracking-wide">{t('common.ai')}</span>
        </div>

        {/* Chat history */}
        {qaMessages.length > 0 ? (
          <div className="space-y-3 mb-4 max-h-[380px] overflow-y-auto pr-1">
            {qaMessages.map((msg, i) => (
              <div key={i} className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                  </div>
                )}
                <div className={`group relative max-w-[84%] ${msg.role === 'user' ? '' : 'flex-1'}`}>
                  <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed ${msg.role === 'user'
                    ? 'bg-[var(--color-ai-accent)] text-white rounded-tr-sm'
                    : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] rounded-tl-sm'
                    }`}>
                    {msg.role === 'assistant' ? (
                      <div className="prose prose-sm max-w-none [&_p]:my-1 [&_li]:my-0.5 [&_a]:text-[var(--color-ai-accent)] [&_p]:leading-relaxed">
                        <Markdown>{msg.text || ' '}</Markdown>
                      </div>
                    ) : (
                      <span>{msg.text}</span>
                    )}
                  </div>
                  {/* Copy button — appears on hover for AI messages */}
                  {msg.role === 'assistant' && msg.text && (
                    <CopyButton text={msg.text} />
                  )}
                </div>
                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-full bg-[var(--color-ai-accent)]/15 flex items-center justify-center shrink-0 mt-0.5">
                    <UserIcon className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                  </div>
                )}
              </div>
            ))}
            {/* Bouncing dots only while waiting for the FIRST chunk (placeholder still empty) */}
            {qaLoading && qaMessages[qaMessages.length - 1]?.role === 'assistant' && qaMessages[qaMessages.length - 1]?.text === '' && (
              <div className="flex gap-2.5 justify-start">
                <div className="w-7 h-7 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
                  <Bot className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                </div>
                <div className="px-4 py-3 rounded-2xl rounded-tl-sm bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            )}
            <div ref={qaBottomRef} />
          </div>
        ) : (
          /* Suggested questions when no chat history */
          !usageLimitHit && suggestedQuestions.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {suggestedQuestions.map((q) => (
                <button
                  key={q}
                  onClick={() => { setQaInput(q) }}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[var(--color-ai-accent)]/25 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/5 hover:bg-[var(--color-ai-accent)]/10 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          )
        )}

        {usageLimitHit && (
          <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--color-trust-mid)]/8 border border-[var(--color-trust-mid)]/20 mb-4">
            <AlertTriangle className="w-4 h-4 text-[var(--color-trust-mid)] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-[var(--color-text-primary)]">{t('article.usageLimitReached')}</p>
              <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('article.upgradeForMore')}</p>
              <button onClick={() => navigate('/pricing?reason=qa_limit')} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium mt-1.5">{t('article.viewPricing')}</button>
            </div>
          </div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); handleAskQuestion() }} className="relative">
          <div className="flex gap-2 items-end bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl focus-within:border-[var(--color-ai-accent)] focus-within:ring-2 focus-within:ring-[var(--color-ai-accent)]/15 transition-all">
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder={t('article.askPlaceholder')}
              maxLength={500}
              className="flex-1 px-4 py-3 text-sm bg-transparent text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none"
              disabled={qaLoading || usageLimitHit}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAskQuestion() }
              }}
            />
            <div className="flex items-center gap-1 pr-2 pb-2">
              {qaInput.length > 400 && (
                <span className={`text-[10px] ${qaInput.length >= 500 ? 'text-[var(--color-trust-low)]' : 'text-[var(--color-text-tertiary)]'}`}>
                  {qaInput.length}/500
                </span>
              )}
              <button
                type="submit"
                disabled={qaLoading || !qaInput.trim() || usageLimitHit}
                className="p-2 rounded-lg bg-[var(--color-ai-accent)] text-white disabled:opacity-40 hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                {qaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Related Articles — Read Next */}
      {relatedArticles.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-7 h-7 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
              <BookOpen className="w-4 h-4 text-[var(--color-ai-accent)]" />
            </div>
            <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('article.readNext')}</span>
            <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md font-medium">{t('article.related', { count: relatedArticles.length })}</span>
          </div>
          <div className="space-y-2">
            {relatedArticles.map((related: any) => (
              <Link
                key={related.id}
                to={`/article/${related.id}`}
                className="block bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/[0.02] transition-all group"
              >
                <div className="flex gap-3">
                  {related.thumbnail_url && (
                    <img src={related.thumbnail_url} alt="" className="w-16 h-16 rounded-lg object-cover shrink-0" loading="lazy" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                      {related.title || t('common.untitled')}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5 text-[11px] text-[var(--color-text-tertiary)]">
                      {related.source_name && <span className="font-medium text-[var(--color-ai-accent)]">{related.source_name}</span>}
                      {related.trust_score != null && (
                        <>
                          <span>·</span>
                          <span className="flex items-center gap-0.5">
                            <Shield className="w-3 h-3" /> {Math.round(related.trust_score * 100)}%
                          </span>
                        </>
                      )}
                      {related.reading_time_minutes != null && (
                        <>
                          <span>·</span>
                          <span>{related.reading_time_minutes} {t('common.min')}</span>
                        </>
                      )}
                      {related.similarity != null && (
                        <>
                          <span>·</span>
                          <span className="text-[var(--color-ai-accent)]">{t('article.similarity', { pct: Math.round(related.similarity * 100) })}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Bottom bar */}
      <div className="flex items-center gap-3 pt-6 border-t border-[var(--color-border)]">
        <span className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1">
          <Eye className="w-3.5 h-3.5" /> {t('article.markedSeen')}
        </span>
      </div>
    </div>
  )
}
