import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { getDashboardStats } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import {
    BarChart3,
    BookOpen,
    Bot,
    TrendingUp,
    MessageSquare,
    Zap,
    Loader2,
    Sparkles,
    Search,
    Compass,
    PenTool,
    Newspaper,
    ArrowUpRight,
    Flame,
    Calendar,
} from 'lucide-react'

interface DashboardData {
    reading: {
        total_read: number
        read_this_week: number
        read_this_month: number
        activity: { date: string; count: number }[]
        top_topics: { topic: string; count: number }[]
    }
    agent: {
        total_conversations: number
        total_messages: number
        skill_usage: { skill: string; count: number }[]
        activity: { date: string; count: number }[]
    }
    trends: { topic: string; score: number; article_count: number }[]
    credits_remaining: number
}

const SKILL_COLORS: Record<string, string> = {
    summarize: '#3b82f6',
    research: '#a855f7',
    trends: '#f97316',
    discover: '#22c55e',
    newsforge: '#ec4899',
    briefing: '#06b6d4',
    general: '#6366f1',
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

function BarChartSimple({ data, maxH = 80, color = 'var(--color-ai-accent)' }: { data: { label: string; value: number }[]; maxH?: number; color?: string }) {
    const max = Math.max(...data.map((d) => d.value), 1)
    return (
        <div className="flex items-end gap-2 h-full">
            {data.map((d, i) => (
                <div key={i} className="flex flex-col items-center gap-1 flex-1 min-w-0">
                    <span className="text-[10px] font-medium text-[var(--color-text-tertiary)] tabular-nums">{d.value || ''}</span>
                    <div
                        className="w-full rounded-md transition-all duration-300 min-h-[3px] hover:opacity-80"
                        style={{
                            height: `${Math.max((d.value / max) * maxH, 3)}px`,
                            background: `linear-gradient(to top, ${color}, ${color}cc)`,
                        }}
                    />
                    <span className="text-[10px] text-[var(--color-text-tertiary)] truncate w-full text-center font-medium">
                        {d.label}
                    </span>
                </div>
            ))}
        </div>
    )
}

function fillWeekDays(activity: { date: string; count: number }[]): { label: string; value: number }[] {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const now = new Date()
    const result: { label: string; value: number }[] = []
    const actMap = new Map(activity.map((a) => [a.date, a.count]))
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now)
        d.setDate(d.getDate() - i)
        const key = d.toISOString().split('T')[0]
        result.push({ label: days[d.getDay()], value: actMap.get(key) || 0 })
    }
    return result
}

function getGreeting(): string {
    const h = new Date().getHours()
    if (h < 12) return 'morning'
    if (h < 17) return 'afternoon'
    return 'evening'
}

export default function DashboardPage() {
    const { t } = useTranslation()
    const user = useAuthStore((s) => s.user)
    const [data, setData] = useState<DashboardData | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    useEffect(() => {
        getDashboardStats()
            .then(setData)
            .catch((e) => setError(e.message || 'Failed to load dashboard'))
            .finally(() => setLoading(false))
    }, [])

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--color-ai-accent)]" />
                </div>
                <p className="text-sm text-[var(--color-text-tertiary)]">{t('dashboard.loading')}</p>
            </div>
        )
    }

    if (error || !data) {
        return (
            <div className="text-center py-24">
                <div className="w-14 h-14 rounded-2xl bg-[var(--color-trust-low)]/10 flex items-center justify-center mx-auto mb-3">
                    <BarChart3 className="w-6 h-6 text-[var(--color-trust-low)]" />
                </div>
                <p className="text-sm text-[var(--color-text-secondary)]">{error || 'Unable to load dashboard data.'}</p>
            </div>
        )
    }

    const readingChart = fillWeekDays(data.reading.activity)
    const agentChart = fillWeekDays(data.agent.activity)
    const totalSkillUse = data.agent.skill_usage.reduce((s, u) => s + u.count, 0) || 1
    const weekTotal = readingChart.reduce((s, d) => s + d.value, 0)
    const agentWeekTotal = agentChart.reduce((s, d) => s + d.value, 0)
    const hasReadingActivity = weekTotal > 0
    const hasAgentActivity = agentWeekTotal > 0

    return (
        <div className="h-[calc(100vh-3.5rem)] overflow-y-auto bg-[var(--color-surface)] px-4 sm:px-6 py-6">
            <div className="max-w-5xl mx-auto space-y-6">
                {/* Hero Header */}
                <div className="relative rounded-2xl overflow-hidden border border-[var(--color-border)]/60 p-6 sm:p-8" style={{ background: 'linear-gradient(135deg, var(--color-surface-card) 0%, var(--color-surface-elevated) 100%)', boxShadow: 'var(--shadow-card)' }}>
                    <div className="absolute top-0 right-0 w-48 h-48 opacity-[0.03] pointer-events-none">
                        <BarChart3 className="w-full h-full" />
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div>
                            <p className="text-sm text-[var(--color-text-tertiary)] mb-1">
                                <Calendar className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
                                {new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                            </p>
                            <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
                                {t(`dashboard.greeting.${getGreeting()}`, { name: user?.name?.split(' ')[0] || '' })}
                            </h1>
                            <p className="text-sm text-[var(--color-text-secondary)] mt-1">{t('dashboard.subtitle')}</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/15 text-sm font-medium text-[var(--color-ai-accent)]" title={t('dashboard.creditsTooltip')}>
                                <Zap className="w-4 h-4" />
                                <span>{data.credits_remaining} {t('dashboard.credits')}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Stats cards row — hide zero-value agent cards for new users */}
                <div className={`grid gap-3 ${data.agent.total_conversations > 0 || data.agent.total_messages > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'}`}>
                    <StatCard icon={<BookOpen className="w-4 h-4" />} label={t('dashboard.articlesRead')} value={data.reading.total_read} accent="blue" change={data.reading.read_this_month > 0 ? `+${data.reading.read_this_month} ${t('dashboard.thisMonth')}` : undefined} />
                    <StatCard icon={<BookOpen className="w-4 h-4" />} label={t('dashboard.thisWeek')} value={data.reading.read_this_week} accent="green" change={weekTotal > 0 ? `${weekTotal} ${t('dashboard.last7Days')}` : undefined} />
                    {(data.agent.total_conversations > 0 || data.agent.total_messages > 0) && (
                        <>
                            <StatCard icon={<MessageSquare className="w-4 h-4" />} label={t('dashboard.conversations')} value={data.agent.total_conversations} accent="purple" />
                            <StatCard icon={<Bot className="w-4 h-4" />} label={t('dashboard.aiQuestions')} value={data.agent.total_messages} accent="orange" />
                        </>
                    )}
                </div>

                {/* Charts row — only show charts with data; replace empty chart with onboarding prompt */}
                <div className={`grid grid-cols-1 ${hasReadingActivity && hasAgentActivity ? 'md:grid-cols-2' : ''} gap-4`}>
                    {/* Reading Activity */}
                    {hasReadingActivity ? (
                        <div className="rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-5" style={{ boxShadow: 'var(--shadow-card)' }}>
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-blue-500/10 flex items-center justify-center">
                                        <BookOpen className="w-3.5 h-3.5 text-blue-500" />
                                    </div>
                                    {t('dashboard.readingActivity')}
                                </h3>
                                <span className="text-xs text-[var(--color-text-tertiary)] tabular-nums">{weekTotal} {t('dashboard.total')}</span>
                            </div>
                            <div className="h-28">
                                <BarChartSimple data={readingChart} color="#3b82f6" />
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-2xl border border-[var(--color-border)]/60 border-dashed bg-[var(--color-surface-card)] p-6 flex flex-col items-center justify-center text-center" style={{ boxShadow: 'var(--shadow-card)' }}>
                            <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center mb-3">
                                <BookOpen className="w-5 h-5 text-blue-500" />
                            </div>
                            <p className="text-sm font-medium text-[var(--color-text-primary)]">{t('dashboard.readingActivity')}</p>
                            <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('dashboard.startReadingPrompt')}</p>
                        </div>
                    )}

                    {/* Agent Activity */}
                    {hasAgentActivity ? (
                        <div className="rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-5" style={{ boxShadow: 'var(--shadow-card)' }}>
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-purple-500/10 flex items-center justify-center">
                                        <Bot className="w-3.5 h-3.5 text-purple-500" />
                                    </div>
                                    {t('dashboard.agentActivity')}
                                </h3>
                                <span className="text-xs text-[var(--color-text-tertiary)] tabular-nums">{agentWeekTotal} {t('dashboard.total')}</span>
                            </div>
                            <div className="h-28">
                                <BarChartSimple data={agentChart} color="#a855f7" />
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-2xl border border-[var(--color-border)]/60 border-dashed bg-[var(--color-surface-card)] p-6 flex flex-col items-center justify-center text-center" style={{ boxShadow: 'var(--shadow-card)' }}>
                            <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center mb-3">
                                <Bot className="w-5 h-5 text-purple-500" />
                            </div>
                            <p className="text-sm font-medium text-[var(--color-text-primary)]">{t('dashboard.agentActivity')}</p>
                            <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{t('dashboard.startAgentPrompt')}</p>
                        </div>
                    )}
                </div>

                {/* Bottom row */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Trending Topics */}
                    <div className="rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-5" style={{ boxShadow: 'var(--shadow-card)' }}>
                        <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-4 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-orange-500/10 flex items-center justify-center">
                                <Flame className="w-3.5 h-3.5 text-orange-500" />
                            </div>
                            {t('dashboard.trendingTopics')}
                        </h3>
                        <div className="space-y-2.5">
                            {data.trends.length === 0 && (
                                <div className="py-6 text-center">
                                    <TrendingUp className="w-8 h-8 text-[var(--color-text-tertiary)]/30 mx-auto mb-2" />
                                    <p className="text-xs text-[var(--color-text-tertiary)]">{t('dashboard.noTrends')}</p>
                                </div>
                            )}
                            {data.trends.slice(0, 8).map((tr, i) => (
                                <div key={i} className="flex items-center gap-2.5 group">
                                    <span className={`text-[10px] font-bold w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${i < 3 ? 'bg-orange-500/10 text-orange-600' : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)]'}`}>
                                        {i + 1}
                                    </span>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-medium text-[var(--color-text-primary)] truncate group-hover:text-[var(--color-ai-accent)] transition-colors">{t(`topic.${tr.topic}`, tr.topic)}</span>
                                            <span className="text-[10px] text-[var(--color-text-tertiary)] shrink-0 tabular-nums">{tr.article_count} {t('dashboard.articles')}</span>
                                        </div>
                                        <div className="mt-1 h-1 rounded-full bg-[var(--color-surface)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full transition-all duration-500"
                                                style={{ width: `${Math.min((tr.score / (data.trends[0]?.score || 1)) * 100, 100)}%`, background: 'linear-gradient(to right, #f97316, #fb923c)' }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Skill Usage */}
                    <div className="rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-5" style={{ boxShadow: 'var(--shadow-card)' }}>
                        <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-4 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-500/10 flex items-center justify-center">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                            </div>
                            {t('dashboard.skillUsage')}
                        </h3>
                        <div className="space-y-3">
                            {data.agent.skill_usage.length === 0 && (
                                <div className="py-6 text-center">
                                    <Bot className="w-8 h-8 text-[var(--color-text-tertiary)]/30 mx-auto mb-2" />
                                    <p className="text-xs text-[var(--color-text-tertiary)]">{t('dashboard.noSkillUsage')}</p>
                                </div>
                            )}
                            {data.agent.skill_usage.map((su) => (
                                <div key={su.skill} className="flex items-center gap-2.5">
                                    <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${SKILL_COLORS[su.skill] || '#6366f1'}15`, color: SKILL_COLORS[su.skill] || '#6366f1' }}>
                                        {SKILL_ICONS[su.skill] || SKILL_ICONS.general}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-medium text-[var(--color-text-primary)]">
                                                {t(`agent.skill.${su.skill}`, su.skill)}
                                            </span>
                                            <span className="text-[10px] text-[var(--color-text-tertiary)] tabular-nums">
                                                {su.count} ({Math.round((su.count / totalSkillUse) * 100)}%)
                                            </span>
                                        </div>
                                        <div className="mt-1 h-1.5 rounded-full bg-[var(--color-surface)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full transition-all duration-500"
                                                style={{
                                                    width: `${(su.count / totalSkillUse) * 100}%`,
                                                    backgroundColor: SKILL_COLORS[su.skill] || '#6366f1',
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Your Top Topics */}
                    <div className="rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-5" style={{ boxShadow: 'var(--shadow-card)' }}>
                        <h3 className="text-sm font-semibold text-[var(--color-text-primary)] mb-4 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-blue-500/10 flex items-center justify-center">
                                <BookOpen className="w-3.5 h-3.5 text-blue-500" />
                            </div>
                            {t('dashboard.yourTopics')}
                        </h3>
                        <div className="space-y-2.5">
                            {data.reading.top_topics.length === 0 && (
                                <div className="py-6 text-center">
                                    <BookOpen className="w-8 h-8 text-[var(--color-text-tertiary)]/30 mx-auto mb-2" />
                                    <p className="text-xs text-[var(--color-text-tertiary)]">{t('dashboard.noTopics')}</p>
                                </div>
                            )}
                            {data.reading.top_topics.slice(0, 8).map((tp, i) => (
                                <div key={i} className="flex items-center gap-2.5 group">
                                    <span className={`text-[10px] font-bold w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${i < 3 ? 'bg-blue-500/10 text-blue-600' : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)]'}`}>
                                        {i + 1}
                                    </span>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-medium text-[var(--color-text-primary)] truncate group-hover:text-[var(--color-ai-accent)] transition-colors">{t(`topic.${tp.topic}`, tp.topic)}</span>
                                            <span className="text-[10px] text-[var(--color-text-tertiary)] shrink-0 tabular-nums">{tp.count} {t('dashboard.read')}</span>
                                        </div>
                                        <div className="mt-1 h-1 rounded-full bg-[var(--color-surface)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full transition-all duration-500"
                                                style={{ width: `${Math.min((tp.count / (data.reading.top_topics[0]?.count || 1)) * 100, 100)}%`, background: 'linear-gradient(to right, #3b82f6, #60a5fa)' }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

function StatCard({ icon, label, value, accent, change }: { icon: React.ReactNode; label: string; value: number; accent: string; change?: string }) {
    const colors: Record<string, { bg: string; text: string; gradient: string }> = {
        blue: { bg: 'bg-blue-500/10', text: 'text-blue-500', gradient: 'from-blue-500/8 to-transparent' },
        green: { bg: 'bg-green-500/10', text: 'text-green-500', gradient: 'from-green-500/8 to-transparent' },
        purple: { bg: 'bg-purple-500/10', text: 'text-purple-500', gradient: 'from-purple-500/8 to-transparent' },
        orange: { bg: 'bg-orange-500/10', text: 'text-orange-500', gradient: 'from-orange-500/8 to-transparent' },
    }
    const c = colors[accent] || colors.blue
    return (
        <div className="relative rounded-2xl border border-[var(--color-border)]/60 bg-[var(--color-surface-card)] p-4 overflow-hidden group hover:border-[var(--color-border-hover)] transition-colors" style={{ boxShadow: 'var(--shadow-card)' }}>
            <div className={`absolute inset-0 bg-gradient-to-br ${c.gradient} opacity-0 group-hover:opacity-100 transition-opacity`} />
            <div className="relative">
                <div className={`w-9 h-9 rounded-xl ${c.bg} ${c.text} flex items-center justify-center mb-3`}>
                    {icon}
                </div>
                <p className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight tabular-nums">
                    {value.toLocaleString()}
                </p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{label}</p>
                {change && (
                    <p className="text-[10px] text-[var(--color-trust-high)] mt-1.5 flex items-center gap-0.5">
                        <ArrowUpRight className="w-3 h-3" />
                        {change}
                    </p>
                )}
            </div>
        </div>
    )
}
