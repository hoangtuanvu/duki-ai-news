import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, completeOnboarding, createSource } from '../../lib/api'
import { FUNNEL_EVENTS, trackFunnelEvent } from '../../lib/analytics'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import OnboardingIntentStep from '../components/OnboardingIntentStep'
import OnboardingPurposeStep, { OnboardingPurpose } from '../components/OnboardingPurposeStep'
import DigestPreviewPanel from '../components/DigestPreviewPanel'
import {
  Newspaper, ArrowRight, Sparkles, Check, X,
  Eye, Shield, BookMarked, Zap, MessageSquare, Plus, Globe,
  TrendingUp, Bot,
} from 'lucide-react'

const STEP_COUNT = 7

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
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [blocked, setBlocked] = useState<Set<string>>(new Set())
  const [sourceUrl, setSourceUrl] = useState('')
  const [addingSource, setAddingSource] = useState(false)
  const [addedSources, setAddedSources] = useState<Set<string>>(new Set())
  const [sourceError, setSourceError] = useState<string | null>(null)
  const [completing, setCompleting] = useState(false)
  const [intentStep, setIntentStep] = useState<'interest' | 'purpose'>('interest')
  const [onboardingPurpose, setOnboardingPurpose] = useState<OnboardingPurpose>('daily_work')
  const [timeBudgetMinutes, setTimeBudgetMinutes] = useState<number>(5)
  const [intentSaving, setIntentSaving] = useState(false)
  const [intentError, setIntentError] = useState<string | null>(null)
  const [activeAngle, setActiveAngle] = useState<'summary' | 'context' | 'implications' | 'debate'>('summary')
  const setUser = useAuthStore((s) => s.setUser)
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()

  useEffect(() => {
    trackFunnelEvent(FUNNEL_EVENTS.SIGNUP_START, { placement: 'onboarding_page_view' })
  }, [])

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

  const handleSaveIntentAndContinue = async () => {
    setIntentError(null)
    setIntentSaving(true)
    try {
      await api('/api/v1/personalization/onboarding-intent', {
        method: 'POST',
        body: JSON.stringify({
          interests: Array.from(selected),
          purpose: onboardingPurpose,
          time_budget_minutes: timeBudgetMinutes,
        }),
      })
      trackFunnelEvent(FUNNEL_EVENTS.ONBOARDING_INTENT_SELECTED, {
        count: selected.size,
      })
      trackFunnelEvent(FUNNEL_EVENTS.ONBOARDING_PURPOSE_SELECTED, {
        purpose: onboardingPurpose,
        time_budget_minutes: timeBudgetMinutes,
      })
      setStep(3)
    } catch (err: any) {
      setIntentError(err?.message ?? t('common.error'))
    } finally {
      setIntentSaving(false)
    }
  }

  const remainingTopics = ALL_TOPICS.filter((topic) => !selected.has(topic))
  const firstName = user?.name?.split(' ')[0] || ''

  // Step progress bar (only shown for steps 2–6, mapping to 5 progress dots)
  const ProgressBar = () => (
    <div className="flex items-center justify-center gap-1.5 mb-8">
      {Array.from({ length: 5 }, (_, i) => {
        const dotIndex = i + 1       // 1–5
        const stepIndex = step - 1  // step 2→1, 3→2, 4→3, 5→4, 6→5
        return (
          <div
            key={i}
            className={`h-1 rounded-full transition-all duration-300 ${dotIndex < stepIndex
              ? 'bg-[var(--color-ai-accent)] w-8'
              : dotIndex === stepIndex
                ? 'bg-[var(--color-ai-accent)] w-10'
                : 'bg-[var(--color-border)] w-5'
              }`}
          />
        )
      })}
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

        {/* Progress bar (steps 2–6) */}
        {step >= 2 && step <= 6 && <ProgressBar />}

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
              onClick={() => {
                trackFunnelEvent(FUNNEL_EVENTS.SIGNUP_START, { placement: 'onboarding_welcome_cta' })
                setStep(2)
              }}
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
                {t('onboarding.stepLabel', { current: 1, total: 5 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {intentStep === 'interest' ? t('onboarding.step1Title') : t('onboarding.purpose.title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {intentStep === 'interest' ? t('onboarding.step1Subtitle') : t('onboarding.purpose.subtitle')}
              </p>
            </div>

            {intentStep === 'interest' ? (
              <OnboardingIntentStep
                topics={ALL_TOPICS}
                selected={selected}
                topicEmojis={TOPIC_EMOJIS}
                onToggle={toggleTopic}
              />
            ) : (
              <>
                <OnboardingPurposeStep
                  purpose={onboardingPurpose}
                  onPurposeChange={setOnboardingPurpose}
                  timeBudgetMinutes={timeBudgetMinutes}
                  onTimeBudgetChange={setTimeBudgetMinutes}
                />
                <DigestPreviewPanel
                  interests={Array.from(selected)}
                  purpose={onboardingPurpose}
                />
              </>
            )}

            {intentError && (
              <p className="text-xs text-red-400 mb-4 text-center">{intentError}</p>
            )}

            <div className="flex justify-between items-center">
              <button
                onClick={() => {
                  if (intentStep === 'purpose') {
                    setIntentStep('interest')
                    return
                  }
                  setStep(1)
                }}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => {
                  if (intentStep === 'interest') {
                    setIntentStep('purpose')
                    return
                  }
                  void handleSaveIntentAndContinue()
                }}
                disabled={selected.size < 1 || intentSaving}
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
                {t('onboarding.stepLabel', { current: 2, total: 5 })}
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
                {t('onboarding.stepLabel', { current: 3, total: 5 })}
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

        {/* ── STEP 5: Feed Tour ────────────────────────────────── */}
        {step === 5 && (
          <div>
            <div className="text-center mb-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--color-ai-accent)] mb-2">
                {t('onboarding.stepLabel', { current: 4, total: 5 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.tour.feed.title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.tour.feed.subtitle')}
              </p>
            </div>

            {/* Mock article card — interactive */}
            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] overflow-hidden mb-5 shadow-sm">
              <div className="flex items-center justify-between px-4 pt-4 pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-400 text-xs font-semibold uppercase tracking-wide">AI</span>
                  <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-green-500/10 border border-green-500/20">
                    <Shield className="w-3 h-3 text-green-400" />
                    <span className="text-xs font-bold text-green-400">94%</span>
                  </div>
                </div>
                <span className="text-xs font-bold tracking-widest text-[var(--color-ai-accent)] uppercase">UNSEEN</span>
              </div>
              <div className="px-4 pb-4">
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)] leading-snug mb-3">
                  OpenAI cuts enterprise API pricing by 40% — the AI pricing war begins
                </h3>
                {/* Interactive angle tabs */}
                <div className="flex gap-1 mb-3 flex-wrap">
                  {(['summary', 'context', 'implications', 'debate'] as const).map((angle) => (
                    <button
                      key={angle}
                      onClick={() => setActiveAngle(angle)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all capitalize cursor-pointer ${activeAngle === angle
                        ? 'bg-[var(--color-ai-accent)] text-white shadow-sm'
                        : 'bg-[var(--color-surface)] text-[var(--color-text-tertiary)] border border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/50'
                        }`}
                    >
                      {t(`onboarding.tour.angle.${angle}`)}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed mb-3 min-h-[2.75rem] transition-all">
                  {t(`onboarding.tour.angle.${activeAngle}.content`)}
                </p>
                <div className="flex items-center gap-2 text-xs text-[var(--color-text-tertiary)]">
                  <span className="w-4 h-4 rounded-full bg-red-500/20 flex items-center justify-center text-xs font-bold text-red-400 flex-shrink-0">R</span>
                  <span>Reuters · 2h ago</span>
                </div>
              </div>
            </div>

            {/* Annotated callouts */}
            <div className="flex flex-col gap-2 mb-6">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-green-500/5 border border-green-500/10">
                <div className="w-6 h-6 rounded-full bg-green-500/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-3 h-3 text-green-400" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                    {t('onboarding.tour.feed.callout1.title')}
                  </p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">
                    {t('onboarding.tour.feed.callout1.desc')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-[var(--color-ai-accent)]/5 border border-[var(--color-ai-accent)]/10">
                <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Sparkles className="w-3 h-3 text-[var(--color-ai-accent)]" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                    {t('onboarding.tour.feed.callout2.title')}
                  </p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">
                    {t('onboarding.tour.feed.callout2.desc')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-blue-500/5 border border-blue-500/10">
                <div className="w-6 h-6 rounded-full bg-blue-500/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Eye className="w-3 h-3 text-blue-400" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                    {t('onboarding.tour.feed.callout3.title')}
                  </p>
                  <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">
                    {t('onboarding.tour.feed.callout3.desc')}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-between items-center">
              <button
                onClick={() => setStep(4)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => setStep(6)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                {t('onboarding.next')} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 6: AI Agent Tour ─────────────────────────────── */}
        {step === 6 && (
          <div>
            <div className="text-center mb-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--color-ai-accent)] mb-2">
                {t('onboarding.stepLabel', { current: 5, total: 5 })}
              </p>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('onboarding.tour.agent.title')}
              </h1>
              <p className="text-sm text-[var(--color-text-tertiary)]">
                {t('onboarding.tour.agent.subtitle')}
              </p>
            </div>

            {/* Mock chat conversation */}
            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-4 mb-4">
              {/* User message */}
              <div className="flex justify-end mb-3">
                <div className="max-w-[78%] px-3.5 py-2.5 rounded-2xl rounded-br-sm bg-[var(--color-ai-accent)] text-white text-xs leading-relaxed">
                  {t('onboarding.tour.agent.mockQuestion')}
                </div>
              </div>
              {/* AI response */}
              <div className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-[var(--color-ai-accent)]/10 border border-[var(--color-ai-accent)]/20 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 mb-2 px-2 py-0.5 rounded-full bg-[var(--color-ai-accent)]/10 border border-[var(--color-ai-accent)]/20">
                    <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]" />
                    <span className="text-xs font-semibold text-[var(--color-ai-accent)]">
                      {t('onboarding.tour.agent.mockBadge')}
                    </span>
                  </div>
                  <ul className="text-xs text-[var(--color-text-secondary)] space-y-1.5 leading-relaxed">
                    {([
                      t('onboarding.tour.agent.mockBullet1'),
                      t('onboarding.tour.agent.mockBullet2'),
                      t('onboarding.tour.agent.mockBullet3'),
                    ] as string[]).map((bullet, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-[var(--color-ai-accent)] flex-shrink-0 mt-0.5">•</span>
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center gap-1.5 mt-2.5 pt-2.5 border-t border-[var(--color-border)]">
                    <span className="text-xs text-[var(--color-text-tertiary)]">
                      {t('onboarding.tour.agent.sources')}:
                    </span>
                    {(['FT', 'Reuters', 'Bloomberg'] as string[]).map((s) => (
                      <span key={s} className="text-xs px-1.5 py-0.5 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-tertiary)]">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Also discover section */}
            <p className="text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-widest mb-2 text-center">
              {t('onboarding.tour.agent.alsoDiscover')}
            </p>
            <div className="grid grid-cols-3 gap-2 mb-6">
              {([
                { Icon: TrendingUp, color: 'text-orange-400', bg: 'bg-orange-400/10', key: 'trends' },
                { Icon: Zap, color: 'text-red-400', bg: 'bg-red-400/10', key: 'newsforge' },
                { Icon: BookMarked, color: 'text-yellow-400', bg: 'bg-yellow-400/10', key: 'bookmarks' },
              ] as const).map(({ Icon, color, bg, key }) => (
                <div key={key} className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-[var(--color-surface-card)] border border-[var(--color-border)]">
                  <div className={`w-8 h-8 rounded-lg ${bg} flex items-center justify-center`}>
                    <Icon className={`w-4 h-4 ${color}`} />
                  </div>
                  <p className="text-xs font-medium text-[var(--color-text-secondary)] text-center leading-tight">
                    {t(`onboarding.feature.${key}.title`)}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center">
              <button
                onClick={() => setStep(5)}
                className="text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors"
              >
                {t('onboarding.back')}
              </button>
              <button
                onClick={() => setStep(7)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 transition-colors"
              >
                {t('onboarding.next')} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 7: All Set ──────────────────────────────────── */}
        {step === 7 && (
          <div className="text-center">
            <div className="w-20 h-20 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center mx-auto mb-6">
              <Sparkles className="w-10 h-10 text-green-400" />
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
