// Captures the app's design-preview pages for the film: real fonts, no dev overlay, optional
// text replacements (the fixtures' sample names swapped for the film's own story names).
// Usage: node capture.cjs <out_dir> <pages,comma,separated> [locale] [replacements.json] [width] [height] [scale]
// Needs `UWU_DESIGN_PREVIEW=1 npx next dev -p 3100` running in app/; the browser is the one the UI
// gate uses (UI_CHECK_CHROME, or the installed Chrome).
const fs = require('fs')
const { chromium } = require('playwright-core')

const [out, pageList = 'overview', locale = 'en', replacementsPath, width = '1600', height = '1000', scale = '2'] = process.argv.slice(2)
const replacements = replacementsPath ? JSON.parse(fs.readFileSync(replacementsPath, 'utf8')) : {}

async function applyReplacements(page) {
  // Live pages re-render themselves, so the swap is kept applied by a MutationObserver.
  await page.evaluate((map) => {
    const swap = () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const nodes = []
      while (walker.nextNode()) nodes.push(walker.currentNode)
      for (const node of nodes) {
        let text = node.nodeValue
        for (const [from, to] of Object.entries(map)) text = text.split(from).join(to)
        if (text !== node.nodeValue) node.nodeValue = text
      }
      // initials follow the names they stand for (one pass, no chains)
      const initials = { Z: 'N', A: 'N' }
      for (const el of document.querySelectorAll('[data-initial]')) {
        const v = el.getAttribute('data-initial')
        if (initials[v]) el.setAttribute('data-initial', initials[v])
      }
    }
    swap()
    new MutationObserver(swap).observe(document.body, { subtree: true, childList: true, characterData: true })
  }, replacements)
}

;(async () => {
  const executablePath = process.env.UI_CHECK_CHROME
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  const ctx = await browser.newContext({
    viewport: { width: Number(width), height: Number(height) },
    deviceScaleFactor: Number(scale),
    reducedMotion: 'reduce',
    colorScheme: 'light',
  })
  for (const p of pageList.split(',')) {
    const page = await ctx.newPage()
    await page.goto(`http://localhost:3100/design-preview/${p}?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: 180000 })
    await page.addStyleTag({ content: 'nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }' })
    await page.evaluate(() => document.fonts.ready)
    await applyReplacements(page)
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${out}/${p}-${locale}.png` })
    await page.screenshot({ path: `${out}/${p}-${locale}-full.png`, fullPage: true })
    console.log('captured', p, locale)
    await page.close()
  }
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
