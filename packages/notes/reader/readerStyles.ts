/**
 * The reader's text styles, declared once: each is a class (`style-<key>`,
 * reader.css) and a row of the Reader Font picker. The faces are
 * readerFonts.css's, except Sour Gummy and Boogaloo, which the interface has
 * too (packages/look).
 */
export const READER_STYLES = [
  { key: 'modern', label: 'Quicksand', family: "'Quicksand', 'Segoe UI', sans-serif" },
  { key: 'narrow', label: 'Roboto Condensed', family: "'Roboto Condensed', 'Segoe UI', sans-serif" },
  { key: 'cute', label: 'Sour Gummy', family: "'Sour Gummy', 'Quicksand', 'Segoe UI', sans-serif" },
  { key: 'boogaloo', label: 'Boogaloo', family: "'Boogaloo', 'Comic Sans MS', 'Chalkboard SE', cursive" },
  { key: 'print', label: 'Big Shoulders', family: "'Big Shoulders', 'Times New Roman', Georgia, serif" },
  { key: 'calibrilight', label: 'Carlito', family: "'Carlito', 'Calibri Light', 'Segoe UI', sans-serif" },
  { key: 'opensans', label: 'Open Sans', family: "'Open Sans', 'Segoe UI', sans-serif" },
  { key: 'notoserif', label: 'Noto Serif', family: "'Noto Serif', Georgia, serif" },
  { key: 'neuton', label: 'Neuton', family: "'Neuton', Georgia, serif" },
  { key: 'faunaone', label: 'Fauna One', family: "'Fauna One', Georgia, serif" },
  { key: 'fredericka', label: 'Fredericka', family: "'Fredericka the Great', 'Comic Sans MS', cursive" },
  { key: 'bubblerone', label: 'Bubbler One', family: "'Bubbler One', 'Segoe UI', sans-serif" },
] as const

export type ReaderStyleKey = (typeof READER_STYLES)[number]['key']

export function isReaderStyleKey(value: unknown): value is ReaderStyleKey {
  return READER_STYLES.some((style) => style.key === value)
}
