import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MessageSquarePlus, X, Send, Loader2, Star, CheckCircle2 } from 'lucide-react'
import { submitFeedback } from '../../lib/api'
import { trackFeedback } from '../../lib/analytics'

const CATEGORIES = ['general', 'bug', 'feature', 'content', 'ui'] as const

export default function FeedbackWidget() {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const [category, setCategory] = useState<string>('general')
    const [subject, setSubject] = useState('')
    const [body, setBody] = useState('')
    const [rating, setRating] = useState<number | null>(null)
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const reset = () => {
        setCategory('general')
        setSubject('')
        setBody('')
        setRating(null)
        setError(null)
        setSent(false)
    }

    const handleSubmit = async () => {
        if (!subject.trim() || !body.trim()) return
        setSending(true)
        setError(null)
        try {
            await submitFeedback({
                category,
                subject: subject.trim(),
                body: body.trim(),
                rating: rating ?? undefined,
                page_url: window.location.pathname,
            })
            trackFeedback(category)
            setSent(true)
            setTimeout(() => {
                setOpen(false)
                reset()
            }, 2000)
        } catch (err: any) {
            setError(err.message || 'Failed to send feedback')
        } finally {
            setSending(false)
        }
    }

    if (!open) {
        return (
            <button
                onClick={() => setOpen(true)}
                className="fixed bottom-6 right-6 z-50 p-3.5 rounded-full bg-[var(--color-ai-accent)] text-white shadow-lg hover:shadow-xl transition-all duration-200 hover:scale-105"
                title={t('feedback.title', 'Send Feedback')}
            >
                <MessageSquarePlus className="w-5 h-5" />
            </button>
        )
    }

    return (
        <div className="fixed bottom-6 right-6 z-50 w-[360px] max-h-[520px] bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--color-border)]">
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {t('feedback.title', 'Send Feedback')}
                </h3>
                <button
                    onClick={() => { setOpen(false); reset() }}
                    className="p-1 rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-text-tertiary)]"
                >
                    <X className="w-4 h-4" />
                </button>
            </div>

            {sent ? (
                <div className="flex flex-col items-center justify-center py-12 px-6 gap-3">
                    <CheckCircle2 className="w-10 h-10 text-[var(--color-trust-high)]" />
                    <p className="text-sm font-medium text-[var(--color-text-primary)]">
                        {t('feedback.thankYou', 'Thank you for your feedback!')}
                    </p>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    {/* Category */}
                    <div>
                        <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                            {t('feedback.category', 'Category')}
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                            {CATEGORIES.map((cat) => (
                                <button
                                    key={cat}
                                    onClick={() => setCategory(cat)}
                                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${category === cat
                                        ? 'border-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10 text-[var(--color-ai-accent)]'
                                        : 'border-[var(--color-border)] text-[var(--color-text-tertiary)] hover:border-[var(--color-text-secondary)]'
                                        }`}
                                >
                                    {t(`feedback.cat_${cat}`, cat.charAt(0).toUpperCase() + cat.slice(1))}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Subject */}
                    <div>
                        <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                            {t('feedback.subject', 'Subject')}
                        </label>
                        <input
                            type="text"
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                            maxLength={255}
                            placeholder={t('feedback.subjectPlaceholder', 'Brief description...')}
                            className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:border-[var(--color-ai-accent)]"
                        />
                    </div>

                    {/* Body */}
                    <div>
                        <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                            {t('feedback.details', 'Details')}
                        </label>
                        <textarea
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            maxLength={5000}
                            rows={4}
                            placeholder={t('feedback.detailsPlaceholder', 'Tell us more...')}
                            className="w-full px-3 py-2 text-sm bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:border-[var(--color-ai-accent)] resize-none"
                        />
                    </div>

                    {/* Rating */}
                    <div>
                        <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                            {t('feedback.rating', 'How are you enjoying the app?')}
                        </label>
                        <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                    key={n}
                                    onClick={() => setRating(rating === n ? null : n)}
                                    className="p-1 transition-colors"
                                >
                                    <Star
                                        className={`w-5 h-5 ${(rating ?? 0) >= n
                                            ? 'text-yellow-400 fill-yellow-400'
                                            : 'text-[var(--color-text-tertiary)]'
                                            }`}
                                    />
                                </button>
                            ))}
                        </div>
                    </div>

                    {error && (
                        <p className="text-xs text-[var(--color-trust-low)]">{error}</p>
                    )}
                </div>
            )}

            {/* Footer */}
            {!sent && (
                <div className="px-5 py-3 border-t border-[var(--color-border)]">
                    <button
                        onClick={handleSubmit}
                        disabled={sending || !subject.trim() || !body.trim()}
                        className="w-full py-2.5 text-sm font-medium rounded-xl bg-[var(--color-ai-accent)] text-white hover:bg-[var(--color-ai-accent)]/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-colors"
                    >
                        {sending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <>
                                <Send className="w-4 h-4" />
                                {t('feedback.send', 'Send Feedback')}
                            </>
                        )}
                    </button>
                </div>
            )}
        </div>
    )
}
