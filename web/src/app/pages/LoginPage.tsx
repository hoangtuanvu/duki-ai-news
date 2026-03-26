import { useState, FormEvent, useEffect } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { login, register, getGoogleAuthUrl, resendVerificationPublic, redeemReferralCode } from '../../lib/api'
import { trackAuth } from '../../lib/analytics'
import { useAuthStore } from '../../store/authStore'
import { Newspaper, ArrowRight, ArrowLeft, AlertCircle, CheckCircle2, Mail, Loader2, Gift } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PENDING_REF_KEY } from './JoinPage'

const BONUS_CREDITS = 50 // Keep in sync with backend REFERRAL_BONUS_CREDITS

export default function LoginPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  // ?ref=CODE from a /join link; ?mode=register opens the register tab directly
  const refCode = (searchParams.get('ref') || localStorage.getItem(PENDING_REF_KEY) || '').trim().toUpperCase()
  const openRegister = searchParams.get('mode') === 'register'

  const [isRegister, setIsRegister] = useState(openRegister)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [verificationSent, setVerificationSent] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendMsg, setResendMsg] = useState('')
  const [inviteBanner, setInviteBanner] = useState<string | null>(null)
  const setUser = useAuthStore((s) => s.setUser)
  const navigate = useNavigate()

  // Sync mode param when URL changes (e.g., user edits URL)
  useEffect(() => {
    if (openRegister) setIsRegister(true)
  }, [openRegister])

  // Show invite banner when a ref code is present and we're on register tab
  useEffect(() => {
    if (refCode && isRegister) {
      setInviteBanner(t('referral.join.loginBanner', { credits: BONUS_CREDITS, code: refCode }))
    } else {
      setInviteBanner(null)
    }
  }, [refCode, isRegister, t])

  /** Try to redeem a pending referral code after a successful registration. */
  const tryRedeemPendingRef = async (code: string) => {
    if (!code) return
    try {
      await redeemReferralCode(code)
      localStorage.removeItem(PENDING_REF_KEY)
    } catch {
      // Silently ignore — user can redeem from profile if it fails
      localStorage.removeItem(PENDING_REF_KEY)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    setVerificationSent(false)
    try {
      if (isRegister) {
        const result = await register(email, password, name || undefined)
        if (result.email_verification_required) {
          setVerificationSent(true)
          trackAuth('register')
          return
        }
        trackAuth('register')
        setUser(result)
        // Attempt referral redemption before navigation (non-blocking on failure)
        await tryRedeemPendingRef(refCode)
        navigate('/onboarding')
      } else {
        const user = await login(email, password)
        trackAuth('login')
        setUser(user)
        // If they logged in via a join link, attempt redemption
        await tryRedeemPendingRef(refCode)
        navigate(user.onboarding_completed ? '/' : '/onboarding')
      }
    } catch (err: any) {
      const msg = err.message || t('common.error')
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  const handleResendVerification = async () => {
    if (!email || !password) return
    setResending(true)
    setResendMsg('')
    try {
      await resendVerificationPublic(email, password)
      setResendMsg(t('profile.verificationResent', 'Verification email sent! Check your inbox.'))
    } catch (err: any) {
      setResendMsg(err.message || t('common.error'))
    } finally {
      setResending(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true)
    trackAuth('google_login')
    try {
      const redirectUri = `${window.location.origin}/auth/google/callback`
      const url = await getGoogleAuthUrl(redirectUri)
      window.location.href = url
    } catch (err: any) {
      const detail = err?.response?.data?.detail || err?.message || t('common.error')
      if (err?.response?.status === 501) {
        setError('Google sign-in is not configured on this server.')
      } else {
        setError(detail)
      }
      setGoogleLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex">
      {/* Left panel — brand + value prop */}
      <div className="hidden lg:flex lg:w-1/2 bg-gradient-to-br from-[var(--color-ai-accent)] to-[var(--color-ai-accent-dark)] flex-col justify-between p-12">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
            <Newspaper className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl text-white tracking-tight">
            Duki<span className="text-white/80">News</span>
          </span>
        </div>

        <div className="space-y-6">
          <h1 className="text-4xl font-bold text-white leading-tight" style={{ lineHeight: '1.15' }}>
            {t('login.tagline').split('.')[0]}.<br />{t('login.tagline').split('.').slice(1).join('.').trim() || ''}
          </h1>
          <p className="text-lg text-white/70 max-w-md" style={{ lineHeight: '1.6' }}>
            {t('login.subtitle')}
          </p>
          <div className="flex gap-6 pt-2">
            {[
              { label: t('login.multiAngle'), desc: t('login.multiAngleDesc') },
              { label: t('login.verifiedSources'), desc: t('login.verifiedSourcesDesc') },
              { label: t('login.aiAnchored'), desc: t('login.aiAnchoredDesc') },
            ].map((item) => (
              <div key={item.label} className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-white">{item.label}</span>
                <span className="text-xs text-white/60">{item.desc}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-white/40">{t('login.provenance')}</p>
      </div>

      {/* Right panel — form */}
      <div className="flex-1 flex flex-col px-6 py-12">
        <div className="mb-4">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors no-underline"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('login.backToLanding')}
          </Link>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-sm">
            {/* Mobile brand */}
            <div className="lg:hidden text-center mb-10">
              <div className="w-14 h-14 rounded-2xl bg-[var(--color-ai-accent)] flex items-center justify-center mx-auto mb-4 shadow-sm">
                <Newspaper className="w-7 h-7 text-white" />
              </div>
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
                Duki<span className="text-[var(--color-ai-accent)]">News</span>
              </h1>
              <p className="text-[var(--color-text-tertiary)] text-sm mt-1">{t('login.tagline')}</p>
            </div>

            <div className="bg-[var(--color-surface-card)] rounded-2xl shadow-sm border border-[var(--color-border)] p-7">
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1">
                {isRegister ? t('login.create') : t('login.welcome')}
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-6">
                {isRegister ? t('login.startFeed') : t('login.signinFeed')}
              </p>

              {/* Invite banner — shown when arriving from a referral link */}
              {inviteBanner && (
                <div className="flex items-start gap-3 bg-[var(--color-ai-accent)]/8 border border-[var(--color-ai-accent)]/25 rounded-xl px-4 py-3 mb-5">
                  <Gift className="w-4 h-4 text-[var(--color-ai-accent)] shrink-0 mt-0.5" />
                  <p className="text-xs font-medium text-[var(--color-ai-accent)] leading-relaxed">{inviteBanner}</p>
                </div>
              )}

              {/* Google Sign-In */}
              <button
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-hover)] transition-colors duration-150 disabled:opacity-50 min-h-[44px] mb-4"
              >
                {googleLoading ? (
                  <span>{t('login.pleaseWait')}</span>
                ) : (
                  <>
                    <svg className="w-5 h-5" viewBox="0 0 24 24">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                    </svg>
                    <span>{t('login.googleSignIn')}</span>
                  </>
                )}
              </button>

              <div className="relative mb-4">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-[var(--color-border)]" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-[var(--color-surface-card)] px-3 text-[var(--color-text-tertiary)]">
                    {t('login.orContinueWith')}
                  </span>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {isRegister && (
                  <div>
                    <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('login.name')}</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                      placeholder={t('login.namePlaceholder')}
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('login.email')}</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                    placeholder={t('login.emailPlaceholder')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{t('login.password')}</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    className="w-full px-3.5 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ai-accent)] focus:border-transparent transition-shadow"
                    placeholder={t('login.passwordPlaceholder')}
                  />
                </div>

                {/* Verification email sent (after register) */}
                {verificationSent && (
                  <div className="flex items-start gap-3 text-sm bg-[var(--color-trust-high)]/8 border border-[var(--color-trust-high)]/20 p-4 rounded-xl" role="status">
                    <CheckCircle2 className="w-5 h-5 text-[var(--color-trust-high)] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-[var(--color-trust-high)]">{t('login.checkEmail', 'Check your email!')}</p>
                      <p className="text-[var(--color-text-secondary)] mt-1">
                        {t('login.verificationSent', 'We\'ve sent a verification link to {{email}}. Please verify your email before signing in.', { email })}
                      </p>
                      <button
                        onClick={handleResendVerification}
                        disabled={resending}
                        className="mt-2 text-xs font-medium text-[var(--color-ai-accent)] hover:underline disabled:opacity-50 inline-flex items-center gap-1"
                      >
                        {resending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mail className="w-3 h-3" />}
                        {t('login.resendVerification', 'Resend verification email')}
                      </button>
                      {resendMsg && <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{resendMsg}</p>}
                    </div>
                  </div>
                )}

                {error && (
                  <div className="flex items-start gap-2 text-sm text-[var(--color-trust-low)] bg-red-50 dark:bg-red-950/30 p-3 rounded-xl" role="alert">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <div>
                      <span>{error}</span>
                      {error.includes('verify your email') && email && password && (
                        <div className="mt-2">
                          <button
                            onClick={handleResendVerification}
                            disabled={resending}
                            className="text-xs font-medium text-[var(--color-ai-accent)] hover:underline disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            {resending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mail className="w-3 h-3" />}
                            {t('login.resendVerification', 'Resend verification email')}
                          </button>
                          {resendMsg && <p className="text-xs text-[var(--color-text-tertiary)] mt-1">{resendMsg}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[var(--color-ai-accent)] text-white font-medium rounded-xl text-sm hover:bg-[var(--color-ai-accent)]/90 transition-colors duration-150 disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
                >
                  {loading ? t('login.pleaseWait') : isRegister ? t('login.create') : t('login.signin')}
                  {!loading && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>

              <div className="mt-5 pt-5 border-t border-[var(--color-border)]">
                <button
                  onClick={() => { setIsRegister(!isRegister); setError('') }}
                  className="w-full text-center text-sm text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] transition-colors duration-150"
                >
                  {isRegister ? t('login.hasAccount') : t('login.noAccount')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
