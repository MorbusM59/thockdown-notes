import type { SelectionFormats } from '@thockdown/notes/editor/selectionFormats'
import type { FormatName } from './editorActions'

/** THE TEXT FORMATS as the phone offers them, in their order: their names and icons, and what says that the caret is in one. */
export const FORMAT_BUTTONS: readonly (readonly [name: FormatName, label: string, icon: string, isOn?: (formats: SelectionFormats) => boolean])[] = [
  ['bold', 'Bold', 'fa-bold', (on) => on.bold],
  ['italic', 'Italic', 'fa-italic', (on) => on.italic],
  ['strikethrough', 'Strikethrough', 'fa-strikethrough', (on) => on.strikethrough],
  ['inlineCode', 'Inline code', 'fa-code', (on) => on.inlineCode],
  ['link', 'Link', 'fa-link'],
  ['heading1', 'Heading 1', 'fa-heading', (on) => on.headingLevel === 1],
  ['heading2', 'Heading 2', 'fa-heading', (on) => on.headingLevel === 2],
  ['heading3', 'Heading 3', 'fa-heading', (on) => on.headingLevel === 3],
  ['blockquote', 'Blockquote', 'fa-quote-left', (on) => on.blockquote],
  ['codeBlock', 'Code block', 'fa-terminal', (on) => on.codeBlock],
  ['bulletedList', 'Bulleted list', 'fa-list', (on) => on.bulletedList],
  ['numberedList', 'Numbered list', 'fa-list-ol', (on) => on.numberedList],
  ['checklist', 'Checklist', 'fa-square-check', (on) => on.checklist],
  ['table', 'Table', 'fa-table', (on) => on.table],
  ['horizontalRule', 'Horizontal rule', 'fa-window-minimize'],
]
