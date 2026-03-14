import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import { useAuthStore } from '../../store/authStore'
import { updatePreferences } from '../../lib/api'
import {
  Type, LayoutGrid, List, Columns3,
  Timer, FileText, Highlighter, Plus, X, Target, Check,
} from 'lucide-react'

export default function ReadingPreferencesPanel() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const fontSize = useLocalPrefsStore((s) => s.fontSize)
  const setFontSize = useLocalPrefsStore((s) => s.setFontSize)
  const contentDensity = useLocalPrefsStore((s) => s.contentDensity)
  const setContentDensity = useLocalPrefsStore((s) => s.setContentDensity)
  const feedLayout = useLocalPrefsStore((s) => s.feedLayout)
  const setFeedLayout = useLocalPrefsStore((s) => s.setFeedLayout)
  const autoMarkReadSeconds = useLocalPrefsStore((s) => s.autoMarkReadSeconds)
  const setAutoMarkReadSeconds = useLocalPrefsStore((s) => s.setAutoMarkReadSeconds)
  const summaryLengthPref = useLocalPrefsStore((s) => s.summaryLengthPref)
  const setSummaryLengthPref = useLocalPrefsStore((s) => s.setSummaryLengthPref)
  const highlightKeywords = useLocalPrefsStore((s) => s.highlightKeywords)
  const addHighlightKeyword = useLocalPrefsStore((s) => s.addHighlightKeyword)
  const removeHighlightKeyword = useLocalPrefsStore((s) => s.removeHighlightKeyword)
  const dailyReadingGoal = useLocalPrefsStore((s) => s.dailyReadingGoal)
  const setDailyReadingGoal = useLocalPrefsStore((s) => s.setDailyReadingGoal)

  const [newKeyword, setNewKeyword] = useState('')
  const [saved, setSaved] = useState(false)

  const syncToBackend = (updates: Record<string, unknown>) => {
    if (!user) return
    updatePreferences(updates).catch(() => { })
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  const handleFontSize = (size: 'small' | 'medium' | 'large') => {
    setFontSize(size)
    syncToBackend({ font_size: size })
  }

  const handleDensity = (density: 'compact' | 'comfortable' | 'spacious') => {
    setContentDensity(density)
    syncToBackend({ content_density: density })
  }

  const handleLayout = (layout: 'card' | 'list' | 'magazine') => {
    setFeedLayout(layout)
    syncToBackend({ feed_layout: layout })
  }

  const handleAutoMark = (seconds: number) => {
    setAutoMarkReadSeconds(seconds)
    syncToBackend({ auto_mark_read_seconds: seconds })
  }

  const handleSummaryLength = (pref: 'brief' | 'standard' | 'detailed') => {
    setSummaryLengthPref(pref)
    syncToBackend({ summary_length_pref: pref })
  }

  const handleAddKeyword = () => {
    const trimmed = newKeyword.trim().toLowerCase()
    if (!trimmed) return
    addHighlightKeyword(trimmed)
    setNewKeyword('')
    const updated = [...highlightKeywords, trimmed].slice(0, 20)
    syncToBackend({ highlight_keywords: updated })
  }

  const handleRemoveKeyword = (kw: string) => {
    removeHighlightKeyword(kw)
    syncToBackend({ highlight_keywords: highlightKeywords.filter((k) => k !== kw) })
  }

  const handleGoal = (goal: number) => {
    setDailyReadingGoal(goal)
    syncToBackend({ daily_reading_goal: goal })
  }

  return (
    <div className="space-y-5">
      {saved && (
        <div className="flex items-center gap-1.5 text-xs text-[var(--color-trust-high)] font-medium">
          <Check className="w-3.5 h-3.5" /> {t('common.saved')}
        </div>
      )}

      {/* Font Size */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <Type className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.fontSize')}
        </h3>
        <div className="flex gap-2">
          {([['small', 'A', 'text-xs'], ['medium', 'A', 'text-sm'], ['large', 'A', 'text-lg']] as const).map(([size, label, textClass]) => (
            <button
              key={size}
              onClick={() => handleFontSize(size)}
              className={`flex-1 py-2.5 rounded-xl border text-center font-medium transition-all ${fontSize === size
                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                }`}
            >
              <span className={textClass}>{label}</span>
              <span className="block text-[10px] mt-0.5 opacity-70">{t(`readingPrefs.fontSize_${size}`)}</span>
            </button>
          ))}
        </div>
        <p className={`mt-2.5 px-0.5 italic text-[var(--color-text-secondary)] leading-relaxed ${fontSize === 'small' ? 'text-xs' : fontSize === 'large' ? 'text-base' : 'text-sm'
          }`}>
          &ldquo;{t('readingPrefs.fontPreview')}&rdquo;
        </p>
      </div>

      {/* Content Density */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <LayoutGrid className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.contentDensity')}
        </h3>
        <div className="flex gap-2">
          {(['compact', 'comfortable', 'spacious'] as const).map((density) => (
            <button
              key={density}
              onClick={() => handleDensity(density)}
              className={`flex-1 py-2.5 rounded-xl border text-center text-sm font-medium transition-all ${contentDensity === density
                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                }`}
            >
              {t(`readingPrefs.density_${density}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Feed Layout */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <Columns3 className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.feedLayout')}
        </h3>
        <div className="flex gap-2">
          {([
            { key: 'card' as const, Icon: LayoutGrid },
            { key: 'list' as const, Icon: List },
            { key: 'magazine' as const, Icon: Columns3 },
          ]).map(({ key, Icon }) => (
            <button
              key={key}
              onClick={() => handleLayout(key)}
              className={`flex-1 py-3 rounded-xl border text-center transition-all flex flex-col items-center gap-1.5 ${feedLayout === key
                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-xs font-medium">{t(`readingPrefs.layout_${key}`)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Summary Length */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.summaryLength')}
        </h3>
        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('readingPrefs.summaryLengthDesc')}</p>
        <div className="flex gap-2">
          {(['brief', 'standard', 'detailed'] as const).map((pref) => (
            <button
              key={pref}
              onClick={() => handleSummaryLength(pref)}
              className={`flex-1 py-2.5 rounded-xl border text-center text-sm font-medium transition-all ${summaryLengthPref === pref
                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                }`}
            >
              {t(`readingPrefs.summary_${pref}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Auto Mark Read */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <Timer className="w-4 h-4 text-[var(--color-ai-accent)]" /> {t('readingPrefs.autoMarkRead')}
        </h3>
        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('readingPrefs.autoMarkReadDesc')}</p>
        <div className="flex gap-2">
          {[0, 3, 5, 10].map((seconds) => (
            <button
              key={seconds}
              onClick={() => handleAutoMark(seconds)}
              className={`flex-1 py-2 rounded-xl border text-center text-sm font-medium transition-all ${autoMarkReadSeconds === seconds
                  ? 'bg-[var(--color-ai-accent)] text-white border-[var(--color-ai-accent)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40'
                }`}
            >
              {seconds === 0 ? t('readingPrefs.autoMarkOff') : `${seconds}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Highlight Keywords */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <Highlighter className="w-4 h-4 text-yellow-500" /> {t('readingPrefs.highlightKeywords')}
        </h3>
        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('readingPrefs.highlightKeywordsDesc')}</p>
        {highlightKeywords.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {highlightKeywords.map((kw) => (
              <span key={kw} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-yellow-400/15 text-yellow-600 dark:text-yellow-400 border border-yellow-400/30">
                {kw}
                <button onClick={() => handleRemoveKeyword(kw)} className="hover:text-[var(--color-trust-low)]"><X className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={newKeyword}
            onChange={(e) => setNewKeyword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddKeyword()}
            placeholder={t('readingPrefs.addKeywordPlaceholder')}
            maxLength={50}
            className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-1 focus:ring-yellow-400/50"
          />
          <button onClick={handleAddKeyword} className="p-1.5 text-yellow-500 hover:bg-yellow-400/10 rounded-lg" disabled={highlightKeywords.length >= 20}>
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {highlightKeywords.length >= 20 && (
          <p className="text-[10px] text-[var(--color-text-tertiary)] mt-1">{t('readingPrefs.maxKeywords')}</p>
        )}
      </div>

      {/* Daily Reading Goal */}
      <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-5">
        <h3 className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2 mb-3">
          <Target className="w-4 h-4 text-[var(--color-trust-high)]" /> {t('readingPrefs.dailyGoal')}
        </h3>
        <p className="text-xs text-[var(--color-text-tertiary)] mb-3">{t('readingPrefs.dailyGoalDesc')}</p>
        <div className="flex gap-2">
          {[0, 3, 5, 10, 20].map((goal) => (
            <button
              key={goal}
              onClick={() => handleGoal(goal)}
              className={`flex-1 py-2 rounded-xl border text-center text-sm font-medium transition-all ${dailyReadingGoal === goal
                  ? 'bg-[var(--color-trust-high)] text-white border-[var(--color-trust-high)] shadow-sm'
                  : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:border-[var(--color-trust-high)]/40'
                }`}
            >
              {goal === 0 ? t('readingPrefs.goalOff') : `${goal}`}
            </button>
          ))}
        </div>
        {dailyReadingGoal > 0 && (
          <p className="text-xs text-[var(--color-text-tertiary)] mt-2">
            {t('readingPrefs.goalUnit', { count: dailyReadingGoal })}
          </p>
        )}
      </div>
    </div>
  )
}
