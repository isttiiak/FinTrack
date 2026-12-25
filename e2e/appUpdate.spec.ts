import { createServer, type Server } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'

// Serves the real build and can "release" a second version, so the browser goes through a true service worker update.
const DIST = join(process.cwd(), 'dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

let server: Server
let origin: string
let released = false

test.beforeEach(async () => {
  released = false
  server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    const file = extname(path) ? path : '/index.html'
    try {
      let body: Buffer | string = await readFile(join(DIST, file))
      if (released && file === '/index.html') body = body.toString().replace(/<title>.*?<\/title>/, '<title>Version two</title>')
      if (released && file === '/sw.js') {
        const next = body.toString().replace(/(url:"index\.html",revision:")[^"]+/, '$1version-two')
        if (next === body.toString()) throw new Error('index.html revision not found in sw.js')
        body = next
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterEach(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
})

test('says when a new version is ready and reloads only on tap', async ({ page }) => {
  const message = page.getByText('A new version is ready.')
  const email = page.locator('input[type="email"]')

  // The first visit installs the service worker. That is not an update.
  await page.goto(`${origin}/login`)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await expect(email).toBeVisible()
  await expect(message).toBeHidden()

  // The next visit after a release still opens the old version, then offers the new one.
  released = true
  await page.reload()
  await email.fill('half-typed@example.com')
  await expect(message).toBeVisible({ timeout: 15_000 })
  await expect(page).not.toHaveTitle('Version two')
  await expect(email).toHaveValue('half-typed@example.com')

  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(page).toHaveTitle('Version two')
  await expect(email).toBeVisible()
  await expect(message).toBeHidden()
})
