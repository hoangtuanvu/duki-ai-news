import { useRef, useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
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

    const scroll = (dir: 'left' | 'right') => {
        const el = scrollRef.current
        if (!el) return
        el.scrollBy({ left: dir === 'left' ? -200 : 200, behavior: 'smooth' })
    }

    if (topics.length === 0) return null

    return (
        <div className="relative group/scroll mb-4">
            {/* Scroll left button */}
            {canScrollLeft && (
                <button
                    onClick={() => scroll('left')}
                    className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-[var(--color-surface-card)] border border-[var(--color-border)] shadow-md flex items-center justify-center text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-all"
                    aria-label={t('topicFilter.scrollLeft')}
                >
                    <ChevronLeft className="w-4 h-4" />
                </button>
            )}

            {/* Topic pills — horizontally scrollable */}
            <div
                ref={scrollRef}
                className="flex items-center gap-2 overflow-x-auto scrollbar-hide py-1 px-1"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
                {/* "All" pill */}
                <button
                    onClick={() => onSelectTopic(null)}
                    className={`shrink-0 px-4 py-2 !text-sm font-medium rounded-full border transition-all duration-150 whitespace-nowrap ${selectedTopic === null
                        ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                        : 'bg-[var(--color-surface-card)] !text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-ai-accent)]'
                        }`}
                >
                    {t('topicFilter.all')}
                </button>

                {topics.map((topic) => (
                    <button
                        key={topic.name}
                        onClick={() => onSelectTopic(selectedTopic === topic.name ? null : topic.name)}
                        className={`shrink-0 px-4 py-2 !text-sm font-medium rounded-full border transition-all duration-150 whitespace-nowrap ${selectedTopic === topic.name
                            ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                            : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:text-[var(--color-ai-accent)]'
                            }`}
                    >
                        {t(`topic.${topic.name}`, topic.name)}
                        {topic.article_count > 0 && (
                            <span className={`ml-1.5 !text-[10px] font-normal ${selectedTopic === topic.name ? 'text-white/70' : 'text-[var(--color-text-tertiary)]'
                                }`}>
                                {topic.article_count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Scroll right button */}
            {canScrollRight && (
                <button
                    onClick={() => scroll('right')}
                    className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-[var(--color-surface-card)] border border-[var(--color-border)] shadow-md flex items-center justify-center text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-all"
                    aria-label={t('topicFilter.scrollRight')}
                >
                    <ChevronRight className="w-4 h-4" />
                </button>
            )}
        </div>
    )
}
