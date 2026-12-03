# Tester re-check (fix round 1) of the guide steps whose text changed: P2-8 two-click + Esc, and section 9.4 v1 reset.
# Needs the UI on localhost:5199 (npm run dev -- --port 5199); the engine is not needed. Paths are the tester sandbox.
# Run: python3 docs/tasks/t_0cab62d7/tester/owner_guide_fix1_steps.py
from playwright.sync_api import sync_playwright
import json
OX, OY, S = 392, 408, 20
def P(x, y): return (OX + x * S, OY + y * S)
URL = 'http://localhost:5199'
V1 = open('/root/fluid-t17/schema/examples/valid/ac5-parallel-coils.json').read()
nodes = "document.querySelectorAll('[data-node-id]').length"
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}); pg = ctx.new_page()
    pg.on('dialog', lambda d: d.accept())
    # --- P2-8
    pg.goto(URL); pg.wait_for_timeout(600)
    pg.click('nav[aria-label=Palette] >> text=Pipe')
    for pt in [(2, 2), (8, 2)]:
        pg.mouse.move(*P(*pt)); pg.mouse.click(*P(*pt)); pg.wait_for_timeout(120)
    print('pressed before esc', pg.get_attribute('nav >> text=Pipe', 'aria-pressed'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    print('pressed after 1st esc (still on)', pg.get_attribute('nav >> text=Pipe', 'aria-pressed'))
    pg.click('[role=tab] >> text=Issues')
    t = pg.inner_text('[role=tabpanel]'); print('issues:', t[:200].replace('\n', ' | '))
    print('Drawing row', 'Drawing' in t, 'Open end' in t)
    pg.screenshot(path='/root/pw/fix1_p28.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    print('pressed after 2nd esc (should be false)', pg.get_attribute('nav >> text=Pipe', 'aria-pressed'))
    # --- 9.4 v1 case
    pg.evaluate("v=>{localStorage.clear();localStorage.setItem('fluid.drawing.v1',v)}", V1)
    pg.reload(); pg.wait_for_timeout(800)
    print('v1 converted nodes', pg.evaluate(nodes), 'v2 key set', pg.evaluate("!!localStorage.getItem('fluid.drawing.v2')"))
    pg.evaluate("localStorage.removeItem('fluid.drawing.v2')"); pg.reload(); pg.wait_for_timeout(800)
    print('after removing v2 + reload (guide: converts again) nodes', pg.evaluate(nodes))
    pg.click('text=New drawing'); pg.wait_for_timeout(300)
    print('after New drawing nodes', pg.evaluate(nodes), 'v1 intact', pg.evaluate("localStorage.getItem('fluid.drawing.v1')") is not None)
    pg.reload(); pg.wait_for_timeout(800)
    print('after New drawing + reload nodes (README: no re-conversion)', pg.evaluate(nodes))
    b.close()
