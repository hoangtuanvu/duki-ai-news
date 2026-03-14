import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLocalPrefsStore } from '../../store/localPrefsStore'
import { Target, Check, Flame, Settings2 } from 'lucide-react'

export default function DailyGoalWidget() {
  const { t } = useTranslation()
  const getDailyProgress = useLocalPrefsStore((s) => s.getDailyProgress)
  const { goal, count, percentage } = getDailyProgress()

  // No goal set — show a compact CTA that links to Preferences
  if (goal <= 0) {
    return (
      <Link
        to="/preferences#reading-preferences"
        className="flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-dashed border-[var(--color-border)] hover:border-[var(--color-ai-accent)]/40 hover:bg-[var(--color-ai-accent)]/4 transition-all group"
      >
        <div className="w-7 h-7 rounded-xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
          <Target className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--color-text-secondary)] group-hover:text-[var(--color-ai-accent)] transition-colors leading-tight">
            {t('dailyGoal.setCta')}
          </p>
          <p className="text-[10px] text-[var(--color-text-tertiary)] leading-tight mt-0.5">{t('dailyGoal.setCtaDesc')}</p>
        </div>
        <Settings2 className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] group-hover:text-[var(--color-ai-accent)] shrink-0 ml-auto transition-colors" />
      </Link>
    )
  }

  const isComplete = count >= goal

  return (
    <div className={`rounded-2xl border p-4 transition-all ${isComplete
        ? 'bg-[var(--color-trust-high)]/5 border-[var(--color-trust-high)]/20'
        : 'bg-[var(--color-surface-card)] border-[var(--color-border)]'
      }`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {isComplete ? (
            <div className="w-6 h-6 rounded-full bg-[var(--color-trust-high)]/15 flex items-center justify-center">
              <Flame className="w-3.5 h-3.5 text-[var(--color-trust-high)]" />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
              <Target className="w-3.5 h-3.5 text-[var(--color-ai-accent)]" />
            </div>
          )}
          <span className="text-sm font-semibold text-[var(--color-text-primary)]">
            {t('dailyGoal.title')}
          </span>
        </div>
        <span className={`text-xs font-bold ${isComplete ? 'text-[var(--color-trust-high)]' : 'text-[var(--color-ai-accent)]'}`}>
          {count}/{goal}
        </span>
      </div>

      {/* Progress bar */}
      <div className="w-full h-2 bg-[var(--color-surface)] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${isComplete ? 'bg-[var(--color-trust-high)]' : 'bg-[var(--color-ai-accent)]'
            }`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      <p className="text-[11px] text-[var(--color-text-tertiary)] mt-1.5">
        {isComplete ? (
          <span className="flex items-center gap-1 text-[var(--color-trust-high)]">
            <Check className="w-3 h-3" /> {t('dailyGoal.completed')}
          </span>
        ) : (
          t('dailyGoal.remaining', { count: goal - count })
        )}
      </p>
    </div>
  )
}
