import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type Props = {
    topics: string[]
    selected: Set<string>
    topicEmojis: Record<string, string>
    onToggle: (topic: string) => void
}

export default function OnboardingIntentStep({ topics, selected, topicEmojis, onToggle }: Props) {
    const { t } = useTranslation()

    return (
        <>
            {selected.size > 0 && (
                <p className="text-xs font-medium text-[var(--color-ai-accent)] mt-2 mb-4 text-center">
                    ✓ {t('onboarding.topicsSelected', { count: selected.size })}
                </p>
            )}

            <div className="flex flex-wrap justify-center gap-2 mb-8">
                {topics.map((topic) => {
                    const isSelected = selected.has(topic)
                    return (
                        <button
                            key={topic}
                            onClick={() => onToggle(topic)}
                            title={isSelected ? t('onboarding.clickToRemove') : t('onboarding.clickToAdd')}
                            className={`px-3.5 py-2 text-sm font-medium rounded-full border transition-all duration-150 flex items-center gap-1.5 ${isSelected
                                ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm hover:bg-[var(--color-ai-accent)]/80 hover:border-[var(--color-ai-accent)]/80'
                                : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)]'
                                }`}
                        >
                            <span className="text-base leading-none">{topicEmojis[topic]}</span>
                            <span>{t(`topic.${topic}`, topic)}</span>
                            {isSelected && <X className="w-3 h-3 flex-shrink-0 opacity-80" />}
                        </button>
                    )
                })}
            </div>
        </>
    )
}
