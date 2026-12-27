import { memo } from 'react'
import { canLiftReaderText, READER_TEXT_LIFT_STEPS, readerTextLiftId, readerTextLiftSlope } from './readerTextLift'

/** The filters the grid beat picks from for the reader's page (`readerTextLift.ts`), for a text of this alpha. Mounted once per window. */
export const ReaderTextLiftFilters = memo(function ReaderTextLiftFilters({ textAlpha }: { textAlpha: number }) {
  if (!canLiftReaderText(textAlpha)) return null
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      {Array.from({ length: READER_TEXT_LIFT_STEPS + 1 }, (_, step) => (
        <filter key={step} id={readerTextLiftId(step)} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncA type="linear" slope={readerTextLiftSlope(textAlpha, step)} />
          </feComponentTransfer>
        </filter>
      ))}
    </svg>
  )
})
