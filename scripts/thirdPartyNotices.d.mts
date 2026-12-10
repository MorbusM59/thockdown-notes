import type { Plugin } from 'vite'

export interface ExtraNotice {
  name: string
  version: string
  license: string
  texts: string[]
}

export function noticesFor(packageDirs: Iterable<string>, extra?: ExtraNotice[]): string
export function createThirdPartyNotices(extra?: ExtraNotice[]): { collect: Plugin; emit: Plugin }
export function thirdPartyNotices(extra?: ExtraNotice[]): Plugin
export function ffmpegAndroidNotice(): ExtraNotice
