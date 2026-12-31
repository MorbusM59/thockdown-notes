// What the note code needs of the app it runs in, beside the database.

export interface NotePlatform {
  /** In hexadecimal; a string is hashed as UTF-8. Answers on the spot, since it is asked inside a transaction. */
  sha256(data: string | Uint8Array): string
  /** The bytes a text takes as UTF-8. */
  utf8Length(text: string): number
  /** Whether a note is the app's own, frozen for good (the desktop's User Guide). */
  isSealed(noteId: string): boolean
  /** The files behind external notes. */
  files: {
    nameOf(path: string): string
    read(path: string): Promise<string>
    /** False where the file cannot hold the text. */
    save(path: string, text: string): Promise<boolean>
  }
}
