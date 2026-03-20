import { useNavigate, useParams } from 'react-router-dom'
import { useEffect, useState, useRef, type ComponentType } from 'react'
import {
    X, ExternalLink, Globe, FileText, Columns2, AlignLeft,
    Clock, BookOpen, Shield, AlertTriangle, Sparkles, Loader2,
    Bookmark, BookmarkCheck, Languages, Anchor as AnchorIcon, ChevronDown, ChevronUp,
    MessageCircle, Send, Bot, User as UserIcon, Copy, Check, MoreHorizontal,
    Share2, Download, Lock, Zap, Scale, TrendingUp
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../../store/authStore'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import { useGuestTrialStore, GUEST_SUMMARY_LIMIT } from '../../store/guestTrialStore'
import GuestTrialModal, { type GuestTrialVariant } from '../components/GuestTrialModal'
import {
    getArticle, getPublicArticle, getArticleSummary, getArticleSummaryStream,
    getArticleAnchors, markSeen, toggleBookmark, askAboutArticle,
    askAboutArticleStream, reportDwellTime, getPreferences, updatePreferences,
    getRelatedArticles, getSuggestedQuestions, checkEmbed,
    getSummaryCache, setSummaryCache, getPublicArticleSummary,
} from '../../lib/api'
import {
    trackArticleView, trackSummaryGenerated, trackQAAsked,
    trackLanguageSwitch, trackBookmark, trackDwell
} from '../../lib/analytics'
import Markdown from 'react-markdown'
import { Link, useLocation } from 'react-router-dom'

// ── Shared sub-components (inlined to keep this self-contained) ──────────────

const ANGLES = ['summary', 'context', 'implications', 'counterpoint'] as const

const ANGLE_ICONS: Record<string, ComponentType<{ className?: string }>> = {
    summary: AlignLeft,
    context: Globe,
    implications: TrendingUp,
    counterpoint: Scale,
}

interface ArticleData {
    id: string; title: string | null; url: string; canonical_url: string | null
    plaintext: string | null; source_name: string | null; author: string | null
    published_at: string | null; trust_score: number | null; is_paywalled: boolean
    extractive_summary: string | null; thumbnail_url: string | null
    reading_time_minutes: number | null; is_bookmarked: boolean
    angles_available: string[]; topics?: string[] | null
}
interface SummaryData { id: string; angle: string; text: string; model: string | null; confidence: number | null }
interface AnchorData { id: string; sentence_index: number; snippet: string | null; confidence: number | null }

function TrustGauge({ score }: { score: number }) {
    const pct = Math.round(score * 100)
    const color = pct >= 80 ? 'var(--color-trust-high)' : pct >= 50 ? 'var(--color-trust-mid)' : 'var(--color-trust-low)'
    const Icon = pct >= 80 ? Shield : AlertTriangle
    return (
        <div className="flex items-center gap-2">
            <Icon className="w-3.5 h-3.5" style={{ color }} />
            <div className="w-20 h-1.5 bg-[var(--color-surface)] rounded-full overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
            </div>
            <span className="text-xs font-semibold" style={{ color }}>{pct}%</span>
        </div>
    )
}

function FormalizedSummary({ text }: { text: string }) {
    const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 10)
    if (sentences.length <= 2) return <p className="text-sm text-[var(--color-text-primary)]" style={{ lineHeight: '1.7', fontFamily: 'var(--font-sans)' }}>{text}</p>
    return (
        <ul className="space-y-2">
            {sentences.map((s, i) => (
                <li key={i} className="flex gap-2 text-sm text-[var(--color-text-primary)]" style={{ lineHeight: '1.7', fontFamily: 'var(--font-sans)' }}>
                    <span className="text-[var(--color-ai-accent)] font-bold mt-0.5 shrink-0">•</span>
                    <span>{s.trim()}</span>
                </li>
            ))}
        </ul>
    )
}

function CopyBtn({ text }: { text: string }) {
    const [copied, setCopied] = useState(false)
    return (
        <button onClick={() => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => { }) }}
            className="absolute -bottom-6 right-0 opacity-0 group-hover:opacity-100 flex items-center gap-1 text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-all">
            {copied ? <Check className="w-3 h-3 text-[var(--color-trust-high)]" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
        </button>
    )
}

function SummaryActionsMenu({ text, title, articleId }: { text: string; title: string; articleId: string }) {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const [copied, setCopied] = useState(false)
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
        if (open) document.addEventListener('mousedown', h)
        return () => document.removeEventListener('mousedown', h)
    }, [open])
    const shareUrl = `${window.location.origin}/article/${articleId}`
    const handleCopy = () => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => { setCopied(false); setOpen(false) }, 1200) }).catch(() => { }) }
    const handleShare = async () => {
        if (navigator.share) { try { await navigator.share({ title, text: title, url: shareUrl }) } catch { } } else { navigator.clipboard.writeText(shareUrl).then(() => { setCopied(true); setTimeout(() => { setCopied(false); setOpen(false) }, 1200) }).catch(() => { }) }
        setOpen(false)
    }
    const handleExportPDF = () => {
        const w = window.open('', '_blank')
        if (!w) return
        w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Georgia,serif;max-width:680px;margin:40px auto;padding:0 20px;color:#222;line-height:1.8}h1{font-size:1.4em}@media print{body{margin:20px}}</style></head><body><h1>${title}</h1>${text.split('\n').map(l => `<p>${l}</p>`).join('')}<script>window.print()</script></body></html>`)
        w.document.close(); setOpen(false)
    }
    return (
        <div className="relative" ref={ref}>
            <button onClick={() => setOpen(!open)} className="p-1.5 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors" aria-label="Summary actions">
                <MoreHorizontal className="w-4 h-4" />
            </button>
            {open && (
                <div className="absolute right-0 top-full mt-1 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl shadow-lg py-1.5 z-50 min-w-[160px]">
                    <button onClick={handleCopy} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
                        {copied ? <Check className="w-3.5 h-3.5 text-[var(--color-trust-high)]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? t('article.copied') : t('article.copy')}
                    </button>
                    <button onClick={handleShare} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
                        <Share2 className="w-3.5 h-3.5" />{t('article.share')}
                    </button>
                    <button onClick={handleExportPDF} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors">
                        <Download className="w-3.5 h-3.5" />{t('article.exportPDF')}
                    </button>
                </div>
            )}
        </div>
    )
}

// ── Main modal ───────────────────────────────────────────────────────────────

export default function ArticleModal() {
    const navigate = useNavigate()
    const location = useLocation()
    const { t, i18n } = useTranslation()
    const { id } = useParams<{ id: string }>()
    const user = useAuthStore(s => s.user)
    const isAnon = !user
    const recordRead = useLocalPrefsStore(s => s.recordRead)

    // Layout: 'split' (default on lg+), 'content', 'ai'
    const [layout, setLayout] = useState<'split' | 'content' | 'ai'>(() =>
        typeof window !== 'undefined' && window.innerWidth < 768 ? 'ai' : 'split'
    )

    // Article state
    const [article, setArticle] = useState<ArticleData | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [bookmarked, setBookmarked] = useState(false)
    const [anchors, setAnchors] = useState<AnchorData[]>([])
    const [showAnchors, setShowAnchors] = useState(false)
    const [relatedArticles, setRelatedArticles] = useState<any[]>([])

    // Summary state
    const [activeAngle, setActiveAngle] = useState('summary')
    const [summaries, setSummaries] = useState<Record<string, SummaryData>>({})
    const [summaryLoading, setSummaryLoading] = useState(false)
    const [summaryError, setSummaryError] = useState(false)
    const [streamingText, setStreamingText] = useState('')
    const [preferStreaming, setPreferStreaming] = useState(false)
    const [summaryLang, setSummaryLang] = useState(() => {
        // Always prefer the persisted choice (works for both anon and auth users)
        const saved = localStorage.getItem('duki_summary_lang')
        if (saved) return saved
        return i18n.language?.startsWith('vi') ? 'vi' : 'en'
    })

    // Q&A state
    const [qaMessages, setQaMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([])
    const [qaInput, setQaInput] = useState('')
    const [qaLoading, setQaLoading] = useState(false)
    const [usageLimitHit, setUsageLimitHit] = useState(false)

    // Guest trial state (anonymous users)
    const guestTrial = useGuestTrialStore()
    const [guestTrialModalVariant, setGuestTrialModalVariant] = useState<GuestTrialVariant | null>(null)
    const [guestSummary, setGuestSummary] = useState<string | null>(null)
    const [guestSummaryLoading, setGuestSummaryLoading] = useState(false)
    const [guestSummaryError, setGuestSummaryError] = useState(false)
    const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([])
    const qaBottomRef = useRef<HTMLDivElement>(null)
    const autoLoadedRef = useRef(false)
    const autoGuestLoadedRef = useRef(false)
    const summaryLangRef = useRef(summaryLang) // always-current language for stale-result detection
    const dwellStartRef = useRef<number>(Date.now())
    const dwellReportedRef = useRef(false)
    const [prefsLoaded, setPrefsLoaded] = useState(isAnon) // anon users skip getPreferences

    // Iframe / reader view state for left panel
    const [iframeView, setIframeView] = useState<'web' | 'reader'>(() =>
        typeof window !== 'undefined' && window.innerWidth < 768 ? 'reader' : 'web'
    )
    const [iframeStatus, setIframeStatus] = useState<'loading' | 'loaded' | 'blocked'>('loading')
    const [showBlockedNotice, setShowBlockedNotice] = useState(false)
    const iframeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const blockedNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const triggerBlocked = () => {
        setIframeStatus('blocked')
        setIframeView('reader')
        setShowBlockedNotice(true)
        if (blockedNoticeTimerRef.current) clearTimeout(blockedNoticeTimerRef.current)
        blockedNoticeTimerRef.current = setTimeout(() => setShowBlockedNotice(false), 6000)
    }

    const startIframeLoad = (articleUrl?: string) => {
        setIframeView('web')
        setIframeStatus('loading')
        setShowBlockedNotice(false)
        if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current)
        // Check X-Frame-Options / CSP before loading iframe
        const urlToCheck = articleUrl || article?.canonical_url || article?.url
        if (urlToCheck) {
            checkEmbed(urlToCheck).then(({ allowed }) => {
                if (!allowed) {
                    triggerBlocked()
                } else {
                    iframeTimerRef.current = setTimeout(() => triggerBlocked(), 8000)
                }
            })
        } else {
            iframeTimerRef.current = setTimeout(() => triggerBlocked(), 8000)
        }
    }

    const handleIframeLoad = () => {
        if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current)
        setIframeStatus('loaded')
    }

    const handleIframeError = () => {
        if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current)
        triggerBlocked()
    }

    const handleClose = () => navigate(-1)

    // ESC key
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose() }
        document.addEventListener('keydown', h)
        return () => document.removeEventListener('keydown', h)
    }, [])

    // Lock body scroll
    useEffect(() => {
        document.body.style.overflow = 'hidden'
        return () => { document.body.style.overflow = '' }
    }, [])

    // Load article
    useEffect(() => {
        if (!id) return
        // Reset all per-article state so navigating Read Next never shows stale data
        setLoading(true)
        setSummaries({})
        setRelatedArticles([])
        setSuggestedQuestions([])
        setQaMessages([])
        setStreamingText('')
        setSummaryError(false)
        setActiveAngle('summary')
        setGuestSummary(null)
        setGuestSummaryError(false)
        autoLoadedRef.current = false
        autoGuestLoadedRef.current = false
        const articleP = isAnon ? getPublicArticle(id) : getArticle(id)
        const anchorP = isAnon ? Promise.resolve([]) : getArticleAnchors(id).catch(() => [])
        Promise.all([articleP, anchorP]).then(([data, anchorData]) => {
            setArticle(data)
            setAnchors(anchorData)
            setBookmarked(data.is_bookmarked ?? false)
            trackArticleView(id, data.title)
            recordRead(id, data.topics || [])
            if (!isAnon) {
                markSeen(id, 'web').catch(() => { })
                getRelatedArticles(id, 5).then(setRelatedArticles).catch(() => { })
            }
        }).catch(err => setError(err.message)).finally(() => setLoading(false))
    }, [id, isAnon])

    // Reload suggested questions whenever article ID or summary language changes
    // so the question prompts always match the selected AI summary language
    useEffect(() => {
        if (!id || isAnon) return
        getSuggestedQuestions(id, summaryLang).then(setSuggestedQuestions).catch(() => { })
    }, [id, summaryLang, isAnon])

    // Keep summaryLangRef in sync so loadSummary can detect stale results
    useEffect(() => { summaryLangRef.current = summaryLang }, [summaryLang])

    // Load streaming preference + summary language (auth only)
    useEffect(() => {
        if (isAnon) return
        getPreferences().then((p: any) => {
            if (p.prefer_streaming) setPreferStreaming(true)
            // Only override summaryLang if user explicitly set a preference (non-null)
            if (p.preferred_summary_language) {
                setSummaryLang(p.preferred_summary_language)
                localStorage.setItem('duki_summary_lang', p.preferred_summary_language)
            }
        }).catch(() => { }).finally(() => setPrefsLoaded(true))
    }, [isAnon])

    // Auto-load summary — gated on prefsLoaded so preferStreaming is settled first
    useEffect(() => {
        if (!isAnon && article && prefsLoaded && !autoLoadedRef.current && !summaries['summary'] && !summaryLoading) {
            autoLoadedRef.current = true
            loadSummary('summary')
        }
    }, [article, summaryLang, isAnon, summaryLoading, prefsLoaded])

    // Auto-trigger guest AI summary on article open — AI-first: no button click needed
    useEffect(() => {
        if (isAnon && article && !autoGuestLoadedRef.current && !guestSummary && !guestSummaryLoading && guestTrial.canUseSummary()) {
            autoGuestLoadedRef.current = true
            handleGuestSummary()
        }
    }, [article, isAnon])

    // Dwell tracking
    useEffect(() => {
        if (!id || isAnon) return
        dwellStartRef.current = Date.now()
        dwellReportedRef.current = false
        return () => {
            if (dwellReportedRef.current) return
            dwellReportedRef.current = true
            const seconds = Math.round((Date.now() - dwellStartRef.current) / 1000)
            if (seconds >= 5) { reportDwellTime(id, Math.min(seconds, 7200)).catch(() => { }); trackDwell(id, Math.min(seconds, 7200)) }
        }
    }, [id])

    // Reset iframe state when article changes
    useEffect(() => {
        if (!article) return
        startIframeLoad(article.canonical_url || article.url)
        return () => {
            if (iframeTimerRef.current) clearTimeout(iframeTimerRef.current)
            if (blockedNoticeTimerRef.current) clearTimeout(blockedNoticeTimerRef.current)
        }
    }, [article?.id])

    // Q&A auto-scroll
    useEffect(() => { qaBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [qaMessages])

    const loadSummary = async (angle: string) => {
        if (!id || summaries[angle]) { setActiveAngle(angle); return }
        // Check client-side cache first — populated by Feed analyze panel or prior load
        const cached = getSummaryCache(id, angle, summaryLangRef.current)
        if (cached) {
            setSummaries(p => ({ ...p, [angle]: { id: '', angle, text: cached, model: null, confidence: null } }))
            setActiveAngle(angle)
            return
        }
        const langAtRequest = summaryLangRef.current
        setSummaryLoading(true); setSummaryError(false); setActiveAngle(angle); setStreamingText('')
        try {
            if (preferStreaming) {
                let acc = ''
                await getArticleSummaryStream(id, angle,
                    chunk => { if (summaryLangRef.current !== langAtRequest) return; acc += chunk; setStreamingText(acc) },
                    () => {
                        if (summaryLangRef.current !== langAtRequest) return
                        setSummaryCache(id, angle, langAtRequest, acc)
                        setSummaries(p => ({ ...p, [angle]: { id: '', angle, text: acc, model: null, confidence: null } })); setStreamingText('')
                    },
                    err => { if (err.includes('limit') || err.includes('429')) setUsageLimitHit(true) },
                    langAtRequest)
            } else {
                const data = await getArticleSummary(id, angle, langAtRequest)
                if (summaryLangRef.current !== langAtRequest) return // language changed mid-flight, discard
                if (data?.text) setSummaryCache(id, angle, langAtRequest, data.text)
                setSummaries(p => ({ ...p, [angle]: data }))
            }
        } catch (err: any) {
            if (summaryLangRef.current !== langAtRequest) return // language changed mid-flight, discard
            if (err?.message?.includes('429') || err?.message?.toLowerCase().includes('limit')) setUsageLimitHit(true)
            else setSummaryError(true)
            trackSummaryGenerated(id, angle, langAtRequest)
        } finally { setSummaryLoading(false) }
    }

    const handleToggleBookmark = async () => {
        if (!id) return
        if (isAnon) { setGuestTrialModalVariant('bookmark'); return }
        const n = !bookmarked; setBookmarked(n); trackBookmark(id, n ? 'add' : 'remove')
        try { await toggleBookmark(id) } catch { setBookmarked(prev => !prev) }
    }

    const handleGuestSummary = async () => {
        if (!id) return
        if (!guestTrial.canUseSummary()) { setGuestTrialModalVariant('summary_limit'); return }
        setGuestSummaryLoading(true)
        setGuestSummaryError(false)
        try {
            const data = await getPublicArticleSummary(id)
            if (data?.text) {
                setGuestSummary(data.text)
                // Only consume a local trial credit if the summary wasn't already cached
                if (!data.cached) guestTrial.consumeSummary()
            } else {
                setGuestSummaryError(true)
            }
        } catch (err: any) {
            if (err?.status === 429) {
                // Backend rate limit hit — treat as trial exhausted
                guestTrial.exhaustToday()
                setGuestTrialModalVariant('summary_limit')
            } else {
                setGuestSummaryError(true)
            }
        } finally {
            setGuestSummaryLoading(false)
        }
    }

    const handleAskQuestion = async () => {
        if (!id || !qaInput.trim() || qaLoading) return
        const q = qaInput.trim()
        setQaMessages(p => [...p, { role: 'user', text: q }]); setQaInput(''); setQaLoading(true)
        trackQAAsked(id, summaryLang)
        let streamSucceeded = false
        try {
            setQaMessages(p => [...p, { role: 'assistant', text: '' }])
            let acc = ''
            await askAboutArticleStream(id, q, chunk => { acc += chunk; streamSucceeded = true; setQaMessages(p => { const u = [...p]; u[u.length - 1] = { role: 'assistant', text: acc }; return u }) }, () => { }, err => {
                const isLimit = err.includes('limit') || err.includes('429')
                if (isLimit) setUsageLimitHit(true)
                setQaMessages(p => { const u = [...p]; u[u.length - 1] = { role: 'assistant', text: isLimit ? t('article.limitReachedFull') : t('article.sorryTryAgain') }; return u })
            }, summaryLang)
        } catch {
            if (!streamSucceeded) {
                try {
                    const data = await askAboutArticle(id, q, summaryLang)
                    setQaMessages(p => { const u = [...p]; u[u.length - 1] = { role: 'assistant', text: data.answer }; return u })
                } catch (fe: any) {
                    const msg = fe?.message || ''
                    const isLimit = msg.includes('429') || msg.toLowerCase().includes('limit')
                    if (isLimit) setUsageLimitHit(true)
                    setQaMessages(p => { const u = [...p]; u[u.length - 1] = { role: 'assistant', text: isLimit ? t('article.limitReachedFull') : msg.includes('503') ? t('article.aiUnavailable') : t('article.sorryTryAgain') }; return u })
                }
            }
        } finally { setQaLoading(false) }
    }

    // ── Render ────────────────────────────────────────────────────────────────

    const isSplit = layout === 'split'
    const showContentCol = layout === 'split' || layout === 'content'
    const showAiCol = layout === 'split' || layout === 'ai'

    return (
        <div className="fixed inset-0 z-50 flex items-stretch">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={handleClose} />

            {/* Modal panel — full width with max constraint */}
            <div
                className="relative flex flex-col w-full max-w-[1400px] mx-auto my-0 sm:my-4 sm:mx-4 lg:mx-auto bg-[var(--color-surface)] shadow-2xl sm:rounded-2xl overflow-hidden"
                style={{ animation: 'modalIn 0.22s ease-out' }}
                onClick={e => e.stopPropagation()}
            >
                {/* ── Top bar ── */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface-card)] shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        {article && (
                            <>
                                <span className="text-xs font-semibold text-[var(--color-ai-accent)] truncate max-w-[180px] sm:max-w-[260px]">{article.source_name}</span>
                                {article.trust_score != null && <span className="hidden sm:flex items-center"><TrustGauge score={article.trust_score} /></span>}
                            </>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {/* Layout toggle — visible on md+ */}
                        <div className="hidden md:flex items-center gap-1 bg-[var(--color-surface)] rounded-lg p-1">
                            <button
                                onClick={() => setLayout('split')}
                                title={t('modal.switchToSplit')}
                                className={`p-1.5 rounded-md transition-colors ${layout === 'split' ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`}
                            >
                                <Columns2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                                onClick={() => setLayout('content')}
                                title={t('modal.contentTab')}
                                className={`p-1.5 rounded-md transition-colors ${layout === 'content' ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`}
                            >
                                <AlignLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                                onClick={() => setLayout('ai')}
                                title={t('modal.aiTab')}
                                className={`p-1.5 rounded-md transition-colors ${layout === 'ai' ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`}
                            >
                                <Sparkles className="w-3.5 h-3.5" />
                            </button>
                        </div>

                        {/* Mobile tab toggle */}
                        <div className="flex md:hidden items-center gap-1 bg-[var(--color-surface)] rounded-lg p-1">
                            <button onClick={() => setLayout('content')} className={`px-3 py-1 rounded-md !text-xs font-medium transition-colors ${layout !== 'ai' ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)]'}`}>
                                {t('modal.contentTab')}
                            </button>
                            <button onClick={() => setLayout('ai')} className={`px-3 py-1 rounded-md !text-xs font-medium transition-colors ${layout === 'ai' ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm' : 'text-[var(--color-text-tertiary)]'}`}>
                                {t('modal.aiTab')}
                            </button>
                        </div>

                        {/* Bookmark */}
                        {!isAnon && article && (
                            <button onClick={handleToggleBookmark} title={bookmarked ? t('article.removeBookmarkTitle') : t('article.saveForLater')}
                                className="p-2 rounded-lg hover:bg-[var(--color-surface)] transition-colors">
                                {bookmarked
                                    ? <BookmarkCheck className="w-4 h-4 text-[var(--color-ai-accent)]" />
                                    : <Bookmark className="w-4 h-4 text-[var(--color-text-tertiary)]" />}
                            </button>
                        )}

                        {/* Open in new tab */}
                        {article && (
                            <a href={article.canonical_url || article.url} target="_blank" rel="noopener noreferrer"
                                title={t('modal.openOriginal')}
                                className="p-2 rounded-lg hover:bg-[var(--color-surface)] transition-colors">
                                <ExternalLink className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                            </a>
                        )}

                        {/* Close */}
                        <button onClick={handleClose} aria-label={t('modal.close')}
                            className="p-2 rounded-lg hover:bg-[var(--color-surface)] transition-colors">
                            <X className="w-4 h-4 text-[var(--color-text-secondary)]" />
                        </button>
                    </div>
                </div>

                {/* ── Body ── */}
                {loading ? (
                    <div className="flex items-center justify-center flex-1 py-24">
                        <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ai-accent)]" />
                    </div>
                ) : error || !article ? (
                    <div className="flex items-center justify-center flex-1 p-8">
                        <div className="text-center max-w-sm">
                            <div className="text-[var(--color-trust-low)] bg-red-50 p-5 rounded-2xl border border-red-100 text-sm mb-3">
                                {error || t('article.notFound')}
                            </div>
                            {(location.state as any)?.articleUrl && (
                                <a
                                    href={(location.state as any).articleUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-sm text-[var(--color-ai-accent)] hover:underline"
                                >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    {t('article.viewOriginal')}
                                </a>
                            )}
                        </div>
                    </div>
                ) : (
                    <>
                        {/* Guest trial modals */}
                        {guestTrialModalVariant && (
                            <GuestTrialModal
                                variant={guestTrialModalVariant}
                                onClose={() => setGuestTrialModalVariant(null)}
                            />
                        )}
                        <div className="flex flex-1 overflow-hidden relative">
                            {/* ════════════════════════════════════════
                            LEFT — Original article (iframe / reader)
                            ════════════════════════════════════════ */}
                            {showContentCol && (
                                <div className={`flex flex-col overflow-hidden ${isSplit ? 'w-1/2 border-r border-[var(--color-border)]' : 'flex-1'}`}>

                                    {/* ── Compact header strip ── */}
                                    <div className="px-5 pt-4 pb-3 space-y-2.5 shrink-0 border-b border-[var(--color-border)]/60 bg-[var(--color-surface-card)]">

                                        {/* Row: panel label + Web/Reader toggle */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5">
                                                {iframeView === 'web'
                                                    ? <Globe className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
                                                    : <FileText className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />}
                                                <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-text-tertiary)]">
                                                    {t('modal.originalContent')}
                                                </span>
                                            </div>

                                            {/* View mode toggle */}
                                            <div className="flex items-center gap-0.5 bg-[var(--color-surface)] rounded-lg p-0.5">
                                                <button
                                                    onClick={() => startIframeLoad()}
                                                    title={t('modal.webView')}
                                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md !text-[11px] font-medium transition-colors ${iframeView === 'web'
                                                        ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                                                        : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
                                                        }`}
                                                >
                                                    <Globe className="w-3 h-3" />
                                                    {t('modal.webView')}
                                                </button>
                                                <button
                                                    onClick={() => setIframeView('reader')}
                                                    title={t('modal.readerView')}
                                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md !text-[11px] font-medium transition-colors ${iframeView === 'reader'
                                                        ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                                                        : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
                                                        }`}
                                                >
                                                    <FileText className="w-3 h-3" />
                                                    {t('modal.readerView')}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Title */}
                                        <h1 className="text-base font-bold text-[var(--color-text-primary)] leading-snug line-clamp-2" style={{ fontFamily: 'var(--font-sans)' }}>
                                            {article.title || t('common.untitled')}
                                        </h1>

                                        {/* Meta row */}
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-tertiary)]">
                                            {article.author && <span className="text-[var(--color-text-secondary)] font-medium">{article.author}</span>}
                                            {article.published_at && (
                                                <span className="flex items-center gap-1">
                                                    <Clock className="w-3 h-3" />
                                                    {new Date(article.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                                                </span>
                                            )}
                                            {article.reading_time_minutes != null && (
                                                <span className="flex items-center gap-1">
                                                    <BookOpen className="w-3 h-3" />
                                                    {t('article.minRead', { count: article.reading_time_minutes })}
                                                </span>
                                            )}
                                            {/* Open in new tab */}
                                            <a href={article.canonical_url || article.url} target="_blank" rel="noopener noreferrer"
                                                title={t('modal.openOriginal')}
                                                className="flex items-center gap-1 text-[var(--color-ai-accent)] hover:underline font-medium">
                                                <ExternalLink className="w-3 h-3" /> {t('modal.readOnSource')}
                                            </a>
                                        </div>

                                        {/* Paywall notice */}
                                        {article.is_paywalled && (
                                            <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--color-trust-mid)]/8 border border-[var(--color-trust-mid)]/20 rounded-xl text-xs text-[var(--color-trust-mid)]">
                                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                                {t('modal.paywalled')}
                                            </div>
                                        )}

                                        {/* Reader mode notice — shown when embed blocked, soft and informative */}
                                        {iframeStatus === 'blocked' && (
                                            <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/15 rounded-xl text-xs text-[var(--color-text-secondary)]">
                                                <span className="flex items-center gap-1.5">
                                                    <BookOpen className="w-3 h-3 text-[var(--color-ai-accent)] shrink-0" />
                                                    {t('modal.readerModeActive')}
                                                </span>
                                                <a
                                                    href={article.canonical_url || article.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-[var(--color-ai-accent)] hover:underline font-medium whitespace-nowrap"
                                                >
                                                    {t('modal.openFullArticle')}
                                                </a>
                                            </div>
                                        )}

                                        {/* Auto-switched to reader mode toast */}
                                        {showBlockedNotice && (
                                            <div className="flex items-start gap-2 px-3 py-2 bg-[var(--color-ai-accent)]/6 border border-[var(--color-ai-accent)]/15 rounded-xl text-xs">
                                                <BookOpen className="w-3.5 h-3.5 text-[var(--color-ai-accent)] shrink-0 mt-0.5" />
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[var(--color-text-secondary)] font-medium">{t('modal.readerModeSwitched')}</p>
                                                </div>
                                                <a
                                                    href={article.canonical_url || article.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="shrink-0 text-[var(--color-ai-accent)] hover:underline font-medium whitespace-nowrap"
                                                >
                                                    {t('modal.openFullArticle')}
                                                </a>
                                            </div>
                                        )}
                                    </div>

                                    {/* ── Content area: iframe OR reader ── */}
                                    <div className="flex-1 min-h-0 relative">

                                        {/* Web iframe */}
                                        {iframeView === 'web' && (
                                            <>
                                                {iframeStatus === 'loading' && (
                                                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--color-surface)] z-10 gap-3 pointer-events-none">
                                                        <Loader2 className="w-6 h-6 animate-spin text-[var(--color-ai-accent)]" />
                                                        <span className="text-sm text-[var(--color-text-tertiary)]">{t('modal.loadingPage')}</span>
                                                    </div>
                                                )}
                                                <iframe
                                                    key={article.canonical_url || article.url}
                                                    src={article.canonical_url || article.url}
                                                    className="w-full h-full border-0"
                                                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                                                    referrerPolicy="no-referrer"
                                                    onLoad={handleIframeLoad}
                                                    onError={handleIframeError}
                                                    title={article.title || 'Article'}
                                                />
                                            </>
                                        )}

                                        {/* Reader view — nicely styled plaintext */}
                                        {iframeView === 'reader' && (
                                            <div className="h-full overflow-y-auto">
                                                {article.plaintext ? (
                                                    <div className="px-6 py-5 max-w-none text-[var(--color-text-primary)]" style={{ fontFamily: 'var(--font-sans)' }}>
                                                        {article.thumbnail_url && (
                                                            <div className="rounded-xl overflow-hidden mb-5">
                                                                <img src={article.thumbnail_url} alt="" className="w-full h-40 object-cover" loading="lazy" />
                                                            </div>
                                                        )}
                                                        {article.plaintext.split('\n\n').filter(p => p.trim()).map((para, i) => (
                                                            <p key={i} className="text-sm leading-[1.85] mb-4 text-[var(--color-text-primary)]">{para.trim()}</p>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="flex flex-col items-center justify-center h-full gap-3 p-8 text-center">
                                                        <FileText className="w-8 h-8 text-[var(--color-text-tertiary)]" />
                                                        <p className="text-sm text-[var(--color-text-tertiary)]">{t('modal.noContentAvailable')}</p>
                                                        <a href={article.canonical_url || article.url} target="_blank" rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)] hover:underline font-medium">
                                                            <ExternalLink className="w-3.5 h-3.5" /> {t('modal.openOriginal')}
                                                        </a>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* ════════════════════════════════════════
                            RIGHT — AI analysis panel
                            ════════════════════════════════════════ */}
                            {showAiCol && (
                                <div className={`flex flex-col overflow-y-auto ${isSplit ? 'w-1/2' : 'flex-1'}`}>
                                    <div className="px-6 py-5 space-y-6">

                                        {/* Panel label */}
                                        <div className="flex items-center gap-2">
                                            <Sparkles className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                                            <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-ai-accent)]">{t('modal.aiPanel')}</span>
                                        </div>

                                        {/* ── Multi-Angle Analysis ── */}
                                        <div>
                                            {/* Section header row */}
                                            <div className="flex items-center justify-between gap-2 mb-2.5">
                                                <div className="flex items-center gap-1.5">
                                                    <Columns2 className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                                                    <span className="text-xs font-bold text-[var(--color-text-primary)]">{t('modal.multiAngleAnalysis')}</span>
                                                    <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md font-medium uppercase tracking-wide">{t('common.ai')}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <Languages className="w-3.5 h-3.5 text-[var(--color-text-tertiary)]" />
                                                    <select value={summaryLang} onChange={e => {
                                                        const lang = e.target.value
                                                        summaryLangRef.current = lang // update ref immediately so inflight requests are discarded
                                                        trackLanguageSwitch(summaryLang, lang); setSummaryLang(lang)
                                                        setSummaries({}); setStreamingText(''); setSummaryError(false); autoLoadedRef.current = false
                                                        if (id) getSuggestedQuestions(id, lang).then(setSuggestedQuestions).catch(() => { })
                                                        localStorage.setItem('duki_summary_lang', lang)
                                                        if (!isAnon) updatePreferences({ preferred_summary_language: lang }).catch(() => { })
                                                    }} className="!text-xs bg-[var(--color-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)] rounded-lg px-2 py-1 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]">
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

                                            {/* Angle tabs — always show all 4, with icons */}
                                            <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-xl mb-3">
                                                {ANGLES.map(angle => {
                                                    const isLocked = isAnon && angle !== 'summary'
                                                    const isLoaded = !!summaries[angle]
                                                    const isActive = activeAngle === angle
                                                    const Icon = ANGLE_ICONS[angle]
                                                    return (
                                                        <button key={angle}
                                                            onClick={() => isLocked ? setActiveAngle(angle) : loadSummary(angle)}
                                                            className={`relative flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg !text-xs font-medium transition-all min-w-0 ${isActive
                                                                ? isLocked
                                                                    ? 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)]/60 shadow-sm cursor-pointer'
                                                                    : 'bg-[var(--color-surface-card)] text-[var(--color-ai-accent)] shadow-sm'
                                                                : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]/50 cursor-pointer'
                                                                }`}
                                                            aria-pressed={isActive}
                                                            title={isLocked ? t('guestTrial.angle_locked.title') : t(`article.summaryAngleDesc.${angle}`)}
                                                        >
                                                            <Icon className="w-3 h-3 shrink-0" />
                                                            <span className="truncate">{t(`article.${angle}`)}</span>
                                                            {isLocked && (
                                                                <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center" aria-hidden="true">
                                                                    <Lock className="w-1.5 h-1.5 text-[var(--color-text-tertiary)]" />
                                                                </span>
                                                            )}
                                                            {isLoaded && !isLocked && (
                                                                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--color-trust-high)]" aria-hidden="true" />
                                                            )}
                                                        </button>
                                                    )
                                                })}
                                            </div>

                                            {/* Summary card */}
                                            <div className="bg-[var(--color-ai-accent)]/[0.04] border border-[var(--color-ai-accent)]/10 rounded-2xl p-4">
                                                {summaryLoading ? (
                                                    <div className="py-3">
                                                        {streamingText ? (
                                                            <div>
                                                                <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-[1.7]" style={{ fontFamily: 'var(--font-sans)' }}>
                                                                    <Markdown>{streamingText}</Markdown>
                                                                </div>
                                                                <div className="flex items-center gap-2 mt-3 text-xs text-[var(--color-ai-accent)]">
                                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />{t('article.generating')}
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="flex items-center gap-3 justify-center">
                                                                <Loader2 className="w-5 h-5 animate-spin text-[var(--color-ai-accent)]" />
                                                                <span className="text-sm text-[var(--color-text-tertiary)]">{t('article.generatingSummary')}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : summaries[activeAngle] ? (
                                                    <div>
                                                        <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-[1.7] [&_a]:text-[var(--color-ai-accent)]" style={{ fontFamily: 'var(--font-sans)' }}>
                                                            <Markdown>{summaries[activeAngle].text}</Markdown>
                                                        </div>
                                                        <div className="flex items-center justify-between mt-3 pt-3 border-t border-[var(--color-ai-accent)]/10">
                                                            <div className="flex items-center gap-1.5 text-xs text-[var(--color-ai-accent)]">
                                                                <span className="text-[var(--color-text-tertiary)]">· {t(`article.summaryAngleDesc.${activeAngle}`)}</span>
                                                            </div>
                                                            <SummaryActionsMenu text={summaries[activeAngle].text} title={article.title || ''} articleId={id || ''} />
                                                        </div>
                                                    </div>
                                                ) : usageLimitHit ? (
                                                    <div className="text-center py-3">
                                                        <AlertTriangle className="w-5 h-5 text-[var(--color-trust-mid)] mx-auto mb-2" />
                                                        <p className="text-sm font-medium mb-1">{t('article.usageLimitReached')}</p>
                                                        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('article.upgradeForMore')}</p>
                                                        <button onClick={() => navigate('/pricing?reason=summary_limit')} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium">{t('article.viewPricing')}</button>
                                                    </div>
                                                ) : isAnon ? (
                                                    <div className="py-1">
                                                        {/* Locked angle — blurred teaser preview */}
                                                        {activeAngle !== 'summary' ? (
                                                            <div>
                                                                <div
                                                                    className="blur-sm select-none pointer-events-none text-sm leading-[1.7] text-[var(--color-text-primary)] overflow-hidden"
                                                                    style={{
                                                                        maxHeight: '6rem',
                                                                        maskImage: 'linear-gradient(to bottom, black 30%, transparent 100%)',
                                                                        WebkitMaskImage: 'linear-gradient(to bottom, black 30%, transparent 100%)',
                                                                        fontFamily: 'var(--font-sans)',
                                                                    }}
                                                                    aria-hidden="true"
                                                                >
                                                                    {article.extractive_summary || 'This analysis examines the broader context, structural forces, and implications behind this story — examining what mainstream coverage often misses.'}
                                                                </div>
                                                                <div className="mt-4 text-center">
                                                                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)] mb-2">
                                                                        <Lock className="w-2.5 h-2.5" />
                                                                        {t(`article.${activeAngle}`)} {t('guestTrial.angle_locked.title')}
                                                                    </div>
                                                                    <p className="text-xs text-[var(--color-text-secondary)] mb-3 leading-relaxed">{t('guestTrial.angle_locked.body')}</p>
                                                                    <Link to="/login" state={{ mode: 'register' }} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg hover:opacity-90 transition-opacity">
                                                                        {t('guestTrial.signUpFree')}
                                                                    </Link>
                                                                    <p className="mt-2 text-[10px] text-[var(--color-text-tertiary)]">
                                                                        {t('guestTrial.alreadyHave')}{' '}
                                                                        <Link to="/login" className="text-[var(--color-ai-accent)] hover:underline">{t('nav.signin')}</Link>
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                        /* Guest trial summary UI */
                                                        guestSummaryLoading ? (
                                                            <div className="flex items-center gap-3 justify-center py-4">
                                                                <Loader2 className="w-5 h-5 animate-spin text-[var(--color-ai-accent)]" />
                                                                <span className="text-sm text-[var(--color-text-tertiary)]">{t('article.generatingSummary')}</span>
                                                            </div>
                                                        ) : guestSummary ? (
                                                            <div>
                                                                {/* Trial counter badge */}
                                                                <div className="flex items-center gap-1.5 mb-3">
                                                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">
                                                                        <Zap className="w-2.5 h-2.5" />
                                                                        {t('guestTrial.summaryCounter', { remaining: guestTrial.summaryRemaining(), limit: GUEST_SUMMARY_LIMIT })}
                                                                    </span>
                                                                </div>
                                                                <div className="prose prose-sm max-w-none text-[var(--color-text-primary)] [&_p]:leading-[1.7]" style={{ fontFamily: 'var(--font-sans)' }}>
                                                                    <Markdown>{guestSummary}</Markdown>
                                                                </div>
                                                                <div className="mt-4 pt-3 border-t border-[var(--color-ai-accent)]/10">
                                                                    <p className="text-xs text-[var(--color-text-tertiary)] mb-2">{t('guestTrial.unlockAngles')}</p>
                                                                    <Link to="/login" state={{ mode: 'register' }} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg hover:opacity-90 transition-opacity">
                                                                        {t('guestTrial.signUpFree')}
                                                                    </Link>
                                                                </div>
                                                            </div>
                                                        ) : guestSummaryError ? (
                                                            <div className="text-center py-3">
                                                                <AlertTriangle className="w-5 h-5 text-[var(--color-trust-mid)] mx-auto mb-2" />
                                                                <p className="text-sm mb-2">{t('article.summaryError')}</p>
                                                                <button onClick={handleGuestSummary} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium">{t('article.tryAgain')}</button>
                                                            </div>
                                                        ) : (
                                                            <div>
                                                                {/* Try free AI summary CTA */}
                                                                {guestTrial.canUseSummary() ? (
                                                                    <div className="text-center py-3">
                                                                        <div className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]">
                                                                            <Zap className="w-3 h-3" />
                                                                            {t('guestTrial.freeTrialBadge', { remaining: guestTrial.summaryRemaining(), limit: GUEST_SUMMARY_LIMIT })}
                                                                        </div>
                                                                        <p className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">{t('guestTrial.tryCTA')}</p>
                                                                        <p className="text-xs text-[var(--color-text-tertiary)] mb-4">{t('guestTrial.tryCTADesc')}</p>
                                                                        <button
                                                                            onClick={handleGuestSummary}
                                                                            className="flex items-center gap-2 mx-auto px-4 py-2.5 text-sm font-semibold text-white bg-[var(--color-ai-accent)] rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors"
                                                                        >
                                                                            <Sparkles className="w-4 h-4" />
                                                                            {t('guestTrial.generateSummary')}
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-center py-3">
                                                                        <Lock className="w-5 h-5 text-[var(--color-text-tertiary)] mx-auto mb-2" />
                                                                        <p className="text-sm font-medium mb-1">{t('guestTrial.limitReachedShort')}</p>
                                                                        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('guestTrial.limitReachedDesc')}</p>
                                                                        <Link to="/login" state={{ mode: 'register' }} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg">
                                                                            {t('guestTrial.signUpFree')}
                                                                        </Link>
                                                                    </div>
                                                                )}
                                                                {/* Extractive summary as fallback preview */}
                                                                {article.extractive_summary && (
                                                                    <div className="mt-4 pt-4 border-t border-[var(--color-ai-accent)]/10">
                                                                        <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] mb-2">
                                                                            <FileText className="w-3.5 h-3.5" /><span className="font-medium">{t('article.keyFacts')}</span>
                                                                        </div>
                                                                        <FormalizedSummary text={article.extractive_summary} />
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : summaryError ? (
                                                    <div className="text-center py-3">
                                                        <AlertTriangle className="w-5 h-5 text-[var(--color-trust-mid)] mx-auto mb-2" />
                                                        <p className="text-sm mb-3">{t('article.summaryError')}</p>
                                                        <button onClick={() => loadSummary(activeAngle)} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium">{t('article.tryAgain')}</button>
                                                    </div>
                                                ) : article.extractive_summary ? (
                                                    <div>
                                                        <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] mb-2">
                                                            <FileText className="w-3.5 h-3.5" /><span className="font-medium">{t('article.keyFacts')}</span>
                                                        </div>
                                                        <FormalizedSummary text={article.extractive_summary} />
                                                        <div className="flex items-center gap-2 mt-3 pt-3 border-t border-[var(--color-ai-accent)]/10">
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

                                        {/* ── Source Anchors ── */}
                                        {anchors.length > 0 && (
                                            <div>
                                                <button onClick={() => setShowAnchors(!showAnchors)}
                                                    className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)] mb-2 hover:text-[var(--color-ai-accent)] transition-colors w-full"
                                                    aria-expanded={showAnchors}>
                                                    <AnchorIcon className="w-4 h-4 text-[var(--color-ai-accent)]" />
                                                    {t('article.sourceAnchors')}
                                                    <span className="text-xs font-normal text-[var(--color-text-tertiary)]">({anchors.length} {t('article.sources')})</span>
                                                    {showAnchors ? <ChevronUp className="w-4 h-4 text-[var(--color-text-tertiary)] ml-auto" /> : <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)] ml-auto" />}
                                                </button>
                                                {showAnchors && (
                                                    <div className="space-y-2 mt-2">
                                                        {anchors.map(a => (
                                                            <div key={a.id} className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3">
                                                                <p className="text-sm text-[var(--color-text-secondary)] italic" style={{ lineHeight: '1.6' }}>"{a.snippet}"</p>
                                                                {a.confidence != null && <p className="text-[11px] text-[var(--color-text-tertiary)] mt-1.5">{t('article.anchorConfidence', { pct: Math.round(a.confidence * 100) })}</p>}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* ── Q&A ── */}
                                        {isAnon ? (
                                            <div className="bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl p-4">
                                                {/* Header — same style as auth users */}
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-6 h-6 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                                                        <MessageCircle className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                                                    </div>
                                                    <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('guestTrial.qa.title')}</span>
                                                    <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md font-medium uppercase tracking-wide">{t('common.ai')}</span>
                                                </div>
                                                {/* Demo question chips — show the value before asking for sign-up */}
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-2">{t('guestTrial.qa.exampleLabel')}</p>
                                                <div className="flex flex-wrap gap-1.5 mb-4">
                                                    {([t('guestTrial.qa.demo1'), t('guestTrial.qa.demo2'), t('guestTrial.qa.demo3')] as string[]).map((q, i) => (
                                                        <button
                                                            key={i}
                                                            onClick={() => setGuestTrialModalVariant('qa')}
                                                            className="!text-xs px-2.5 py-1.5 rounded-lg border border-[var(--color-ai-accent)]/25 text-[var(--color-text-secondary)] bg-[var(--color-surface)] hover:border-[var(--color-ai-accent)]/50 hover:text-[var(--color-ai-accent)] transition-colors text-left"
                                                        >
                                                            {q}
                                                        </button>
                                                    ))}
                                                </div>
                                                <Link to="/login" state={{ mode: 'register' }} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--color-ai-accent)] rounded-lg hover:opacity-90 transition-opacity">
                                                    {t('guestTrial.signUpFree')}
                                                </Link>
                                                <p className="mt-2 text-xs text-[var(--color-text-tertiary)]">
                                                    {t('guestTrial.alreadyHave')}{' '}
                                                    <Link to="/login" className="text-[var(--color-ai-accent)] hover:underline">{t('nav.signin')}</Link>
                                                </p>
                                            </div>
                                        ) : (
                                            <div>
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-6 h-6 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                                                        <MessageCircle className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                                                    </div>
                                                    <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('article.askQuestion')}</span>
                                                    <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md font-medium uppercase tracking-wide">{t('common.ai')}</span>
                                                </div>

                                                {/* Chat */}
                                                {qaMessages.length > 0 ? (
                                                    <div className="space-y-3 mb-3 max-h-64 overflow-y-auto pr-1">
                                                        {qaMessages.map((msg, i) => (
                                                            <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                                                {msg.role === 'assistant' && (
                                                                    <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0 mt-0.5">
                                                                        <Bot className="w-3 h-3 text-[var(--color-ai-accent)]" />
                                                                    </div>
                                                                )}
                                                                <div className={`group relative max-w-[84%] ${msg.role === 'user' ? '' : 'flex-1'}`}>
                                                                    <div className={`px-3 py-2.5 rounded-xl text-sm leading-relaxed ${msg.role === 'user' ? 'bg-[var(--color-ai-accent)] text-white rounded-tr-sm' : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] rounded-tl-sm'}`}>
                                                                        {msg.role === 'assistant' ? (
                                                                            <div className="prose prose-sm max-w-none [&_p]:my-1 [&_a]:text-[var(--color-ai-accent)] [&_p]:leading-relaxed">
                                                                                <Markdown>{msg.text || ' '}</Markdown>
                                                                            </div>
                                                                        ) : <span>{msg.text}</span>}
                                                                    </div>
                                                                    {msg.role === 'assistant' && msg.text && <CopyBtn text={msg.text} />}
                                                                </div>
                                                                {msg.role === 'user' && (
                                                                    <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)]/15 flex items-center justify-center shrink-0 mt-0.5">
                                                                        <UserIcon className="w-3 h-3 text-[var(--color-ai-accent)]" />
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                        {qaLoading && qaMessages[qaMessages.length - 1]?.role === 'assistant' && qaMessages[qaMessages.length - 1]?.text === '' && (
                                                            <div className="flex gap-2 justify-start">
                                                                <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
                                                                    <Bot className="w-3 h-3 text-[var(--color-ai-accent)]" />
                                                                </div>
                                                                <div className="px-3 py-2.5 rounded-xl rounded-tl-sm bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center gap-1">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                                                                </div>
                                                            </div>
                                                        )}
                                                        <div ref={qaBottomRef} />
                                                    </div>
                                                ) : !usageLimitHit && suggestedQuestions.length > 0 && (
                                                    <div className="mb-3 flex flex-wrap gap-2">
                                                        {suggestedQuestions.map(q => (
                                                            <button key={q} onClick={() => setQaInput(q)} className="!text-xs px-2.5 py-1 rounded-lg border border-[var(--color-ai-accent)]/25 text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/5 hover:bg-[var(--color-ai-accent)]/10 transition-colors">
                                                                {q}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}

                                                {usageLimitHit && (
                                                    <div className="flex items-start gap-3 p-3 rounded-xl bg-[var(--color-trust-mid)]/8 border border-[var(--color-trust-mid)]/20 mb-3">
                                                        <AlertTriangle className="w-4 h-4 text-[var(--color-trust-mid)] shrink-0 mt-0.5" />
                                                        <div>
                                                            <p className="text-sm font-medium">{t('article.usageLimitReached')}</p>
                                                            <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('article.upgradeForMore')}</p>
                                                            <button onClick={() => navigate('/pricing?reason=qa_limit')} className="text-xs text-[var(--color-ai-accent)] hover:underline font-medium mt-1">{t('article.viewPricing')}</button>
                                                        </div>
                                                    </div>
                                                )}

                                                <form onSubmit={e => { e.preventDefault(); handleAskQuestion() }} className="relative">
                                                    <div className="flex gap-2 items-end bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl focus-within:border-[var(--color-ai-accent)] focus-within:ring-2 focus-within:ring-[var(--color-ai-accent)]/15 transition-all">
                                                        <input type="text" value={qaInput} onChange={e => setQaInput(e.target.value)}
                                                            placeholder={t('article.askPlaceholder')} maxLength={500}
                                                            className="flex-1 px-4 py-3 text-sm bg-transparent text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none"
                                                            disabled={qaLoading || usageLimitHit}
                                                            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAskQuestion() } }} />
                                                        <div className="flex items-center gap-1 pr-2 pb-2">
                                                            {qaInput.length > 400 && (
                                                                <span className={`text-[10px] ${qaInput.length >= 500 ? 'text-[var(--color-trust-low)]' : 'text-[var(--color-text-tertiary)]'}`}>{qaInput.length}/500</span>
                                                            )}
                                                            <button type="submit" disabled={qaLoading || !qaInput.trim() || usageLimitHit}
                                                                className="p-2 rounded-lg bg-[var(--color-ai-accent)] text-white disabled:opacity-40 hover:bg-[var(--color-ai-accent)]/90 transition-colors">
                                                                {qaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </form>
                                            </div>
                                        )}

                                        {/* ── Related Articles ── */}
                                        {relatedArticles.length > 0 && (
                                            <div>
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-6 h-6 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                                                        <BookOpen className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                                                    </div>
                                                    <span className="text-sm font-bold text-[var(--color-text-primary)]">{t('article.readNext')}</span>
                                                </div>
                                                <div className="space-y-2">
                                                    {relatedArticles.map((rel: any) => (
                                                        <Link key={rel.id} to={`/article/${rel.id}`} state={{ backgroundLocation: location, articleUrl: rel.url || rel.canonical_url, articleTitle: rel.title }}
                                                            className="block bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-xl p-3 hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/[0.02] transition-all group">
                                                            <div className="flex gap-2.5">
                                                                {rel.thumbnail_url && <img src={rel.thumbnail_url} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" loading="lazy" />}
                                                                <div className="flex-1 min-w-0">
                                                                    <p className="text-sm font-semibold text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">{rel.title || t('common.untitled')}</p>
                                                                    <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--color-text-tertiary)]">
                                                                        {rel.source_name && <span className="font-medium text-[var(--color-ai-accent)]">{rel.source_name}</span>}
                                                                        {rel.trust_score != null && <><span>·</span><span className="flex items-center gap-0.5"><Shield className="w-3 h-3" />{Math.round(rel.trust_score * 100)}%</span></>}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </Link>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <div className="pb-4 flex items-center gap-2 pt-4 border-t border-[var(--color-border)]">
                                            <span className="text-xs text-[var(--color-text-tertiary)]">{t('article.markedSeen')}</span>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            <style>{`
                @keyframes modalIn {
                    from { opacity: 0; transform: scale(0.97) translateY(8px); }
                    to   { opacity: 1; transform: scale(1)    translateY(0); }
                }
            `}</style>
        </div>
    )
}
