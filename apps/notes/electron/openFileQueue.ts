/**
 * Files the operating system asked the app to open (a command line, a second
 * launch, macOS's `open-file`), on their way to the page.
 *
 * The page can only be told once it is listening, which is well after its
 * window exists: it loads, restores its state, then asks for what is
 * waiting. Everything asked for before that waits here; sent to a page still
 * loading it was lost, which is what happened to all but one of several files
 * opened together from a file manager.
 */
export class OpenFileQueue {
  private waiting: string[] = [];
  private send: ((filePath: string) => void) | null = null;

  open(filePaths: readonly string[]): void {
    for (const filePath of filePaths) {
      if (this.send) this.send(filePath);
      else if (!this.waiting.includes(filePath)) this.waiting.push(filePath);
    }
  }

  /** The page is listening: `send` reaches it from now on. Returns what waited for it. */
  attach(send: (filePath: string) => void): string[] {
    this.send = send;
    return this.waiting.splice(0);
  }

  /** The page stopped listening (reloaded, crashed or closed). */
  detach(): void {
    this.send = null;
  }
}
