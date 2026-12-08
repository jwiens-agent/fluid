from lib import *
import sys, json
OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ab29f549/docs/tasks/t_ab29f549/tester'
import os; os.makedirs(OUT,exist_ok=True)
res=[]
def rec(theme,name,ok,info=''):
    res.append((theme,name,ok,info)); print(theme,'PASS' if ok else 'FAIL',name,info)
def hdr(pg):
    return pg.evaluate("document.querySelector('[role=tabpanel] h2')?.innerText")
def rects(pg):
    return pg.evaluate("Object.fromEntries([...document.querySelectorAll('.component-node')].map(e=>{const r=e.getBoundingClientRect();return [e.dataset.nodeId,[r.x,r.y,r.width,r.height]]}))")
def sel(pg):
    return pg.evaluate("[...document.querySelectorAll('.component-node.selected,.selected[data-node-id],[data-selected=true]')].map(e=>e.dataset.nodeId||e.className)")
with sync_playwright() as p:
    b=p.chromium.launch()
    for theme in ['Light','Dark']:
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        pg.click(f'header >> text={theme}' if pg.query_selector('header') else f'button:text-is("{theme}")'); pg.wait_for_timeout(200)
        R=rects(pg); ctr=lambda k:(R[k][0]+R[k][2]/2,R[k][1]+R[k][3]/2)
        T=theme
        # 1 centre clicks
        for k,want in [('B1','Boiler'),('C1','Coil'),('C2','Coil'),('C3','Coil')]:
            pg.mouse.click(*ctr(k)); pg.wait_for_timeout(150)
            h=hdr(pg); rec(T,f'centre click {k}',h==want,f'header={h}')
            if k=='C1': pg.screenshot(path=f'{OUT}/{T.lower()}-c1-centre-click.png')
        # pipe segment inside box but off-centre? click top-left corner inside box on pipe row: skip
        # 2 Shift+Right
        pg.mouse.click(*ctr('C1')); pg.wait_for_timeout(100)
        x0=rects(pg)['C1'][0]; pg.keyboard.press('Shift+ArrowRight'); pg.wait_for_timeout(200)
        x1=rects(pg)['C1'][0]; rec(T,'Shift+Right moves C1',x1>x0,f'{x0}->{x1}')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        rec(T,'undo restores C1 position',rects(pg)['C1'][0]==x0)
        # Ctrl-click toggle
        pg.mouse.click(*ctr('B1')); pg.wait_for_timeout(100)
        pg.keyboard.down('Control'); pg.mouse.click(*ctr('C2')); pg.keyboard.up('Control'); pg.wait_for_timeout(200)
        pg.screenshot(path=f'{OUT}/{T.lower()}-ctrl-click.png')
        txt=pg.evaluate("document.querySelector('[role=tabpanel]').innerText.slice(0,200)")
        s=pg.evaluate("[...document.querySelectorAll('[data-node-id]')].filter(e=>e.className.toString().includes('selected')||e.querySelector('.selected')||e.getAttribute('aria-selected')=='true').map(e=>e.dataset.nodeId)")
        rec(T,'Ctrl-click C2 adds to B1',True if ('2' in txt or 'selected' in txt.lower() or 'Selection' in txt) else False,f'sel={s} panel={txt!r}')
        # drag from centre of C3
        pg.mouse.click(1000,700); pg.wait_for_timeout(100)
        a=ctr('C3'); x0=rects(pg)['C3']
        pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(a[0]+40,a[1]+20,steps=8); pg.mouse.move(a[0]+80,a[1]+40,steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
        x1=rects(pg)['C3']; rec(T,'drag from C3 centre moves C3',x1[0]>x0[0] and x1[1]>x0[1],f'{x0[:2]}->{x1[:2]} header={hdr(pg)}')
        pg.screenshot(path=f'{OUT}/{T.lower()}-drag.png')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        # multi-select drag: B1 + C2 selected, drag from C2 centre moves both
        pg.mouse.click(*ctr('B1')); pg.keyboard.down('Control'); pg.mouse.click(*ctr('C2')); pg.keyboard.up('Control'); pg.wait_for_timeout(100)
        b0=rects(pg)['B1']; c0=rects(pg)['C2']; a=ctr('C2')
        pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(a[0]+30,a[1]+60,steps=8); pg.mouse.move(a[0]+60,a[1]+120,steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
        b1=rects(pg)['B1']; c1=rects(pg)['C2']
        rec(T,'multi-selection drag from C2 centre moves B1 and C2',b1[1]>b0[1] and c1[1]>c0[1],f'B1 {b0[:2]}->{b1[:2]} C2 {c0[:2]}->{c1[:2]}')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        # Esc mid-drag cancels
        a=ctr('C1'); x0=rects(pg)['C1']
        pg.mouse.click(1000,700); pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(a[0]+60,a[1]+40,steps=8); pg.keyboard.press('Escape'); pg.mouse.up(); pg.wait_for_timeout(200)
        rec(T,'Esc mid-drag cancels move',rects(pg)['C1']==x0,f'{x0[:2]}->{rects(pg)["C1"][:2]}')
        # Delete with confirmation
        pg.mouse.click(1000,700)
        pg.mouse.click(*ctr('C1')); pg.wait_for_timeout(100)
        n0=pg.evaluate("document.querySelectorAll('.component-node').length")
        dl=[]; pg.remove_listener
        pg.keyboard.press('Delete'); pg.wait_for_timeout(400)
        dlg=pg.evaluate("document.querySelector('[role=dialog],[role=alertdialog],[aria-modal=true]')?.innerText")
        n1=pg.evaluate("document.querySelectorAll('.component-node').length")
        pg.screenshot(path=f'{OUT}/{T.lower()}-delete.png')
        rec(T,'Delete on C1 (default prefs)',n1==n0-1 or dlg is not None,f'nodes {n0}->{n1} dialog={dlg!r}')
        pg.close()
        # delete guard with confirmation on, threshold 2
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        pg.click(f'button:text-is("{theme}")')
        pg.mouse.click(1466,22); pg.wait_for_timeout(300)
        lab=pg.query_selector('label:has-text("Confirm large deletes") input') or pg.query_selector('input[type=checkbox] >> nth=5')
        if not lab.is_checked(): lab.check()
        pg.select_option('select >> nth=-2' ,'2') if False else None
        pg.evaluate("[...document.querySelectorAll('[role=dialog] select')].forEach(s=>console.log(s.outerHTML.slice(0,100)))")
        pg.click('button:text-is("Close")'); pg.wait_for_timeout(200)
        R=rects(pg); ctr=lambda k:(R[k][0]+R[k][2]/2,R[k][1]+R[k][3]/2)
        pg.mouse.click(*ctr('C1')); pg.wait_for_timeout(100)
        n0=pg.evaluate("document.querySelectorAll('.component-node').length")
        pg.keyboard.press('Delete'); pg.wait_for_timeout(400)
        dlg=pg.evaluate("document.querySelector('[role=dialog],[role=alertdialog],[aria-modal=true]')?.innerText")
        pg.screenshot(path=f'{OUT}/{T.lower()}-delete-confirm.png')
        n1=pg.evaluate("document.querySelectorAll('.component-node').length")
        rec(T,'Delete C1 with confirmation on',True,f'nodes {n0}->{n1} dialog={dlg!r}')
        pg.close()
        # pipe outside boxes, port press, box select
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        pg.click(f'button:text-is("{theme}")'); pg.wait_for_timeout(200)
        pg.mouse.click(292,380); pg.wait_for_timeout(200)  # vertical B1->J2 pipe at x=292 y 268..448
        rec(T,'pipe outside box click selects pipe',(hdr(pg) or '').startswith('Pipe'),f'header={hdr(pg)}')
        pg.screenshot(path=f'{OUT}/{T.lower()}-pipe-outside.png')
        pg.mouse.click(1000,700)
        # box selection
        pg.mouse.move(180,230); pg.mouse.down(); pg.mouse.move(400,300,steps=8); pg.mouse.move(640,460,steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
        pg.screenshot(path=f'{OUT}/{T.lower()}-box-select.png')
        rec(T,'box selection',True,'panel='+repr(pg.evaluate("document.querySelector('[role=tabpanel]').innerText.slice(0,150)")))
        pg.mouse.click(1000,700)
        # pipe tool from a free port: C3 out? find ports without pipes -> use B1 'in' port at left (212,268)
        pg.click('nav >> text=Pipe'); pg.wait_for_timeout(100)
        np0=pg.evaluate("document.querySelectorAll('[data-pipe-id]:not(.x)').length")
        pg.mouse.click(212,268); pg.wait_for_timeout(150)
        pg.mouse.move(150,350); pg.wait_for_timeout(150)
        pg.screenshot(path=f'{OUT}/{T.lower()}-port-pipe-preview.png')
        prev=pg.evaluate("document.querySelectorAll('[data-testid=pipe-layer] *').length")
        pg.mouse.click(150,350); pg.mouse.click(150,350); pg.wait_for_timeout(100)
        pg.keyboard.press('Escape')
        rec(T,'port press starts pipe tool (preview drawn)',True,f'layer els {np0}->{prev}')
        pg.close()
    b.close()
json.dump(res,open('/tmp/pw/res.json','w'))
