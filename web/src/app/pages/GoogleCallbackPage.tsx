import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { googleAuth } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { Loader2, AlertCircle } from 'lucide-react'

export default function GoogleCallbackPage() {
    const [searchParams] = useSearchParams()
    const navigate = useNavigate()
    const setUser = useAuthStore((s) => s.setUser)
    const [error, setError] = useState('')

    useEffect(() => {
        const code = searchParams.get('code')
        if (!code) {
            setError('No authorization code received')
            return
        }

        const redirectUri = `${window.location.origin}/auth/google/callback`
        googleAuth(code, redirectUri)
            .then((user) => {
                setUser(user)
                navigate(user.onboarding_completed ? '/' : '/onboarding', { replace: true })
            })
            .catch((err) => {
                setError(err.message || 'Google authentication failed')
            })
    }, [searchParams, navigate, setUser])

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[var(--color-surface)]">
                <div className="bg-[var(--color-surface-card)] rounded-2xl border border-[var(--color-border)] p-8 max-w-sm text-center">
                    <AlertCircle className="w-8 h-8 text-[var(--color-trust-low)] mx-auto mb-3" />
                    <h2 className="font-semibold text-[var(--color-text-primary)] mb-2">Authentication Failed</h2>
                    <p className="text-sm text-[var(--color-text-tertiary)] mb-4">{error}</p>
                    <button
                        onClick={() => navigate('/login', { replace: true })}
                        className="px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90"
                    >
                        Back to Login
                    </button>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-surface)]">
            <div className="text-center">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ai-accent)] mx-auto mb-3" />
                <p className="text-sm text-[var(--color-text-tertiary)]">Signing in with Google...</p>
            </div>
        </div>
    )
}
