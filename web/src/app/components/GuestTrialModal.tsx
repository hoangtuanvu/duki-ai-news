/**
 * GuestTrialModal — shown when a guest user hits a feature gate.
 *
 * Variants:
 *   'summary_limit'  — daily free summary limit exceeded
 *   'angle_locked'   — multi-angle tab requires login
 *   'bookmark'       — bookmarking requires login
 *   'qa'             — Q&A daily limit exceeded
 *   'newsforge'      — NewsForge daily limit exceeded
 *   'agent'          — Agent daily limit exceeded
 *   'reasoning'      — Reasoning requires login
 *
 * Design: slide-up sheet on mobile, centered modal on desktop.
 * Follows the DukiNews design system (dark-blue CTA, red accent).
 */

import { X, Sparkles, Shield, BookmarkCheck, MessageCircle, PenTool, Zap, Lock, ArrowRight, BrainCircuit } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { GUEST_SUMMARY_LIMIT } from '../../store/guestTrialStore'

export type GuestTrialVariant =
    | 'summary_limit'
    | 'angle_locked'
    | 'bookmark'
    | 'qa'
    | 'newsforge'
    | 'agent'
    | 'reasoning'

interface Props {
    variant: GuestTrialVariant
    onClose: () => void
}

const VARIANT_ICONS: Record<GuestTrialVariant, React.FC<{ className?: string }>> = {
    summary_limit: Sparkles,
    angle_locked: Lock,
    bookmark: BookmarkCheck,
    qa: MessageCircle,
    newsforge: PenTool,
    agent: Zap,
    reasoning: BrainCircuit,
}

export default function GuestTrialModal({ variant, onClose }: Props) {
    const { t } = useTranslation()

    const Icon = VARIANT_ICONS[variant]

    const title = t(`guestTrial.${variant}.title`)
    const body = t(`guestTrial.${variant}.body`)

    return (
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* Modal panel */}
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="guest-trial-title"
                className="fixed z-[201] inset-x-0 bottom-0 sm:inset-0 sm:flex sm:items-center sm:justify-center sm:p-4"
                style={{ animation: 'guestModalIn 0.22s ease-out' }}
            >
                <style>{`
          @keyframes guestModalIn {
            from { opacity: 0; transform: translateY(16px) scale(0.97); }
            to   { opacity: 1; transform: translateY(0) scale(1); }
          }
        `}</style>

                <div
                    className="relative w-full sm:max-w-md bg-[var(--color-surface-card)] rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[var(--color-border)] overflow-hidden"
                    onClick={e => e.stopPropagation()}
                >
                    {/* Gradient accent bar */}
                    <div className="h-1 w-full bg-gradient-to-r from-[var(--color-ai-accent)] via-[var(--color-trust-low)] to-[var(--color-ai-accent)]" />

                    {/* Close button */}
                    <button
                        onClick={onClose}
                        className="absolute top-4 right-4 p-2 rounded-xl text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors"
                        aria-label={t('modal.close')}
                    >
                        <X className="w-4 h-4" />
                    </button>

                    <div className="px-6 pt-6 pb-7">
                        {/* Icon badge */}
                        <div className="mb-4 w-12 h-12 rounded-2xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center">
                            <Icon className="w-6 h-6 text-[var(--color-ai-accent)]" />
                        </div>

                        {/* Headline */}
                        <h2 id="guest-trial-title" className="text-xl font-bold text-[var(--color-text-primary)] mb-2" style={{ fontFamily: 'var(--font-sans)' }}>
                            {title}
                        </h2>

                        {/* Body */}
                        <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-5">
                            {body}
                        </p>

                        {/* Benefits list */}
                        <ul className="space-y-2.5 mb-6">
                            {(t('guestTrial.benefits', { returnObjects: true }) as string[]).map((benefit, i) => (
                                <li key={i} className="flex items-start gap-2.5 text-sm text-[var(--color-text-secondary)]">
                                    <span className="mt-0.5 w-4 h-4 rounded-full bg-[var(--color-ai-accent)]/10 flex items-center justify-center shrink-0">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ai-accent)]" />
                                    </span>
                                    {benefit}
                                </li>
                            ))}
                        </ul>

                        {/* Free trial pill */}
                        {variant === 'summary_limit' && (
                            <div className="mb-4 flex items-center gap-2 text-xs text-[var(--color-text-tertiary)] bg-[var(--color-surface)] rounded-xl px-3 py-2.5">
                                <Shield className="w-3.5 h-3.5 text-[var(--color-trust-high)] shrink-0" />
                                {t('guestTrial.trialNote', { limit: GUEST_SUMMARY_LIMIT })}
                            </div>
                        )}

                        {/* Primary CTA — Log in (existing users get more credits faster) */}
                        <Link
                            to="/login"
                            onClick={onClose}
                            className="flex items-center justify-center gap-2 w-full py-3.5 px-5 rounded-xl bg-[var(--color-ai-accent)] text-white text-sm font-semibold hover:bg-[var(--color-ai-accent)]/90 transition-colors"
                        >
                            {t('guestTrial.loginToContinue')}
                            <ArrowRight className="w-4 h-4" />
                        </Link>

                        {/* Secondary: sign up for new users */}
                        <p className="mt-3 text-center text-xs text-[var(--color-text-tertiary)]">
                            {t('guestTrial.noAccount')}{' '}
                            <Link
                                to="/login"
                                state={{ mode: 'register' }}
                                onClick={onClose}
                                className="text-[var(--color-ai-accent)] hover:underline font-medium"
                            >
                                {t('guestTrial.signUpFree')}
                            </Link>
                        </p>

                        {/* Dismiss */}
                        <button
                            onClick={onClose}
                            className="mt-3 w-full text-center text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)] transition-colors py-1"
                        >
                            {t('guestTrial.dismiss')}
                        </button>
                    </div>
                </div>
            </div>
        </>
    )
}
