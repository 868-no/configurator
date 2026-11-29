import type { ReactNode } from 'react'
import type { GraphicName } from '../patches/patches'

// 48 x 48 line drawings. Strokes take the text colour; .fill takes the accent.

// Norway, roughly, with a dot where the region is.
const norway = 'M12 42c-5-3-6-9-3-14 3-6 9-9 13-14 4-5 8-9 15-10l5 1-3 5c-5 1-8 5-11 9-3 5-3 9-5 14-2 5-6 9-11 9z'
const region = (cx: number, cy: number) => (
  <>
    <path d={norway} />
    <circle className="fill" cx={cx} cy={cy} r="4.5" />
  </>
)

const drawings: Record<GraphicName, ReactNode> = {
  moving: (
    <>
      <path d="M5 38c8 0 8-10 16-10s8-10 16-10" strokeDasharray="3 4" />
      <circle className="fill" cx="38" cy="14" r="5" />
      <path d="M5 38h0" />
      <circle cx="6" cy="38" r="2" />
    </>
  ),
  vehicle: (
    <>
      <path d="M4 33v-7l6-2 5-8h15l7 8 7 2v7" />
      <path d="M4 33h5M19 33h10M39 33h5" />
      <circle className="fill" cx="14" cy="34" r="5" />
      <circle className="fill" cx="34" cy="34" r="5" />
      <path d="M28 16V5" />
    </>
  ),
  still: (
    <>
      <path d="M24 38C16 28 13 23 13 18a11 11 0 0 1 22 0c0 5-3 10-11 20z" />
      <circle className="fill" cx="24" cy="18" r="4" />
      <path d="M10 43h28" />
    </>
  ),
  plug: (
    <>
      <path d="M18 6v10M30 6v10" />
      <path className="fill" d="M12 16h24v6a12 12 0 0 1-24 0z" />
      <path d="M24 34v10" />
    </>
  ),
  battery: (
    <>
      <rect x="5" y="15" width="34" height="18" rx="3" />
      <path d="M43 21v6" />
      <rect className="fill" x="10" y="20" width="14" height="8" />
    </>
  ),
  solar: (
    <>
      <circle cx="35" cy="12" r="5" />
      <path d="M35 2v2M35 20v2M25 12h2M43 12h2M28 5l1.5 1.5M42 5l-1.5 1.5M42 19l-1.5-1.5" />
      <path className="fill" d="M10 26h24l6 16H4z" />
      <path d="M7 34h30M22 26v16" />
    </>
  ),
  person: (
    <>
      <circle className="fill" cx="24" cy="11" r="6" />
      <path d="M11 43V32a13 13 0 0 1 26 0v11" />
      <path d="M19 43V33M29 43V33" />
    </>
  ),
  building: (
    <>
      <path d="M6 24 22 10l16 14" />
      <path d="M10 21v21h24V21" />
      <rect className="fill" x="18" y="30" width="8" height="12" />
      <path d="M38 24V5M34 9l4-4 4 4" />
    </>
  ),
  tower: (
    <>
      <path d="M3 43c8-12 14-17 21-17s13 5 21 17" />
      <path d="M24 26V7" />
      <path className="fill" d="m27 15 12-3v8l-12 3z" />
      <path d="M17 6a9 9 0 0 0 0 9M13 3a15 15 0 0 0 0 15" />
    </>
  ),
  online: (
    <>
      <circle className="fill" cx="24" cy="24" r="17" />
      <path d="M7 24h34M24 7c-6 5-8 11-8 17s2 12 8 17c6-5 8-11 8-17s-2-12-8-17z" />
    </>
  ),
  offline: (
    <>
      <circle cx="24" cy="24" r="17" />
      <path d="M7 24h34M24 7c-6 5-8 11-8 17s2 12 8 17c6-5 8-11 8-17s-2-12-8-17z" />
      <path className="fill" d="M8 40 40 8" />
    </>
  ),
  shared: (
    <>
      <circle className="fill" cx="24" cy="23" r="18" />
      <path d="M24 35c-5-6-7.5-9.5-7.5-13.5a7.5 7.5 0 0 1 15 0c0 4-2.5 7.5-7.5 13.5z" />
      <circle cx="24" cy="21" r="2" />
    </>
  ),
  hidden: (
    <>
      <path d="M24 40C16 30 13 25 13 20a11 11 0 0 1 22 0c0 5-3 10-11 20z" />
      <circle cx="24" cy="20" r="4" />
      <path className="fill" d="M8 40 40 8" />
    </>
  ),
  north: region(36, 8),
  mid: region(24, 20),
  west: region(11, 29),
  east: region(19, 33),
  south: region(13, 39),
}

export function Graphic({ name }: { name: GraphicName }) {
  return (
    <svg className="graphic" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">
      {drawings[name]}
    </svg>
  )
}
