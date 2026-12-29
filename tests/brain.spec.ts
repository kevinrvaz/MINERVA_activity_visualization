import { test, expect, type Locator } from '@playwright/test'
test('holographic brain, adjustable labels and responsive scene', async ({ page }) => {
  test.setTimeout(100000)
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('/')
  await expect(page.locator('.brain-scene canvas[data-ready]')).toBeVisible({ timeout: 15000 })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'test-results/brain.png' })
  expect(errors).toEqual([])
  const fullName = 'Machine Intelligence for Natural Engagement, Reasoning, Vision, and Actioning'
  await expect(page).toHaveTitle(/MINERVA Brain/)
  await expect(page.locator('.brand')).toHaveText('MINERVA Brain')
  await expect(page.locator('.brand')).toHaveAttribute('title', fullName)
  await expect(page.locator('.utterance')).toContainText('Hey MINERVA, look around for my keys.')
  await page.getByRole('button', { name: 'Help' }).click()
  await expect(page.getByRole('dialog')).toContainText(fullName)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Key labels' }).click()
  await expect(page.locator('.brain-node span:visible')).toHaveCount(15)
  await page.screenshot({ path: 'test-results/all-labels.png' })
  await page.getByRole('button', { name: 'All labels' }).click()
  await expect(page.locator('.brain-node:visible')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/brain-raw.png' })
  await page.getByRole('button', { name: 'No labels' }).click()
  await page.getByRole('button', { name: 'Presentation view' }).click()
  await expect(page).toHaveURL(/#presentation$/)
  await expect(page.locator('.presentation-hud')).toHaveCSS('opacity', '0')
  await page.screenshot({ path: 'test-results/presentation.png' })
  await page.keyboard.press('Escape')
  await expect(page.locator('aside')).toBeVisible()
  await page.getByRole('button', { name: 'Step 12 · Vision encoder' }).click()
  await page.getByRole('button', { name: 'Highlight route' }).click()
  await page.waitForTimeout(3100)
  await page.screenshot({ path: 'test-results/vision-route.png' })
  await page.getByRole('button', { name: 'Highlight route' }).click()
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(320)
  await page.screenshot({ path: 'test-results/brain-mobile.png', fullPage: true })
  expect(errors).toEqual([])
})

test('rotating, zooming, panning and picking a brain region', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const canvas = page.locator('.brain-scene canvas[data-ready]')
  await expect(canvas).toBeVisible({ timeout: 12000 })
  const position = () =>
    page.locator('.brain-node[data-node="asr"]').evaluate((el) => el.getBoundingClientRect().left)
  const start = await position()
  // Start on bare canvas to the left of the stage markers.
  const bounds = (await canvas.boundingBox())!
  const x = bounds.x + bounds.width * 0.22
  const y = bounds.y + bounds.height * 0.46
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 130, y + 27, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await position()) - start)).toBeGreaterThan(9)
  await page.keyboard.press('0')
  await expect.poll(position).toBeCloseTo(start, 0)
  await canvas.hover()
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => Math.abs((await position()) - start)).toBeGreaterThan(5)
  await page.getByRole('button', { name: 'Reset camera' }).click()
  await expect.poll(position).toBeCloseTo(start, 0)
  await canvas.hover()
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(bounds.x + bounds.width / 2 + 92, bounds.y + bounds.height / 2 + 12, { steps: 3 })
  await page.mouse.up({ button: 'right' })
  await expect.poll(position).toBeGreaterThan(start + 45)
  await page.keyboard.press('0')
  await page.getByRole('button', { name: 'Inspect', exact: true }).click()
  await page.getByRole('button', { name: 'Intent', exact: true }).click()
  await expect(page.locator('aside .inspect-title')).toHaveText('Intent')
  await expect(page.getByText('Classifier JSON')).toBeVisible()
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(page.locator('.node-label')).toHaveCount(15)
  await page.getByRole('button', { name: 'Brain', exact: true }).click()
  await expect(canvas).toBeVisible()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page.getByRole('button', { name: 'Reasoning', exact: true }).click()
  await page.locator('[data-member="llm"]').click()
  await expect(page).toHaveURL(/#network\/gemma4$/)
  await expect(page.locator('.network-app canvas')).toBeVisible()
  expect(errors).toEqual([])
})

test.describe('touchscreen', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } })
  test('tapping the hologram, timeline, heatmap and map', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    await expect(page.locator('.brain-scene canvas[data-ready]')).toBeVisible({ timeout: 15000 })
    await page.getByRole('button', { name: 'Next stage' }).tap()
    await expect(page.locator('.brain-node[aria-current]')).toHaveAttribute('aria-label', 'Silero VAD')
    await page.screenshot({ path: 'test-results/phone-vad.png', fullPage: true })
    await page.locator('.brain-node[aria-current]').tap()
    await expect(page.locator('.network-app canvas')).toBeVisible()
    await page.getByRole('button', { name: 'Inspect', exact: true }).tap()
    await page.locator('.heat-grid button').first().tap()
    await expect(page.locator('.value')).toContainText('[0, 0]')
    await page.getByRole('button', { name: 'Pipeline', exact: true }).tap()
    await page.getByRole('button', { name: 'Map', exact: true }).tap()
    await page.getByRole('button', { name: 'Robot view' }).tap()
    await expect(page.locator('.motor')).toHaveCount(9)
    expect(errors).toEqual([])
  })
})

test('labels remain readable and controls stay on screen at common aspect ratios', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('canvas[data-ready]')).toBeVisible({ timeout: 12000 })
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1680, 900],
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [915, 700],
    [768, 1024],
    [620, 900],
    [560, 760],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(260)
    await page.screenshot({ path: 'test-results/brain-' + width + '.png', fullPage: true })
    const failure = await page.evaluate(async () => {
      const problems: string[] = []
      const rects = Array.from(
        document.querySelectorAll(
          '.model-heading h1,.model-meta .badge,.viewport-tools,.region-title,.region-caption,.compact-caption,.scene-footer button',
        ),
      ).filter((el) => getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0)
      function check(el: Element, others: Element[]) {
        const b = el.getBoundingClientRect()
        if (b.left < -0.5 || b.right > document.documentElement.clientWidth + 0.5)
          problems.push('out of bounds ' + el.textContent)
        for (const other of others) {
          const a = other.getBoundingClientRect()
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 5
          )
            problems.push('overlap ' + el.textContent + ' with ' + other.textContent)
        }
      }
      for (const [i, el] of rects.entries()) check(el, rects.slice(0, i))
      const tick = () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      for (const marker of document.querySelectorAll<HTMLButtonElement>('.brain-node')) {
        marker.focus({ preventScroll: true })
        await tick()
        const tag = marker.querySelector('span')!
        if (getComputedStyle(tag).visibility === 'hidden') problems.push('hidden ' + tag.textContent)
        check(tag, rects)
        marker.blur()
      }
      await tick()
      return problems
    })
    expect.soft(failure, 'width ' + width).toEqual([])
    await expect(page.locator('.region-title:visible')).toHaveCount(6)
    await expect(page.locator('.signal-packet')).toBeVisible()
    await expect(page.locator('.brain-node:visible')).toHaveCount(15)
  }
})

test('grouping, activity, deliberate entry, camera and playback restoration', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('.brain-scene canvas[data-ready]')).toBeVisible({ timeout: 15000 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const region = (id: string) => page.locator('[data-region="' + id + '"]')
  const marker = (id: string) => page.locator('.brain-node[data-node="' + id + '"]')
  const position = () => page.getByRole('slider', { name: 'Playback position' }).inputValue().then(Number)
  await expect(page.locator('.region-title')).toHaveText([
    'Vision',
    'Hearing',
    'Memory',
    'Movement',
    'Reasoning',
    'Speech',
  ])
  await expect(page.locator('.region-leaders path:visible')).toHaveCount(6)
  await expect(marker('mic')).toHaveAttribute('data-status', 'Processing')
  await expect(marker('vad')).toHaveAttribute('data-status', 'Receiving')
  await expect(page.locator('.region-caption')).toHaveText('Sound → audio frames')
  await expect(page.locator('.signal-packet')).toHaveAttribute('data-kind', 'audio')
  await region('speech').click()
  await expect(page.locator('.members button')).toHaveCount(2)
  await region('hearing').click()
  await expect(region('speech')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.members button')).toHaveCount(4)
  await expect(page.locator('.region-leaders path:visible')).toHaveCount(9)
  await page.screenshot({ path: 'test-results/regions.png' })
  await button('Zoom in').click()
  await page.keyboard.press('r')
  const coordinate = () => marker('asr').evaluate((el) => el.getBoundingClientRect().left)
  await page.waitForTimeout(250)
  const x = await coordinate()
  await button('Play').click()
  // Running over a network stage must never open it automatically.
  await expect.poll(position, { timeout: 9500 }).toBeGreaterThanOrEqual(1)
  await expect(region('hearing')).toHaveAttribute('aria-expanded', 'true')
  const before = await position()
  await page.locator('[data-member="vad"]').click()
  await expect(page).toHaveURL(/#network\/silero$/)
  await expect(page.locator('.network-trail')).toContainText('Hearing')
  await expect(page.locator('.comparison-pair')).toBeVisible()
  await button('Next stage').click()
  await expect(page.locator('.stepno')).toContainText('Step 2')
  await page.waitForTimeout(1300)
  await page.goBack()
  await expect(button('Pause')).toBeVisible({ timeout: 10000 })
  const resumed = await position()
  expect(resumed).toBeGreaterThanOrEqual(before)
  expect(resumed).toBeLessThan(before + 0.32)
  await expect.poll(position).toBeGreaterThan(resumed)
  await button('Pause').click()
  await expect(region('hearing')).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(coordinate).toBeCloseTo(x, 0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.members')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('reduced motion retains the exact paused step and inspector context after a visit', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('canvas[data-ready]')).toBeVisible({ timeout: 15000 })
  const marker = page.locator('.brain-node[data-node="mic"] i')
  expect(await marker.evaluate((el) => getComputedStyle(el, '::before').transitionDuration)).toBe('0s')
  await page.getByRole('button', { name: 'Inspect', exact: true }).click()
  await page.locator('[data-region="hearing"]').click()
  await page.locator('[data-member="vad"]').click()
  await expect(page.locator('aside .inspect-title')).toHaveText('Silero VAD')
  await expect(page.locator('aside')).toContainText('Receiving')
  await expect(page.locator('.links [data-flow]')).toHaveCount(1)
  await page.locator('aside .open-net').click()
  await expect(page.locator('.comparison')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('aside .inspect-title')).toHaveText('Silero VAD')
  await expect(page.locator('.brain-scene')).not.toHaveAttribute('data-flight')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Playback position' })).toHaveValue('0')
  await expect(page.locator('[data-region="hearing"]')).toHaveAttribute('aria-expanded', 'true')
})

// Read the rendered frame. Inspecting DOM attributes alone cannot detect a
// missing bloom pass, a shader compile error, or a signal stuck on one route.
async function countLight(scene: Locator) {
  const png = await scene.screenshot()
  return scene.page().evaluate(async (base64) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const sample = document.createElement('canvas')
    const w = (sample.width = image.width),
      h = (sample.height = image.height)
    const ctx = sample.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const data = ctx.getImageData(0, 0, w, h).data
    let cool = 0,
      blueWisps = 0,
      greenWisps = 0,
      innerBlue = 0,
      innerPixels = 0,
      outerBlue = 0,
      outerPixels = 0,
      hot = 0,
      hotX = 0,
      hotY = 0,
      blueX = 0,
      right = 0,
      lowerLeft = 0
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2]
      const x = (i / 4) % w,
        y = Math.floor(i / 4 / w)
      // Compare the dim interior of Reasoning with the gap inside the
      // outer rim. Exclude the white point at the centre and the bevels.
      const distance2 = ((x - w / 2) ** 2 + (y - h / 2) ** 2) / h ** 2
      if (distance2 > 0.035 ** 2 && distance2 < 0.08 ** 2) {
        innerBlue += b
        innerPixels++
      }
      if (distance2 > 0.308 ** 2 && distance2 < 0.333 ** 2) {
        outerBlue += b
        outerPixels++
        if (b > 60 && r < b * 0.6) blueWisps++
        if (g > 65 && g > b * 1.42 && g > r * 1.75) greenWisps++
      }
      if (r > 155 && r > g * 1.4 && g > b * 1.15) {
        hot++
        hotX += x
        hotY += y
        if (x > w * 0.55) right++
        if (x < w * 0.48 && y > h * 0.54) lowerLeft++
      }
      if (b > 120 && b > r * 1.45) {
        cool++
        blueX += x
      }
    }
    return {
      cool,
      hot,
      right,
      lowerLeft,
      blueWisps,
      greenWisps,
      innerBlue: innerBlue / innerPixels,
      outerBlue: outerBlue / outerPixels,
      x: hotX / hot / w,
      y: hotY / hot / h,
      center: blueX / cool / w,
    }
  }, png.toString('base64'))
}

test('Hearing pulses through the inner brain with softer wisps, and Movement turns them green', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.goto('/')
  const scene = page.locator('.brain-scene canvas[data-ready]')
  await expect(scene).toBeVisible({ timeout: 15000 })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  // Freeze the drifting field so only the sampled waveform changes.
  await page.keyboard.press('Space')
  await page.clock.fastForward(120)
  await page.keyboard.press('Space')
  async function sample(position: number) {
    await page.getByRole('slider', { name: 'Playback position' }).fill(String(position))
    await page.clock.fastForward(48)
    await page.clock.fastForward(530)
    await page.clock.fastForward(3150)
    return countLight(scene)
  }
  const quiet = await sample(0.05)
  const loud = await sample(0.77)
  const innerPulse = loud.innerBlue - quiet.innerBlue
  expect(innerPulse).toBeGreaterThan(8)
  expect(innerPulse).toBeLessThan(30)
  expect(loud.outerBlue - quiet.outerBlue).toBeLessThan(innerPulse * 0.65)
  expect(loud.blueWisps).toBeGreaterThan(quiet.blueWisps * 1.5)
  expect(loud.greenWisps).toBeLessThan(20)
  const replayed = await sample(0.05)
  expect(replayed.blueWisps).toEqual(quiet.blueWisps)
  expect(replayed.innerBlue).toEqual(quiet.innerBlue)
  const moving = await sample(5)
  expect(moving.greenWisps).toBeGreaterThan(120)
  expect(moving.hot).toBeGreaterThan(400)
  expect((await sample(6)).greenWisps).toBeLessThan(20)
})

test('the sphere stays blue while the orange signal follows the active connection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const scene = page.locator('.brain-scene canvas[data-ready]')
  await expect(scene).toBeVisible({ timeout: 12000 })
  await page.getByRole('button', { name: 'Key labels' }).click()
  await page.getByRole('button', { name: 'All labels' }).click()
  async function readLight() {
    const stats = await countLight(scene)
    expect(stats.hot).toBeGreaterThan(400)
    expect(stats.cool).toBeGreaterThan(4 * stats.hot)
    expect(Math.abs(stats.center - 0.5)).toBeLessThan(0.08)
    return stats
  }
  const mic = await readLight()
  expect(mic.x).toBeLessThan(0.4)
  await page.getByRole('button', { name: 'Step 12 · Vision encoder' }).click()
  expect((await readLight()).y).toBeLessThan(0.37)
  await page.getByRole('button', { name: 'Step 14 · Kokoro' }).click()
  const voice = await readLight()
  expect(voice.x).toBeGreaterThan(0.5)
  expect(voice.y).toBeGreaterThan(0.55)
  await page.getByRole('button', { name: 'Step 15 · Playback' }).click()
  await page.screenshot({ path: 'test-results/playback-route.png' })
})

test('older paths fade as a new path lights up, even when stepping while paused', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 720 })
  await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') })
  await page.goto('/#presentation')
  const scene = page.locator('.brain-scene canvas[data-ready]')
  await expect(scene).toBeVisible({ timeout: 15000 })
  await page.clock.pauseAt(new Date('2025-01-01T00:01:00Z'))

  // Manual stepping stops playback. The renderer still needs to finish its fade.
  await page.keyboard.press('Space')
  await page.clock.fastForward(90)
  await page.keyboard.press('ArrowRight')
  await page.clock.fastForward(48)
  await page.clock.fastForward(500)
  const vad = await countLight(scene)
  expect(vad.right).toBeGreaterThan(1000)
  await page.keyboard.press('ArrowRight')
  await page.clock.fastForward(48)
  await expect(page.locator('.presentation-hud span')).toContainText('Smart Turn')
  const start = await countLight(scene)
  await page.clock.fastForward(740)
  const overlap = await countLight(scene)
  await page.clock.fastForward(600)
  const tail = await countLight(scene)
  await page.clock.fastForward(1800)
  const end = await countLight(scene)

  // VAD sends activity across the right hemisphere. Smart Turn is on the lower left.
  expect(start.right).toBeGreaterThan(vad.right * 0.9)
  expect(overlap.right).toBeLessThan(start.right * 0.85)
  expect(overlap.lowerLeft).toBeGreaterThan(start.lowerLeft + 200)
  expect(tail.right).toBeGreaterThan(30)
  expect(tail.right).toBeLessThan(overlap.right * 0.7)
  expect(end.right).toBeLessThan(10)
  expect(end.lowerLeft).toBeGreaterThan(200)
})
