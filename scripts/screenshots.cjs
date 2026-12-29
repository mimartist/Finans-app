// Tasarım incelemesi için bütün sayfaların ekran görüntüsünü alır.
// Kullanım: önce `npm run dev:mock` (ayrı terminalde), sonra `npm run shots`.
// Çıktı: screenshots/<sayfa>-<cihaz>.png (git'e girmez)
// playwright yerelde yoksa global kurulumdan alınır (NODE_PATH)
const { chromium } = require('playwright')
const { mkdirSync } = require('fs')

const BASE = process.env.SHOTS_URL || 'http://localhost:3000'
const OUT = process.env.SHOTS_DIR || 'screenshots'
const pages = (process.env.SHOTS_PAGES || '/,/para,/plan,/accounts,/loans,/recurring,/debts,/investments,/projects,/settings').split(',')
const devices = [
  { name: 'mobil', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: 'masaustu', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
]

;(async () => {
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
for (const d of devices) {
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' })
  // Karşılama ekranı ve kilit görüntüleri örtmesin
  await ctx.addInitScript(() => { try { localStorage.setItem('finans_onboarding_done', '1') } catch {} })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  for (const p of pages) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    const file = `${OUT}/${(p === '/' ? 'anasayfa' : p.slice(1).replace(/\//g, '-'))}-${d.name}.png`
    await page.screenshot({ path: file, fullPage: true })
    console.log('✓', file)
  }
  if (errors.length) console.log('sayfa hataları:', [...new Set(errors)].join('\n'))
  await ctx.close()
}
await browser.close()
})()
