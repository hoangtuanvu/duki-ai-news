import { useLocalPrefsStore } from '../../store/localPrefsStore'

interface Props {
  text: string
  className?: string
}

/** Highlights user-defined keywords in text with a yellow glow */
export default function HighlightedText({ text, className = '' }: Props) {
  const keywords = useLocalPrefsStore((s) => s.highlightKeywords)

  if (!keywords.length || !text) {
    return <span className={className}>{text}</span>
  }

  // Build regex from keywords, escaping special chars
  const escaped = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = text.split(regex)

  return (
    <span className={className}>
      {parts.map((part, i) => {
        const isMatch = keywords.some((kw) => part.toLowerCase() === kw.toLowerCase())
        if (isMatch) {
          return (
            <mark
              key={i}
              className="bg-yellow-300/40 dark:bg-yellow-400/20 text-inherit rounded-sm px-0.5 font-medium"
            >
              {part}
            </mark>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </span>
  )
}
