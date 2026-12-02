// Tester real-browser checks for P2-T4 (P2-1 layout, P2-11 theme). Needs `npm run preview -- --port 4173` in ui/.
// Playwright lives in /tmp/pw, never in the repo.
// Run: cd /tmp/pw && CHROMIUM=<chrome> node <repo>/docs/tasks/t_56664d23/tester/browser-check.mjs
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const out = path.resolve(new URL('.', import.meta.url).pathname, '..')
const BASE = process.env.BASE || 'http://localhost:4173'
const doc = fs.readFileSync(`${repo}/schema/examples/valid/ac5-parallel-coils.json`, 'utf8')
const res = []
const rec = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })

async function open(opts = {}, seed = true) {
  const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 1366, height: 768 }, colorScheme: opts.colorScheme ?? 'light' })
  const page = await ctx.newPage()
  await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('fluid.drawing.v1', d); sessionStorage.setItem('seeded', '1') } }, doc)
  // The Mach-O engine binary cannot run in the Linux sandbox: serve the repo's real engine fixtures instead.
  await page.route('**/api/v1/calculate', (r) => r.fulfill({ status: opts.status ?? 200, contentType: 'application/json', body: fs.readFileSync(`${repo}/schema/examples/results/${opts.fixture ?? 'ac5.result.json'}`, 'utf8') }))
  await page.goto(BASE)
  await page.waitForSelector('.react-flow__node')
  return page
}
const metrics = (p) => p.evaluate(() => {
  const r = (s) => document.querySelector(s)?.getBoundingClientRect()
  const d = document.documentElement
  return { sw: d.scrollWidth, sh: d.scrollHeight, iw: innerWidth, ih: innerHeight, bsw: document.body.scrollWidth, bsh: document.body.scrollHeight,
    toolbar: r('.toolbar')?.height, palette: r('.palette')?.width, side: r('.side-panel')?.width, canvasH: r('.react-flow')?.height,
    sideScroll: getComputedStyle(document.querySelector('.side-panel')).overflowY }
})
const nodePos = (p) => p.evaluate(() => [...document.querySelectorAll('.react-flow__node')].slice(0, 4).map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)] }))
const theme = (p) => p.evaluate(() => document.documentElement.dataset.theme)
const pressed = (p) => p.locator('[aria-label="Theme"] [aria-pressed="true"]').innerText()

// ---- P2-1 sizes
for (const [w, h] of [[1024, 640], [1366, 768], [1920, 1080]]) {
  const page = await open({ viewport: { width: w, height: h } })
  const m = await metrics(page)
  console.log(w, h, JSON.stringify(m))
  rec(`P2-1 ${w}x${h} no page scrollbars`, m.sw <= m.iw && m.sh <= m.ih && m.bsw <= m.iw && m.bsh <= m.ih)
  rec(`P2-1 ${w}x${h} toolbar<=48`, m.toolbar <= 48.5, `${m.toolbar}`)
  rec(`P2-1 ${w}x${h} palette ~112`, Math.abs(m.palette - 112) <= 2, `${m.palette}`)
  const exp = Math.min(360, Math.max(260, 0.24 * w))
  rec(`P2-1 ${w}x${h} side=clamp(260,24vw,360)`, Math.abs(m.side - exp) <= 2, `${m.side} vs ${exp}`)
  rec(`P2-1 ${w}x${h} canvas fills height`, Math.abs(m.canvasH - (h - m.toolbar)) <= 2, `${m.canvasH}`)
  await page.screenshot({ path: `${out}/layout-${w}x${h}.png` })
  await page.context().close()
}
// side panel scrolls internally with JSON tab
{
  const page = await open({ viewport: { width: 1024, height: 640 } })
  await page.getByRole('tab', { name: /JSON/ }).click()
  const m = await metrics(page)
  const inner = await page.evaluate(() => { const els = [document.querySelector('.side-panel'), ...document.querySelectorAll('.side-panel *')]; const sc = els.filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)); return sc.length ? [sc[0].scrollHeight, sc[0].clientHeight] : [0, 0] })
  rec('P2-1 JSON tab: page no scroll, panel scrolls internally', m.sh <= m.ih && m.sw <= m.iw && inner[0] > inner[1], JSON.stringify(inner))
  await page.context().close()
}
// live resize
{
  const page = await open({ viewport: { width: 1366, height: 768 } })
  const before = await nodePos(page)
  for (const [w, h] of [[1024, 640], [1366, 768], [1100, 700], [1366, 768]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250)
    const m = await metrics(page)
    rec(`P2-1 resize->${w}x${h} no scrollbars`, m.sw <= m.iw && m.sh <= m.ih && Math.abs(m.canvasH - (h - m.toolbar)) <= 2)
    const pos = await nodePos(page)
    rec(`P2-1 resize->${w}x${h} drawing does not jump`, JSON.stringify(pos) === JSON.stringify(before), JSON.stringify(pos))
  }
  await page.context().close()
}

// ---- P2-11 theme
{
  const page = await open({ colorScheme: 'dark' }, true)
  rec('theme: default dark follows OS', (await theme(page)) === 'dark' && (await pressed(page)) === 'System')
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(150)
  rec('theme: live switch to light', (await theme(page)) === 'light')
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(150)
  rec('theme: live switch back to dark', (await theme(page)) === 'dark')
  await page.getByRole('button', { name: 'Light' }).click()
  rec('theme: Light overrides dark OS', (await theme(page)) === 'light' && (await pressed(page)) === 'Light')
  await page.reload(); await page.waitForSelector('.react-flow__node')
  rec('theme: override survives reload', (await theme(page)) === 'light' && (await page.evaluate(() => localStorage.getItem('fluid.theme'))) === 'light')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('button', { name: 'Dark' }).click()
  rec('theme: Dark overrides light OS', (await theme(page)) === 'dark')
  await page.reload(); await page.waitForSelector('.react-flow__node')
  rec('theme: Dark survives reload', (await theme(page)) === 'dark' && (await pressed(page)) === 'Dark')
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(150)
  rec('theme: override ignores live OS change', (await theme(page)) === 'dark')
  await page.getByRole('button', { name: 'System' }).click()
  rec('theme: System follows OS again', (await theme(page)) === 'light' && (await page.evaluate(() => localStorage.getItem('fluid.theme'))) !== 'dark')
  await page.context().close()
}

// ---- readability screenshots + contrast audit
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
for (const mode of ['light', 'dark']) {
  const page = await open({ colorScheme: mode })
  rec(`readability ${mode}: data-theme`, (await theme(page)) === mode)
  await page.getByTestId('node-C1').click()
  for (const tab of ['Inspector', 'JSON', 'Issues']) {
    await page.getByRole('tab', { name: new RegExp(tab) }).click()
    await page.waitForTimeout(150)
    await page.screenshot({ path: `${out}/${mode}-${tab.toLowerCase()}.png` })
  }
  await page.getByRole('button', { name: 'Calculate' }).click(); await page.getByText(/Calculated/).first().waitFor({ timeout: 5000 }).catch(() => console.log('  (Calculated not seen)')); await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/${mode}-calculate.png` })
  // contrast audit of visible text elements vs effective background
  const bad = await page.evaluate(() => {
    const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).map(Number); return { c: p.slice(0, 3), a: p[3] ?? 1 } }
    const bg = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break } } let base = [255, 255, 255]; for (const l of layers.reverse()) base = base.map((v, i) => v * (1 - l.a) + l.c[i] * l.a); return base }
    const out = []
    for (const el of document.querySelectorAll('body *')) {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.opacity === '0') continue
      const f = parse(cs.color); if (!f) continue
      out.push({ t: el.textContent.trim().slice(0, 25), cls: el.className?.toString().slice(0, 30), fg: f.c.map(Math.round), bg: bg(el).map(Math.round), disabled: el.disabled || !!el.closest('[disabled]') })
    }
    return out
  })
  bad.filter((b) => b.t === 'React Flow').forEach((b) => rec(`readability ${mode}: React Flow attribution >=4.5:1`, ratio(b.fg, b.bg) >= 4.5, ratio(b.fg, b.bg).toFixed(2)))
  const fails = bad.filter((b) => b.t !== 'React Flow' && ratio(b.fg, b.bg) < 4.5 && !b.disabled)
  fails.slice(0, 10).forEach((b) => console.log('  low contrast', mode, JSON.stringify(b), ratio(b.fg, b.bg).toFixed(2)))
  rec(`readability ${mode}: ${bad.length} text elements all >=4.5:1`, fails.length === 0, `fails=${fails.length}`)
  // pipe stroke colour
  const stroke = await page.evaluate(() => { const p = document.querySelector('.react-flow__edge-path'); return p && getComputedStyle(p).stroke })
  console.log('  pipe stroke', mode, stroke)
  rec(`readability ${mode}: pipe stroke ${mode === 'dark' ? 'white' : 'near-black'}`, mode === 'dark' ? /255, 255, 255/.test(stroke) : /31, 31, 31/.test(stroke))
  await page.context().close()
}
// issues/errors view with the engine's invalid + warnings fixtures
for (const mode of ['light', 'dark']) {
  for (const [fixture, status] of [['invalid.result.json', 200], ['ok-with-warnings.result.json', 200]]) {
    const page = await open({ colorScheme: mode, fixture, status })
    await page.getByRole('tab', { name: /Issues/ }).click()
    await page.getByRole('button', { name: 'Calculate' }).click(); await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/${mode}-${fixture.replace('.result.json', '')}.png` })
    await page.context().close()
  }
}
// ---- corrupt storage notice at 1024x640 (architect required change 2)
for (const mode of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 }, colorScheme: mode })
  const page = await ctx.newPage()
  await page.route('**/api/v1/calculate', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
  await page.goto(BASE)
  await page.evaluate(() => localStorage.setItem('fluid.drawing.v1', '{invalid-json'))
  await page.reload()
  await page.waitForSelector('.storage-notice')
  const n = `notice ${mode} 1024x640`
  const box = await page.evaluate(() => { const b = document.querySelector('.storage-notice').getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom } })
  const m = await metrics(page)
  rec(`${n}: notice box inside viewport`, box.x >= 0 && box.y >= 0 && box.r <= m.iw && box.b <= m.ih, JSON.stringify(box))
  rec(`${n}: no page scrollbars`, m.sw <= m.iw && m.sh <= m.ih && m.bsw <= m.iw && m.bsh <= m.ih, JSON.stringify(m))
  rec(`${n}: toolbar still <=48`, m.toolbar <= 48.5, `${m.toolbar}`)
  const centre = async (name) => page.evaluate((nm) => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === nm)
    if (!btn) return null
    const r = btn.getBoundingClientRect(); const x = r.x + r.width / 2; const y = r.y + r.height / 2
    const hit = document.elementFromPoint(x, y)
    return { x, y, hit: hit === btn || btn.contains(hit), inView: r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }
  }, name)
  const nd = await centre('New drawing'); const dm = await centre('Dismiss')
  rec(`${n}: elementFromPoint at New drawing centre is the button`, !!nd?.hit && nd.inView, JSON.stringify(nd))
  rec(`${n}: elementFromPoint at Dismiss centre is the button`, !!dm?.hit && dm.inView, JSON.stringify(dm))
  const canvasBox = () => page.evaluate(() => { const b = document.querySelector('.react-flow').getBoundingClientRect(); return JSON.stringify([b.x, b.y, b.width, b.height]) })
  const withNotice = await canvasBox()
  await page.screenshot({ path: `${out}/${mode}-storage-notice.png` })
  await page.mouse.click(dm.x, dm.y)
  await page.waitForTimeout(250)
  rec(`${n}: raw mouse click on Dismiss removes the notice`, (await page.locator('.storage-notice').count()) === 0)
  const without = await canvasBox()
  rec(`${n}: canvas bounding box identical with and without notice`, withNotice === without, `${withNotice} vs ${without}`)
  await ctx.close()
}
await browser.close()
console.log(`${res.filter(Boolean).length}/${res.length} passed`)
process.exit(res.every(Boolean) ? 0 : 1)
