/**
 * Fits every table of an exported page to the paper. Paper does not scroll, so
 * the columns past the page's edge would be missing from the PDF, and Chromium
 * would first draw the WHOLE document smaller to make room for them. Instead a
 * table that is too wide is drawn smaller by itself, no smaller than Chromium
 * would have drawn the document (two thirds), and where that is not enough its
 * words may break anywhere.
 *
 * It runs in the exported page, not in the app: `exportPageScript` writes its
 * source into the page, so it may use nothing from outside its own body. The
 * page is then laid out at the paper's width (`buildExportCss`).
 */
export function fitTablesToPage(): void {
  for (const box of document.querySelectorAll('.markdown-table-box')) {
    const table = box.querySelector('table')
    if (!table || box.scrollWidth <= box.clientWidth) continue
    // Rounded down, because letters do not shrink in exact proportion and a
    // table one pixel too wide would have its words broken for nothing.
    table.style.zoom = String(Math.max(2 / 3, Math.floor((box.clientWidth / box.scrollWidth) * 100) / 100))
    if (box.scrollWidth > box.clientWidth) table.style.overflowWrap = 'anywhere'
  }
}

/** The exported page's one script: the fit, taken when the printing starts. */
export function exportPageScript(): string {
  return `addEventListener('beforeprint', ${fitTablesToPage.toString()})`
}
