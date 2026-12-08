import sys, json
from playwright.sync_api import sync_playwright
D = "/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_4481dc44/"
def start(p, example):
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1500, 'height': 950})
    pg.on("dialog", lambda d: d.accept())
    pg.goto("http://localhost:5173")
    pg.wait_for_timeout(800)
    pg.set_input_files("input[type=file]", D + "schema/examples/v3/valid/" + example)
    pg.wait_for_timeout(1000)
    return pg
if __name__ == "__main__":
    with sync_playwright() as p:
        pg = start(p, sys.argv[1])
        pg.screenshot(path="/tmp/s1.png")
        print(pg.inner_text("body")[:1500])
        print(pg.evaluate("[...document.querySelectorAll('.react-flow__node')].map(n=>n.getAttribute('data-id')+'|'+n.innerText.replace(/\\n/g,' / '))"))

def zoom_out(pg, n=4):
    pg.mouse.move(600, 400)
    pg.keyboard.down("Control")
    for _ in range(n):
        pg.mouse.wheel(0, 300); pg.wait_for_timeout(150)
    pg.keyboard.up("Control")
    pg.wait_for_timeout(400)

def nodebox(pg, nid):
    return pg.evaluate("(id)=>{const r=document.querySelector('.react-flow__node[data-id='+id+']').getBoundingClientRect();return [r.x,r.y,r.width,r.height]}", nid)

def select(pg, nid):
    x,y,w,h = nodebox(pg, nid)
    pg.mouse.click(x+6, y+h/2+4)
    pg.wait_for_timeout(400)

def jsselect(pg, nid):
    pg.evaluate("(id)=>document.querySelector('.react-flow__node[data-id='+id+']').click()", nid)
    pg.wait_for_timeout(400)

def fields(pg):
    return pg.evaluate("""[...document.querySelectorAll('aside input,aside select')].map(i=>{const l=i.closest('label');return [i.tagName,(l?l.innerText.split('\\n')[0]:i.getAttribute('aria-label')),i.value,i.placeholder].join(' | ')})""")

def pick(pg, nid):
    x,y,w,h = nodebox(pg, nid)
    pg.mouse.click(x+w/2, y+3)
    pg.wait_for_timeout(400)
