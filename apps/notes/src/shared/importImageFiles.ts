import { imageMarkdown, type ImageImportResult, type ImageSourceResult } from '@thockdown/notes/images/images'
import { importStoredImage, reportNotStored } from '@thockdown/notes/images/storedImages'

/**
 * Stores dropped or pasted image files and answers with the Markdown for
 * those stored, one line each. Null when there were none.
 */
export async function importImageFilesAsMarkdown(files: File[]): Promise<string | null> {
  const lines: string[] = []
  const images: Array<{ name: string; result: ImageImportResult | ImageSourceResult }> = []
  for (const file of files) {
    const origin = window.thockdownExternalFiles?.getPathForFile(file) || null
    const bytes = await file.arrayBuffer().catch(() => null)
    const result = bytes ? await importStoredImage({ bytes: new Uint8Array(bytes), origin }) : { ok: false as const, reason: 'unreachable' as const }
    const name = file.name || 'image'
    images.push({ name, result })
    if (result.ok) lines.push(imageMarkdown(name.replace(/\.[^.]+$/, ''), result.id))
  }
  reportNotStored(images)
  return lines.length > 0 ? lines.join('\n') : null
}
