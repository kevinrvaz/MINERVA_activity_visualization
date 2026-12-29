import * as T from 'three'
import { rng } from '../engine/math'
import { axis } from './surface'
import { type Filaments, type Spectrum, ice, green, blue, aqua } from './light'
const V = T.Vector3

// Jagged ridges drift with the other streamlines. Sibling strands run alongside
// one another with a slightly different local radius and timing.
export function lightning(batch: Filaments) {
  const r = rng(2011)
  const glow = ice
  const arc = (path: T.Vector3[], c: Spectrum, power: number, branches: number) => {
    const spline = new T.CatmullRomCurve3(path)
    const length = spline.getLength()
    const samples = Math.ceil(110 * length)
    const pts = spline.getPoints(samples)
    const n = axis(r),
      offset = r(),
      rate = 0.07 + r() * 0.09
    for (let i = 0; i <= samples; i++) {
      const j = i / samples
      const d = 0.007 * (Math.sin(j * 47) + 0.79 * Math.sin(j * 83) + 0.43 * Math.cos(j * 158))
      pts[i].addScaledVector(n, d).addScaledVector(axis(r), 0.0037 * r())
      if (r() > 0.074) continue
      batch.point(pts[i], glow, power * 2, 3 + 3 * r(), offset, j, rate)
      batch.point(pts[i], c, power * 0.28, 18 + 13 * r(), offset, j, rate)
    }
    for (let b = 0; b < branches; b++) {
      const phase = r() * 6.28,
        mag = b === 0 ? 0 : 0.08 * (r() ** 2 + 0.05)
      const plane = axis(r)
      let p = pts[0]
      for (let i = 1; i <= samples; i++) {
        const t = i / samples
        const q = pts[i]
          .clone()
          .addScaledVector(plane, mag * (0.88 * Math.sin(8 * t + phase) + 0.12 * Math.cos(23 * t + phase)))
        const intensity = Math.pow(Math.sin(Math.PI * t), 0.55) * power
        const hue = b === 0 ? glow : c
        if (r() > 0.028)
          batch.line(
            p,
            q,
            hue,
            intensity * (b === 0 ? 0.43 : 0.137) * (0.46 + r()),
            (i - 1) / samples,
            t,
            offset,
            rate,
          )
        if (r() > 0.93) batch.point(q, hue, intensity * 1.5, 1 + 2 * r(), offset, t, rate)
        p = q
      }
    }
  }
  arc(
    [
      new V(-1.33, 0.88, 0),
      new V(-1.1, 0.73, 0.09),
      new V(-1.14, 0.48, 0.2),
      new V(-0.87, 0.22, 0.52),
      new V(-0.59, 0.17, 0.73),
      new V(-0.3, -0.02, 0.92),
      new V(0.12, -0.16, 0.79),
    ],
    green,
    1.36,
    13,
  )
  arc(
    [
      new V(-0.83, 0.56, -0.06),
      new V(-0.48, 0.62, 0.56),
      new V(-0.24, 0.51, 0.77),
      new V(0.14, 0.73, 0.78),
      new V(0.51, 0.52, 0.66),
      new V(0.75, 0.46, 0.49),
    ],
    green,
    1.09,
    9,
  )
  arc(
    [
      new V(0.27, 0.68, 0.47),
      new V(0.48, 0.94, 0.31),
      new V(0.89, 0.75, 0.2),
      new V(1.01, 0.85, -0.06),
      new V(1.14, 1.17, -0.1),
    ],
    aqua,
    0.84,
    12,
  )
  arc(
    [
      new V(0.21, -0.6, 0.42),
      new V(0.48, -0.69, 0.83),
      new V(0.59, -0.48, 0.76),
      new V(1.01, -0.43, 0.33),
      new V(1.16, -0.66, 0.2),
      new V(1.33, -0.57, 0.07),
    ],
    green,
    1.13,
    11,
  )
  arc(
    [new V(0.7, -0.45, 0.42), new V(0.99, -0.2, 0.26), new V(1.27, -0.26, 0.14), new V(1.42, 0.03, -0.07)],
    blue,
    1.03,
    12,
  )
  for (let i = 0; i < 14; i++) {
    const u = axis(r),
      q = u.clone().multiplyScalar(0.84 + 0.19 * r())
    const p = u.clone().multiplyScalar(0.09 * r())
    const bend = axis(r).multiplyScalar(0.12)
    arc(
      [p, p.clone().lerp(q, 0.35).add(bend), p.clone().lerp(q, 0.55), p.clone().lerp(q, 0.78).sub(bend), q],
      r() > 0.5 ? aqua : blue,
      0.25 + r() * 0.52,
      4,
    )
  }
}
