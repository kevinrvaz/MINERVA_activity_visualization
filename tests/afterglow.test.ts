import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Afterglow } from '../src/brain/afterglow'

test('the signal fades independently of frame rate without amplifying the blue channel', () => {
  const glow = new Afterglow(7.5)
  glow.set(true, 0.27, 0, true)
  glow.set(false, 0.27, 100)
  const half = glow.sample(1600)
  assert.ok(half.changing && half.level > 0 && half.level < 0.5)
  assert.ok(Math.abs(half.power * half.hot - 7.5 * half.level) < 1e-10)
  assert.ok(half.power * (1 - half.hot) < 0.27)
  assert.deepEqual(glow.sample(3100), { level: 0, hot: 0, power: 0.27, changing: false })
})

test('revisiting a path reverses its fade smoothly and hover does not restart it', () => {
  const glow = new Afterglow(1.45)
  glow.set(true, 0.078, 0, true)
  glow.set(false, 0.078, 150)
  const partial = glow.sample(750)
  glow.set(true, 0.078, 750)
  assert.deepEqual(glow.sample(750), partial)
  const warming = glow.sample(880)
  assert.ok(warming.level > partial.level && warming.level < 1)
  glow.set(false, 0.078, 880)
  assert.deepEqual(glow.sample(880), warming)
  glow.set(false, 0.94, 1700)
  assert.deepEqual(glow.sample(3880), { level: 0, hot: 0, power: 0.94, changing: false })
})

test('shared paths stay bright and instant updates clear any trail', () => {
  const glow = new Afterglow(7.5)
  glow.set(true, 0.27, 0)
  glow.set(true, 0.98, 240)
  assert.deepEqual(glow.sample(360), { level: 1, hot: 1, power: 7.5, changing: false })
  glow.set(false, 0.27, 500)
  assert.ok(glow.sample(550).changing)
  glow.set(false, 0.27, 550, true)
  assert.deepEqual(glow.sample(550), { level: 0, hot: 0, power: 0.27, changing: false })
})
