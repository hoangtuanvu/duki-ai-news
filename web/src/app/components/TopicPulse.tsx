import { useState } from 'react'
import { Activity, ChevronDown, ChevronUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface TopicPulseProps {
    topics: { name: string; article_count: number }[]
    onSelectTopic: (topic: string) => void
}

export default function TopicPulse({ topics, onSelectTopic }: TopicPulseProps) {
    const { t } = useTranslation()
    const [expanded, setExpanded] = useState(false)

    if (topics.length === 0) return null

    const maxCount = Math.max(...topics.map((t) => t.article_count), 1)
    const sorted = [...topics].sort((a, b) => b.article_count - a.article_count)
    const displayed = expanded ? sorted : sorted.slice(0, 8)

    return (
        <div className="mb-5 bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-2xl overflow-hidden">
            <button
                onClick={() => setExpanded(!expanded)}
                className="w-full flex items-center justify-between px-5 py-3 text-left"
            >
                <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[var(--color-ai-accent)]" />
                    <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                        {t('feed.topicPulse')}
                    </span>
                    <span className="text-[10px] text-[var(--color-text-tertiary)] bg-[var(--color-surface)] px-1.5 py-0.5 rounded-md uppercase tracking-wide font-medium">
                        {t('common.live')}
                    </span>
                </div>
                {expanded ? (
                    <ChevronUp className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--color-text-tertiary)]" />
                )}
            </button>

            <div className="px-4 pb-4">
                <div className="flex flex-wrap gap-2">
                    {displayed.map((topic) => {
                        const intensity = topic.article_count / maxCount
                        const size = 0.65 + intensity * 0.45
                        const opacity = 0.4 + intensity * 0.6
                        const shouldPulse = intensity > 0.7

                        return (
                            <button
                                key={topic.name}
                                onClick={() => onSelectTopic(topic.name)}
                                className={`relative inline-flex items-center gap-1 rounded-xl border transition-all duration-200 hover:scale-105 active:scale-95 ${shouldPulse ? 'border-[var(--color-ai-accent)]/40' : 'border-[var(--color-border)]'
                                    }`}
                                style={{
                                    fontSize: `${size}rem`,
                                    padding: `${0.25 + intensity * 0.15}rem ${0.5 + intensity * 0.25}rem`,
                                }}
                                title={`${t(`topic.${topic.name}`, topic.name)}: ${topic.article_count} ${t('streak.articles')}`}
                            >
                                {shouldPulse && (
                                    <span className="absolute inset-0 rounded-xl bg-[var(--color-ai-accent)]/10 animate-pulse" />
                                )}
                                <span
                                    className="relative font-medium text-[var(--color-text-primary)]"
                                    style={{ opacity }}
                                >
                                    {t(`topic.${topic.name}`, topic.name)}
                                </span>
                                <span
                                    className="relative text-[0.7em] font-bold text-[var(--color-ai-accent)]"
                                    style={{ opacity: opacity * 0.8 }}
                                >
                                    {topic.article_count}
                                </span>
                            </button>
                        )
                    })}
                </div>
                {topics.length > 8 && !expanded && (
                    <button
                        onClick={() => setExpanded(true)}
                        className="mt-2 text-xs text-[var(--color-ai-accent)] hover:underline"
                    >
                        +{topics.length - 8} {t('feed.moreTopics')}
                    </button>
                )}
            </div>
        </div>
    )
}
