import json
from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
def doc(pg): return json.loads(pg.evaluate("localStorage.getItem('fluid.drawing.v3')"))
with sync_playwright() as p:
    pg = start(p, "rc-v1-series-pair.json")
    pg.click("text=⚙"); pg.get_by_label("SI (°C, kW, kg/s, L/s)").check(); pg.keyboard.press("Escape")
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(800); zoom_out(pg,2); pick(pg,"R2")
    typeins(pg,"Room setpoint (°C)","160"); print("setpoint 160C:", [t for t in pg.inner_text("aside").split("\n") if "Must" in t])
    pg.screenshot(path=OUT+"16-si-setpoint-160-error.png")
    # new drawing, add room
    pg.click("text=New drawing"); pg.wait_for_timeout(500)
    pg.click("button:has-text('Room')"); pg.wait_for_timeout(300); pg.mouse.click(600,400); pg.wait_for_timeout(500)
    print("body after add room:", pg.evaluate("[...document.querySelectorAll('.react-flow__node')].map(n=>n.getAttribute('data-id'))"))
    n=pg.query_selector(".react-flow__node"); b=n.bounding_box(); pg.mouse.click(b["x"]+b["width"]/2, b["y"]+3); pg.wait_for_timeout(400)
    print(fields(pg)); print([t for t in pg.inner_text("aside").split("\n")][:30])
    pg.screenshot(path=OUT+"17-new-room-defaults.png")
    print("selected airflow mode value:", pg.get_by_label("Airflow mode", exact=True).input_value(), [o for o in pg.get_by_label("Airflow mode", exact=True).locator("option").all_inner_texts()])
    d=doc(pg); print("room params:", d["rooms"][0]["parameters"])
