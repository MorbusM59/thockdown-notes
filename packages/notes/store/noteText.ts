import { sanitizeDocumentText, sanitizedFirstLine, truncateTitle, type CanonicalText } from '@thockdown/visualizer/shared/textSanitization'

/** The form every note's text is stored in. */
export function normalizeText(text: string): CanonicalText {
  return sanitizeDocumentText(text)
}

export function titleFromText(text: string): string {
  const firstLine = sanitizedFirstLine(text)
  if (firstLine.startsWith('# ')) {
    return truncateTitle(firstLine.slice(2).trim())
  }

  return 'Missing title'
}
