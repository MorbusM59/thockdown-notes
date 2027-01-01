/** The text in the typing strip (TypingStrip.tsx): the Editor's own editor, over a text that lives as long as it is shown. */
import { useCallback, useMemo, useRef } from 'react'
import { CM6Editor } from '@thockdown/notes/editor/CM6Editor'
import type { EditorAdapter, EditorBindings } from '@thockdown/notes/editor/EditorContract'
import type { EditorFont } from '@thockdown/notes/editor/editorFont'
import '@thockdown/notes/editor/editor.css'
import { editorChanged } from './editorActions'
import { KEY_RULES, KEYS_HOST, useEditorFace, useKeysOnText } from './keysOnText'

export default function TypingStripText({ font }: { font: EditorFont }) {
  const { family, metrics, fontReady } = useEditorFace(font)
  const paneRef = useRef<HTMLDivElement | null>(null)
  const adapterRef = useRef<EditorAdapter | null>(null)
  const textRef = useRef('')
  const read = useCallback(() => textRef.current, [])
  const takeKeyboard = useKeysOnText(paneRef, adapterRef, read)
  const bindings = useMemo<EditorBindings>(() => ({
    ...KEY_RULES,
    onSelectionChange: ({ selection }) => editorChanged({ text: textRef.current, selection, previousText: textRef.current, edits: [] }),
    onTextChange: ({ text, previousText, selection, edits }) => {
      textRef.current = text
      editorChanged({ text, selection, previousText, edits })
    },
  }), [])
  // The whole strip is for text: none of it is kept clear above or below the caret's rows.
  const onReady = useCallback(() => {
    adapterRef.current?.applySnapshot({ viewportLines: { topBoundaryLines: 0, bottomBoundaryLines: 0, scrollTopLines: 0 } })
  }, [])
  return (
    <div ref={paneRef} className="edit-container">
      <div className="markdown-editor-texture" />
      <CM6Editor
        host={KEYS_HOST}
        bindings={bindings}
        adapterRef={adapterRef}
        onTextShown={takeKeyboard}
        onSurfaceReady={onReady}
        isSectionActive
        noteId="typing-strip"
        readText={read}
        textKey="typing-strip"
        fontFamily={family}
        fontSizePx={metrics.fontSizePx}
        lineHeightPx={metrics.lineHeightPx}
        glyphWidthPx={metrics.glyphWidthPx}
        cellWidthPx={metrics.cellWidthPx}
        fontReady={fontReady}
      />
    </div>
  )
}
