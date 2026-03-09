import { useEffect, useState } from 'react'
import { getPreferences, updatePreferences, getSources, getActivitySummary, getSuggestedTopics } from '../../lib/api'
import { Settings, Plus, X, Loader2, Shield, Tag, Rss, Check, BarChart2, Zap, TrendingUp } from 'lucide-react'

interface Preferences {
  preferred_topics: string[]
  blocked_topics: string[]
  preferred_source_ids: string[]
  blocked_source_ids: string[]
  personalization_enabled: boolean
  min_trust_score: number
}

interface SourceOption {
  id: string
  name: string | null
  url: string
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
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [sources, setSources] = useState<SourceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [newTopic, setNewTopic] = useState('')
  const [newBlockedTopic, setNewBlockedTopic] = useState('')
  const [activity, setActivity] = useState<ActivityData | null>(null)
  const [suggestedFromActivity, setSuggestedFromActivity] = useState<{ topic: string; read_count: number }[]>([])

  useEffect(() => {
    Promise.all([
      getPreferences(),
      getSources().catch(() => []),
      getActivitySummary(30).catch(() => null),
      getSuggestedTopics().catch(() => null),
    ]).then(([p, s, a, sugg]) => {
      setPrefs(p)
      setSources(s.map((src: any) => ({ id: src.id, name: src.name, url: src.url })))
      if (a) setActivity(a)
      if (sugg?.suggestions) setSuggestedFromActivity(sugg.suggestions)
    }).finally(() => setLoading(false))
  }, [])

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
    const t = topic.trim()
    if (prefs.preferred_topics.includes(t)) return
    save({ preferred_topics: [...prefs.preferred_topics, t] })
    setNewTopic('')
    setSuggestedFromActivity((prev) => prev.filter((s) => s.topic !== t))
  }

  const removeTopic = (topic: string) => {
    if (!prefs) return
    save({ preferred_topics: prefs.preferred_topics.filter((t) => t !== topic) })
  }

  const addBlockedTopic = (topic: string) => {
    if (!prefs || !topic.trim()) return
    const t = topic.trim()
    if (prefs.blocked_topics.includes(t)) return
    save({ blocked_topics: [...prefs.blocked_topics, t] })
    setNewBlockedTopic('')
  }

  const removeBlockedTopic = (topic: string) => {
    if (!prefs) return
    save({ blocked_topics: prefs.blocked_topics.filter((t) => t !== topic) })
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
            <Settings className="w-6 h-6" /> Preferences
          </h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mt-1">Personalize your news feed</p>
        </div>
        {saved && (
          <span className="text-xs font-medium text-[var(--color-trust-high)] flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> Saved
          </span>
        )}
      </div>

      <div className="space-y-6">

        {/* Reading Activity Summary */}
        {activity && activity.total_articles_read > 0 && (
          <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-4">
              <BarChart2 className="w-4 h-4 text-[var(--color-ai-accent)]" /> Your Reading Activity
              <span className="text-xs font-normal text-[var(--color-text-tertiary)] ml-auto">Last {activity.period_days} days</span>
            </h2>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{activity.total_articles_read}</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">articles read</p>
              </div>
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{formatDwell(activity.total_dwell_seconds)}</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">reading time</p>
              </div>
              <div className="text-center p-3 bg-[var(--color-surface)] rounded-xl">
                <p className="text-xl font-bold text-[var(--color-text-primary)]">{Math.round(activity.interest_profile_strength * 100)}%</p>
                <p className="text-[11px] text-[var(--color-text-tertiary)] mt-0.5">profile strength</p>
              </div>
            </div>
            {activity.top_topics.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">Top topics you've read:</p>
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
                <p className="text-xs font-medium text-[var(--color-text-tertiary)] mb-2">Most-read sources:</p>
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

        {/* Suggested topics based on reading patterns */}
        {suggestedFromActivity.length > 0 && (
          <div className="bg-gradient-to-br from-[var(--color-ai-accent)]/5 to-transparent border border-[var(--color-ai-accent)]/20 rounded-2xl p-5">
            <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-[var(--color-ai-accent)]" /> Discovered for You
            </h2>
            <p className="text-xs text-[var(--color-text-tertiary)] mb-3">
              Topics you read often but haven't followed yet — click to follow:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {suggestedFromActivity.map(({ topic, read_count }) => (
                <button
                  key={topic}
                  onClick={() => addTopic(topic)}
                  className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full bg-[var(--color-ai-accent)]/6 text-[var(--color-ai-accent)] border border-[var(--color-ai-accent)]/20 hover:bg-[var(--color-ai-accent)]/15 transition-colors"
                >
                  <Plus className="w-3 h-3" /> {topic}
                  <span className="text-[10px] opacity-60 ml-0.5">{read_count}×</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Personalization toggle */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-[var(--color-text-primary)]">Personalized Feed</h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mt-0.5">
                Rank articles based on your reading interests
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
            <Shield className="w-4 h-4 text-[var(--color-trust-high)]" /> Minimum Trust Score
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
            Only show articles from sources with this trust score or higher
          </p>
        </div>

        {/* Preferred topics */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
            <Tag className="w-4 h-4 text-[var(--color-ai-accent)]" /> Preferred Topics
          </h2>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {prefs.preferred_topics.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-ai-accent)]/8 text-[var(--color-ai-accent)]">
                {t}
                <button onClick={() => removeTopic(t)} className="hover:text-[var(--color-trust-low)]"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {prefs.preferred_topics.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">No preferred topics yet</span>
            )}
          </div>

          {/* Suggested topics */}
          {availableSuggestions.length > 0 && (
            <div className="mb-3">
              <p className="text-xs text-[var(--color-text-tertiary)] mb-1.5">Suggestions:</p>
              <div className="flex flex-wrap gap-1">
                {availableSuggestions.map((t) => (
                  <button key={t} onClick={() => addTopic(t)} className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:border-[var(--color-ai-accent)] hover:text-[var(--color-ai-accent)] transition-colors">
                    + {t}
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
              placeholder="Add custom topic..."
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
            <X className="w-4 h-4 text-[var(--color-trust-low)]" /> Blocked Topics
          </h2>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {prefs.blocked_topics.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]">
                {t}
                <button onClick={() => removeBlockedTopic(t)} className="hover:text-[var(--color-text-primary)]"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {prefs.blocked_topics.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">No blocked topics</span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text" value={newBlockedTopic}
              onChange={(e) => setNewBlockedTopic(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addBlockedTopic(newBlockedTopic)}
              placeholder="Block a topic..."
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
            <Rss className="w-4 h-4 text-[var(--color-text-tertiary)]" /> Source Visibility
          </h2>
          <p className="text-xs text-[var(--color-text-tertiary)] mb-3">
            Toggle sources to hide from your feed
          </p>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {sources.map((s) => {
              const blocked = prefs.blocked_source_ids.includes(s.id)
              return (
                <div key={s.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--color-surface)]">
                  <span className={`text-sm ${blocked ? 'text-[var(--color-text-tertiary)] line-through' : 'text-[var(--color-text-primary)]'}`}>
                    {s.name || s.url}
                  </span>
                  <button
                    onClick={() => toggleBlockedSource(s.id)}
                    className={`text-xs px-2.5 py-1 rounded-md font-medium ${blocked ? 'bg-[var(--color-trust-low)]/8 text-[var(--color-trust-low)]' : 'bg-[var(--color-trust-high)]/8 text-[var(--color-trust-high)]'}`}
                  >
                    {blocked ? 'Blocked' : 'Visible'}
                  </button>
                </div>
              )
            })}
            {sources.length === 0 && (
              <span className="text-xs text-[var(--color-text-tertiary)]">No sources yet</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

