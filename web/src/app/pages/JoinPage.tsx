/**
 * JoinPage — landing page for referral invite links (/join?ref=CODE).
 *
 * Two flows:
 *  • Guest   → saves code to localStorage, shows invite banner, redirects to /login
 *  • Logged-in → auto-redeems code immediately, shows per-case feedback:
 *                  - success, already_referred, self_referral, invalid_code
 */
import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate, Link } from 'react-router-dom'
import { Newspaper, Gift, CheckCircle2, AlertCircle, XCircle, Loader2, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../../store/authStore'
import { redeemReferralCode } from '../../lib/api'

export const PENDING_REF_KEY = 'dukinews_pending_ref'
const BONUS_CREDITS = 50 // Keep in sync with backend REFERRAL_BONUS_CREDITS

type RedeemState = 'idle' | 'loading' | 'success' | 'already_referred' | 'self_referral' | 'invalid_code' | 'error'

export default function JoinPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  const refCode = (searchParams.get('ref') || '').trim().toUpperCase()
  const [redeemState, setRedeemState] = useState<RedeemState>('idle')
  const [bonusCredits, setBonusCredits] = useState(BONUS_CREDITS)
  const [referrerName, setReferrerName] = useState('')

  // ── Logged-in user: attempt auto-redeem immediately ──────────
  useEffect(() => {
    if (!user || !refCode) return

    setRedeemState('loading')
    redeemReferralCode(refCode)
      .then((result) => {
        setBonusCredits(result.bonus_credits)
        setReferrerName(result.referrer_name)
        setRedeemState('success')
        // Navigate to profile after a short celebration delay
        const timer = setTimeout(() => navigate('/profile'), 3000)
        return () => clearTimeout(timer)
      })
      .catch((err: any) => {
        const detail = err?.response?.data?.detail || err?.message || ''
        if (detail === 'already_referred') setRedeemState('already_referred')
        else if (detail === 'self_referral') setRedeemState('self_referral')
        else if (detail === 'invalid_code') setRedeemState('invalid_code')
        else setRedeemState('error')
      })
  }, [user, refCode, navigate])

  // ── Guest: save pending ref to localStorage for post-register redeem ──
  useEffect(() => {
    if (user || !refCode) return
    localStorage.setItem(PENDING_REF_KEY, refCode)
  }, [user, refCode])

  // ── No ref code in URL → redirect to home ────────────────────
  if (!refCode) {
    return (
      <div className="min-h-screen bg-[var(--color-surface)] flex items-center justify-center px-4">
        <div className="text-center max-w-sm">
          <AlertCircle className="w-12 h-12 text-[var(--color-text-tertiary)] mx-auto mb-4" />
          <h1 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
            {t('referral.join.noCode')}
          </h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mb-6">
            {t('referral.join.noCodeDesc')}
          </p>
          <Link to="/" className="text-sm font-semibold text-[var(--color-ai-accent)] hover:underline">
            {t('referral.join.goHome')}
          </Link>
        </div>
      </div>
    )
  }

  // ── Logged-in view ─────────────────────────────────────────────
  if (user) {
    return (
      <div className="min-h-screen bg-[var(--color-surface)] flex items-center justify-center px-4">
        <div className="w-full max-w-sm bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-8 text-center shadow-sm">
          <LogoMark />

          {redeemState === 'loading' && (
            <>
              <Loader2 className="w-10 h-10 text-[var(--color-ai-accent)] mx-auto mb-4 animate-spin" />
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1">
                {t('referral.join.applying')}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)]">{refCode}</p>
            </>
          )}

          {redeemState === 'success' && (
            <>
              <CheckCircle2 className="w-12 h-12 text-[var(--color-trust-high)] mx-auto mb-4" />
              <h2 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('referral.join.successTitle', { credits: bonusCredits })}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-6">
                {t('referral.join.successDesc', { name: referrerName, credits: bonusCredits })}
              </p>
              <span className="text-xs text-[var(--color-text-tertiary)]">
                {t('referral.join.redirecting')}
              </span>
            </>
          )}

          {redeemState === 'already_referred' && (
            <>
              <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
              <h2 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('referral.join.alreadyUsedTitle')}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-6">
                {t('referral.join.alreadyUsedDesc')}
              </p>
              <Link
                to="/feeds"
                className="inline-flex items-center gap-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] px-5 py-2.5 rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors no-underline"
              >
                {t('referral.join.goToFeed')} <ArrowRight className="w-4 h-4" />
              </Link>
            </>
          )}

          {redeemState === 'self_referral' && (
            <>
              <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
              <h2 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('referral.selfReferral')}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-6">
                {t('referral.join.selfReferralDesc')}
              </p>
              <Link
                to="/feeds"
                className="inline-flex items-center gap-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] px-5 py-2.5 rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors no-underline"
              >
                {t('referral.join.goToFeed')} <ArrowRight className="w-4 h-4" />
              </Link>
            </>
          )}

          {redeemState === 'invalid_code' && (
            <>
              <XCircle className="w-12 h-12 text-[var(--color-trust-low)] mx-auto mb-4" />
              <h2 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('referral.join.invalidTitle')}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-2">
                {t('referral.join.invalidDesc')}
              </p>
              <p className="font-mono text-sm font-bold text-[var(--color-text-secondary)] bg-[var(--color-surface)] rounded-lg px-3 py-1.5 inline-block mb-6">
                {refCode}
              </p>
              <br />
              <Link
                to="/feeds"
                className="inline-flex items-center gap-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] px-5 py-2.5 rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors no-underline"
              >
                {t('referral.join.goToFeed')} <ArrowRight className="w-4 h-4" />
              </Link>
            </>
          )}

          {redeemState === 'error' && (
            <>
              <XCircle className="w-12 h-12 text-[var(--color-trust-low)] mx-auto mb-4" />
              <h2 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
                {t('referral.redeemError')}
              </h2>
              <Link
                to="/feeds"
                className="inline-flex items-center gap-2 text-sm font-semibold text-white bg-[var(--color-ai-accent)] px-5 py-2.5 rounded-xl hover:bg-[var(--color-ai-accent)]/90 transition-colors no-underline"
              >
                {t('referral.join.goToFeed')} <ArrowRight className="w-4 h-4" />
              </Link>
            </>
          )}
        </div>
      </div>
    )
  }

  // ── Guest view ─────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        {/* Brand */}
        <LogoMark />

        {/* Invite card */}
        <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-8 text-center shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-[var(--color-ai-accent)]/10 flex items-center justify-center mx-auto mb-4">
            <Gift className="w-7 h-7 text-[var(--color-ai-accent)]" />
          </div>

          <h1 className="text-xl font-bold text-[var(--color-text-primary)] mb-2">
            {t('referral.join.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
            {t('referral.join.subtitle', { credits: BONUS_CREDITS })}
          </p>

          {/* Code pill */}
          <div className="inline-flex items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl px-4 py-2 mb-6">
            <span className="text-xs text-[var(--color-text-tertiary)] uppercase tracking-wide font-medium">
              {t('referral.join.codeLabel')}
            </span>
            <span className="font-mono text-base font-bold tracking-[0.18em] text-[var(--color-ai-accent)]">
              {refCode}
            </span>
          </div>

          {/* Feature bullets */}
          <ul className="text-left space-y-2 mb-6">
            {[
              t('referral.join.feat1'),
              t('referral.join.feat2'),
              t('referral.join.feat3'),
            ].map((feat) => (
              <li key={feat} className="flex items-start gap-2 text-sm text-[var(--color-text-secondary)]">
                <CheckCircle2 className="w-4 h-4 text-[var(--color-trust-high)] shrink-0 mt-px" />
                {feat}
              </li>
            ))}
          </ul>

          {/* CTAs */}
          <Link
            to={`/login?ref=${refCode}&mode=register`}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[var(--color-ai-accent)] text-white text-sm font-semibold hover:bg-[var(--color-ai-accent)]/90 transition-colors no-underline mb-3"
          >
            {t('referral.join.signUp', { credits: BONUS_CREDITS })}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            to={`/login?ref=${refCode}`}
            className="w-full flex items-center justify-center py-2.5 rounded-xl border border-[var(--color-border)] text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] transition-colors no-underline"
          >
            {t('referral.join.signIn')}
          </Link>
        </div>

        <p className="text-center text-xs text-[var(--color-text-tertiary)] mt-5">
          {t('referral.join.terms')}
        </p>
      </div>
    </div>
  )
}

function LogoMark() {
  return (
    <div className="flex items-center justify-center gap-2.5 mb-6">
      <div className="w-9 h-9 rounded-xl bg-[var(--color-ai-accent)] flex items-center justify-center shadow-sm">
        <Newspaper className="w-5 h-5 text-white" />
      </div>
      <span className="font-bold text-lg text-[var(--color-text-primary)] tracking-tight">
        Duki<span className="text-[var(--color-ai-accent)]">News</span>
      </span>
    </div>
  )
}
