import json
from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
def doc(pg): return json.loads(pg.evaluate("localStorage.getItem('fluid.drawing.v3')"))
def room(d,i): return [r for r in d["rooms"] if r["id"]==i][0]["parameters"]
with sync_playwright() as p:
    pg = start(p, "rc-v1-series-pair.json"); last=mk(pg)
    pg.click("text=⚙"); pg.wait_for_timeout(300)
    pg.get_by_label("SI (°C, kW, kg/s, L/s)").check(); pg.wait_for_timeout(300)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    if pg.query_selector("button:has-text('Close')"): pg.click("button:has-text('Close')")
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(800)
    zoom_out(pg,2); pick(pg,"R2")
    print("labels:", pg.evaluate("[...document.querySelectorAll('aside label')].map(l=>l.innerText.replace(/\\n/g,'/'))"))
    print(fields(pg))
    typeins(pg,"Airflow (L/s)","500"); pg.wait_for_timeout(1500)
    print("airflow_cfm stored:", room(doc(pg),"R2")["airflow_cfm"], " expected 500/0.4719474432 =", 500/0.4719474432)
    typeins(pg,"Room setpoint (°C)","20"); pg.wait_for_timeout(1500); print("setpoint_f:", room(doc(pg),"R2")["setpoint_f"])
    typeins(pg,"Airflow (L/s)","0"); print("msg:", [t for t in pg.inner_text("aside").split("\n") if "Must" in t])
    pg.screenshot(path=OUT+"14-si-airflow-zero-error.png")
    typeins(pg,"Airflow (L/s)","-1"); print("msg:", [t for t in pg.inner_text("aside").split("\n") if "Must" in t])
    print("Calculate disabled:", pg.is_disabled("button:has-text('Calculate')"))
    typeins(pg,"Airflow (L/s)","abc"); print("msg:", [t for t in pg.inner_text("aside").split("\n") if "Enter" in t or "Must" in t])
    typeins(pg,"Airflow (L/s)","619.6"); pg.wait_for_timeout(300)
    typeins(pg,"Room setpoint (°C)","99"); print("setpoint msg:", [t for t in pg.inner_text("aside").split("\n") if "Must" in t])
    typeins(pg,"Room setpoint (°C)","24"); pg.wait_for_timeout(300)
    pg.get_by_label("Airflow mode", exact=True).select_option("transfer"); pg.wait_for_timeout(300)
    print("SI transfer Airflow field count:", pg.evaluate("[...document.querySelectorAll('aside label')].filter(l=>l.innerText.startsWith('Airflow (')).length"))
    pg.screenshot(path=OUT+"15-si-transfer-no-airflow-field.png")
    calc(pg); summary("SI R2 transfer", last)
