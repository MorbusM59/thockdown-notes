/** Android's clipboard, through the app's own side: a WebView lets no page read it, and none write to it out of a hold (ClipboardPlugin.java). */
import { Capacitor, registerPlugin } from '@capacitor/core'

interface ClipboardPlugin {
  read(): Promise<{ text: string }>
  write(options: { text: string }): Promise<void>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<ClipboardPlugin>('Clipboard') : null

export const readClipboard = async (): Promise<string> => (plugin ? (await plugin.read()).text : navigator.clipboard.readText())
export const writeClipboard = (text: string): Promise<void> => (plugin ? plugin.write({ text }) : navigator.clipboard.writeText(text))
