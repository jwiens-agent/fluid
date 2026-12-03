# Tester walk-through of docs/OWNER_GUIDE.md section 4 (P2-T17). Needs the app on localhost:5173 and fluid-api on 8080.
# Run: python3 docs/tasks/t_0cab62d7/tester/owner_guide_ac5_walkthrough.py  (paths /root/pw are the tester sandbox; adjust)
from playwright.sync_api import sync_playwright
import json
OX,OY,S=392,408,20
def P(x,y): return (OX+x*S, OY+y*S)
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1500,'height':950},accept_downloads=True); pg=ctx.new_page()
    msgs=[]; pg.on('dialog', lambda d:(msgs.append(d.message),d.accept()))
    pg.goto('http://localhost:5173'); pg.wait_for_timeout(800)
    def place(label,x,y):
        pg.click(f'nav[aria-label=Palette] >> text={label}'); pg.mouse.move(*P(x-1,y)); pg.mouse.move(*P(x,y)); pg.mouse.click(*P(x,y)); pg.wait_for_timeout(120)
    place('Boiler',0,0); place('Junction',8,0); place('Coil',15,-4); place('Coil',15,0); place('Coil',15,4); place('Junction',21,0)
    print('ids',pg.evaluate("[...document.querySelectorAll('[data-node-id]')].map(e=>e.dataset.nodeId)"))
    C={'C1':(15,-4),'C2':(15,0),'C3':(15,4)}
    for cid,load,dt in [('C1',60000,20),('C2',40000,15),('C3',25000,10)]:
        pg.mouse.click(*P(*C[cid])); pg.wait_for_timeout(150)
        pg.click('[role=tab] >> text=Inspector')
        pg.get_by_label('Load (BTU/hr)').fill(str(load))
        pg.get_by_label('Design dT (F)').fill(str(dt)); pg.keyboard.press('Tab')
    print('calc enabled', pg.is_enabled('text=Calculate'))
    # pipes
    pg.click('nav[aria-label=Palette] >> text=Pipe')
    out=lambda c:(C[c][0]+2,C[c][1]); inn=lambda c:(C[c][0]-2,C[c][1])
    J1=(8,0);J2=(21,0);Bout=(2,0);Bin=(-2,0)
    pipes=[[Bout,J1],[J1,(8,-4),inn('C1')],[J1,inn('C2')],[J1,(8,4),inn('C3')],[out('C1'),J2],[out('C2'),J2],[out('C3'),J2],[J2,(24,0),(24,9),(-5,9),(-5,0),Bin]]
    for i,pl in enumerate(pipes,1):
        for pt in pl:
            pg.mouse.move(*P(*pt)); pg.mouse.click(*P(*pt)); pg.wait_for_timeout(100)
        n=pg.evaluate("document.querySelectorAll('[data-testid=pipe-layer] *').length")
        notice=pg.evaluate("[...document.querySelectorAll('[role=status],[role=alert]')].map(e=>e.innerText).join('|')")
        print('pipe',i,'layer els',n,'notice',repr(notice))
    pg.screenshot(path='/root/pw/a2.png')
    print('pipe pressed',pg.get_attribute('nav >> text=Pipe','aria-pressed'))
    pg.keyboard.press('Escape'); print('after esc',pg.get_attribute('nav >> text=Pipe','aria-pressed'))
    pg.click('[role=tab] >> text=JSON'); js=pg.inner_text('[role=tabpanel]'); 
    txt=js.split('Copy',1)[1].strip(); d=json.loads(txt)
    print('pipes',[(q['id'],q['from'],q['to']) for q in d['pipes']] if d['pipes'] and 'from' in d['pipes'][0] else d['pipes'][:1])
    pg.click('[role=tab] >> text=Issues'); print('issues:',pg.inner_text('[role=tabpanel]')[:200])
    pg.click('text=Calculate'); pg.wait_for_timeout(2000)
    print('status', pg.inner_text('header')[:200] if pg.query_selector('header') else '')
    pg.screenshot(path='/root/pw/a3.png')
    with pg.expect_download() as dl: pg.click('text=Save to file')
    dl.value.save_as('/root/pw/fluid-drawing.json'); print('download',dl.value.suggested_filename)
    f=open('/root/pw/fluid-drawing.json').read(); print('equals json tab+nl', f==txt+'\n', len(f))
    open('/root/pw/jsontab.json','w').write(txt)
    pg.reload(); pg.wait_for_timeout(800); print('after reload nodes',pg.evaluate("document.querySelectorAll('[data-node-id]').length"))
    pg.click('text=New drawing'); pg.wait_for_timeout(200); print('after new',pg.evaluate("document.querySelectorAll('[data-node-id]').length"),msgs)
    pg.set_input_files('input[aria-label="Open drawing file"]','/root/pw/fluid-drawing.json'); pg.wait_for_timeout(500)
    print('after open',pg.evaluate("document.querySelectorAll('[data-node-id]').length"),msgs)
    pg.click('[role=tab] >> text=JSON'); print('same',pg.inner_text('[role=tabpanel]').split('Copy',1)[1].strip()==txt)
    pg.mouse.click(1000,800); pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    print('after undo',pg.evaluate("document.querySelectorAll('[data-node-id]').length"))
    b.close()
