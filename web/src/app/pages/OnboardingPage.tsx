import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { completeOnboarding } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import { Newspaper, ArrowRight, Sparkles, Check } from 'lucide-react'

const ALL_TOPICS = [
  'AI', 'Machine Learning', 'Robotics', 'Healthcare', 'Finance',
  'Climate', 'Science', 'Technology', 'Business', 'Education',
  'Security', 'Space', 'Energy', 'Politics', 'Startups',
  'Gaming', 'Cryptocurrency', 'Social Media', 'Cloud Computing',
  'Data Science', 'Mobile', 'Open Source', 'Privacy', 'Sustainability',
]

export default function OnboardingPage() {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [blocked, setBlocked] = useState<Set<string>>(new Set())
  const [step, setStep] = useState<1 | 2>(1)
  const setUser = useAuthStore((s) => s.setUser)
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()

  const toggleTopic = (topic: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(topic)) {
        next.delete(topic)
      } else {
        next.add(topic)
      }
      return next
    })
  }

  const toggleBlocked = (topic: string) => {
    setBlocked((prev) => {
      const next = new Set(prev)
      if (next.has(topic)) {
        next.delete(topic)
      } else {
        next.add(topic)
      }
      return next
    })
  }

  const handleComplete = () => {
    // Optimistic: navigate immediately, save preferences in background
    setUser({ ...user!, onboarding_completed: true })
    navigate('/feeds')
    completeOnboarding({
      preferred_topics: Array.from(selected),
      blocked_topics: Array.from(blocked),
    })
      .then((updatedUser) => setUser({ ...user!, ...updatedUser, onboarding_completed: true }))
      .catch(() => { })
  }

  const remainingTopics = ALL_TOPICS.filter((t) => !selected.has(t))

  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex items-center justify-center p-4">
      <div className="max-w-lg w-full">
        {/* Logo */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-10 h-10 rounded-xl bg-[var(--color-ai-accent)] flex items-center justify-center">
            <Newspaper className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl text-[var(--color-text-primary)] tracking-tight">
            Duki<span className="text-[var(--color-ai-accent)]">News</span>
          </span>
        </div>

        {/* Step indicator */}
        <div className="flex items-center justify-center gap-2 mb-8">
          <div className={`w-8 h-1 rounded-full ${step >= 1 ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`} />
          <div className={`w-8 h-1 rounded-full ${step >= 2 ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`} />
        </div>

        {step === 1 && (
          <div>
            <div className="text-center mb-6">
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.step1Title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.step1Subtitle')}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2 mb-8">
              {ALL_TOPICS.map((topic) => {
                const isSelected = selected.has(topic)
                return (
                  <button
                    key={topic}
                    onClick={() => toggleTopic(topic)}
                    className={`px-4 py-2 text-sm font-medium rounded-full border transition-all duration-150 ${isSelected
                      ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)]'
                      : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)]'
                      }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 inline mr-1" />}
                    {topic}
                  </button>
                )
              })}
            </div>

            <div className="flex justify-between items-center">
              <button
                onClick={() => { handleComplete() }}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]"
              >
                {t('onboarding.skip')}
              </button>
              <button
                onClick={() => setStep(2)}
                disabled={selected.size < 1}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40 transition-colors"
              >
                {t('onboarding.next')} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <div className="text-center mb-6">
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.step2Title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.step2Subtitle')}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2 mb-8">
              {remainingTopics.map((topic) => {
                const isBlocked = blocked.has(topic)
                return (
                  <button
                    key={topic}
                    onClick={() => toggleBlocked(topic)}
                    className={`px-4 py-2 text-sm font-medium rounded-full border transition-all duration-150 ${isBlocked
                      ? 'bg-[var(--color-trust-low)]/10 text-[var(--color-trust-low)] border-[var(--color-trust-low)]'
                      : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-trust-low)] hover:text-[var(--color-trust-low)]'
                      }`}
                  >
                    {topic}
                  </button>
                )
              })}
            </div>

            <div className="flex justify-between items-center">
              <button
                onClick={() => setStep(1)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={handleComplete}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors">
                <Sparkles className="w-4 h-4" /> {t('onboarding.getStarted')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
