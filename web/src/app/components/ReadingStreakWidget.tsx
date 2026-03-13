import { useState, useEffect } from 'react'
import { Flame, Trophy, Zap, ChevronDown, ChevronUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface ReadingStreakData {
    current_streak: number
    longest_streak: number
    articles_today: number
    total_articles_read: number
    level: number
    level_name: string
    next_level_at: number
    weekly_activity: number[] // 7 values (Mon-Sun), each = articles read
}

interface ReadingStreakWidgetProps {
    data: ReadingStreakData | null
}

const LEVEL_NAMES = ['Newcomer', 'Explorer', 'Reader', 'Scholar', 'Expert', 'Sage', 'Oracle']

export function computeReadingLevel(totalRead: number): { level: number; name: string; nextAt: number } {
    const thresholds = [0, 10, 50, 150, 500, 1500, 5000]
    let level = 0
    for (let i = thresholds.length - 1; i >= 0; i--) {
        if (totalRead >= thresholds[i]) { level = i; break }
    }
    const nextAt = level < thresholds.length - 1 ? thresholds[level + 1] : thresholds[thresholds.length - 1]
    return { level, name: LEVEL_NAMES[level] || 'Master', nextAt }
}

export default function ReadingStreakWidget({ data }: ReadingStreakWidgetProps) {
    const { t } = useTranslation()
    const [expanded, setExpanded] = useState(false)

    if (!data) return null

    const { level, name: levelName, nextAt } = computeReadingLevel(data.total_articles_read)
    const progress = nextAt > 0 ? Math.min((data.total_articles_read / nextAt) * 100, 100) : 100
    const dayLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
    const maxWeekly = Math.max(...data.weekly_activity, 1)

    return (
        <div className="mb-5 bg-gradient-to-br from-[var(--color-ai-accent)]/4 to-transparent border border-[var(--color-ai-accent)]/15 rounded-2xl overflow-hidden">
            <button
                onClick={() => setExpanded(!expanded)}
                className="w-full flex items-center justify-between px-5 py-3 text-left"
            >
                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                        <Flame className={`w-5 h-5 ${data.current_streak > 0 ? 'text-orange-500' : 'text-[var(--color-text-tertiary)]'}`} />
                        <span className="text-lg font-bold text-[var(--color-text-primary)]">
                            {data.current_streak}
                        </span>
                        <span className="text-xs text-[var(--color-text-tertiary)]">
                            {t('feed.streak.days')}
                        </span>
                    </div>
                    <div className="h-4 w-px bg-[var(--color-border)]" />
                    <div className="flex items-center gap-1">
                        <Trophy className="w-3.5 h-3.5 text-[var(--color-trust-mid)]" />
                        <span className="text-xs font-medium text-[var(--color-text-secondary)]">
                            {t(`feed.streak.level.${levelName.toLowerCase()}`, levelName)}
                        </span>
                    </div>
                </div>
                {expanded ? (
                    <ChevronUp className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                )}
            </button>

            {expanded && (
                <div className="px-5 pb-4 space-y-4">
                    {/* Level progress */}
                    <div>
                        <div className="flex items-center justify-between text-xs text-[var(--color-text-tertiary)] mb-1">
                            <span>{data.total_articles_read} {t('feed.streak.articlesRead')}</span>
                            <span>{nextAt} {t('feed.streak.nextLevel')}</span>
                        </div>
                        <div className="w-full h-2 bg-[var(--color-surface)] rounded-full overflow-hidden">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-[var(--color-ai-accent)] to-[var(--color-trust-high)] transition-all duration-500"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                    </div>

                    {/* Weekly activity heatmap */}
                    <div>
                        <p className="text-[11px] font-medium text-[var(--color-text-tertiary)] uppercase tracking-wider mb-2">
                            {t('feed.streak.thisWeek')}
                        </p>
                        <div className="flex items-end gap-1.5">
                            {data.weekly_activity.map((count, i) => {
                                const height = Math.max(count / maxWeekly, 0.1) * 32
                                const isToday = i === new Date().getDay() - 1 || (new Date().getDay() === 0 && i === 6)
                                return (
                                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                                        <div
                                            className={`w-full rounded-t-md transition-all ${isToday
                                                    ? 'bg-[var(--color-ai-accent)]'
                                                    : count > 0
                                                        ? 'bg-[var(--color-ai-accent)]/40'
                                                        : 'bg-[var(--color-border)]'
                                                }`}
                                            style={{ height: `${height}px` }}
                                            title={`${dayLabels[i]}: ${count} articles`}
                                        />
                                        <span className={`text-[9px] ${isToday ? 'font-bold text-[var(--color-ai-accent)]' : 'text-[var(--color-text-tertiary)]'}`}>
                                            {dayLabels[i]}
                                        </span>
                                    </div>
                                )
                            })}
                        </div>
                    </div>

                    {/* Quick stats */}
                    <div className="flex gap-4">
                        <div className="flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-[var(--color-trust-mid)]" />
                            <span className="text-xs text-[var(--color-text-secondary)]">
                                {t('feed.streak.today')}: <strong>{data.articles_today}</strong>
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Trophy className="w-3.5 h-3.5 text-[var(--color-trust-high)]" />
                            <span className="text-xs text-[var(--color-text-secondary)]">
                                {t('feed.streak.best')}: <strong>{data.longest_streak}</strong> {t('feed.streak.days')}
                            </span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
