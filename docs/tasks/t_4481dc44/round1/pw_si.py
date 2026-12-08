import sys
sys.path.insert(0,'/tmp')
import pwlib
pwlib.D="/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a9ece627/"
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    pg=pwlib.start(p,"rc-s.json")
    pg.click("button:has-text('Airside')"); pg.wait_for_timeout(500)
    pwlib.select(pg,"C1")
    pg.locator("aside select").first.select_option(label="Direct load"); pg.wait_for_timeout(200)
    pg.locator("aside select").first.select_option(label="Air side"); pg.wait_for_timeout(200)
    pg.click("button:has-text('⚙')"); pg.wait_for_timeout(300)
    print(pg.inner_text("body")[-600:])
    pg.get_by_text('SI (°C').click(); pg.wait_for_timeout(300)
    pg.keyboard.press("Escape")
    print(pwlib.fields(pg)); print(pg.inner_text("aside")[:500])
    pg.screenshot(path=pwlib.D+"docs/tasks/t_4481dc44/round1/08-si-placeholder.png")
