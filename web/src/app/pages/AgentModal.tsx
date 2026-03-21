import { useState, useEffect, useRef, useCallback } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuthStore } from '../../store/authStore'
import { useGuestTrialStore, GUEST_AGENT_LIMIT } from '../../store/guestTrialStore'
import GuestTrialModal from '../components/GuestTrialModal'
import {
  sendAgentMessageStream,
  sendGuestAgentMessageStream,
  getAgentSessions,
  getAgentSessionMessages,
  deleteAgentSession,
} from '../../lib/api'
import {
  MessageSquare,
  Send,
  Plus,
  Trash2,
  Loader2,
  Bot,
  User as UserIcon,
  Sparkles,
  Search,
  TrendingUp,
  Compass,
  BookOpen,
  ExternalLink,
  Clock,
  PenTool,
  Zap,
  AlertTriangle,
  Copy,
  Check,
  Newspaper,
  X,
  Minus,
  Maximize2,
  Minimize2,
  ArrowRight,
  LogIn,
} from 'lucide-react'

interface ChatMessage {
  id?: string
  role: 'user' | 'assistant'
  content: string
  skill_used?: string
  references?: { id: string; title?: string; url?: string }[]
  suggestions?: string[]
  created_at?: string
  requiresLogin?: boolean
}

interface ChatSession {
  id: string
  title: string
  message_count: number
  created_at?: string
  updated_at?: string
}

function timeAgo(dateStr?: string): string {
  if (!dateStr) return ''
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  return `${Math.floor(days / 30)}mo`
}

const SKILL_ICONS: Record<string, React.ReactNode> = {
  summarize: <BookOpen className="w-3 h-3" />,
  research: <Search className="w-3 h-3" />,
  trends: <TrendingUp className="w-3 h-3" />,
  discover: <Compass className="w-3 h-3" />,
  newsforge: <PenTool className="w-3 h-3" />,
  briefing: <Newspaper className="w-3 h-3" />,
  general: <Sparkles className="w-3 h-3" />,
}

const SKILL_COLORS: Record<string, string> = {
  summarize: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  research: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  trends: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  discover: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  newsforge: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  briefing: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
  general: 'bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]',
}

const MARKDOWN_CLASSES = [
  'text-[var(--color-text-primary)] leading-relaxed text-[13px]',
  '[&_p]:my-0.5 [&_p]:leading-relaxed',
  '[&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)]',
  '[&_em]:italic',
  '[&_a]:text-[var(--color-ai-accent)] [&_a]:underline [&_a]:hover:opacity-80',
  '[&_ul]:list-disc [&_ul]:pl-4 [&_ul]:my-0.5 [&_ul]:space-y-0',
  '[&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:my-0.5 [&_ol]:space-y-0',
  '[&_li]:leading-relaxed [&_li]:pl-0.5',
  '[&_li>ul]:mt-0.5 [&_li>ul]:mb-0',
  '[&_h1]:text-sm [&_h1]:font-bold [&_h1]:mt-2 [&_h1]:mb-1',
  '[&_h2]:text-[13px] [&_h2]:font-bold [&_h2]:mt-1.5 [&_h2]:mb-0.5',
  '[&_h3]:text-[13px] [&_h3]:font-semibold [&_h3]:mt-1 [&_h3]:mb-0.5',
  '[&_code]:bg-[var(--color-surface)] [&_code]:border [&_code]:border-[var(--color-border)] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-[11px] [&_code]:font-mono',
  '[&_pre]:bg-[var(--color-surface)] [&_pre]:border [&_pre]:border-[var(--color-border)] [&_pre]:rounded-lg [&_pre]:p-2 [&_pre]:overflow-x-auto [&_pre]:my-1',
  '[&_pre>code]:bg-transparent [&_pre>code]:border-0 [&_pre>code]:p-0',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ai-accent)] [&_blockquote]:pl-2 [&_blockquote]:py-0.5 [&_blockquote]:my-1 [&_blockquote]:italic [&_blockquote]:text-[var(--color-text-secondary)]',
  '[&_table]:w-full [&_table]:border-collapse [&_table]:text-[11px] [&_table]:my-1',
  '[&_th]:border [&_th]:border-[var(--color-border)] [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold',
  '[&_td]:border [&_td]:border-[var(--color-border)] [&_td]:px-2 [&_td]:py-1',
  '[&_hr]:border-[var(--color-border)] [&_hr]:my-2',
].join(' ')

interface AgentModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function AgentModal({ isOpen, onClose }: AgentModalProps) {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const updateCredits = useAuthStore((s) => s.updateCredits)

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [currentSessionId, setCurrentSessionId] = useState<string | undefined>()
  const [currentSkill, setCurrentSkill] = useState<string>('')
  const [currentRefs, setCurrentRefs] = useState<any[]>([])
  const [creditsRemaining, setCreditsRemaining] = useState<number>(user?.credits_balance ?? 100)
  const [insufficientCredits, setInsufficientCredits] = useState(false)
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [showSessions, setShowSessions] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const [guestModal, setGuestModal] = useState(false)

  const guestStore = useGuestTrialStore()

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const language = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  const handleCopy = useCallback((content: string, idx: number) => {
    navigator.clipboard.writeText(content).then(() => {
      setCopiedIdx(idx)
      setTimeout(() => setCopiedIdx(null), 2000)
    }).catch(() => { })
  }, [])

  useEffect(() => {
    if (isOpen && user) loadSessions()
  }, [isOpen, user])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [isOpen])

  const loadSessions = async () => {
    setSessionsLoading(true)
    try {
      const data = await getAgentSessions()
      setSessions(Array.isArray(data) ? data : [])
    } catch { /* ignore */ }
    setSessionsLoading(false)
  }

  const loadSession = async (sessionId: string) => {
    setCurrentSessionId(sessionId)
    setCurrentSkill('')
    setCurrentRefs([])
    setShowSessions(false)
    try {
      const msgs = await getAgentSessionMessages(sessionId)
      setMessages(Array.isArray(msgs) ? msgs : [])
    } catch {
      setMessages([])
    }
  }

  const startNewChat = () => {
    setMessages([])
    setCurrentSessionId(undefined)
    setCurrentSkill('')
    setCurrentRefs([])
    setShowSessions(false)
    inputRef.current?.focus()
  }

  const handleDeleteSession = async (sid: string, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await deleteAgentSession(sid)
      setSessions((prev) => prev.filter((s) => s.id !== sid))
      if (currentSessionId === sid) startNewChat()
    } catch { /* ignore */ }
  }

  const handleSend = useCallback(async () => {
    const msg = input.trim()
    if (!msg || isLoading) return

    // Guest: stream via guest endpoint with rate limiting
    if (!user) {
      if (!guestStore.canUseAgent()) {
        setGuestModal(true)
        return
      }
      setInput('')
      setIsLoading(true)
      const userMsg: ChatMessage = { role: 'user', content: msg }
      const assistantMsg: ChatMessage = { role: 'assistant', content: '' }
      setMessages((prev) => [...prev, userMsg, assistantMsg])
      abortRef.current = new AbortController()
      let hitLimit = false
      try {
        await sendGuestAgentMessageStream(
          msg,
          language,
          (data) => {
            if (data.type === 'content') {
              setMessages((prev) => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') last.content += data.content
                return updated
              })
            } else if (data.type === 'suggestions') {
              setMessages((prev) => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') last.suggestions = data.suggestions
                return updated
              })
            }
          },
          abortRef.current.signal,
        )
        guestStore.consumeAgent()
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          if (err.code === 'GUEST_LIMIT') {
            hitLimit = true
            guestStore.exhaustToday()
            setGuestModal(true)
          }
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content)
              last.content = hitLimit ? t('guestTrial.limitReachedDesc') : t('agent.errorMessage')
            return updated
          })
        }
      } finally {
        setIsLoading(false)
      }
      return
    }

    setInput('')
    setIsLoading(true)
    setCurrentSkill('')
    setCurrentRefs([])
    setInsufficientCredits(false)

    const userMsg: ChatMessage = { role: 'user', content: msg }
    setMessages((prev) => [...prev, userMsg])

    const assistantMsg: ChatMessage = { role: 'assistant', content: '', skill_used: '' }
    setMessages((prev) => [...prev, assistantMsg])

    abortRef.current = new AbortController()

    try {
      await sendAgentMessageStream(
        msg,
        currentSessionId,
        language,
        (data) => {
          if (data.type === 'skill') {
            setCurrentSkill(data.skill)
            if (data.session_id) {
              setCurrentSessionId(data.session_id)
              setSessions((prev) => {
                if (prev.some((s) => s.id === data.session_id)) return prev
                return [
                  { id: data.session_id, title: msg, message_count: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
                  ...prev,
                ]
              })
            }
            setMessages((prev) => {
              const updated = [...prev]
              const last = updated[updated.length - 1]
              if (last.role === 'assistant') last.skill_used = data.skill
              return updated
            })
          } else if (data.type === 'references') {
            setCurrentRefs(data.references || [])
            setMessages((prev) => {
              const updated = [...prev]
              const last = updated[updated.length - 1]
              if (last.role === 'assistant') last.references = data.references
              return updated
            })
          } else if (data.type === 'content') {
            setMessages((prev) => {
              const updated = [...prev]
              const last = updated[updated.length - 1]
              if (last.role === 'assistant') last.content += data.content
              return updated
            })
          } else if (data.type === 'credits') {
            const remaining = data.credits_remaining ?? 0
            setCreditsRemaining(remaining)
            updateCredits(remaining)
          } else if (data.type === 'suggestions') {
            setMessages((prev) => {
              const updated = [...prev]
              const last = updated[updated.length - 1]
              if (last.role === 'assistant') last.suggestions = data.suggestions
              return updated
            })
          } else if (data.type === 'done') {
            if (data.session_id) {
              setCurrentSessionId(data.session_id)
              setSessions((prev) =>
                prev.map((s) =>
                  s.id === data.session_id
                    ? { ...s, title: data.session_title || s.title, message_count: (s.message_count || 0) + 2, updated_at: new Date().toISOString() }
                    : s
                )
              )
            }
          }
        },
        abortRef.current.signal,
      )
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        if (err.code === 'INSUFFICIENT_CREDITS') {
          setInsufficientCredits(true)
          setCreditsRemaining(err.credits_balance ?? 0)
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content) updated.pop()
            return updated
          })
        } else {
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content) last.content = t('agent.errorMessage')
            return updated
          })
        }
      }
    }

    setIsLoading(false)
  }, [input, isLoading, currentSessionId, language, t])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
    if (e.key === 'Escape') {
      onClose()
    }
  }

  const quickPrompts = [
    { label: t('agent.quickSummarize'), icon: <BookOpen className="w-3.5 h-3.5" />, prompt: t('agent.promptSummarize') },
    { label: t('agent.quickTrends'), icon: <TrendingUp className="w-3.5 h-3.5" />, prompt: t('agent.promptTrends') },
    { label: t('agent.quickDiscover'), icon: <Compass className="w-3.5 h-3.5" />, prompt: t('agent.promptDiscover') },
    { label: t('agent.quickBriefing'), icon: <Newspaper className="w-3.5 h-3.5" />, prompt: t('agent.promptBriefing') },
  ]

  if (!isOpen) return null
  const modalWidth = expanded ? 'w-[800px]' : 'w-[420px]'
  const modalHeight = expanded ? 'h-[85vh]' : 'h-[600px]'

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />

      {/* Modal — bottom-right anchored */}
      <div
        className={`fixed z-50 inset-x-3 bottom-[72px] top-14 sm:inset-x-auto sm:top-auto sm:bottom-20 sm:right-6 sm:${modalWidth} sm:${modalHeight} sm:max-h-[90vh] bg-[var(--color-surface-card)] border border-[var(--color-border)]/60 rounded-2xl flex flex-col overflow-hidden transition-all duration-200`}
        style={{
          boxShadow: '0 8px 40px -8px rgba(0,0,0,0.25), 0 2px 16px -4px rgba(99,102,241,0.15)',
        }}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--color-border)]/60 bg-[var(--color-surface)]/80 backdrop-blur-sm shrink-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[var(--color-ai-accent)]/15 to-[var(--color-ai-accent-dark)]/10 flex items-center justify-center">
            <Bot className="w-4 h-4 text-[var(--color-ai-accent)]" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--color-text-primary)] leading-tight">{t('agent.title')}</h2>
            <p className="text-[10px] text-[var(--color-text-tertiary)]">{t('agent.subtitle')}</p>
          </div>
          {currentSkill && (
            <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${SKILL_COLORS[currentSkill] || SKILL_COLORS.general}`}>
              {SKILL_ICONS[currentSkill] || SKILL_ICONS.general}
              {t(`agent.skill.${currentSkill}`)}
            </div>
          )}
          <div className="flex items-center gap-0.5">
            {!user ? (
              <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-[10px] text-[var(--color-ai-accent)]">
                <Zap className="w-2.5 h-2.5" />
                <span>{t('guestTrial.agentCounter', { remaining: guestStore.agentRemaining(), limit: GUEST_AGENT_LIMIT })}</span>
              </div>
            ) : (
              <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-[10px] text-[var(--color-text-tertiary)]">
                <Zap className="w-2.5 h-2.5" />
                <span>{creditsRemaining}</span>
              </div>
            )}
            <button
              onClick={() => setShowSessions(!showSessions)}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              title={t('agent.history') || 'History'}
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setExpanded(!expanded)}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors hidden sm:block"
            >
              {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Session drawer */}
        {showSessions && (
          <div className="border-b border-[var(--color-border)]/60 bg-[var(--color-surface)] max-h-[200px] overflow-y-auto shrink-0">
            <div className="p-2">
              <button
                onClick={startNewChat}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white !text-xs font-medium hover:opacity-90 transition-opacity mb-1.5"
              >
                <Plus className="w-3 h-3" />
                {t('agent.newChat')}
              </button>
              {sessionsLoading ? (
                <div className="flex items-center justify-center py-4 text-[var(--color-text-tertiary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
              ) : sessions.length === 0 ? (
                <p className="!text-[10px] text-[var(--color-text-tertiary)] text-center py-4">{t('agent.noSessions')}</p>
              ) : (
                <div className="space-y-0.5">
                  {sessions.slice(0, 10).map((s) => (
                    <button
                      key={s.id}
                      onClick={() => loadSession(s.id)}
                      className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left !text-xs transition-colors group ${currentSessionId === s.id
                        ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]'
                        }`}
                    >
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      <span className="truncate flex-1">{s.title}</span>
                      <span className="!text-[9px] text-[var(--color-text-tertiary)] shrink-0">{timeAgo(s.updated_at || s.created_at)}</span>
                      <button
                        onClick={(e) => handleDeleteSession(s.id, e)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--color-trust-low)]/10 text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-all shrink-0"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Messages area */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)]/15 to-[var(--color-ai-accent-dark)]/10 flex items-center justify-center mx-auto" style={{ boxShadow: '0 4px 24px -8px rgba(99,102,241,0.15)' }}>
                  <Bot className="w-6 h-6 text-[var(--color-ai-accent)]" />
                </div>
                <h3 className="text-base font-bold text-[var(--color-text-primary)]">{t('agent.welcomeTitle')}</h3>
                <p className="text-xs text-[var(--color-text-secondary)] max-w-xs">{t('agent.welcomeDescription')}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 w-full max-w-sm">
                {quickPrompts.map((qp, i) => (
                  <button
                    key={i}
                    onClick={() => { setInput(qp.prompt); inputRef.current?.focus() }}
                    className="flex items-center gap-2 p-3 rounded-xl border border-[var(--color-border)]/60 bg-[var(--color-surface)] hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all text-left group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center text-[var(--color-ai-accent)] group-hover:bg-[var(--color-ai-accent)]/20 transition-colors shrink-0">
                      {qp.icon}
                    </div>
                    <span className="text-xs text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)] transition-colors leading-tight">{qp.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={idx} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : ''}`}>
                {msg.role === 'assistant' && (
                  <div className="w-6 h-6 rounded-md bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                  </div>
                )}
                <div className={`${msg.role === 'user' ? 'max-w-[80%]' : 'max-w-[90%] min-w-0'}`}>
                  {msg.role === 'assistant' && msg.skill_used && (
                    <div className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-medium mb-1 ${SKILL_COLORS[msg.skill_used] || SKILL_COLORS.general}`}>
                      {SKILL_ICONS[msg.skill_used] || SKILL_ICONS.general}
                      {t(`agent.skill.${msg.skill_used}`)}
                    </div>
                  )}
                  <div className={`rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${msg.role === 'user'
                    ? 'bg-[var(--color-ai-accent)] text-white rounded-br-md'
                    : msg.requiresLogin
                      ? 'bg-[var(--color-surface)] border border-[var(--color-ai-accent)]/20 rounded-bl-md'
                      : 'bg-[var(--color-surface)] border border-[var(--color-border)]/60 text-[var(--color-text-primary)] rounded-bl-md'
                    }`}>
                    {msg.requiresLogin ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex items-center justify-center shrink-0">
                            <LogIn className="w-3.5 h-3.5 text-white" />
                          </div>
                          <p className="text-xs font-semibold text-[var(--color-text-primary)]">{t('agent.guestPrompt')}</p>
                        </div>
                        <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">{t('agent.guestPromptDesc')}</p>
                        <Link
                          to="/login"
                          state={{ mode: 'register' }}
                          onClick={onClose}
                          className="flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-lg bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                        >
                          {t('agent.signInToChat')}
                          <ArrowRight className="w-3 h-3" />
                        </Link>
                        <p className="text-center text-[10px] text-[var(--color-text-tertiary)]">
                          {t('guestTrial.alreadyHave')}{' '}
                          <Link to="/login" onClick={onClose} className="text-[var(--color-ai-accent)] hover:underline font-medium">
                            {t('nav.signin')}
                          </Link>
                        </p>
                      </div>
                    ) : msg.role === 'assistant' ? (
                      msg.content ? (
                        <div className={`${MARKDOWN_CLASSES} overflow-x-auto`}>
                          <Markdown remarkPlugins={[remarkGfm]}>{msg.content}</Markdown>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[var(--color-text-tertiary)]">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span className="text-[11px]">
                            {msg.skill_used
                              ? t(`agent.thinking.${msg.skill_used}`, t('agent.thinking'))
                              : t('agent.thinking')}
                          </span>
                        </div>
                      )
                    ) : (
                      <span>{msg.content}</span>
                    )}
                  </div>

                  {/* References inline */}
                  {msg.role === 'assistant' && msg.references && msg.references.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {msg.references.slice(0, 3).map((ref: any, i: number) => (
                        ref.id ? (
                          <Link
                            key={i}
                            to={`/article/${ref.id}`}
                            state={{ backgroundLocation: location, articleUrl: ref.url, articleTitle: ref.title }}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]/60 text-[10px] text-[var(--color-text-secondary)] hover:text-[var(--color-ai-accent)] hover:border-[var(--color-ai-accent)]/30 transition-colors max-w-[200px]"
                          >
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{ref.title || 'Article'}</span>
                          </Link>
                        ) : null
                      ))}
                      {msg.references.length > 3 && (
                        <span className="px-2 py-1 text-[10px] text-[var(--color-text-tertiary)]">+{msg.references.length - 3}</span>
                      )}
                    </div>
                  )}

                  {/* Suggestions */}
                  {msg.role === 'assistant' && msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {msg.suggestions.map((s, si) => (
                        <button
                          key={si}
                          onClick={() => { setInput(s); inputRef.current?.focus() }}
                          className="!text-[10px] px-2 py-1 rounded-full border border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/10 transition-colors"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Copy */}
                  {msg.role === 'assistant' && msg.content && (
                    <button
                      onClick={() => handleCopy(msg.content, idx)}
                      className="mt-1 flex items-center gap-0.5 !text-[9px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
                    >
                      {copiedIdx === idx ? (
                        <><Check className="w-2.5 h-2.5 text-[var(--color-trust-high)]" /><span className="text-[var(--color-trust-high)]">{t('agent.copied')}</span></>
                      ) : (
                        <><Copy className="w-2.5 h-2.5" /><span>{t('agent.copy')}</span></>
                      )}
                    </button>
                  )}
                </div>
                {msg.role === 'user' && (
                  <div className="w-6 h-6 rounded-md bg-[var(--color-text-primary)]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <UserIcon className="w-3.5 h-3.5 text-[var(--color-text-primary)]" />
                  </div>
                )}
              </div>
            ))
          )}

          {insufficientCredits && (
            <div className="flex items-start gap-2 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="!text-xs font-semibold text-[var(--color-text-primary)]">{t('agent.insufficientCredits')}</p>
                <p className="!text-[10px] text-[var(--color-text-secondary)] mt-0.5">{t('agent.insufficientCreditsDesc')}</p>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="border-t border-[var(--color-border)]/60 bg-[var(--color-surface)]/80 backdrop-blur-sm p-3 shrink-0">
          <div className="flex gap-2">
            <div className="flex-1 relative">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={t('agent.inputPlaceholder')}
                rows={1}
                className="w-full resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] px-3 py-2.5 text-[13px] text-[var(--color-text-primary)] placeholder-[var(--color-text-tertiary)] focus:outline-none focus:border-[var(--color-ai-accent)] focus:ring-1 focus:ring-[var(--color-ai-accent)]/30 transition-colors"
                style={{ maxHeight: '80px' }}
                onInput={(e) => {
                  const target = e.target as HTMLTextAreaElement
                  target.style.height = 'auto'
                  target.style.height = Math.min(target.scrollHeight, 80) + 'px'
                }}
              />
            </div>
            <button
              onClick={handleSend}
              disabled={!input.trim() || isLoading}
              className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white flex items-center justify-center hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all self-end shrink-0 shadow-sm"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[9px] text-[var(--color-text-tertiary)] text-center mt-1.5">
            {t('agent.disclaimer')}
          </p>
        </div>
      </div>

      {guestModal && <GuestTrialModal variant="agent" onClose={() => setGuestModal(false)} />}
    </>
  )
}
