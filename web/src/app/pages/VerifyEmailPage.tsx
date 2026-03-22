import { useEffect, useRef, useState } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { verifyEmail } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { Newspaper, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export default function VerifyEmailPage() {
    const { t } = useTranslation()
    const [searchParams] = useSearchParams()
    const token = searchParams.get('token') ?? ''
    const navigate = useNavigate()
    const hasRequestedRef = useRef(false)

    const [status, setStatus] = useState<'pending' | 'success' | 'error'>('pending')
    const [message, setMessage] = useState('')

    useEffect(() => {
        if (hasRequestedRef.current) return
        hasRequestedRef.current = true

        if (!token) {
            setStatus('error')
            setMessage(t('verifyEmail.missingToken', 'No verification token found. Please check the link in your email.'))
            return
        }

        verifyEmail(token)
            .then((data: any) => {
                setStatus('success')
                setMessage(t('verifyEmail.success', 'Your email has been verified! Taking you to your feed…'))
                if (data?.user) {
                    useAuthStore.getState().setUser(data.user)
                }
                const target = data?.user?.onboarding_completed ? '/feeds' : '/onboarding'
                setTimeout(() => navigate(target, { replace: true }), 1500)
            })
            .catch((err: any) => {
                setStatus('error')
                const detail = err?.message || t('verifyEmail.errorGeneric', 'Verification failed. The link may have expired.')
                setMessage(detail)
            })
    }, [token])

    return (
        <div className="min-h-screen bg-[var(--color-surface)] flex items-center justify-center px-4">
            <div className="w-full max-w-md">
                {/* Brand */}
                <div className="text-center mb-8">
                    <div className="w-14 h-14 rounded-2xl bg-[var(--color-ai-accent)] flex items-center justify-center mx-auto mb-4 shadow-sm">
                        <Newspaper className="w-7 h-7 text-white" />
                    </div>
                    <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
                        Duki<span className="text-[var(--color-ai-accent)]">News</span>
                    </h1>
                </div>

                <div className="bg-[var(--color-surface-card)] rounded-2xl shadow-sm border border-[var(--color-border)] p-8 text-center">
                    {status === 'pending' && (
                        <div className="flex flex-col items-center gap-4">
                            <Loader2 className="w-10 h-10 text-[var(--color-ai-accent)] animate-spin" />
                            <p className="text-[var(--color-text-secondary)] text-sm">
                                {t('verifyEmail.verifying', 'Verifying your email…')}
                            </p>
                        </div>
                    )}

                    {status === 'success' && (
                        <div className="flex flex-col items-center gap-4">
                            <CheckCircle2 className="w-12 h-12 text-[var(--color-trust-high)]" />
                            <div>
                                <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1">
                                    {t('verifyEmail.successTitle', 'Email verified!')}
                                </h2>
                                <p className="text-sm text-[var(--color-text-secondary)]">{message}</p>
                            </div>
                            <p className="text-xs text-[var(--color-text-tertiary)]">
                                {t('verifyEmail.redirecting', 'Redirecting to your feed…')}
                            </p>
                        </div>
                    )}

                    {status === 'error' && (
                        <div className="flex flex-col items-center gap-4">
                            <XCircle className="w-12 h-12 text-[var(--color-trust-low)]" />
                            <div>
                                <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1">
                                    {t('verifyEmail.errorTitle', 'Verification failed')}
                                </h2>
                                <p className="text-sm text-[var(--color-text-secondary)]">{message}</p>
                            </div>
                            <div className="flex flex-col gap-2 w-full mt-2">
                                <Link
                                    to="/login"
                                    className="w-full py-2.5 bg-[var(--color-ai-accent)] text-white font-medium rounded-xl text-sm hover:bg-[var(--color-ai-accent)]/90 transition-colors duration-150 flex items-center justify-center"
                                >
                                    {t('verifyEmail.backToLogin', 'Back to sign in')}
                                </Link>
                                <p className="text-xs text-[var(--color-text-tertiary)]">
                                    {t('verifyEmail.requestNewLink', 'Sign in to request a new verification link.')}
                                </p>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
