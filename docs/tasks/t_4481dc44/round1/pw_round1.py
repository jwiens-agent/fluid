import sys
sys.path.insert(0,'/tmp')
import pwlib
pwlib.D="/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a9ece627/"
OUT=pwlib.D+"docs/tasks/t_4481dc44/round1/"
from playwright.sync_api import sync_playwright
def ins(pg): return pg.inner_text("aside")
def sel2(pg,a,b,mod="Control"):
    pwlib.select(pg,a)
    x,y,w,h=pwlib.nodebox(pg,b)
    pg.keyboard.down(mod); pg.mouse.click(x+6,y+h/2+4); pg.keyboard.up(mod)
    pg.wait_for_timeout(400)
def view(pg,name):
    pg.click(f"button:has-text('{name}')"); pg.wait_for_timeout(500)
def ctrlz(pg):
    pg.click("aside >> text=Inspector"); pg.keyboard.press("Control+z"); pg.wait_for_timeout(300)
def show(tag,pg):
    t=ins(pg).replace("\n"," / ").lower()
    print(tag,"=>",t[:300]); return t
with sync_playwright() as p:
    pg=pwlib.start(p,"rc-s.json")
    print(pg.evaluate("[...document.querySelectorAll('.react-flow__node')].map(n=>n.getAttribute('data-id'))"))
    # R1: Water view: C1+C2 both Air side
    sel2(pg,"C1","C2"); t=show("WATER C1+C2",pg); assert "2 objects selected" in t and "coil type" not in t and "load" not in t
    assert pg.locator("aside input,aside select").count()==0, pg.locator("aside input,aside select").count()
    pg.screenshot(path=OUT+"01-water-C1C2-two-objects.png")
    view(pg,"Airside")
    print(pg.evaluate("[...document.querySelectorAll('.react-flow__node')].map(n=>n.getAttribute('data-id'))"))
    sel2(pg,"C1","C2"); t=show("AIRSIDE C1+C2",pg); assert "2 objects selected" in t and "coil type" not in t and "load" not in t
    assert pg.locator("aside input,aside select").count()==0
    pg.screenshot(path=OUT+"02-airside-C1C2-two-objects.png")
    # step 2 literal
    pwlib.select(pg,"R1"); t=show("R1",pg); print(pwlib.fields(pg))
    sel=pg.locator("aside select").filter(has=pg.locator("option:has-text('User airflow')"))
    sel.select_option(label="User airflow"); pg.wait_for_timeout(300)
    af=pg.locator('aside input').last
    print("fields after user:",pwlib.fields(pg))
    af.click(); pg.keyboard.type("1313",delay=40); pg.wait_for_timeout(200)
    pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    print("stored value:",af.input_value())
    ctrlz(pg); print("after undo1:",pwlib.fields(pg))
    ctrlz(pg); print("after undo2:",pwlib.fields(pg))
    pg.screenshot(path=OUT+"03-step2-undo.png")
    # step 5
    sel2(pg,"R1","R2"); t=show("R1+R2 ctrl",pg); assert "2 rooms selected" in t
    pg.screenshot(path=OUT+"04-two-rooms.png")
    # step 7
    pwlib.select(pg,"C1"); show("C1",pg)
    c=pg.locator("aside select").filter(has=pg.locator("option:has-text('Direct load')")).first
    c.select_option(label="Direct load"); pg.wait_for_timeout(300); show("C1 direct",pg)
    ctrlz(pg); t=show("C1 after undo",pg); print(pwlib.fields(pg))
    c=pg.locator("aside select").filter(has=pg.locator("option:has-text('Direct load')")).first
    c.select_option(label="Direct load"); pg.wait_for_timeout(300)
    c=pg.locator("aside select").filter(has=pg.locator("option:has-text('Air side')")).first
    c.select_option(label="Air side"); pg.wait_for_timeout(300); print("defaults:",pwlib.fields(pg))
    # step 8
    pg.click("aside summary"); pg.wait_for_timeout(300)
    print("adv:",[f for f in pwlib.fields(pg) if "2 ×" in f])
    mw=pg.locator("aside input[placeholder*='2 ×']").first
    mw.click(); pg.keyboard.type("0",delay=40); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    pg.click("aside summary"); pg.wait_for_timeout(300)
    print("summary:",pg.inner_text("aside summary"),"| calc disabled:",pg.locator("button:has-text('Calculate')").is_disabled())
    pg.screenshot(path=OUT+"05-advanced-collapsed-invalid.png")
    # direct load pair: set C1 and C2 Direct load, select both
    pg.click("aside summary"); mw=pg.locator("aside input[placeholder*='2 ×']").first
    mw.click(); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pwlib.select(pg,"C1"); pg.locator("aside select").filter(has=pg.locator("option:has-text('Direct load')")).first.select_option(label="Direct load"); pg.wait_for_timeout(300)
    pwlib.select(pg,"C2"); pg.locator("aside select").filter(has=pg.locator("option:has-text('Direct load')")).first.select_option(label="Direct load"); pg.wait_for_timeout(300)
    # now mixed: C1 Air side again
    pwlib.select(pg,"C1"); pg.locator("aside select").filter(has=pg.locator("option:has-text('Air side')")).first.select_option(label="Air side"); pg.wait_for_timeout(300)
    sel2(pg,"C1","C2"); t=show("MIXED C1(air)+C2(direct)",pg); assert "2 objects selected" in t and "coil type" not in t
    pg.screenshot(path=OUT+"06-mixed-two-objects.png")
    pwlib.select(pg,"C1"); pg.locator("aside select").filter(has=pg.locator("option:has-text('Direct load')")).first.select_option(label="Direct load"); pg.wait_for_timeout(300)
    sel2(pg,"C1","C2"); t=show("DIRECT C1+C2",pg); assert "2 coils selected" in t and "load" in t
    pg.screenshot(path=OUT+"07-direct-pair-same-type.png")
    view(pg,"Water"); sel2(pg,"C1","C2"); show("DIRECT water",pg)
    b.close() if False else None
