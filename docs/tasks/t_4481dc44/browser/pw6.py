import json, sys
from playwright.sync_api import sync_playwright
from pwlib import *
from pw4h import *
OUT="/tmp/shots/"
def mk(pg):
    last={}
    def onresp(r):
        if r.url.endswith("/calculate") and r.request.method=="POST":
            try: last["j"]=r.json()
            except Exception: pass
    pg.on("response", onresp); return last
def summary(tag, last):
    j=last["j"]; print(f"-- {tag}: status={j['status']}")
    for k,v in j["results"].items():
        if v.get("kind")=="room": print("   ", k, v.get("airflow_mode"), "cfm", round(v.get("cfm",0),2), "supply", round(v.get("supply_temp_f",0),3), "return/room", round(v.get("return_temp_f",0),4))
    c=j["results"].get("C1")
    if c: print("    C1 load", round(c["load_btu_hr"],3))
    for i in j.get("errors",[])+j.get("warnings",[]): print("    ISSUE", i.get("severity"),i.get("code"), i.get("component"), i.get("field"), "|", i.get("message"))
def modes(pg): return pg.evaluate("[...document.querySelectorAll('aside select')].map(s=>s.value)")
with sync_playwright() as p:
    pg = start(p, "rc-v1-series-pair.json")
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(800)
    zoom_out(pg, 2); last=mk(pg)
    pick(pg,"R2")
    print("R2 initial fields:", fields(pg))
    # key-by-key: nothing stored before Enter
    f=pg.get_by_label("Airflow (CFM)", exact=True); f.click(); f.press("Control+a"); f.press_sequentially("1250", delay=60)
    pg.click("text=JSON"); jt=pg.inner_text("aside"); print("JSON tab while typing contains 1250?", "1250" in jt, " contains 1313?", "1313" in jt)
    pg.click("[role=tab]:has-text('Inspector')"); pick(pg,"R2")
    print("after leaving field (blur) airflow value:", pg.get_by_label("Airflow (CFM)", exact=True).input_value())
    # Esc reverts
    f=pg.get_by_label("Airflow (CFM)", exact=True); f.click(); f.press("Control+a"); f.press_sequentially("999", delay=40); f.press("Escape")
    print("after Esc:", f.input_value())
    # now properly: 1250 + Enter
    typeins(pg,"Airflow (CFM)","1250"); calc(pg); summary("RC-V3 R2=1250", last)
    pg.click("text=Issues"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+"02-flow-conflict-R2-1250.png"); print(pg.inner_text("aside"))
    insp(pg); pick(pg,"R2")
    typeins(pg,"Airflow (CFM)","1313"); typeins(pg,"Sensible load (BTU/hr)","6100"); calc(pg); summary("RC-V4 load 6100", last)
    pg.click("text=Issues"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+"03-room-setpoint-missed.png"); print(pg.inner_text("aside"))
    insp(pg); pick(pg,"R2")
    typeins(pg,"Sensible load (BTU/hr)","4000")
    # Transfer
    pg.get_by_label("Airflow mode", exact=True).select_option("transfer"); pg.wait_for_timeout(300)
    print("R2 after Transfer fields:", fields(pg)); print("Airflow field count:", pg.get_by_label("Airflow (CFM)", exact=True).count())
    print("aside text:", pg.inner_text("aside").replace("\n"," / ")[:500])
    pg.screenshot(path=OUT+"04-R2-transfer-no-airflow-field.png")
    calc(pg); summary("RC-V9 R2 Transfer", last)
    pg.click("text=Issues"); pg.screenshot(path=OUT+"05-rc-v9-no-issue.png"); print(pg.inner_text("aside"))
    insp(pg); pick(pg,"R1")
    pg.get_by_label("Airflow mode", exact=True).select_option("transfer"); pg.wait_for_timeout(300)
    calc(pg); summary("RC-V12 both Transfer", last)
    pg.click("text=Issues"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+"06-rc-v12-flow-undetermined.png"); print(pg.inner_text("aside"))
    # airflow mode switch empties the field
    insp(pg); pick(pg,"R2")
    pg.get_by_label("Airflow mode", exact=True).select_option("user"); pg.wait_for_timeout(300)
    print("R2 -> User airflow: Airflow value =", repr(pg.get_by_label("Airflow (CFM)", exact=True).input_value()))
    typeins(pg,"Airflow (CFM)","1313")
    pg.get_by_label("Airflow mode", exact=True).select_option("calculated"); pg.wait_for_timeout(300)
    pg.get_by_label("Airflow mode", exact=True).select_option("user"); pg.wait_for_timeout(300)
    print("User->Calculated->User: Airflow value =", repr(pg.get_by_label("Airflow (CFM)", exact=True).input_value()))
    pg.screenshot(path=OUT+"07-user-airflow-empty-after-switch.png")
