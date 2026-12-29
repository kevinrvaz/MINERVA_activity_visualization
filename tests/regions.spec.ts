import { test, expect, type Locator } from '@playwright/test'
import { atlas } from '../src/pipeline/atlas'

test('the main arc keeps its width and visible gaps when zooming and looking down', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const scene = page.locator('.brain-scene canvas[data-ready]')
  await expect(scene).toBeVisible({ timeout: 15000 })
  const box = (await scene.boundingBox())!
  // Read a narrow strip from the top of the canvas to the centre of the sphere.
  // Averaging adjacent columns keeps a single bright point from defining the rim.
  const clip = { x: box.x + box.width / 2 - 6, y: box.y, width: 13, height: box.height / 2 }
  let previous = 0
  for (const key of ['-', '0', '=', 'above']) {
    const overhead = key === 'above'
    // From above, the opening between arcs is near twelve o'clock.
    // Sample slightly to its left, across the body of the upper arc.
    const offset = overhead ? Math.round(box.height * 0.1) : 0
    await page.keyboard.press(overhead ? '0' : key)
    if (overhead) {
      const x = box.x + box.width * 0.4
      await page.mouse.move(x, box.y + box.height * 0.23)
      await page.mouse.down()
      await page.mouse.move(x, box.y + box.height * 0.69, { steps: 4 })
      await page.mouse.up()
      await page.mouse.move(3, 3)
    }
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )
    if (overhead) await page.screenshot({ path: 'test-results/brain-above.png' })
    const image = await page.screenshot({ clip: { ...clip, x: clip.x - offset } })
    const rows = await page.evaluate(async (png) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + png
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const data = ctx.getImageData(0, 0, img.width, img.height).data
      return Array.from({ length: img.height }, (_, y) => {
        let light = 0
        for (let x = 0; x < img.width; x++) {
          const offset = 4 * (y * img.width + x)
          light += (data[offset + 1] + data[offset + 2]) / 2
        }
        return light / img.width
      })
    }, image.toString('base64'))
    const outer = rows.findIndex((light) => light > 160)
    expect(outer).toBeGreaterThan(0)
    const diameter = 2 * Math.hypot(rows.length - outer, offset)
    if (!overhead) expect(diameter).toBeGreaterThan(previous * 1.1)
    previous = diameter
    const rim = rows.slice(outer, outer + Math.ceil(diameter * 0.07))
    const width = rim.findLastIndex((light) => light > 160) + 1
    expect(width / diameter).toBeGreaterThan(0.046)
    expect(width / diameter).toBeLessThan(0.06)
    expect(rim.slice(0, width).filter((light) => light < 140).length).toBeGreaterThan(2)
  }
})

// Compare the cool light near the same stage positions with different
// regions in focus. The orange signal and the field stay still in this test.
async function sampleRegions(scene: Locator) {
  const png = await scene.screenshot()
  return scene.evaluate(
    async (el, { image, regions }) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + image
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const bounds = el.getBoundingClientRect()
      const size = Math.round(Math.min(bounds.width * 0.092, bounds.height * 0.15))
      const levels: Record<string, number> = {}
      for (const { id, members } of regions) {
        const boxes = members.map((m) =>
          el.querySelector('[data-node="' + m + '"]')!.getBoundingClientRect(),
        )
        const x = boxes.reduce((sum, b) => sum + b.left + b.width / 2, 0) / boxes.length - bounds.left
        const y = boxes.reduce((sum, b) => sum + b.top + b.height / 2, 0) / boxes.length - bounds.top
        const pixels = ctx.getImageData(x - size / 2, y - size / 2, size, size).data
        let light = 0
        for (let i = 0; i < pixels.length; i += 4) light += Math.max(pixels[i + 1], pixels[i + 2])
        levels[id] = light / (size * size)
      }
      return levels
    },
    { image: png.toString('base64'), regions: atlas },
  )
}

test('all six labels visibly spotlight the corresponding 3D stages', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const scene = page.locator('.brain-scene')
  await expect(scene.locator('canvas[data-ready]')).toBeVisible({ timeout: 15000 })
  const levels: Record<string, Record<string, number>> = {}
  for (const { id, members } of atlas) {
    await scene.locator('[data-region="' + id + '"]').hover()
    await expect(scene).toHaveAttribute('data-highlight', id)
    const markers = scene.locator('.brain-node[data-highlight]')
    await expect(markers.locator('i svg:visible')).toHaveCount(members.length)
    expect(
      await markers.evaluateAll((els) => els.map((el) => el.getAttribute('data-node')).sort()),
    ).toEqual([...members].sort())
    levels[id] = await sampleRegions(scene)
  }
  for (const { id } of atlas) {
    const other = id === 'vision' ? 'speech' : 'vision'
    expect(levels[id][id], id + ' highlight').toBeGreaterThan(levels[other][id] + 24)
  }
})

test('clicking a section lifts it, and the current step draws it toward Memory even while paused', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.goto('/')
  const scene = page.locator('.brain-scene')
  await expect(scene.locator('canvas[data-ready]')).toBeVisible({ timeout: 15000 })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  const settle = async () => {
    await page.clock.fastForward(40)
    await page.clock.fastForward(500)
  }
  const site = async (id: string) => {
    const box = (await scene.locator('[data-node="' + id + '"]').boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const vision = scene.locator('[data-region="vision"]')
  const center = await site('llm')
  const memory = await site('memory')
  const rest = await site('camera')
  await vision.hover()
  await settle()
  expect(await site('camera')).toEqual(rest)
  // Click the glass between stage markers, then check the middle of the lift.
  const points = await Promise.all(['camera', 'vision', 'yunet'].map(site))
  const x = points.reduce((sum, p) => sum + p.x, 0) / points.length
  const y = points.reduce((sum, p) => sum + p.y, 0) / points.length
  await page.mouse.click(x, y)
  await expect(vision).toHaveAttribute('aria-expanded', 'true')
  await page.clock.fastForward(40)
  await page.clock.fastForward(180)
  const midway = await site('camera')
  await page.clock.fastForward(320)
  const lifted = await site('camera')
  expect(midway.y).toBeLessThan(rest.y - 2)
  expect(lifted.y).toBeLessThan(midway.y - 2)
  await page.getByRole('button', { name: 'Step 12 · Vision encoder' }).click()
  await settle()
  expect((await site('camera')).y).toBeGreaterThan(lifted.y + 4)
  await vision.click()
  await settle()
  expect((await site('camera')).y).toBeGreaterThan(rest.y + 4)
  expect(await site('llm')).toEqual(center)
  expect(await site('memory')).toEqual(memory)
  await page.keyboard.press('ArrowRight')
  await settle()
  expect(await site('camera')).toEqual(rest)
})

test('clicking the core opens Reasoning and hovering a row traces its connection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const scene = page.locator('.brain-scene')
  const canvas = scene.locator('canvas[data-ready]')
  await expect(canvas).toBeVisible({ timeout: 15000 })
  const core = scene.locator('[data-region="understanding"]')
  await canvas.hover()
  await expect(scene).toHaveAttribute('data-highlight', 'understanding')
  await canvas.click()
  await page.mouse.move(5, 5)
  await expect(core).toHaveAttribute('aria-expanded', 'true')
  await expect(scene).toHaveAttribute('data-highlight', 'understanding')
  await expect(scene.locator('.members button')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/core.png' })
  await scene.locator('[data-member="llm"]').hover()
  await expect(scene.locator('[data-node="llm"]')).toHaveAttribute('data-pointed', '')
  await expect(scene.locator('.region-leaders path.highlight:visible')).toHaveCount(1)
  await scene.locator('[data-node="intent"]').hover()
  await expect(scene.locator('[data-member="intent"]')).toHaveAttribute('data-pointed', '')
  await expect(scene.locator('[data-member="llm"]')).not.toHaveAttribute('data-pointed')
  await canvas.click({ position: { x: 18, y: 350 } })
  await expect(core).toHaveAttribute('aria-expanded', 'false')
  await expect(scene).not.toHaveAttribute('data-highlight')
  await page.keyboard.press('Tab')
  await scene.locator('[data-region="memory"]').focus()
  await expect(scene).toHaveAttribute('data-highlight', 'memory')
  await page.keyboard.press('Enter')
  await expect(scene.locator('[data-member="memory"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(scene.locator('.members')).toHaveCount(0)
})

test.describe('small touchscreen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test('the expanded list leaves the selected stages tappable', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const canvas = page.locator('.brain-scene canvas[data-ready]')
    await expect(canvas).toBeVisible({ timeout: 15000 })
    await canvas.tap()
    await expect(page.locator('[data-region="understanding"]')).toHaveAttribute('aria-expanded', 'true')
    for (const { id, members } of atlas) {
      const button = page.locator('[data-region="' + id + '"]')
      await button.tap()
      await expect(button).toHaveAttribute('aria-expanded', 'true')
      for (const member of members) {
        const marker = page.locator('.brain-node[data-node="' + member + '"]')
        await marker.tap({ trial: true })
      }
    }
  })
})
