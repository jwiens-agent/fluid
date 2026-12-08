import json
from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
def doc(pg): return json.loads(pg.evaluate("localStorage.getItem('fluid.drawing.v3')"))
def c1(d): return [c for c in d["components"] if c["id"]=="C1"][0]["parameters"]
with sync_playwright() as p:
    pg = start(p, "rc-k-110.json")
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(800)
    pick(pg,"C1")
    before=doc(pg)
    pg.get_by_label("Coil type", exact=True).select_option("direct_load"); pg.wait_for_timeout(1500)
    d=doc(pg); print("after Direct load:", c1(d)); print("ducts:", [(x["id"],x.get("a"),x.get("b"),len(x["route"])) for x in d["ducts"]])
    pg.screenshot(path=OUT+"12-type-change-direct-load.png")
    print("fields:", fields(pg))
    pg.get_by_label("Coil type", exact=True).select_option("air_side"); pg.wait_for_timeout(1500)
    d2=doc(pg); print("back to Air side:", c1(d2)); print("ducts:", [(x["id"],x.get("a"),x.get("b")) for x in d2["ducts"]])
    pg.screenshot(path=OUT+"13-type-change-back-air-side.png")
    # undo twice
    pg.mouse.click(300,600); pg.keyboard.press("Control+z"); pg.wait_for_timeout(1500)
    d3=doc(pg); print("after 1 undo: coil_type", c1(d3)["coil_type"])
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(1500)
    d4=doc(pg); print("after 2 undo equals original:", d4["components"]==before["components"] and d4["ducts"]==before["ducts"], c1(d4)["coil_type"])
