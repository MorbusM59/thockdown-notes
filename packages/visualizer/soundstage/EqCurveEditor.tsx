import { useCallback, useMemo } from 'react'

import type { CurvePoint } from '@thockdown/visualizer/shared/drawnCurve'
import {
  EQ_DB_MAX,
  EQ_DB_STEP,
  EQ_DEFAULT_HANDLE,
  EQ_HANDLE_MAX,
  EQ_HANDLE_STEP,
  EQ_HIGH_HZ,
  EQ_LOW_HZ,
  EQ_PLANE,
  EQ_SEMITONE_STEP,
  EQ_SPAN_SEMITONES,
  eqFromPlane,
  eqToPlane,
  hzAtSemitones,
  semitonesOf,
  type EqPoint,
} from '@thockdown/visualizer/shared/musicEqCurve'
import { CurveEditor, type CurveAxisFormat, type CurveGridLine } from '@thockdown/interaction/CurveEditor'

/** One dotted line per octave above 20 Hz, and a dashed one at 0 dB. */
const VERTICALS: readonly CurveGridLine[] = Array.from({ length: Math.floor(EQ_SPAN_SEMITONES / 12) }, (_, k) => ({ at: (k + 1) * 12, kind: 'dotted' }))
const HORIZONTALS: readonly CurveGridLine[] = [{ at: 0, kind: 'dashed' }]

/** Whole hertz, and from 1000 on thousands to three digits: 440, 1.5k, 12.3k, 20k. */
function formatHz(hz: number): string {
  const whole = Math.round(hz)
  return whole < 1000 ? String(whole) : `${Number((whole / 1000).toPrecision(3))}k`
}

const FREQUENCY: CurveAxisFormat = {
  display: (semitones) => formatHz(hzAtSemitones(semitones)),
  raw: (semitones) => String(Math.round(hzAtSemitones(semitones))),
  parse: (hz) => (hz > 0 ? semitonesOf(hz) : NaN),
  noun: 'frequency in Hz',
  description: `Where the point sits, from ${EQ_LOW_HZ} to ${EQ_HIGH_HZ} Hz. Tap again to type.`,
  fixedDescription: `The first and last points stay at ${EQ_LOW_HZ} Hz and ${formatHz(EQ_HIGH_HZ)}.`,
}

const GAIN: CurveAxisFormat = {
  display: (db) => `${db > 0 ? '+' : ''}${db.toFixed(1)}`,
  raw: (db) => String(db),
  parse: (db) => db,
  noun: 'gain in dB',
  description: `How much louder or quieter the music is here, from -${EQ_DB_MAX} to +${EQ_DB_MAX} dB. Tap again to type.`,
}

/** The music EQ curve (`shared/musicEqCurve.ts`): the shared curve editor on the EQ's plane of semitones by dB. */
export function EqCurveEditor({ curve, onChange }: { curve: EqPoint[]; onChange: (next: EqPoint[]) => void }) {
  const points = useMemo(() => eqToPlane(curve), [curve])
  const change = useCallback((next: CurvePoint[]) => onChange(eqFromPlane(next)), [onChange])
  return (
    <CurveEditor
      plane={EQ_PLANE}
      curve={points}
      onChange={change}
      xStep={EQ_SEMITONE_STEP}
      yStep={EQ_DB_STEP}
      handleStep={EQ_HANDLE_STEP}
      handleDescription={`How round the curve is here: 0 is a corner, ${EQ_HANDLE_MAX} the widest bend. Tap again to type.`}
      defaultHandle={EQ_DEFAULT_HANDLE}
      verticals={VERTICALS}
      horizontals={HORIZONTALS}
      x={FREQUENCY}
      y={GAIN}
      columnHeaders={['#', 'Hz', 'dB', 'shape']}
      pointLabel={(index) => String(index)}
      ariaLabel="Music EQ curve"
      tooltip={`EQ curve: 20 Hz to 20 kHz, -${EQ_DB_MAX} to +${EQ_DB_MAX} dB`}
    />
  )
}
