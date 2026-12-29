import left from '../assets/room/left.svg'
import center from '../assets/room/center.svg'
import right from '../assets/room/right.svg'
import reference from '../assets/room/reference.svg'
import type { View } from '../pipeline/tour'
import { matrix } from '../engine/math'
import type { FrameInput } from '../types'

export const frameURL: Record<View, string> = {
  Left: left,
  Center: center,
  Right: right,
  Current: center,
  Reference: reference,
}

// The exact illustration the viewer sees supplies the small encoder input.
// Only bundled same-origin SVGs enter this canvas.
const samples = new Map<View, Promise<FrameInput>>()
async function raster(view: View): Promise<FrameInput> {
  const image = new Image()
  image.src = frameURL[view]
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 18
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, 18, 18)
  const bytes = ctx.getImageData(0, 0, 18, 18).data
  return {
    name: view,
    pixels: matrix(18, 18, (i, j) => {
      const p = (i * 18 + j) * 4
      return (0.2126 * bytes[p] + 0.7152 * bytes[p + 1] + 0.0722 * bytes[p + 2]) / 255
    }),
  }
}
export function sampleFrame(view: View) {
  if (!samples.has(view)) samples.set(view, raster(view))
  return samples.get(view)!
}
