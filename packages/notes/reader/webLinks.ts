// Where a note's web links open: outside the app. Each app says how (the
// desktop through its main process); without one, a new browser window.

let opener = (url: string): void => { window.open(url, '_blank', 'noopener,noreferrer') }

export function installWebLinkOpener(open: (url: string) => void): void {
  opener = open
}

export function openWebLink(url: string): void {
  opener(url)
}
