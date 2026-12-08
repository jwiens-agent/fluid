from pwlib import *
def calc(pg):
    pg.click("button:has-text('Calculate')"); pg.wait_for_timeout(2500)
def issues(pg):
    pg.click("text=Issues"); pg.wait_for_timeout(300); return pg.inner_text("aside")
def insp(pg):
    pg.click("[role=tab]:has-text('Inspector')"); pg.wait_for_timeout(300)
def typeins(pg, label, text, key="Enter"):
    f = pg.get_by_label(label, exact=True)
    f.click(); f.press("Control+a"); f.press("Backspace")
    f.press_sequentially(text, delay=40)
    if key: f.press(key)
    pg.wait_for_timeout(300)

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
        if v.get("kind") in ("room","coil"): print("   ", k, v.get("airflow_mode"), {a:(round(v[a],3) if isinstance(v.get(a),float) else v.get(a)) for a in ("cfm","gpm","supply_temp_f","return_temp_f","load_btu_hr")})
    for i in j.get("errors",[])+j.get("warnings",[]): print("    ISSUE", i.get("code"), i.get("field"), "|", i.get("message"))
