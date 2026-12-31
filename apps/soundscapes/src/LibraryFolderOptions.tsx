/** The library folder in the options (libraryFolder.ts): which it is, its backup of the notes, and a copy of all notes as files. */
import { backUpNow, exportNotes, useLibraryFolder } from './libraryFolder'
import { DockButton, NotesNotice } from './noteDock'
import { chooseLibraryFolder, showNotesNotice } from './noteStore'

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function LibraryFolderOptions() {
  const { folder, backedUpAt, changed, failed, working } = useLibraryFolder()
  const backup = working === 'backup' ? 'Backing up the notes...'
    : failed ? 'The last backup did not work. The folder may be gone or full.'
    : backedUpAt === null ? 'The notes are not backed up yet.'
    : `Last backup: ${WHEN.format(backedUpAt)}.${changed ? '' : ' Nothing has changed since.'}`
  return (
    <div className="mobile-library-folder">
      <NotesNotice />
      <p className="mobile-notes-empty">
        {folder
          ? <>Your library folder is &quot;{folder.name}&quot;. The notes are backed up to it once a day, when something has changed. {backup}</>
          : 'Your notes exist only inside this app, and are gone when it is removed. Choose a library folder to have them backed up there.'}
      </p>
      <div className="options-loadout-grid" role="group" aria-label="Library Folder">
        <DockButton className="" label="Choose the library folder" icon="fa-folder-open" onTap={() => { void chooseLibraryFolder() }} />
        <DockButton className="" label="Back up now" icon="fa-shield-halved" dimmed={!folder || working !== null} onTap={() => { void backUpNow() }} />
        <DockButton className="" label="Export all notes as files" icon="fa-file-export" dimmed={!folder || working !== null} onTap={() => { void exportNotes().then(showNotesNotice) }} />
      </div>
    </div>
  )
}
