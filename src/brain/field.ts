import { lightning } from './accents'
import * as T from 'three'
import { rng } from '../engine/math'
import { axis, basis, distort, shell, panels, type Random } from './surface'
import { type Clock, Filaments, flare, blue, ice, aqua, green, between } from './light'
import type { WispUniforms } from './wisps'

const V = T.Vector3,
  tau = 2 * Math.PI
function palette(r: number) {
  return r < 0.43 ? blue : r < 0.7 ? aqua : r < 0.93 ? green : ice
}

// Parametric streams with common large-scale curvature and fine independent kinks.
// The strands split and rejoin, with occasional broken ends outside the shell.
function currents(batch: Filaments, r: Random) {
  for (let i = 0; i < 92; i++) {
    const n = axis(r),
      [a, b] = basis(n)
    const torn = i % 4 === 0
    const length = 0.4 + r() * 1.56
    const angle = r() * tau
    a.applyAxisAngle(n, angle)
    b.applyAxisAngle(n, angle)
    const phase = r() * tau
    const count = 6 + Math.floor(11 * r())
    const pieces = Math.ceil(22 + length * 23)
    const distance = 0.65 + 0.32 * r()
    const bend = 0.075 + r() * 0.15
    const spread = 0.03 + 0.18 * r()
    const push = torn ? 0.46 * r() + 0.19 : 0
    const bright = r() > 0.84
    const base: T.Vector3[] = []
    for (let j = 0; j <= pieces; j++) {
      const t = j / pieces
      const angle = (t - 0.5) * length
      const h = bend * (Math.sin(t * 4 + phase) + 0.3 * Math.sin(t * 10 + phase))
      const p = n
        .clone()
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(a, Math.sin(angle))
        .addScaledVector(b, h)
        .normalize()
      const lift = push * Math.sin(Math.PI * t) ** 2
      const radius = distance + lift + 0.042 * Math.sin(t * 8 + phase)
      base.push(distort(p, 1.15).multiplyScalar(radius))
    }
    for (let k = 0; k < count; k++) {
      const gap = (k / count - 0.5) * spread
      const phase2 = r() * tau,
        offset = r(),
        speed = 0.045 + 0.15 * r()
      const color = palette(r()),
        power = (0.012 + 0.03 * r()) * (bright ? 4.5 : 1) * (k === 0 ? 2 : 1)
      let p = base[0]
      for (let j = 0; j <= pieces; j++) {
        const t = j / pieces
        const w = Math.sin(Math.PI * t)
        const q = base[j]
          .clone()
          .addScaledVector(
            b,
            gap * (0.55 + 0.52 * Math.sin(4 * t + phase)) + 0.008 * Math.cos(11 * t + phase2),
          )
          .addScaledVector(n, gap * Math.sin(t * 5 + phase2) * 0.31 + 0.005 * (r() - 0.5))
        if (j && r() > (torn ? 0.096 : 0.018))
          batch.line(
            p,
            q,
            color,
            power * (0.05 + 0.95 * w) * (r() + 0.6),
            (j - 1) / pieces,
            t,
            offset,
            speed,
          )
        if (r() < 0.09) batch.point(q, color, power * (4 + 14 * r()), 0.9 + r() ** 3 * 3, offset, t, speed)
        p = q
      }
    }
  }
}

function neurons(batch: Filaments, r: Random) {
  const center = new V()
  const tint = ice
  const dots = [center]
  for (let i = 0; i < 143; i++) {
    const pos = axis(r).multiplyScalar(0.15 + 0.84 * r() ** 0.7)
    const near = dots.slice().sort((a, b) => a.distanceToSquared(pos) - b.distanceToSquared(pos))
    const a = i % 7 === 0 ? center : near[0]
    const delta = pos.clone().sub(a)
    const [x, y] = basis(delta.clone().normalize())
    const power = 0.17 + r() ** 2 * 0.69
    const c = palette(r())
    const n = i % 7 === 0 ? 14 : 3
    const phase = tau * r()
    const speed = 0.08 + 0.27 * r(),
      offset = r()
    for (let k = 0; k < n; k++) {
      let p = a
      const bend = (r() - 0.5) * 0.087
      for (let j = 1; j <= 19; j++) {
        const t = j / 19,
          w = Math.sin(Math.PI * t)
        const v = a
          .clone()
          .lerp(pos, t)
          .addScaledVector(x, w * (0.024 * Math.sin(phase + 9 * t) + bend + 0.012 * (r() - 0.5)))
          .addScaledVector(y, w * (0.04 * Math.cos(phase + 4 * t) + 0.36 * bend + 0.014 * (r() - 0.5)))
        batch.line(
          p,
          v,
          k === 0 ? tint : c,
          power * (k === 0 ? 0.37 : 0.071),
          (j - 1) / 19,
          t,
          offset,
          speed,
        )
        if (k === 0 && r() > 0.74) batch.point(v, c, 0.9, 1 + r() * 2, offset, t, speed)
        p = v
      }
    }
    if (i > 7) {
      for (const b of near.slice(1, 4))
        if (b.distanceTo(pos) < 0.49) batch.line(b, pos, c, 0.077, 0, 1, offset, 0.1)
    }
    batch.point(pos, tint, power * 5, 2 + power * 6, offset, 1, speed)
    batch.point(pos, c, power * 0.32, 11 + power * 19, offset, 1, speed)
    dots.push(pos)
  }
}

function particles(batch: Filaments, r: Random) {
  const n = 22500
  for (let i = 0; i < n; i++) {
    const p = axis(r)
    const outer = r() > 0.9
    const k = outer ? 1 + 0.64 * r() ** 2 : r() > 0.5 ? 0.8 + r() * 0.17 : r() ** 0.73
    distort(p, 1.26).multiplyScalar(k)
    const c = palette(r())
    const power = (0.09 + r() ** 6 * 1.6) * (outer ? 0.38 : 1)
    const size = 1.04 + r() ** 6 * 2.2
    batch.point(p, c, power, size, r(), 0, 0.04 + r() * 0.23)
    if (i % 34 === 0) batch.line(p, p.clone().addScaledVector(axis(r), r() * 0.049), c, power * 0.42)
  }
}

export function field(time: Clock, scale: Clock, noise: T.Texture, wisps: WispUniforms) {
  const root = new T.Group()
  const skin = shell(time, noise)
  const pieces = panels(time, noise)
  const streams = new Filaments(wisps)
  currents(streams, rng(487))
  lightning(streams)
  const corona = streams.build(time, scale, 0.028)
  // Keep the neural field stable when the background streams change.
  const r = rng(0xb9b19b12)
  const branches = new Filaments(wisps, 'tissue')
  neurons(branches, r)
  const tissue = branches.build(time, scale, 0.009)
  const stars = new Filaments(wisps, 'tissue')
  particles(stars, r)
  const cloud = stars.build(time, scale, 0.015)
  const sun = flare(aqua, 1.35, 1.3, time)
  const core = flare(ice, 0.46, 2.6, time, 0.57)
  const light = flare(blue, 3.1, 0.14, time, 0)
  const flares = [sun, core, light]
  const bright = ice
  for (let j = 0; j < 8; j++) {
    const f = flare(between(bright, palette(r()), 0.45), r() * 0.19 + 0.12, r() * 0.55 + 0.1, time, 0.22)
    f.position.copy(axis(r)).multiplyScalar(0.83 * r())
    tissue.add(f)
    flares.push(f)
  }
  const powers = flares.map((f) => f.material.uniforms.power.value)
  root.add(skin, pieces, corona, tissue, cloud, sun, light, core)
  return {
    root,
    tick(t: number, dim: number) {
      skin.rotation.y = t * 0.038
      pieces.rotation.y = -t * 0.047
      pieces.rotation.z = Math.sin(0.16 * t) * 0.13
      corona.rotation.y = t * 0.061
      corona.rotation.x = 0.16 * Math.sin(t * 0.21)
      tissue.rotation.y = -t * 0.041
      cloud.rotation.y = t * 0.026
      cloud.rotation.z = t * 0.021
      // Keep moving haze and lightning well below the fixed stage tracks.
      // These controls never attenuate the signal or the region highlights.
      streams.strength.value = dim * 0.13
      skin.material.uniforms.strength.value = dim * 0.3
      pieces.material.uniforms.strength.value = dim * 0.16
      stars.strength.value = dim * 0.58
      branches.strength.value = dim * 0.55
      flares.forEach((f, i) => {
        f.material.uniforms.power.value = powers[i] * dim * (f.parent === tissue ? 0.28 : 1)
      })
    },
  }
}
