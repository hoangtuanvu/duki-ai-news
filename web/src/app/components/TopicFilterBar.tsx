import { useRef, useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

interface TopicFilterBarProps {
    topics: { name: string; article_count: number }[]
    selectedTopic: string | null
    onSelectTopic: (topic: string | null) => void
}

export default function TopicFilterBar({ topics, selectedTopic, onSelectTopic }: TopicFilterBarProps) {
    const { t } = useTranslation()
    const scrollRef = useRef<HTMLDivElement>(null)
    const [canScrollLeft, setCanScrollLeft] = useState(false)
    const [canScrollRight, setCanScrollRight] = useState(false)

    const checkScroll = () => {
        const el = scrollRef.current
        if (!el) return
        setCanScrollLeft(el.scrollLeft > 4)
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    }

    useEffect(() => {
        checkScroll()
        const el = scrollRef.current
        if (el) el.addEventListener('scroll', checkScroll, { passive: true })
        window.addEventListener('resize', checkScroll)
        return () => {
            el?.removeEventListener('scroll', checkScroll)
            window.removeEventListener('resize', checkScroll)
        }
    }, [topics])

    if (topics.length === 0) return null

    return (
        <div className="relative mb-4">
            {/* Gradient fade — left edge */}
            {canScrollLeft && (
                <div
                    className="absolute left-0 top-0 bottom-0 w-10 z-10 pointer-events-none"
                    style={{ background: 'linear-gradient(to right, var(--color-surface-card), transparent)' }}
                />
            )}

            {/* Topic pills — horizontally scrollable */}
            <div
                ref={scrollRef}
                className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1 px-1"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
                {/* "All" pill */}
                <button
                    onClick={() => onSelectTopic(null)}
                    className={`shrink-0 px-3.5 py-1.5 !text-[13px] font-semibold rounded-full border transition-all duration-200 whitespace-nowrap active:scale-95 ${selectedTopic === null
                        ? 'text-white border-transparent shadow-sm'
                        : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/50 hover:text-[var(--color-ai-accent)] hover:-translate-y-px'
                        }`}
                    style={selectedTopic === null ? {
                        background: 'linear-gradient(135deg, var(--color-ai-accent), color-mix(in srgb, var(--color-ai-accent) 80%, #7c3aed))',
                        boxShadow: '0 2px 8px -2px rgba(99,102,241,0.5)',
                    } : undefined}
                >
                    {t('topicFilter.all')}
                </button>

                {topics.map((topic) => {
                    const isActive = selectedTopic === topic.name
                    return (
                        <button
                            key={topic.name}
                            onClick={() => onSelectTopic(isActive ? null : topic.name)}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium rounded-full border transition-all duration-200 whitespace-nowrap active:scale-95 ${isActive
                                ? 'text-white border-transparent shadow-sm'
                                : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/50 hover:text-[var(--color-ai-accent)] hover:-translate-y-px'
                                }`}
                            style={isActive ? {
                                background: 'linear-gradient(135deg, var(--color-ai-accent), color-mix(in srgb, var(--color-ai-accent) 80%, #7c3aed))',
                                boxShadow: '0 2px 8px -2px rgba(99,102,241,0.5)',
                            } : undefined}
                        >
                            {t(`topic.${topic.name}`, { defaultValue: topic.name })}
                            {topic.article_count > 0 && (
                                <span className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-none transition-all ${isActive
                                    ? 'bg-white/25 text-white'
                                    : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)]'
                                    }`}>
                                    {topic.article_count > 99 ? '99+' : topic.article_count}
                                </span>
                            )}
                        </button>
                    )
                })}
            </div>

            {/* Gradient fade — right edge */}
            {canScrollRight && (
                <div
                    className="absolute right-0 top-0 bottom-0 w-10 z-10 pointer-events-none"
                    style={{ background: 'linear-gradient(to left, var(--color-surface-card), transparent)' }}
                />
            )}
        </div>
    )
}
