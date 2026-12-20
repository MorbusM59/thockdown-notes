// verify: reads-repository
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- a plain .mjs module, run by node as the generator
import { buildUiFontFacesCss, UI_FONT_FACES_CSS_PATH, UI_FONT_FILES, uiFontFamilyName } from './uiFontFaces.mjs'
import { UI_FONT_OPTIONS } from './uiTypography'

describe('normalised UI fonts', () => {
  it('the committed CSS is what the font files generate (node packages/look/uiFontFaces.mjs --write)', () => {
    expect(readFileSync(UI_FONT_FACES_CSS_PATH, 'utf8')).toBe(buildUiFontFacesCss())
  })

  it('every UI font option uses its normalised family, and every one has files', () => {
    for (const option of UI_FONT_OPTIONS) {
      expect(UI_FONT_FILES[option.label], option.label).toBeDefined()
      expect(option.family.startsWith(`'${uiFontFamilyName(option.label)}'`), option.label).toBe(true)
    }
  })
})
