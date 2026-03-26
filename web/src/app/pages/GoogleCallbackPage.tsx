import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { googleAuth } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from 'react-i18next'
import { Loader2, AlertCircle } from 'lucide-react'
import { PENDING_REF_KEY } from './JoinPage'

export default function GoogleCallbackPage() {
    const { t } = useTranslation()
    const [searchParams] = useSearchParams()
    const navigate = useNavigate()
    const setUser = useAuthStore((s) => s.setUser)
    const [error, setError] = useState('')

    useEffect(() => {
        const code = searchParams.get('code')
        if (!code) {
            setError(t('googleCallback.noCode'))
            return
        }

        // Carry any pending referral code (set by JoinPage) into the auth call
        const pendingRef = localStorage.getItem(PENDING_REF_KEY) || undefined

        const redirectUri = `${window.location.origin}/auth/google/callback`
        googleAuth(code, redirectUri, pendingRef)
            .then((user) => {
                // Clear pending referral code after successful auth regardless of outcome
                if (pendingRef) localStorage.removeItem(PENDING_REF_KEY)
                setUser(user)
                navigate(user.onboarding_completed ? '/' : '/onboarding', { replace: true })
            })
            .catch((err) => {
                setError(err.message || t('googleCallback.authFailed'))
            })
    }, [searchParams, navigate, setUser])

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[var(--color-surface)]">
                <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-8 max-w-sm text-center">
                    <AlertCircle className="w-8 h-8 text-[var(--color-trust-low)] mx-auto mb-3" />
                    <h2 className="font-semibold text-[var(--color-text-primary)] mb-2">{t('googleCallback.title')}</h2>
                    <p className="text-sm text-[var(--color-text-tertiary)] mb-4">{error}</p>
                    <button
                        onClick={() => navigate('/login', { replace: true })}
                        className="px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90"
                    >
                        {t('googleCallback.backToLogin')}
                    </button>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-surface)]">
            <div className="text-center">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ai-accent)] mx-auto mb-3" />
                <p className="text-sm text-[var(--color-text-tertiary)]">{t('googleCallback.signingIn')}</p>
            </div>
        </div>
    )
}
