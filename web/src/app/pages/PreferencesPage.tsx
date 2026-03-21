import { useEffect, useState } from 'react'
import { getPreferences, updatePreferences, getSources, deleteSource, getActivitySummary, getReadingStreak } from '../../lib/api'
import { useTranslation } from 'react-i18next'
import { Settings, Plus, X, Loader2, Shield, Tag, Rss, Check, BarChart2, Zap, TrendingUp, Trash2, Bell, BellOff, Mail } from 'lucide-react'
import ReadingStreakWidget from '../components/ReadingStreakWidget'
import ReadingPreferencesPanel from '../components/ReadingPreferencesPanel'
import InterestProfilerPanel from '../components/InterestProfilerPanel'

interface Preferences {
  preferred_topics: string[]
  blocked_topics: string[]
  preferred_source_ids: string[]
  blocked_source_ids: string[]
  topic_priorities: Record<string, number>
  personalization_enabled: boolean
  min_trust_score: number
  // Email notification preferences
  highlight_keywords: string[]
  email_digest_enabled: boolean
  email_digest_hour: number
  email_breaking_news_enabled: boolean
  email_streak_alerts_enabled: boolean
  email_weekly_report_enabled: boolean
}

interface SourceOption {
  id: string
  name: string | null
  url: string
  is_owner: boolean
}

interface ActivityData {
  period_days: number
  total_articles_read: number
  total_dwell_seconds: number
  top_topics: { topic: string; count: number }[]
  top_sources: { source_id: string; name: string | null; count: number }[]
  following_count: number
  blocked_topics_count: number
  blocked_sources_count: number
  interest_profile_strength: number
}

const SUGGESTED_TOPICS = [
  'AI', 'Machine Learning', 'Robotics', 'Healthcare', 'Finance',
  'Climate', 'Science', 'Technology', 'Business', 'Education',
  'Security', 'Space', 'Energy', 'Politics', 'Startups',
]

export default function PreferencesPage() {
  const { t } = useTranslation()
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [sources, setSources] = useState<SourceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [newTopic, setNewTopic] = useState('')
  const [newBlockedTopic, setNewBlockedTopic] = useState('')
  const [activity, setActivity] = useState<ActivityData | null>(null)
  const [streakData, setStreakData] = useState<any>(null)
  useEffect(() => {
    Promise.all([
      getPreferences(),
      getSources().catch(() => []),
      getActivitySummary(30).catch(() => null),
      getReadingStreak().catch(() => null),
    ]).then(([p, s, a, streak]) => {
      setPrefs({ topic_priorities: {}, ...p })
      setSources(s.map((src: any) => ({ id: src.id, name: src.name, url: src.url, is_owner: src.is_owner ?? false })))
      if (a) setActivity(a)
      if (streak) setStreakData(streak)
    }).finally(() => setLoading(false))
  }, [])

  // Scroll to reading preferences section if navigated via anchor link
  useEffect(() => {
    if (!loading && window.location.hash === '#reading-preferences') {
      setTimeout(() => {
        document.getElementById('reading-preferences')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 100)
    }
  }, [loading])

  const save = async (updates: Partial<Preferences>) => {
    setSaving(true)
    setSaved(false)
    try {
      const updated = await updatePreferences(updates)
      setPrefs(updated)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  const addTopic = (topic: string) => {
    if (!prefs || !topic.trim()) return
    const trimmed = topic.trim()
    if (prefs.preferred_topics.includes(trimmed)) return
    const nextPriorities = { ...(prefs.topic_priorities || {}) }
    if (!nextPriorities[trimmed]) nextPriorities[trimmed] = 2
    save({ preferred_topics: [...prefs.preferred_topics, trimmed], topic_priorities: nextPriorities })
    setNewTopic('')
  }

  const removeTopic = (topic: string) => {
    if (!prefs) return
    const nextPriorities = { ...(prefs.topic_priorities || {}) }
    delete nextPriorities[topic]
    save({ preferred_topics: prefs.preferred_topics.filter((tp) => tp !== topic), topic_priorities: nextPriorities })
  }

  const setTopicPriority = (topic: string, priority: number) => {
    if (!prefs) return
    const nextPriorities = { ...(prefs.topic_priorities || {}), [topic]: priority }
    save({ topic_priorities: nextPriorities })
  }

  const applyInterestKeywords = () => {
    if (!prefs) return
    const priorityMap = prefs.topic_priorities || {}
    const sortedTopics = [...prefs.preferred_topics].sort((a, b) => (priorityMap[b] ?? 2) - (priorityMap[a] ?? 2))
    const keywords = sortedTopics.slice(0, 8)
    save({ highlight_keywords: keywords })
  }

  const addBlockedTopic = (topic: string) => {
    if (!prefs || !topic.trim()) return
    const trimmed = topic.trim()
    if (prefs.blocked_topics.includes(trimmed)) return
    save({ blocked_topics: [...prefs.blocked_topics, trimmed] })
    setNewBlockedTopic('')
  }

  const removeBlockedTopic = (topic: string) => {
    if (!prefs) return
    save({ blocked_topics: prefs.blocked_topics.filter((tp) => tp !== topic) })
  }

  const toggleBlockedSource = (sourceId: string) => {
    if (!prefs) return
    const blocked = prefs.blocked_source_ids.includes(sourceId)
      ? prefs.blocked_source_ids.filter((id) => id !== sourceId)
      : [...prefs.blocked_source_ids, sourceId]
    save({ blocked_source_ids: blocked })
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--color-text-tertiary)]" />
      </div>
    )
  }

  if (!prefs) return null

  const availableSuggestions = SUGGESTED_TOPICS.filter(
    (t) => !prefs.preferred_topics.includes(t) && !prefs.blocked_topics.includes(t)
  )

  const formatDwell = (secs: number) => {
    if (secs < 60) return `${secs}s`
    if (secs < 3600) return `${Math.round(secs / 60)}m`
    return `${(secs / 3600).toFixed(1)}h`
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight flex items-center gap-2">
            <Settings className="w-6 h-6" /> {t('preferences.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mt-1">{t('preferences.subtitle')}</p>
        </div>
        {saved && (
          <span className="text-xs font-medium text-[var(--color-trust-high)] flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> {t('common.saved')}
          </span>
        )}
      </div>

      <div className="space-y-6">

        {/* Reading Preferences — shown first so it's immediately visible */}
        <div id="reading-preferences">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
            <Zap className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.sectionTitle')}
          </h2>
          <ReadingPreferencesPanel />
        </div>

        {/* Reading Activity Summary */}
        {activity && activity.total_articles_read > 0 && (
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
              <BarChart2 className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('preferences.readingActivity')}
              <span className="text-xs font-normal text-[var(--color-text-tertiary)] ml-auto">{t('preferences.lastNDays', { count: activity.period_days })}</span>
            </h2>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{activity.total_articles_read}</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">{t('preferences.articlesRead')}</p>
              </div>
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{formatDwell(activity.total_dwell_seconds)}</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">{t('preferences.readingTime')}</p>
              </div>
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{Math.round(activity.interest_profile_strength * 100)}%</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">{t('preferences.profileStrength')}</p>
              </div>
            </div>
            {activity.top_topics.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">{t('preferences.topTopics')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {activity.top_topics.map(({ topic, count }) => (
                    <span key={topic} className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]">
                      {topic}
                      <span className="text-[10px] opacity-60">{count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {activity.top_sources.length > 0 && (
              <div>
                <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">{t('preferences.mostReadSources')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {activity.top_sources.map(({ source_id, name, count }) => (
                    <span key={source_id} className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-[var(--color-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)]">
                      {name || source_id.slice(0, 8)}
                      <span className="text-[10px] opacity-60">{count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Reading Streak */}
        <ReadingStreakWidget data={streakData} />

        {/* AI Interest Profiler */}
        <InterestProfilerPanel
          onAddTopic={addTopic}
          onRemoveTopic={removeTopic}
        />

        {/* Personalization toggle */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-[var(--color-text-primary)]">{t('preferences.personalizedFeed')}</h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mt-0.5">
                {t('preferences.personalizedDesc')}
              </p>
            </div>
            <button
              onClick={() => save({ personalization_enabled: !prefs.personalization_enabled })}
              className={`relative w-11 h-6 rounded-full transition-colors ${prefs.personalization_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs.personalization_enabled ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>

        {/* Minimum trust score */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
            <Shield className="w-4 h-4 text-[var(--color-trust-high)]" /> {t('preferences.minTrustScore')}
          </h2>
          <div className="flex items-center gap-3">
            <input
              type="range" min="0" max="100" step="5"
              value={Math.round(prefs.min_trust_score * 100)}
              onChange={(e) => {
                const val = parseInt(e.target.value) / 100
                setPrefs({ ...prefs, min_trust_score: val })
              }}
              onMouseUp={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
              onTouchEnd={(e) => save({ min_trust_score: parseInt((e.target as HTMLInputElement).value) / 100 })}
              className="flex-1 accent-[var(--color-ai-accent)]"
            />
            <span className="text-sm font-semibold text-[var(--color-text-primary)] w-12 text-right">
              {Math.round(prefs.min_trust_score * 100)}%
            </span>
          </div>
          <p className="text-xs text-[var(--color-text-tertiary)] mt-2">
            {t('preferences.minTrustDesc')}
          </p>
        </div>

        {/* Preferred topics */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
            <Tag className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('preferences.preferredTopics')}
          </h2>
          <div className="mb-3 flex justify-end">
            <button
              onClick={applyInterestKeywords}
              className="text-xs font-medium px-3 py-1 rounded-lg border border-[var(--color-ai-accent)]/25 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 transition-colors"
            >
              {t('preferences.applyInterestsToKeywords')}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {prefs.preferred_topics.map((topic) => (
              <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]">
                {topic}
                <button onClick={() => removeTopic(topic)} className="hover:text-[var(--color-trust-low)]"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {prefs.preferred_topics.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noPreferredTopics')}</span>
            )}
          </div>

          {prefs.preferred_topics.length > 0 && (
            <div className="mb-4">
              <p className="text-xs text-[var(--color-text-tertiary)] mb-2">{t('preferences.topicPriorityDesc')}</p>
              <div className="space-y-2">
                {prefs.preferred_topics.map((topic) => {
                  const current = prefs.topic_priorities?.[topic] ?? 2
                  return (
                    <div key={`priority-${topic}`} className="flex items-center justify-between gap-3 p-2 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
                      <span className="text-xs font-medium text-[var(--color-text-primary)]">{topic}</span>
                      <div className="inline-flex items-center gap-1">
                        {([
                          { value: 1, label: t('preferences.priorityLow') },
                          { value: 2, label: t('preferences.priorityMedium') },
                          { value: 3, label: t('preferences.priorityHigh') },
                        ] as const).map((opt) => (
                          <button
                            key={`${topic}-${opt.value}`}
                            onClick={() => setTopicPriority(topic, opt.value)}
                            className={`text-[10px] px-2 py-1 rounded-md border transition-colors ${current === opt.value
                              ? 'border-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                              : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'
                              }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Suggested topics */}
          {availableSuggestions.length > 0 && (
            <div className="mb-3">
              <p className="text-xs text-[var(--color-text-tertiary)] mb-1.5">{t('preferences.suggestions')}</p>
              <div className="flex flex-wrap gap-1">
                {availableSuggestions.map((topic) => (
                  <button key={topic} onClick={() => addTopic(topic)} className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)] transition-colors">
                    + {topic}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text" value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addTopic(newTopic)}
              placeholder={t('preferences.addCustomTopic')}
              className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
            />
            <button onClick={() => addTopic(newTopic)} className="p-1.5 text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8 rounded-lg">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Blocked topics */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
            <X className="w-4 h-4 text-[var(--color-trust-low)]" /> {t('preferences.blockedTopics')}
          </h2>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {prefs.blocked_topics.map((topic) => (
              <span key={topic} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]">
                {topic}
                <button onClick={() => removeBlockedTopic(topic)} className="hover:text-[var(--color-text-primary)]"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {prefs.blocked_topics.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noBlockedTopics')}</span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text" value={newBlockedTopic}
              onChange={(e) => setNewBlockedTopic(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addBlockedTopic(newBlockedTopic)}
              placeholder={t('preferences.blockTopic')}
              className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
            />
            <button onClick={() => addBlockedTopic(newBlockedTopic)} className="p-1.5 text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/8 rounded-lg">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Source blocking */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
            <Rss className="w-4 h-4 text-[var(--color-text-tertiary)]" /> {t('preferences.sourceVisibility')}
          </h2>
          <p className="text-xs text-[var(--color-text-tertiary)] mb-3">
            {t('preferences.sourceVisibilityDesc')}
          </p>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {sources.map((s) => {
              const blocked = prefs.blocked_source_ids.includes(s.id)
              return (
                <div key={s.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--color-surface)]">
                  <span className={`text-sm ${blocked ? 'text-[var(--color-text-tertiary)] line-through' : 'text-[var(--color-text-primary)]'}`}>
                    {s.name || s.url}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleBlockedSource(s.id)}
                      className={`text-xs px-2.5 py-1 rounded-md font-medium ${blocked ? 'bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]' : 'bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]'}`}
                    >
                      {blocked ? t('preferences.blocked') : t('preferences.visible')}
                    </button>
                    {s.is_owner && (
                      <button
                        onClick={() => deleteSource(s.id).then(() => setSources((prev) => prev.filter((x) => x.id !== s.id))).catch(() => { })}
                        className="p-1 text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] rounded"
                        title={t('sources.deleteSource')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {sources.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">{t('preferences.noSources')}</span>
            )}
          </div>
        </div>

        {/* Email Notifications */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-1">
            <Mail className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('emailPrefs.sectionTitle')}
          </h2>
          <p className="text-xs text-[var(--color-text-tertiary)] mb-4">{t('emailPrefs.sectionDesc')}</p>

          <div className="space-y-4">
            {/* Daily Digest */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" /> {t('emailPrefs.dailyDigest')}
                </div>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('emailPrefs.dailyDigestDesc')}</p>
                {prefs.email_digest_enabled && (
                  <div className="flex items-center gap-2 mt-2">
                    <label className="text-xs text-[var(--color-text-secondary)]">{t('emailPrefs.digestTime')}</label>
                    <select
                      value={prefs.email_digest_hour}
                      onChange={(e) => save({ email_digest_hour: Number(e.target.value) })}
                      className="text-xs px-2 py-1 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-md text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ai-accent)]"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00 UTC
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <button
                onClick={() => save({ email_digest_enabled: !prefs.email_digest_enabled })}
                className={`relative flex-shrink-0 w-10 h-5.5 rounded-full transition-colors duration-200 ${prefs.email_digest_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'
                  }`}
                aria-label={t('emailPrefs.dailyDigest')}
              >
                <span className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform duration-200 ${prefs.email_digest_enabled ? 'translate-x-4.5' : 'translate-x-0'
                  }`} />
              </button>
            </div>

            {/* Streak Alerts */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                  <span>🔥</span> {t('emailPrefs.streakAlerts')}
                </div>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('emailPrefs.streakAlertsDesc')}</p>
              </div>
              <button
                onClick={() => save({ email_streak_alerts_enabled: !prefs.email_streak_alerts_enabled })}
                className={`relative flex-shrink-0 w-10 h-5.5 rounded-full transition-colors duration-200 ${prefs.email_streak_alerts_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'
                  }`}
                aria-label={t('emailPrefs.streakAlerts')}
              >
                <span className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform duration-200 ${prefs.email_streak_alerts_enabled ? 'translate-x-4.5' : 'translate-x-0'
                  }`} />
              </button>
            </div>

            {/* Breaking News */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                  <BellOff className="w-3.5 h-3.5" /> {t('emailPrefs.breakingNews')}
                </div>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('emailPrefs.breakingNewsDesc')}</p>
              </div>
              <button
                onClick={() => save({ email_breaking_news_enabled: !prefs.email_breaking_news_enabled })}
                className={`relative flex-shrink-0 w-10 h-5.5 rounded-full transition-colors duration-200 ${prefs.email_breaking_news_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'
                  }`}
                aria-label={t('emailPrefs.breakingNews')}
              >
                <span className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform duration-200 ${prefs.email_breaking_news_enabled ? 'translate-x-4.5' : 'translate-x-0'
                  }`} />
              </button>
            </div>

            {/* Weekly Report */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="text-sm font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
                  <BarChart2 className="w-3.5 h-3.5" /> {t('emailPrefs.weeklyReport')}
                </div>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-0.5">{t('emailPrefs.weeklyReportDesc')}</p>
              </div>
              <button
                onClick={() => save({ email_weekly_report_enabled: !prefs.email_weekly_report_enabled })}
                className={`relative flex-shrink-0 w-10 h-5.5 rounded-full transition-colors duration-200 ${prefs.email_weekly_report_enabled ? 'bg-[var(--color-ai-accent)]' : 'bg-[var(--color-border)]'
                  }`}
                aria-label={t('emailPrefs.weeklyReport')}
              >
                <span className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform duration-200 ${prefs.email_weekly_report_enabled ? 'translate-x-4.5' : 'translate-x-0'
                  }`} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

