import { Puzzle } from 'lucide-react'

/** Which form of the word the text has: potential, negative, past. */
export function WordForm({ forms }: { forms?: string[] }) {
  if (!forms?.length) return null
  return <span className="word-form" role="note" aria-label={`Form in the text: ${forms.join(', ')}`} data-tip="The form in the text"><Puzzle size={14} aria-hidden />{forms.join(' · ')}</span>
}
