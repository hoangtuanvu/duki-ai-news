import { useState, useEffect, useRef, useCallback } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useAuthStore } from '../../store/authStore'
import {
  sendAgentMessageStream,
  sendGuestAgentMessageStream,
  getAgentSessions,
  getAgentSessionMessages,
  deleteAgentSession,
  getTrends,
} from '../../lib/api'
import { useGuestTrialStore, GUEST_AGENT_LIMIT } from '../../store/guestTrialStore'
import GuestTrialModal from '../components/GuestTrialModal'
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
  ChevronLeft,
  Clock,
  PenTool,
  Zap,
  AlertTriangle,
  Copy,
  Check,
  Newspaper,
  Flame,
} from 'lucide-react'

interface ChatMessage {
  id?: string
  role: 'user' | 'assistant'
  content: string
  skill_used?: string
  references?: { id: string; title?: string; url?: string }[]
  suggestions?: string[]
  created_at?: string
}

interface ChatSession {
  id: string
  title: string
  message_count: number
  created_at?: string
  updated_at?: string
}

/** Format a relative time string like "2h ago", "3d ago" */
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
  summarize: <BookOpen className="w-3.5 h-3.5" />,
  research: <Search className="w-3.5 h-3.5" />,
  trends: <TrendingUp className="w-3.5 h-3.5" />,
  discover: <Compass className="w-3.5 h-3.5" />,
  newsforge: <PenTool className="w-3.5 h-3.5" />,
  briefing: <Newspaper className="w-3.5 h-3.5" />,
  general: <Sparkles className="w-3.5 h-3.5" />,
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
  // Base text colors
  'text-[var(--color-text-primary)] leading-relaxed',
  // Paragraphs
  '[&_p]:my-1 [&_p]:leading-relaxed',
  // Inline
  '[&_strong]:font-semibold [&_strong]:text-[var(--color-text-primary)]',
  '[&_em]:italic',
  '[&_a]:text-[var(--color-ai-accent)] [&_a]:underline [&_a]:hover:opacity-80',
  // Unordered lists — standard disc with proper block layout for nested content
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ul]:space-y-0.5',
  // Ordered lists
  '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_ol]:space-y-0.5',
  // List items (block layout handles nested lists properly)
  '[&_li]:leading-relaxed [&_li]:pl-0.5',
  // Nested lists stay indented below parent
  '[&_li>ul]:mt-0.5 [&_li>ul]:mb-0',
  '[&_li>ol]:mt-0.5 [&_li>ol]:mb-0',
  // Headings
  '[&_h1]:text-base [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-1.5 [&_h1]:text-[var(--color-text-primary)]',
  '[&_h2]:text-sm [&_h2]:font-bold [&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:text-[var(--color-text-primary)]',
  '[&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2.5 [&_h3]:mb-0.5 [&_h3]:text-[var(--color-text-primary)]',
  // Inline code
  '[&_code]:bg-[var(--color-surface)] [&_code]:border [&_code]:border-[var(--color-border)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs [&_code]:font-mono',
  // Code blocks
  '[&_pre]:bg-[var(--color-surface)] [&_pre]:border [&_pre]:border-[var(--color-border)] [&_pre]:rounded-lg [&_pre]:p-3 [&_pre]:overflow-x-auto [&_pre]:my-2',
  '[&_pre>code]:bg-transparent [&_pre>code]:border-0 [&_pre>code]:p-0',
  // Blockquote
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-ai-accent)] [&_blockquote]:pl-3 [&_blockquote]:py-0.5 [&_blockquote]:my-2 [&_blockquote]:italic [&_blockquote]:text-[var(--color-text-secondary)]',
  // Tables
  '[&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_table]:my-2',
  '[&_thead]:bg-[var(--color-surface)]',
  '[&_th]:border [&_th]:border-[var(--color-border)] [&_th]:bg-[var(--color-surface)] [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_th]:text-[var(--color-text-secondary)] [&_th]:whitespace-nowrap',
  '[&_td]:border [&_td]:border-[var(--color-border)] [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-top',
  '[&_tr:hover]:bg-[var(--color-surface)]/50',
  // HR
  '[&_hr]:border-[var(--color-border)] [&_hr]:my-3',
].join(' ')

export default function AgentChatPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const updateCredits = useAuthStore((s) => s.updateCredits)

  const guestStore = useGuestTrialStore()
  const [guestModal, setGuestModal] = useState(false)

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [currentSessionId, setCurrentSessionId] = useState<string | undefined>()
  const [currentSkill, setCurrentSkill] = useState<string>('')
  const [currentRefs, setCurrentRefs] = useState<any[]>([])

  // Credits
  const [creditsRemaining, setCreditsRemaining] = useState<number>(user?.credits_balance ?? 100)
  const [insufficientCredits, setInsufficientCredits] = useState(false)

  // Sessions sidebar
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)

  // Right panel: trending topics
  const [trendingTopics, setTrendingTopics] = useState<{ id: string; topic: string; score: number; article_count: number }[]>([])

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)

  const handleCopy = useCallback((content: string, idx: number) => {
    navigator.clipboard.writeText(content).then(() => {
      setCopiedIdx(idx)
      setTimeout(() => setCopiedIdx(null), 2000)
    }).catch(() => { })
  }, [])

  const language = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  // Load sessions on mount
  useEffect(() => {
    if (user) loadSessions()
  }, [user])

  // Load trending topics on mount
  useEffect(() => {
    getTrends(5).then((data: any) => {
      setTrendingTopics(data.trends?.slice(0, 5) || [])
    }).catch(() => { })
  }, [])

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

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
    try {
      const msgs = await getAgentSessionMessages(sessionId)
      setMessages(Array.isArray(msgs) ? msgs : [])
    } catch {
      // Session exists but may have no messages yet — show empty chat
      setMessages([])
    }
  }

  const startNewChat = () => {
    setMessages([])
    setCurrentSessionId(undefined)
    setCurrentSkill('')
    setCurrentRefs([])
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

    // Guest limit check
    if (!user) {
      if (!guestStore.canUseAgent()) {
        setGuestModal(true)
        return
      }
    }

    setInput('')
    setIsLoading(true)
    setCurrentSkill('')
    setCurrentRefs([])
    setInsufficientCredits(false)

    // Add user message
    const userMsg: ChatMessage = { role: 'user', content: msg }
    setMessages((prev) => [...prev, userMsg])

    // Add empty assistant message for streaming
    const assistantMsg: ChatMessage = { role: 'assistant', content: '', skill_used: '' }
    setMessages((prev) => [...prev, assistantMsg])

    abortRef.current = new AbortController()

    // Common chunk handler for both auth and guest streams
    const handleChunk = (data: any) => {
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
          if (last.role === 'assistant') {
            last.skill_used = data.skill
          }
          return updated
        })
      } else if (data.type === 'references') {
        setCurrentRefs(data.references || [])
        setMessages((prev) => {
          const updated = [...prev]
          const last = updated[updated.length - 1]
          if (last.role === 'assistant') {
            last.references = data.references
          }
          return updated
        })
      } else if (data.type === 'content') {
        setMessages((prev) => {
          const updated = [...prev]
          const last = updated[updated.length - 1]
          if (last.role === 'assistant') {
            last.content += data.content
          }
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
          if (last.role === 'assistant') {
            last.suggestions = data.suggestions
          }
          return updated
        })
      } else if (data.type === 'done') {
        if (data.session_id) setCurrentSessionId(data.session_id)
        if (data.session_id) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === data.session_id
                ? { ...s, title: data.session_title || s.title, message_count: (s.message_count || 0) + (s.message_count === 1 ? 1 : 2), updated_at: new Date().toISOString() }
                : s
            )
          )
        }
      }
    }

    try {
      if (user) {
        await sendAgentMessageStream(
          msg,
          currentSessionId,
          language,
          handleChunk,
          abortRef.current.signal,
        )
      } else {
        guestStore.consumeAgent()
        await sendGuestAgentMessageStream(
          msg,
          language,
          handleChunk,
          abortRef.current.signal,
        )
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        if (err.code === 'INSUFFICIENT_CREDITS') {
          setInsufficientCredits(true)
          setCreditsRemaining(err.credits_balance ?? 0)
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content) {
              updated.pop()
            }
            return updated
          })
        } else if (err.code === 'GUEST_LIMIT') {
          setGuestModal(true)
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content) {
              updated.pop()
            }
            return updated
          })
        } else {
          setMessages((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last.role === 'assistant' && !last.content) {
              last.content = t('agent.errorMessage')
            }
            return updated
          })
        }
      }
    }

    setIsLoading(false)
  }, [input, isLoading, currentSessionId, language, t, user, guestStore])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const quickPrompts = [
    { label: t('agent.quickSummarize'), icon: <BookOpen className="w-4 h-4" />, prompt: t('agent.promptSummarize') },
    { label: t('agent.quickTrends'), icon: <TrendingUp className="w-4 h-4" />, prompt: t('agent.promptTrends') },
    { label: t('agent.quickDiscover'), icon: <Compass className="w-4 h-4" />, prompt: t('agent.promptDiscover') },
    { label: t('agent.quickResearch'), icon: <Search className="w-4 h-4" />, prompt: t('agent.promptResearch') },
    { label: t('agent.quickCompose'), icon: <PenTool className="w-4 h-4" />, prompt: t('agent.promptCompose') },
    { label: t('agent.quickBriefing'), icon: <Newspaper className="w-4 h-4" />, prompt: t('agent.promptBriefing') },
  ]

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden">
      {guestModal && <GuestTrialModal variant="agent" onClose={() => setGuestModal(false)} />}
      {/* Sessions sidebar */}
      {sidebarOpen && (
        <aside className="w-64 border-r border-[var(--color-border)]/60 bg-[var(--color-surface)] flex flex-col shrink-0">
          <div className="p-3 border-b border-[var(--color-border)]/60">
            <button
              onClick={startNewChat}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
            >
              <Plus className="w-4 h-4" />
              {t('agent.newChat')}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {sessionsLoading ? (
              <div className="flex items-center justify-center py-8 text-[var(--color-text-tertiary)]">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
            ) : sessions.length === 0 ? (
              <p className="text-xs text-[var(--color-text-tertiary)] text-center py-8">
                {t('agent.noSessions')}
              </p>
            ) : (
              sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => loadSession(s.id)}
                  className={`w-full flex items-start gap-2 px-3 py-2.5 rounded-lg text-left text-sm transition-colors group ${currentSessionId === s.id
                    ? 'bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-card)]'
                    }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <span className="block truncate">{s.title}</span>
                    <span className="flex items-center gap-1.5 text-[10px] text-[var(--color-text-tertiary)] mt-0.5">
                      <Clock className="w-2.5 h-2.5" />
                      {timeAgo(s.updated_at || s.created_at)}
                      <span className="mx-0.5">·</span>
                      {s.message_count} {s.message_count === 1 ? 'msg' : 'msgs'}
                    </span>
                  </div>
                  <button
                    onClick={(e) => handleDeleteSession(s.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--color-trust-low)]/10 text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] transition-all shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Main chat area */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--color-border)]/60 bg-[var(--color-surface-card)]/80 backdrop-blur-sm" style={{ boxShadow: 'var(--shadow-nav)' }}>
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1.5 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)] transition-colors"
          >
            {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
          </button>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)]/15 to-[var(--color-ai-accent-dark)]/10 flex items-center justify-center">
              <Bot className="w-4.5 h-4.5 text-[var(--color-ai-accent)]" />
            </div>
            <div>
              <h1 className="text-sm font-semibold text-[var(--color-text-primary)]">{t('agent.title')}</h1>
              <p className="text-xs text-[var(--color-text-tertiary)]">{t('agent.subtitle')}</p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {currentSkill && (
              <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${SKILL_COLORS[currentSkill] || SKILL_COLORS.general}`}>
                {SKILL_ICONS[currentSkill] || SKILL_ICONS.general}
                {t(`agent.skill.${currentSkill}`)}
              </div>
            )}
            <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-tertiary)]">
              <Zap className="w-3 h-3" />
              <span>{creditsRemaining}</span>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 ? (
            /* Empty state — quick prompts */
            <div className="flex flex-col items-center justify-center h-full gap-8">
              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--color-ai-accent)]/15 to-[var(--color-ai-accent-dark)]/10 flex items-center justify-center mx-auto" style={{ boxShadow: '0 4px 24px -8px rgba(99, 102, 241, 0.15)' }}>
                  <Bot className="w-8 h-8 text-[var(--color-ai-accent)]" />
                </div>
                <h2 className="text-xl font-bold text-[var(--color-text-primary)]">{t('agent.welcomeTitle')}</h2>
                <p className="text-sm text-[var(--color-text-secondary)] max-w-md">{t('agent.welcomeDescription')}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg w-full">
                {quickPrompts.map((qp, i) => (
                  <button
                    key={i}
                    onClick={() => { setInput(qp.prompt); inputRef.current?.focus() }}
                    className="flex items-center gap-3 p-4 rounded-xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all text-left group"
                    style={{ boxShadow: 'var(--shadow-card)' }}
                  >
                    <div className="w-9 h-9 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center text-[var(--color-ai-accent)] group-hover:bg-[var(--color-ai-accent)]/20 transition-colors shrink-0">
                      {qp.icon}
                    </div>
                    <span className="text-sm text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)] transition-colors">{qp.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Chat messages */
            messages.map((msg, idx) => (
              <div key={idx} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : ''}`}>
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-lg bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4 text-[var(--color-ai-accent)]" />
                  </div>
                )}
                <div className={`${msg.role === 'user' ? 'max-w-[75%] order-first' : 'max-w-[85%] min-w-0'}`}>
                  {/* Skill badge */}
                  {msg.role === 'assistant' && msg.skill_used && (
                    <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium mb-1.5 ${SKILL_COLORS[msg.skill_used] || SKILL_COLORS.general}`}>
                      {SKILL_ICONS[msg.skill_used] || SKILL_ICONS.general}
                      {t(`agent.skill.${msg.skill_used}`)}
                    </div>
                  )}
                  {/* Message bubble */}
                  <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${msg.role === 'user'
                    ? 'bg-[var(--color-ai-accent)] text-white rounded-br-md'
                    : 'bg-[var(--color-surface-card)] border border-[var(--color-border)] text-[var(--color-text-primary)] rounded-bl-md'
                    }`}>
                    {msg.role === 'assistant' ? (
                      msg.content ? (
                        <div className={`${MARKDOWN_CLASSES} overflow-x-auto`}>
                          <Markdown remarkPlugins={[remarkGfm]}>{msg.content}</Markdown>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-[var(--color-text-tertiary)]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span className="text-xs">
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
                  {/* Open in NewsForge button for newsforge drafts */}
                  {msg.role === 'assistant' && msg.skill_used === 'newsforge' && msg.content && (
                    <a
                      href="/newsforge"
                      className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20 text-xs font-medium hover:bg-[var(--color-ai-accent)]/14 transition-colors"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      {t('agent.openInNewsForge')}
                    </a>
                  )}

                  {/* Follow-up suggestion chips */}
                  {msg.role === 'assistant' && msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[10px] font-medium text-[var(--color-text-tertiary)] uppercase tracking-wider mb-1.5">
                        {t('agent.suggestedFollowUps')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.suggestions.map((s, si) => (
                          <button
                            key={si}
                            onClick={() => { setInput(s); inputRef.current?.focus() }}
                            className="text-xs px-3 py-1.5 rounded-full border border-[var(--color-ai-accent)]/30 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/10 transition-colors"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Copy button */}
                  {msg.role === 'assistant' && msg.content && (
                    <button
                      onClick={() => handleCopy(msg.content, idx)}
                      className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
                    >
                      {copiedIdx === idx ? (
                        <><Check className="w-3 h-3 text-[var(--color-trust-high)]" /><span className="text-[var(--color-trust-high)]">{t('agent.copied')}</span></>
                      ) : (
                        <><Copy className="w-3 h-3" /><span>{t('agent.copy')}</span></>
                      )}
                    </button>
                  )}
                </div>
                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-lg bg-[var(--color-text-primary)]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <UserIcon className="w-4 h-4 text-[var(--color-text-primary)]" />
                  </div>
                )}
              </div>
            ))
          )}
          {/* Insufficient credits banner */}
          {insufficientCredits && (
            <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t('agent.insufficientCredits')}</p>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{t('agent.insufficientCreditsDesc')}</p>
              </div>
              <a
                href="/settings/billing"
                className="text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors shrink-0"
              >
                {t('agent.upgradeForCredits')}
              </a>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="border-t border-[var(--color-border)]/60 bg-[var(--color-surface-card)]/80 backdrop-blur-sm p-4">
          {/* Guest remaining badge */}
          {!user && (
            <div className="max-w-3xl mx-auto mb-2 flex items-center gap-2">
              <span className="text-xs text-[var(--color-text-tertiary)] flex items-center gap-1">
                <Zap className="w-3 h-3 text-[var(--color-ai-accent)]" />
                {t('guestTrial.agentCounter', { remaining: guestStore.agentRemaining(), limit: GUEST_AGENT_LIMIT })}
                {' · '}
                <Link to="/signup" className="text-[var(--color-ai-accent)] hover:underline font-medium">{t('guestTrial.signUpFree')}</Link>
              </span>
            </div>
          )}
          <div className="max-w-3xl mx-auto flex gap-2">
            <div className="flex-1 relative">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={t('agent.inputPlaceholder')}
                rows={1}
                className="w-full resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 pr-12 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-tertiary)] focus:outline-none focus:border-[var(--color-ai-accent)] focus:ring-1 focus:ring-[var(--color-ai-accent)]/30 transition-colors"
                style={{ maxHeight: '120px' }}
                onInput={(e) => {
                  const target = e.target as HTMLTextAreaElement
                  target.style.height = 'auto'
                  target.style.height = Math.min(target.scrollHeight, 120) + 'px'
                }}
              />
            </div>
            <button
              onClick={handleSend}
              disabled={!input.trim() || isLoading}
              className="w-11 h-11 rounded-xl bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] text-white flex items-center justify-center hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all self-end shrink-0 shadow-sm"
            >
              {isLoading ? <Loader2 className="w-4.5 h-4.5 animate-spin" /> : <Send className="w-4.5 h-4.5" />}
            </button>
          </div>
          <p className="text-[10px] text-[var(--color-text-tertiary)] text-center mt-2">
            {t('agent.disclaimer')}
          </p>
        </div>
      </main>

      {/* RIGHT: Related Articles + Trending Now */}
      <aside className="w-100 shrink-0 border-l border-[var(--color-border)]/60 bg-[var(--color-surface)] hidden xl:flex flex-col overflow-y-auto">
        <div className="p-4 space-y-5">

          {/* Related Articles */}
          {currentRefs.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-2.5">
                {t('agent.relatedArticles')}
              </p>
              <div className="space-y-2">
                {currentRefs.slice(0, 5).map((ref: any, i: number) => (
                  ref.id ? (
                    <Link key={i} to={`/article/${ref.id}`} state={{ backgroundLocation: location, articleUrl: ref.url, articleTitle: ref.title }}
                      className="flex items-start gap-3 p-2.5 rounded-xl border border-[var(--color-border)]/60 hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all group">
                      {ref.thumbnail_url && (
                        <img src={ref.thumbnail_url} alt="" className="w-14 h-11 rounded-lg object-cover shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                          {ref.title || 'Article'}
                        </p>
                        <p className="text-[10px] text-[var(--color-text-tertiary)] mt-0.5">
                          {ref.source_name}
                          {ref.published_at && <> · {new Date(ref.published_at).toLocaleDateString()}</>}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" />
                    </Link>
                  ) : (
                    <a key={i} href={ref.url} target="_blank" rel="noopener noreferrer"
                      className="flex items-start gap-3 p-2.5 rounded-xl border border-[var(--color-border)]/60 hover:border-[var(--color-ai-accent)]/30 hover:bg-[var(--color-ai-accent)]/5 transition-all group">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-[var(--color-text-primary)] line-clamp-2 group-hover:text-[var(--color-ai-accent)] transition-colors leading-snug">
                          {ref.title || 'Article'}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--color-border)] group-hover:text-[var(--color-ai-accent)] transition-colors shrink-0 mt-1" />
                    </a>
                  )
                ))}
              </div>
            </div>
          )}

          {/* Trending Now */}
          {trendingTopics.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-tertiary)] mb-2.5">
                {t('agent.trendingNow')}
              </p>
              <div className="space-y-1">
                {trendingTopics.map((trend, idx) => (
                  <button key={trend.id}
                    onClick={() => { setInput(`What's happening with ${trend.topic}?`); inputRef.current?.focus() }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--color-surface-card)] transition-colors text-left group">
                    <span className={`text-[10px] font-bold w-4 shrink-0 ${idx < 3 ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)]'}`}>
                      {idx + 1}
                    </span>
                    {idx < 3 && <Flame className="w-3 h-3 text-[var(--color-ai-accent)] shrink-0" />}
                    <span className="text-xs text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)] transition-colors truncate flex-1">
                      {trend.topic}
                    </span>
                    <span className="text-[10px] text-[var(--color-text-tertiary)] shrink-0">{trend.article_count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Empty state */}
          {currentRefs.length === 0 && trendingTopics.length === 0 && (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-center">
              <Sparkles className="w-6 h-6 text-[var(--color-text-tertiary)]" />
              <p className="text-xs text-[var(--color-text-tertiary)]">{t('agent.emptyRelatedArticles')}</p>
            </div>
          )}

        </div>
      </aside>
    </div>
  )
}
