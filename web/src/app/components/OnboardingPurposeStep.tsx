import { useTranslation } from 'react-i18next'

export type OnboardingPurpose =
    | 'daily_work'
    | 'investing'
    | 'research'
    | 'learning'
    | 'startup_ideas'

type Props = {
    purpose: OnboardingPurpose
    onPurposeChange: (purpose: OnboardingPurpose) => void
    timeBudgetMinutes: number
    onTimeBudgetChange: (minutes: number) => void
}

const PURPOSE_OPTIONS: OnboardingPurpose[] = [
    'daily_work',
    'investing',
    'research',
    'learning',
    'startup_ideas',
]

const TIME_OPTIONS = [5, 10, 15, 20]

export default function OnboardingPurposeStep({
    purpose,
    onPurposeChange,
    timeBudgetMinutes,
    onTimeBudgetChange,
}: Props) {
    const { t } = useTranslation()

    return (
        <div className="space-y-5 mb-8">
            <div className="grid grid-cols-1 gap-2">
                {PURPOSE_OPTIONS.map((option) => {
                    const selected = purpose === option
                    return (
                        <button
                            key={option}
                            onClick={() => onPurposeChange(option)}
                            className={`w-full text-left px-4 py-3 rounded-xl border transition-all ${selected
                                ? 'border-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                                : 'border-[var(--color-border)] bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)]/50'
                                }`}
                        >
                            <p className="text-sm font-semibold">{t(`onboarding.purpose.option.${option}`)}</p>
                        </button>
                    )
                })}
            </div>

            <div>
                <p className="text-sm text-[var(--color-text-secondary)] mb-2">{t('onboarding.purpose.timeBudgetLabel')}</p>
                <div className="flex flex-wrap gap-2">
                    {TIME_OPTIONS.map((minutes) => {
                        const selected = timeBudgetMinutes == minutes
                        return (
                            <button
                                key={minutes}
                                onClick={() => onTimeBudgetChange(minutes)}
                                className={`px-3 py-1.5 rounded-lg text-sm border transition-all ${selected
                                    ? 'border-[var(--color-ai-accent)] bg-[var(--color-ai-accent)] text-white'
                                    : 'border-[var(--color-border)] bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)]/50'
                                    }`}
                            >
                                {t('onboarding.purpose.timeBudgetOption', { minutes })}
                            </button>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
