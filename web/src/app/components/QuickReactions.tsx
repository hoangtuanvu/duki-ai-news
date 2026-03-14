import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ThumbsUp, ThumbsDown, Bookmark, BookmarkCheck } from 'lucide-react'

interface Props {
  articleId: string
  isBookmarked: boolean
  isLiked: boolean
  onLike: () => void
  onDislike: () => void
  onBookmark: () => void
}

export default function QuickReactions({ articleId, isBookmarked, isLiked, onLike, onDislike, onBookmark }: Props) {
  const { t } = useTranslation()
  const [justDisliked, setJustDisliked] = useState(false)

  const handleDislike = () => {
    setJustDisliked(true)
    onDislike()
    setTimeout(() => setJustDisliked(false), 1500)
  }

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); onLike() }}
        title={t('quickReaction.like')}
        className={`p-1.5 rounded-lg transition-all ${
          isLiked
            ? 'text-[var(--color-trust-high)] bg-[var(--color-trust-high)]/10'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-high)] hover:bg-[var(--color-trust-high)]/8'
        }`}
      >
        <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); handleDislike() }}
        title={t('quickReaction.dislike')}
        className={`p-1.5 rounded-lg transition-all ${
          justDisliked
            ? 'text-[var(--color-trust-low)] bg-[var(--color-trust-low)]/10'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-trust-low)] hover:bg-[var(--color-trust-low)]/8'
        }`}
      >
        <ThumbsDown className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); onBookmark() }}
        title={t('quickReaction.bookmark')}
        className={`p-1.5 rounded-lg transition-all ${
          isBookmarked
            ? 'text-[var(--color-ai-accent)] bg-[var(--color-ai-accent)]/10'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-ai-accent)] hover:bg-[var(--color-ai-accent)]/8'
        }`}
      >
        {isBookmarked ? (
          <BookmarkCheck className="w-3.5 h-3.5 fill-current" />
        ) : (
          <Bookmark className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  )
}
