import { test, expect, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { initial } from '../src/pipeline/graph'
import type { Snapshot } from '../src/live/model'

const pipeline = resolve(
  process.env.EXPRESSIVE_AI_ROOT ?? '../reachy_mini_expressive_speech_pipeline/expressive_ai',
  'src/expressive_ai/brain.py',
)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('native event stream drives concurrent regions, measured pose and frozen network inspection', async ({
  page,
}) => {
  test.setTimeout(105000)
  test.skip(!existsSync(pipeline), 'Set EXPRESSIVE_AI_ROOT to exercise the installed Python integration')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const server = spawn('python3', ['-B', 'tests/live_server.py', pipeline], {
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  try {
    const lines = createInterface({ input: server.stdout })
    const url = (await lines[Symbol.asyncIterator]().next()).value as string
    expect(url).toContain('http://127.0.0.1:')
    await page.goto(url)
    await expect(page.locator('.brain-scene canvas[data-ready]')).toBeVisible({ timeout: 15000 })
    await expect(page.locator('.feed-status')).toHaveText('Live')
    await expect(page.locator('.live-turn')).toContainText('Minerva, what’s on the desk?')
    await expect(page.locator('.live-turn')).toContainText('MINERVA')
    await expect(page.locator('.live-turn')).toContainText('A cup and a notebook. The cup is blue.')
    await expect(page.locator('.live-turn')).toContainText('83 ms')
    await expect(page.locator('.live-turn')).toContainText('1.36 s')
    await expect(page.locator('.live-heading').first()).toContainText('In progress')
    await expect(page.locator('.feed-sensors')).toContainText('1280 × 720')
    await expect(page.locator('.model-heading h1')).toHaveText('Speaking')
    await expect(page.locator('.region.lit')).toHaveCount(5)
    await expect(page.locator('.region.current')).toContainText('Speech')
    await expect(page.getByText('Scripted')).toHaveCount(0)
    await page.waitForTimeout(650)
    await page.screenshot({ path: 'test-results/live-brain.png' })
    await button(page, 'Pause view').click()
    await expect(button(page, 'Go live')).toBeVisible()
    server.stdin.write('First update\n')
    const time = await page.locator('.live-bar time').textContent()
    await button(page, 'Map').click()
    await expect(page.locator('.node-label.lit')).not.toHaveCount(0)
    await button(page, 'Robot view').click()
    await expect(page.locator('.robot-scene canvas[data-ready]')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('.pose-values')).toContainText('5.8°')
    await expect(page.locator('.motors')).toContainText('Stewart 140.2°')
    await expect(page.locator('.motors')).toContainText('Left antenna20.0°')
    await expect(page.locator('.motors')).toContainText('Right antenna-15.0°')
    await page.getByRole('switch').click()
    await page.screenshot({ path: 'test-results/live-robot.png' })
    await expect(page.locator('.live-bar time')).toHaveText(time!)
    await button(page, 'Go live').click()
    await button(page, 'Pipeline').click()
    await expect(page.locator('.live-turn')).toContainText('First update')
    await button(page, 'Brain').click()
    await button(page, 'Speech').click()
    await page.locator('[data-member="tts"]').click()
    await expect(page).toHaveURL(/#network\/kokoro$/)
    await expect(page.locator('.observed-call')).toContainText('Paused')
    await expect(page.locator('.observed-call')).toContainText('A cup and a notebook.')
    await expect(page.locator('.observed-call')).toContainText('1.6 s · 48000 Hz')
    await expect(page.locator('.example-separator')).toHaveText('Teaching diagram')
    await expect(page.locator('.model-meta')).toContainText('Simulation')
    server.stdin.write('Second update\n')
    await expect(page.locator('.network-app canvas').first()).toBeVisible()
    await page.screenshot({ path: 'test-results/live-network.png' })
    await page.keyboard.press('Escape')
    await expect(button(page, 'Go live')).toBeVisible()
    await expect(page.locator('.live-turn')).toContainText('First update')
    await button(page, 'Go live').click()
    await expect(page.locator('.live-turn')).toContainText('Second update')
    await page.locator('.call-row[data-node="llm"]').click()
    await expect(page.locator('.observed-call')).toContainText('Ollama reports a single duration')
    await expect(page.locator('.observed-call')).not.toContainText('Second update')
    server.stdin.write('Third update\n')
    await button(page, 'Go live').click()
    await expect(page.locator('.live-turn')).toContainText('Third update')
    await button(page, 'Session').click()
    await expect(page.locator('.session-list')).toContainText('Computer mic')
    await expect(page.locator('.session-list')).toContainText('Machine')
    await button(page, 'Overview').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'test-results/live-mobile.png', fullPage: true })
    await expect(page.locator('.feed-status')).toBeVisible()
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390)
    server.stdin.end('stop\n')
    await expect(page.locator('.feed-status')).toHaveText('Ended')
    await expect(page.locator('.region.lit')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    if (server.exitCode === null) server.kill()
  }
})

type MockStream = Window & {
  eventFeed: { onmessage: (event: { data: string }) => void; onerror: () => void }
}
async function send(page: Page, s: Snapshot) {
  await page.evaluate(
    (snapshot) => (window as unknown as MockStream).eventFeed.onmessage({ data: JSON.stringify(snapshot) }),
    s,
  )
}

async function mockFeed(page: Page) {
  await page.addInitScript(() => {
    class FakeSource {
      constructor() {
        Object.assign(window, { eventFeed: this })
      }
      close() {
        Object.assign(window, { eventFeed: undefined })
      }
    }
    Object.assign(window, { EventSource: FakeSource })
  })
}

// At home zoom in presentation mode the engraved arcs end just inside
// 41% of the canvas height. Measure cyan light beyond them in angular bins.
async function rimLight(page: Page) {
  const png = await page.screenshot()
  return page.evaluate(async (base64) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    const w = (canvas.width = image.width)
    const h = (canvas.height = image.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    // The presentation controls have cyan icons along the bottom edge.
    ctx.clearRect(0, h * 0.92, w, h * 0.08)
    const pixels = ctx.getImageData(0, 0, w, h).data
    const bins: number[] = Array(24).fill(0)
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 150 || pixels[i + 1] < 130 || pixels[i + 2] < 156) continue
      const x = ((i / 4) % w) - w / 2
      const y = Math.floor(i / 4 / w) - h / 2
      const radius = Math.hypot(x, y) / h
      if (radius > 0.416 && radius < 0.485) {
        const angle = Math.atan2(y, x) / (Math.PI * 2) + 0.5
        bins[Math.floor(angle * bins.length) % bins.length]++
      }
    }
    return bins
  }, png.toString('base64'))
}

test('only speaker output vibrates the arcs, and pausing holds their positions', async ({ page }) => {
  await mockFeed(page)
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  await page.goto('/?live=test#presentation')
  await expect(page.locator('.brain-scene canvas')).toBeAttached()
  const frame: Snapshot = {
    version: 1,
    session: 'speaker',
    seq: 0,
    timeMs: 0,
    phase: 'running',
    config: { ...initial, model: 'gemma4:e4b' },
    operations: [],
    metrics: {},
    sensors: {},
    turn: {},
  }
  async function deliver(level: number, ms = 40) {
    frame.seq++
    frame.timeMs += ms
    frame.sensors = {
      mic: { at: frame.timeMs, active: true, listening: true, level: 1 },
      speaker: { at: frame.timeMs, active: level > 0, level },
    }
    await send(page, frame)
    await page.clock.fastForward(ms)
    return rimLight(page)
  }
  const total = (bins: number[]) => bins.reduce((sum, n) => sum + n, 0)
  const quiet = await deliver(0)
  expect(total(quiet)).toBeLessThan(50)
  const first = await deliver(1)
  const second = await deliver(1)
  expect(first.filter((n) => n > 60).length).toBeGreaterThan(2)
  expect(total(second.map((n, i) => Math.abs(n - first[i])))).toBeGreaterThan(500)
  await page.keyboard.press('Space')
  await expect(page.locator('.presentation-hud span')).toContainText('Paused')
  const held = await deliver(0, 250)
  expect(held).toEqual(second)
  await page.keyboard.press('Space')
  await expect(page.locator('.presentation-hud span')).toContainText('Live')
  expect(total(await deliver(0))).toBeLessThan(50)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(page.locator('.brain-scene canvas')).toBeAttached()
  expect(total(await deliver(1))).toBeLessThan(50)
  await expect(page.locator('.brain-scene canvas[data-ready]')).toBeVisible()
})

test('live pages stay read-only through startup, stream loss, and a new session', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeed(page)
  const config = {
    ...initial,
    model: 'nemotron-3.5-bolt:e4b',
    llm: 'bolt-e4b',
    mic: 'typed',
    streaming: false,
    smart: false,
  } as const
  const first: Snapshot = {
    version: 1,
    session: '1',
    seq: 1,
    timeMs: 500,
    phase: 'loading',
    config,
    operations: [],
    metrics: {},
    sensors: {},
    turn: {},
  }
  await page.goto('/?live=test#pipeline')
  await expect(page.locator('.feed-status')).toHaveText('Connecting')
  await send(page, first)
  await expect(page.locator('.model-heading')).toContainText('Starting up')
  await expect(page.locator('[data-region="hearing"]')).toHaveText('Text input')
  const running: Snapshot = {
    ...first,
    seq: 2,
    phase: 'running',
    turn: {
      id: 1,
      at: 123,
      request: 'Look right',
      reply: 'Turning.',
      delivered: '',
      intent: 'chat',
      look: 'right',
      status: 'cancelled',
    },
    operations: [
      {
        node: 'motion',
        turn: 1,
        id: 3,
        label: 'Turn to request',
        links: ['intent>motion', 'motion>robot'],
        model: '',
        input: 'right',
        background: false,
        startMs: 250,
        status: 'running',
      },
    ],
  }
  await send(page, running)
  await expect(page.locator('.live-turn')).toContainText('Interrupted')
  await expect(page.locator('.region.current')).toContainText('Movement')
  await expect(page.locator('.model-meta')).toContainText('Bolt E4B')
  await send(page, first)
  await expect(page.locator('.model-heading')).toContainText('Moving')
  await button(page, 'Activity').click()
  await page.locator('.call-row').click()
  await expect(page.locator('.call-detail')).toContainText('right')
  await expect(page.locator('.feed-status')).toHaveText('Paused')
  await page.evaluate(() => (window as unknown as MockStream).eventFeed.onerror())
  await expect(page.locator('.feed-status')).toHaveText('Paused · Reconnecting')
  await button(page, 'Go live').click()
  await expect(page.locator('.feed-empty')).toContainText('Connection lost')
  await expect(page.locator('.region.lit')).toHaveCount(0)
  await page.waitForFunction(() => !!(window as unknown as MockStream).eventFeed)
  await send(page, { ...first, session: '2', phase: 'running' })
  await expect(page.locator('.feed-status')).toHaveText('Live')
  await expect(page.locator('.model-heading')).toContainText('Waiting for input')
  await expect(page.getByText('Look right')).toHaveCount(0)
  await expect(button(page, 'Play')).toHaveCount(0)
  await button(page, 'Robot view').click()
  await expect(page.getByText('Motor data unavailable')).toBeVisible()
  await expect(page.locator('.motors')).toHaveCount(0)
})
test('voice CLI opens the viewer and streams accepted speech through the real worker queues', async ({
  page,
}) => {
  test.setTimeout(55000)
  const root = resolve(pipeline, '../../..')
  const python = resolve(root, '.venv/bin/python')
  test.skip(
    !existsSync(pipeline) || !existsSync(python),
    'Requires the native expressive_ai virtual environment',
  )
  const server = spawn(python, ['-B', 'tests/live_cli.py'], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      MINERVA_BRAIN_DIST: resolve('dist'),
      PYTHONPATH: resolve(root, 'src'),
      HF_HUB_OFFLINE: '1',
    },
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    const lines = createInterface({ input: server.stdout })
    const url = (await lines[Symbol.asyncIterator]().next()).value as string
    expect(url).toContain('http://127.0.0.1:')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(url)
    await expect(page.locator('.feed-status')).toHaveText('Live')
    await expect(page.locator('.model-heading')).toContainText('Listening')
    await expect(page.locator('.model-meta')).toContainText('Bolt E4B')
    server.stdin.write('private ignored speech\n')
    await expect(page.locator('.model-calls')).toContainText('Transcribe speech', { timeout: 10000 })
    await expect(page.locator('.live-turn')).not.toContainText('private ignored speech')
    await expect(page.locator('.live-turn')).toContainText('Say “Hey MINERVA”')
    server.stdin.write('Hey Minerva, which object is on the table?\n')
    await expect(page.getByText('Played in full')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('.live-turn')).toContainText('Hey Minerva, which object is on the table?')
    await expect(page.locator('.live-turn')).toContainText('There is a lamp.')
    await expect(page.locator('.live-turn')).not.toContainText('private model thoughts')
    await expect(page.locator('.live-timing')).not.toContainText('—')
    await expect(page.locator('.feed-sensors')).toContainText('80 × 48')
    await button(page, 'Activity').click()
    await expect(page.locator('.call-list').first()).toContainText('Check pause')
    await expect(page.locator('.call-list').first()).toContainText('Classify request')
    await expect(page.locator('.call-list').first()).toContainText('Remember spoken reply')
    await page.locator('.call-row[data-node="asr"]').first().click()
    await expect(page.locator('.observed-call')).toContainText('Hey Minerva, which object is on the table?')
    await expect(page.locator('.observed-call')).not.toContainText('private ignored speech')
    await button(page, 'Go live').click()
    await expect(page.locator('.feed-status')).toHaveText('Live')
    server.kill('SIGINT')
    await expect(page.locator('.feed-status')).toHaveText('Ended', { timeout: 8000 })
    expect(errors).toEqual([])
  } finally {
    if (server.exitCode === null) server.kill()
  }
})
