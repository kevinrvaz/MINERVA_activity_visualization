import { test, expect } from '@playwright/test'

test('responsive map, model, tensor and robot view', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/#map')
  await expect(page.locator('canvas[data-ready]')).toBeVisible({ timeout: 12000 })
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('canvas[data-ready]')).toBeVisible()
    await page.waitForTimeout(280)
    await page.screenshot({ path: 'test-results/overview-' + width + '.png', fullPage: true })
    const hidden = await page
      .locator('.node-label')
      .evaluateAll((els) =>
        els.filter((e) => getComputedStyle(e).visibility === 'hidden').map((e) => e.textContent),
      )
    expect.soft(hidden, 'stage labels at ' + width).toEqual([])
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Robot view' }).click()
  await expect(page.locator('canvas[data-ready]')).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test-results/robot.png' })
  await page.getByRole('switch', { name: 'Hide outer shell' }).click()
  await page.waitForTimeout(240)
  await page.screenshot({ path: 'test-results/cutaway.png' })
  await page.getByRole('button', { name: 'Pipeline', exact: true }).click()
  await page.getByRole('button', { name: 'Gemma 4 E4B', exact: true }).click()
  await expect(page.locator('.network-app canvas')).toBeVisible()
  await page.waitForTimeout(440)
  await page.screenshot({ path: 'test-results/gemma.png' })
  await page.getByRole('button', { name: 'Step 3 · Attention' }).click()
  await page.getByRole('button', { name: 'Inspect', exact: true }).click()
  await page.getByRole('button', { name: 'Open 3D tensor' }).click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'test-results/tensor.png' })
  expect(errors).toEqual([])
})
