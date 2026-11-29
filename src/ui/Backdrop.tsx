import { useEffect, useRef } from 'react'

// The page background: a mesh of nodes and links drawn on a canvas. Each node
// drifts a little around its place, its links following, and two soft lights
// in the accent colour wander across, like traffic moving through the mesh.
// With reduced motion it is drawn once and stays still.

/** One repeating tile of the mesh, in CSS pixels. */
const TILE = 240
/** x, y, radius. */
const NODES: [number, number, number][] = [
  [30, 40, 3.5], [120, 25, 2.5], [200, 70, 3.5], [70, 120, 2.5],
  [160, 140, 4.5], [40, 200, 3.5], [130, 210, 2.5], [215, 190, 3.5],
]
/** from, to, and the tile offset of `to`: links that leave a tile land in its neighbour. */
const LINKS: [number, number, number, number][] = [
  [0, 1, 0, 0], [1, 2, 0, 0], [2, 4, 0, 0], [4, 3, 0, 0], [3, 0, 0, 0], [1, 4, 0, 0],
  [3, 5, 0, 0], [5, 6, 0, 0], [6, 4, 0, 0], [4, 7, 0, 0], [7, 6, 0, 0],
  [2, 0, 1, 0], [7, 5, 1, 0], [6, 1, 0, 1], [5, 0, 0, 1],
]
/** How far a node strays from its place. */
const DRIFT = 9
/** The drift is slow, so a few frames a second look the same as sixty and cost a fraction. */
const FRAME_MS = 1000 / 12
/** The mesh is hairlines behind the content: extra pixels on dense screens buy nothing. */
const MAX_SCALE = 1

/** A stable pseudo-random number in [0, 1) for a node, so each moves on its own. */
function hash(tx: number, ty: number, i: number, salt: number): number {
  const n = Math.sin(tx * 127.1 + ty * 311.7 + i * 74.7 + salt * 19.19) * 43758.5453
  return n - Math.floor(n)
}

function nodeAt(tx: number, ty: number, i: number, seconds: number): [number, number] {
  const [x, y] = NODES[i]
  const turn = 2 * Math.PI
  // Two slow sines per axis with unrelated periods (9 to 23 s): a wander, not a circle.
  const dx = Math.sin(seconds / (9 + 8 * hash(tx, ty, i, 1)) * turn + turn * hash(tx, ty, i, 2))
  const dy = Math.cos(seconds / (11 + 12 * hash(tx, ty, i, 3)) * turn + turn * hash(tx, ty, i, 4))
  return [tx * TILE + x + DRIFT * dx, ty * TILE + y + DRIFT * dy]
}

function draw(ctx: CanvasRenderingContext2D, width: number, height: number, seconds: number, line: string, accent: string) {
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, width, height)

  // The mesh, as a shape: its colour comes afterwards.
  const columns = Math.ceil(width / TILE)
  const rows = Math.ceil(height / TILE)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.fillStyle = '#000'
  ctx.beginPath()
  for (let ty = -1; ty <= rows; ty++) {
    for (let tx = -1; tx <= columns; tx++) {
      for (const [from, to, ox, oy] of LINKS) {
        const [x1, y1] = nodeAt(tx, ty, from, seconds)
        const [x2, y2] = nodeAt(tx + ox, ty + oy, to, seconds)
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
      }
    }
  }
  ctx.stroke()
  ctx.beginPath()
  for (let ty = -1; ty <= rows; ty++) {
    for (let tx = -1; tx <= columns; tx++) {
      for (let i = 0; i < NODES.length; i++) {
        const [x, y] = nodeAt(tx, ty, i, seconds)
        ctx.moveTo(x + NODES[i][2], y)
        ctx.arc(x, y, NODES[i][2], 0, 2 * Math.PI)
      }
    }
  }
  ctx.fill()

  // Colour it: the hairline colour everywhere, the accent where a light falls.
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = line
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'source-atop'
  const lights: [number, number, number][] = [
    [0.5 + 0.45 * Math.sin(seconds / 17), 0.42 - 0.42 * Math.cos(seconds / 23), 420],
    [0.5 - 0.42 * Math.cos(seconds / 13), 0.6 + 0.35 * Math.sin(seconds / 19 + 1), 290],
  ]
  for (const [fx, fy, radius] of lights) {
    const x = fx * width
    const y = fy * height
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius)
    glow.addColorStop(0, accent)
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
  }
}

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let line = ''
    let accent = ''
    let frame = 0
    let last = -Infinity

    const paint = (ms: number) => {
      if (ms - last >= FRAME_MS) {
        last = ms
        draw(ctx, innerWidth, innerHeight, still.matches ? 0 : ms / 1000, line, accent)
      }
      if (!still.matches) frame = requestAnimationFrame(paint)
    }
    // Sizes the canvas to the window, re-reads the theme, and (re)starts drawing.
    const setUp = () => {
      cancelAnimationFrame(frame)
      const scale = Math.min(devicePixelRatio || 1, MAX_SCALE)
      last = -Infinity
      canvas.width = Math.round(innerWidth * scale)
      canvas.height = Math.round(innerHeight * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      const style = getComputedStyle(document.documentElement)
      line = style.getPropertyValue('--line').trim()
      accent = style.getPropertyValue('--accent').trim()
      paint(performance.now())
    }

    setUp()
    addEventListener('resize', setUp)
    still.addEventListener('change', setUp)
    // The theme is data-theme on <html>: the viewer's choice, or the browser's preference (ui/ThemeSwitch.tsx).
    const theme = new MutationObserver(setUp)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('resize', setUp)
      still.removeEventListener('change', setUp)
      theme.disconnect()
    }
  }, [])

  return <canvas ref={ref} className="backdrop" aria-hidden="true" />
}
