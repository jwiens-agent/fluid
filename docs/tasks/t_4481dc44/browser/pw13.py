import json
from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
D="/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_4481dc44/schema/examples/v3/valid/rc-s.json"
def doc(pg): return json.loads(pg.evaluate("localStorage.getItem('fluid.drawing.v3')"))
ref=json.load(open(D))
with sync_playwright() as p:
    pg = start(p, "rc-s.json")
    pg.click("text=New drawing"); pg.wait_for_timeout(400)
    pg.click("button:has-text('Coil')"); pg.wait_for_timeout(300); pg.mouse.click(400,300); pg.wait_for_timeout(500)
    ids=pg.evaluate("[...document.querySelectorAll('.react-flow__node')].map(n=>n.getAttribute('data-id'))"); print(ids)
    b=pg.query_selector(".react-flow__node").bounding_box(); pg.mouse.click(b["x"]+b["width"]/2,b["y"]+3); pg.wait_for_timeout(400)
    print("new coil fields:", fields(pg))
    pg.get_by_label("Coil type", exact=True).select_option("air_side"); pg.wait_for_timeout(300)
    print("air side defaults:", fields(pg))
    pg.locator("aside select").nth(1).select_option("cooling"); pg.wait_for_timeout(300); print("after mode cooling:", fields(pg)[2:9])
    typeins(pg,"Leaving air temperature (F)","55")
    for lab,val in [("Capacity (BTU/hr)","60000"),("Water flow (GPM)","12"),("Air flow (CFM)","2500"),("Entering water temperature (F)","44"),("Entering air temperature (F)","78")]:
        typeins(pg,lab,val)
    typeins(pg,"Name","AHU-1 CW coil")
    pg.screenshot(path=OUT+"18-rc-s-coil-built-in-inspector.png")
    pg.wait_for_timeout(1500)
    d=doc(pg); got=d["components"][0]["parameters"]; want=[c for c in ref["components"] if c["id"]=="C1"][0]["parameters"]
    print("got :", got); print("want:", want); print("EQUAL:", got==want)
    print("max_water_gpm absent:", "max_water_gpm" not in got)
