from lib import *
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
    R=rects(pg); pg.mouse.click(*R['B1']); pg.wait_for_timeout(200)
    f=pg.locator('[id="inspector-B1.supply_temp_f"]'); f.click(); pg.keyboard.press('ControlOrMeta+a'); pg.keyboard.type('300')
    pg.mouse.click(1000,800); pg.wait_for_timeout(300)
    print(pg.inner_text('[role=tabpanel]')[:200]); pg.screenshot(path='/tmp/p1.png')
    pg.mouse.click(*R['B1']); pg.wait_for_timeout(300)
    print(pg.inner_text('[role=tabpanel]')[:300], f.input_value())
