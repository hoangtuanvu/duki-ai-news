import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { completeOnboarding, createSource } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import {
  Newspaper, ArrowRight, Sparkles, Check, X,
  Eye, Shield, BookMarked, Zap, MessageSquare, Plus, Globe,
  TrendingUp, Bot,
} from 'lucide-react'

const STEP_COUNT = 5

const ALL_TOPICS = [
  'AI', 'Machine Learning', 'Robotics', 'Healthcare', 'Finance',
  'Climate', 'Science', 'Technology', 'Business', 'Education',
  'Security', 'Space', 'Energy', 'Politics', 'Startups',
  'Gaming', 'Cryptocurrency', 'Social Media', 'Cloud Computing',
  'Data Science', 'Mobile', 'Open Source', 'Privacy', 'Sustainability',
]

const TOPIC_EMOJIS: Record<string, string> = {
  'AI': '🤖', 'Machine Learning': '🧠', 'Robotics': '🦾', 'Healthcare': '🏥',
  'Finance': '💰', 'Climate': '🌍', 'Science': '🔬', 'Technology': '💻',
  'Business': '📊', 'Education': '📚', 'Security': '🔒', 'Space': '🚀',
  'Energy': '⚡', 'Politics': '🏛️', 'Startups': '🌱', 'Gaming': '🎮',
  'Cryptocurrency': '₿', 'Social Media': '📱', 'Cloud Computing': '☁️',
  'Data Science': '📈', 'Mobile': '📲', 'Open Source': '🔓', 'Privacy': '🛡️',
  'Sustainability': '♻️',
}

const SUGGESTED_SOURCES = [
  { name: 'TechCrunch', url: 'https://techcrunch.com', emoji: '💻' },
  { name: 'BBC News', url: 'https://www.bbc.com/news', emoji: '🌍' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com', emoji: '🔶' },
  { name: 'Reuters', url: 'https://www.reuters.com', emoji: '📰' },
  { name: 'The Verge', url: 'https://www.theverge.com', emoji: '🔷' },
]

const FEATURE_LIST = [
  { key: 'unseenFeed', Icon: Eye, color: 'text-blue-400', bg: 'bg-blue-400/10' },
  { key: 'multiAngle', Icon: Sparkles, color: 'text-purple-400', bg: 'bg-purple-400/10' },
  { key: 'trustScore', Icon: Shield, color: 'text-green-400', bg: 'bg-green-400/10' },
  { key: 'trends', Icon: TrendingUp, color: 'text-orange-400', bg: 'bg-orange-400/10' },
  { key: 'aiAgent', Icon: Bot, color: 'text-[var(--color-ai-accent)]', bg: 'bg-[var(--color-ai-accent)]/10' },
  { key: 'bookmarks', Icon: BookMarked, color: 'text-yellow-400', bg: 'bg-yellow-400/10' },
  { key: 'qa', Icon: MessageSquare, color: 'text-orange-400', bg: 'bg-orange-400/10' },
  { key: 'newsforge', Icon: Zap, color: 'text-red-400', bg: 'bg-red-400/10' },
] as const

export default function OnboardingPage() {
  const { t } = useTranslation()
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [blocked, setBlocked] = useState<Set<string>>(new Set())
  const [sourceUrl, setSourceUrl] = useState('')
  const [addingSource, setAddingSource] = useState(false)
  const [addedSources, setAddedSources] = useState<Set<string>>(new Set())
  const [sourceError, setSourceError] = useState<string | null>(null)
  const [completing, setCompleting] = useState(false)
  const setUser = useAuthStore((s) => s.setUser)
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()

  const toggleTopic = (topic: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(topic)) next.delete(topic)
      else next.add(topic)
      return next
    })
  }

  const toggleBlocked = (topic: string) => {
    setBlocked((prev) => {
      const next = new Set(prev)
      if (next.has(topic)) next.delete(topic)
      else next.add(topic)
      return next
    })
  }

  const handleAddSource = async (url: string) => {
    if (addedSources.has(url) || addingSource) return
    setSourceError(null)
    setAddingSource(true)
    try {
      await createSource(url)
      setAddedSources((prev) => new Set([...prev, url]))
      setSourceUrl('')
    } catch (err: any) {
      setSourceError(err?.message ?? t('common.error'))
    } finally {
      setAddingSource(false)
    }
  }

  const handleComplete = async () => {
    if (completing) return
    setCompleting(true)
    const initialTopics = Array.from(selected)
    try {
      const updatedUser = await completeOnboarding({
        preferred_topics: initialTopics,
        blocked_topics: Array.from(blocked),
      })
      setUser({ ...user!, ...updatedUser, onboarding_completed: true })
    } catch {
      setUser({ ...user!, onboarding_completed: true })
    }
    navigate('/feeds', { state: { initialTopics } })
  }

  const remainingTopics = ALL_TOPICS.filter((topic) => !selected.has(topic))
  const firstName = user?.name?.split(' ')[0] || ''

  // Step progress bar (only shown from step 2 onwards)
  const ProgressBar = () => (
    <div className="flex items-center justify-center gap-1.5 mb-8">
      {Array.from({ length: STEP_COUNT }, (_, i) => (
        <div
          key={i}
          className={`h-1 rounded-full transition-all duration-300 ${i + 1 < step
            ? 'bg-[var(--color-ai-accent)] w-8'
            : i + 1 === step
              ? 'bg-[var(--color-ai-accent)] w-10'
              : 'bg-[var(--color-border)] w-5'
            }`}
        />
      ))}
    </div>
  )

  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex flex-col items-center justify-start pt-12 pb-16 px-4">
      <div className="max-w-lg w-full">

        {/* Logo */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-9 h-9 rounded-xl bg-[var(--color-ai-accent)] flex items-center justify-center">
            <Newspaper className="w-4 h-4 text-white" />
          </div>
          <span className="font-bold text-lg text-[var(--color-text-primary)] tracking-tight">
            Duki<span className="text-[var(--color-ai-accent)]">News</span>
          </span>
        </div>

        {/* Progress bar (not on welcome or done) */}
        {step >= 2 && step <= 4 && <ProgressBar />}

        {/* ── STEP 1: Welcome ──────────────────────────────────── */}
        {step === 1 && (
          <div className="text-center">
            <div className="w-20 h-20 rounded-2xl bg-[var(--color-ai-accent)]/10 border border-[var(--color-ai-accent)]/20 flex items-center justify-center mx-auto mb-6">
              <Sparkles className="w-10 h-10 text-[var(--color-ai-accent)]" />
            </div>
            <h1 className="text-3xl font-bold text-[var(--color-text-primary)] mb-2">
              {firstName
                ? t('onboarding.welcome.titleName', { name: firstName })
                : t('onboarding.welcome.title')}
            </h1>
            <p className="text-base text-[var(--color-text-secondary)] mb-8 max-w-sm mx-auto leading-relaxed">
              {t('onboarding.welcome.subtitle')}
            </p>

            {/* Value pillars */}
            <div className="flex flex-col gap-3 mb-8 text-left">
              {[
                { Icon: Eye, color: 'text-blue-400', bg: 'bg-blue-400/10 border-blue-400/20', key: 'unseenFeed' },
                { Icon: Sparkles, color: 'text-purple-400', bg: 'bg-purple-400/10 border-purple-400/20', key: 'multiAngle' },
                { Icon: Shield, color: 'text-green-400', bg: 'bg-green-400/10 border-green-400/20', key: 'trustScore' },
              ].map(({ Icon, color, bg, key }) => (
                <div
                  key={key}
                  className={`flex items-start gap-3 p-4 rounded-xl border ${bg}`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${bg}`}>
                    <Icon className={`w-4 h-4 ${color}`} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                      {t(`onboarding.feature.${key}.title`)}
                    </p>
                    <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">
                      {t(`onboarding.feature.${key}.desc`)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => setStep(2)}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors shadow-sm"
            >
              {t('onboarding.welcome.cta')} <ArrowRight className="w-4 h-4" />
            </button>
            <p className="text-xs text-[var(--color-text-tertiary)] mt-3">
              {t('onboarding.welcome.eta')}
            </p>
          </div>
        )}

        {/* ── STEP 2: Pick Topics ──────────────────────────────── */}
        {step === 2 && (
          <div>
            <div className="text-center mb-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--color-ai-accent)] mb-2">
                {t('onboarding.stepLabel', { current: 1, total: 4 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.step1Title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.step1Subtitle')}
              </p>
              {selected.size > 0 && (
                <p className="text-xs font-medium text-[var(--color-ai-accent)] mt-2">
                  ✓ {t('onboarding.topicsSelected', { count: selected.size })}
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-2 mb-8">
              {ALL_TOPICS.map((topic) => {
                const isSelected = selected.has(topic)
                return (
                  <button
                    key={topic}
                    onClick={() => toggleTopic(topic)}
                    title={isSelected ? t('onboarding.clickToRemove') : t('onboarding.clickToAdd')}
                    className={`px-3.5 py-2 text-sm font-medium rounded-full border transition-all duration-150 flex items-center gap-1.5 ${isSelected
                      ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm hover:bg-[var(--color-ai-accent)]/80 hover:border-[var(--color-ai-accent)]/80'
                      : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)]'
                      }`}
                  >
                    <span className="text-base leading-none">{TOPIC_EMOJIS[topic]}</span>
                    <span>{t(`topic.${topic}`, topic)}</span>
                    {isSelected && <X className="w-3 h-3 flex-shrink-0 opacity-80" />}
                  </button>
                )
              })}
            </div>

            <div className="flex justify-between items-center">
              <button
                onClick={() => setStep(1)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => setStep(3)}
                disabled={selected.size < 1}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40 transition-colors"
              >
                {t('onboarding.next')} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Block Topics ─────────────────────────────── */}
        {step === 3 && (
          <div>
            <div className="text-center mb-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--color-ai-accent)] mb-2">
                {t('onboarding.stepLabel', { current: 2, total: 4 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.step2Title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.step2Subtitle')}
              </p>
              {blocked.size > 0 && (
                <p className="text-xs font-medium text-red-400 mt-2">
                  🚫 {t('onboarding.topicsBlocked', { count: blocked.size })}
                </p>
              )}
            </div>

            {remainingTopics.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-2 mb-8">
                {remainingTopics.map((topic) => {
                  const isBlocked = blocked.has(topic)
                  return (
                    <button
                      key={topic}
                      onClick={() => toggleBlocked(topic)}
                      className={`px-3.5 py-2 text-sm font-medium rounded-full border transition-all duration-150 flex items-center gap-1.5 ${isBlocked
                        ? 'bg-red-500/10 text-red-400 border-red-400/40'
                        : 'bg-[var(--color-surface-card)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-red-400/40 hover:text-red-400'
                        }`}
                    >
                      <span className="text-base leading-none">{TOPIC_EMOJIS[topic]}</span>
                      <span>{t(`topic.${topic}`, topic)}</span>
                      {isBlocked && <X className="w-3 h-3 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="text-center py-10 mb-8 text-[var(--color-text-tertiary)]">
                <p className="text-sm">{t('onboarding.allTopicsSelected')}</p>
              </div>
            )}

            <div className="flex justify-between items-center">
              <button
                onClick={() => setStep(2)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                {t('onboarding.next')} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 4: Add First Source ─────────────────────────── */}
        {step === 4 && (
          <div>
            <div className="text-center mb-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--color-ai-accent)] mb-2">
                {t('onboarding.stepLabel', { current: 3, total: 4 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.source.title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.source.subtitle')}
              </p>
            </div>

            {/* Suggested sources */}
            <div className="flex flex-col gap-2 mb-5">
              {SUGGESTED_SOURCES.map((src) => {
                const isAdded = addedSources.has(src.url)
                return (
                  <button
                    key={src.url}
                    onClick={() => handleAddSource(src.url)}
                    disabled={isAdded || addingSource}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl border transition-all ${isAdded
                      ? 'bg-[var(--color-ai-accent)]/10 border-[var(--color-ai-accent)]/30'
                      : 'bg-[var(--color-surface-card)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/50 hover:bg-[var(--color-surface-card)]'
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl">{src.emoji}</span>
                      <div className="text-left">
                        <p className={`text-sm font-medium ${isAdded ? 'text-[var(--color-ai-accent)]' : 'text-[var(--color-text-primary)]'}`}>
                          {src.name}
                        </p>
                        <p className="text-xs text-[var(--color-text-tertiary)]">{src.url}</p>
                      </div>
                    </div>
                    {isAdded ? (
                      <Check className="w-4 h-4 text-[var(--color-ai-accent)] flex-shrink-0" />
                    ) : (
                      <Plus className="w-4 h-4 text-[var(--color-text-tertiary)] flex-shrink-0" />
                    )}
                  </button>
                )
              })}
            </div>

            {/* Custom source URL */}
            <div className="mb-1">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-text-tertiary)]" />
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => { setSourceUrl(e.target.value); setSourceError(null) }}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddSource(sourceUrl.trim())}
                    placeholder={t('onboarding.source.placeholder')}
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] text-[var(--color-text-primary)] placeholder-[var(--color-text-tertiary)] focus:outline-none focus:border-[var(--color-ai-accent)] transition-colors"
                  />
                </div>
                <button
                  onClick={() => handleAddSource(sourceUrl.trim())}
                  disabled={!sourceUrl.trim() || addingSource}
                  className="px-4 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  {addingSource ? '…' : t('onboarding.source.add')}
                </button>
              </div>
              {sourceError && (
                <p className="text-xs text-red-400 mt-1.5 ml-1">{sourceError}</p>
              )}
              {addedSources.size > 0 && (
                <p className="text-xs text-[var(--color-ai-accent)] mt-1.5 ml-1">
                  ✓ {t('onboarding.source.added', { count: addedSources.size })}
                </p>
              )}
            </div>

            <div className="flex justify-between items-center mt-6">
              <button
                onClick={() => setStep(3)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => setStep(5)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                {addedSources.size > 0 ? t('onboarding.next') : t('onboarding.skip')}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 5: All Set ──────────────────────────────────── */}
        {step === 5 && (
          <div className="text-center">
            <div className="w-20 h-20 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center mx-auto mb-6">
              <span className="text-4xl">🎉</span>
            </div>
            <h1 className="text-3xl font-bold text-[var(--color-text-primary)] mb-2">
              {t('onboarding.done.title')}
            </h1>
            <p className="text-base text-[var(--color-text-secondary)] mb-8 max-w-sm mx-auto leading-relaxed">
              {t('onboarding.done.subtitle')}
            </p>

            {/* Feature grid */}
            <div className="grid grid-cols-2 gap-3 mb-8 text-left">
              {FEATURE_LIST.map(({ key, Icon, color, bg }) => (
                <div
                  key={key}
                  className="p-3.5 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]"
                >
                  <div className={`w-8 h-8 rounded-lg ${bg} flex items-center justify-center mb-2.5`}>
                    <Icon className={`w-4 h-4 ${color}`} />
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)] leading-tight">
                    {t(`onboarding.feature.${key}.title`)}
                  </p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-1 leading-relaxed">
                    {t(`onboarding.feature.${key}.short`)}
                  </p>
                </div>
              ))}
            </div>

            {/* Setup summary */}
            <div className="flex flex-wrap justify-center gap-2 mb-6">
              {selected.size > 0 && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--color-ai-accent)]/10 text-xs font-medium text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20">
                  <Check className="w-3 h-3" />
                  {t('onboarding.done.topics', { count: selected.size })}
                </span>
              )}
              {blocked.size > 0 && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-red-500/10 text-xs font-medium text-red-400 border border-red-400/20">
                  <X className="w-3 h-3" />
                  {t('onboarding.done.blocked', { count: blocked.size })}
                </span>
              )}
              {addedSources.size > 0 && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-green-500/10 text-xs font-medium text-green-400 border border-green-400/20">
                  <Globe className="w-3 h-3" />
                  {t('onboarding.done.sources', { count: addedSources.size })}
                </span>
              )}
            </div>

            <button
              onClick={handleComplete}
              disabled={completing}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-70 transition-colors shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              {t('onboarding.done.cta')}
            </button>
          </div>
        )}

      </div>
    </div>
  )
}
