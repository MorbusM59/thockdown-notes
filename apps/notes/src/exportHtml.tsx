// The page a PDF export prints: the note rendered to static HTML with the
// view's own styles written into it. Imported on demand by the export
// (App.tsx), never statically: React's server renderer and the export's styles
// are parsed at every start otherwise, for a step most sessions never take.

import type { ReaderStyleKey } from '@thockdown/notes/reader/readerStyles'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import {
  createPreviewMarkdownComponents,
  PREVIEW_MARKDOWN_NOOP_NAVIGATE,
  PREVIEW_MARKDOWN_REMARK_PLUGINS,
  previewUrlTransform,
} from '@thockdown/notes/reader/PreviewMarkdown'
import { NoteSurroundingsContext, type NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { buildExportCss, type ExportFontSize, type ExportSpacing } from './exportStyles'
import { exportPageScript } from './exportTableFit'

export interface ExportView {
  viewStyle: ReaderStyleKey
  viewFontSize: ExportFontSize
  viewSpacing: ExportSpacing
  viewLetterSpacingEm: number
}

export async function buildExportHtml(
  markdownText: string,
  title: string,
  { viewStyle, viewFontSize, viewSpacing, viewLetterSpacingEm }: ExportView,
  /** What lies beside the exported note, where it is a file (fileSurroundings.ts). */
  surroundings: NoteSurroundings | null,
): Promise<string> {
  const exportCss = await buildExportCss(viewStyle, viewFontSize, viewSpacing, viewLetterSpacingEm)

  const markdownHtml = renderToStaticMarkup(
    <div className="pdf-exporter-page">
      <div className={`pdf-exporter-markdown-preview markdown-preview style-${viewStyle}`}>
        <NoteSurroundingsContext.Provider value={surroundings}>
        <ReactMarkdown
          remarkPlugins={PREVIEW_MARKDOWN_REMARK_PLUGINS}
          components={createPreviewMarkdownComponents(PREVIEW_MARKDOWN_NOOP_NAVIGATE, PREVIEW_MARKDOWN_NOOP_NAVIGATE)}
          urlTransform={previewUrlTransform}
        >
          {markdownText}
        </ReactMarkdown>
        </NoteSurroundingsContext.Provider>
      </div>
    </div>,
  )

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${renderToStaticMarkup(<title>{title}</title>)}
<base href="${document.location.href}">
<style>${exportCss}</style>
</head>
<body>
${markdownHtml}
<script>${exportPageScript()}</script>
</body>
</html>`
}
