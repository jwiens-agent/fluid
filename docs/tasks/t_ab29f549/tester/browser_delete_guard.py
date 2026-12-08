from lib import *
OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ab29f549/docs/tasks/t_ab29f549/tester'
with sync_playwright() as p:
    b=p.chromium.launch()
    for T in ['Light','Dark']:
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page()
        msgs=[]
        pg.on('dialog',lambda d:(msgs.append(d.message),d.accept()))
        pg.goto('http://127.0.0.1:5173'); pg.wait_for_timeout(800)
        pg.set_input_files('input[type=file]',F); pg.wait_for_timeout(1200)
        pg.click(f'button:text-is("{T}")')
        pg.mouse.click(1466,22); pg.wait_for_timeout(300)
        print(pg.evaluate("[...document.querySelectorAll('[role=dialog] label')].filter(l=>/confirm|ask/i.test(l.innerText)).map(l=>l.innerText.slice(0,40)+'|'+(l.querySelector('input')?.checked))"))
        cb=pg.locator('[role=dialog] label:has-text("Confirm large deletes") input'); 
        if not cb.is_checked(): cb.check()
        print('checked',cb.is_checked())
        sel=pg.locator('[role=dialog] label:has-text("Ask when deleting") select'); print(sel.count())
        if sel.count(): sel.select_option(label='2 objects')
        pg.click('button:text-is("Close")'); pg.wait_for_timeout(200)
        R=pg.evaluate("Object.fromEntries([...document.querySelectorAll('.component-node')].map(e=>{const r=e.getBoundingClientRect();return [e.dataset.nodeId,[r.x+r.width/2,r.y+r.height/2]]}))")
        pg.mouse.click(*R['C1']); pg.wait_for_timeout(100)
        print('hdr',pg.evaluate("document.querySelector('[role=tabpanel] h2')?.innerText"))
        n0=pg.evaluate("document.querySelectorAll('.component-node').length")
        pg.keyboard.press('Delete'); pg.wait_for_timeout(500)
        print(T,'msgs',msgs,'nodes',n0,pg.evaluate("document.querySelectorAll('.component-node').length"),pg.evaluate("document.querySelector('[role=dialog],[role=alertdialog]')?.innerText"))
        pg.screenshot(path=f'{OUT}/{T.lower()}-delete-confirm.png')
        # pipe from free port C3 out (592,428)
        pg.reload(); pg.wait_for_timeout(800)
        pg.click('nav >> text=Pipe')
        def npipes(): 
            pg.click('[role=tab]:text-is("JSON")'); import json,re
            t=pg.inner_text('[role=tabpanel]').split('Copy',1)[1]; d=json.loads(t); pg.click('[role=tab]:text-is("Inspector")'); return len(d['pipes'])
        n0=npipes()
        pg.mouse.click(592,428); pg.wait_for_timeout(100); pg.mouse.click(660,428); pg.wait_for_timeout(100); pg.mouse.dblclick(660,500); pg.wait_for_timeout(300)
        pg.screenshot(path=f'{OUT}/{T.lower()}-port-pipe.png')
        print(T,'pipes',n0,'->',npipes())
        pg.close()
    b.close()
