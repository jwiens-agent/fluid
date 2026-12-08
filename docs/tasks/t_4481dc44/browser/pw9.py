from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
with sync_playwright() as p:
    pg = start(p, "rc-k-110.json"); last=mk(pg)
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(800)
    pick(pg,"C1")
    pg.evaluate("document.querySelector('aside details').open=true"); mw = pg.get_by_label("Maximum water flow (GPM)")
    s = pg.query_selector("summary:has-text('Advanced')"); 
    print("details open?", pg.evaluate("document.querySelector('aside details')?.open"))
    # type 14.5 key by key, not yet committed
    mw.click(); mw.press_sequentially("14.5", delay=60)
    pg.evaluate("1")
    ls = pg.evaluate("Object.entries(localStorage).map(([k,v])=>[k,v.includes('max_water_gpm')])")
    print("localStorage has max_water_gpm before Enter:", ls)
    mw.press("Enter"); pg.wait_for_timeout(1500)
    ls = pg.evaluate("Object.entries(localStorage).map(([k,v])=>[k,v.includes('max_water_gpm')])")
    print("localStorage after Enter:", ls)
    calc(pg); summary("RC-K max 14.5", last)
    pg.click("text=Issues"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+"10-rc-k-max-water-14.5-capacity-exceeded.png"); print(pg.inner_text("aside"))
    insp(pg); pick(pg,"C1"); pg.evaluate("document.querySelector('aside details').open=true")
    mw = pg.get_by_label("Maximum water flow (GPM)"); mw.click(); mw.press("Control+a"); mw.press("Backspace"); mw.press("Enter"); pg.wait_for_timeout(1500)
    print("localStorage after clear:", pg.evaluate("Object.entries(localStorage).map(([k,v])=>[k,v.includes('max_water_gpm')])"))
    calc(pg); summary("RC-K cleared", last)
    pg.screenshot(path=OUT+"11-rc-k-max-water-cleared-solves.png")
