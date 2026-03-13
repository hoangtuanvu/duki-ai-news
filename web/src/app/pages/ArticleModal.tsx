import { useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import ArticlePage from './ArticlePage'

export default function ArticleModal() {
    const navigate = useNavigate()

    const handleClose = () => navigate(-1)

    // ESC key closes modal
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') handleClose()
        }
        document.addEventListener('keydown', handler)
        return () => document.removeEventListener('keydown', handler)
    }, [])

    // Prevent body scroll while modal is open
    useEffect(() => {
        document.body.style.overflow = 'hidden'
        return () => { document.body.style.overflow = '' }
    }, [])

    return (
        <div className="fixed inset-0 z-50 flex justify-end">
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
                onClick={handleClose}
            />

            {/* Slide-in panel */}
            <div
                className="relative w-full max-w-2xl bg-[var(--color-surface)] overflow-y-auto shadow-2xl"
                style={{ animation: 'slideInRight 0.25s ease-out' }}
            >
                {/* Close button */}
                <div className="sticky top-0 z-10 flex justify-end p-4 bg-gradient-to-b from-[var(--color-surface)] via-[var(--color-surface)] to-transparent">
                    <button
                        onClick={handleClose}
                        className="p-2 rounded-lg bg-[var(--color-surface-card)] border border-[var(--color-border)] hover:bg-[var(--color-surface)] hover:border-[var(--color-ai-accent)]/30 transition-colors"
                        aria-label="Close"
                    >
                        <X className="w-4 h-4 text-[var(--color-text-secondary)]" />
                    </button>
                </div>

                <div className="px-6 pb-8 -mt-4">
                    <ArticlePage />
                </div>
            </div>

            <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); opacity: 0.8; }
          to   { transform: translateX(0);    opacity: 1; }
        }
      `}</style>
        </div>
    )
}
