from lib import *
import json
OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ab29f549/docs/tasks/t_ab29f549/tester'
with sync_playwright() as p:
    b=p.chromium.launch()
    for T in ['Light','Dark']:
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        pg.click(f'button:text-is("{T}")')
        def pipes():
            pg.click('[role=tab]:text-is("JSON")')
            d=json.loads(pg.inner_text('[role=tabpanel]').split('Copy',1)[1]); pg.click('[role=tab]:text-is("Inspector")'); return d
        pg.click('nav >> text=Chiller'); pg.mouse.move(790,600); pg.mouse.move(800,600); pg.mouse.click(800,600); pg.wait_for_timeout(200)
        R=pg.evaluate("[...document.querySelectorAll('.component-node')].map(e=>{const r=e.getBoundingClientRect();return [e.dataset.nodeId,r.x,r.y,r.width,r.height]}).filter(x=>x[1]>700)")
        print(R)
        ch=R[-1]
        port=pg.evaluate("(id)=>{const e=document.querySelector(`[data-node-id=\"${id}\"] [data-port=out]`);const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}",ch[0])
        print('port',port)
        d0=pipes(); n0=len(d0['pipes'])
        pg.click('nav >> text=Pipe')
        pg.mouse.click(*port); pg.wait_for_timeout(100)
        pg.mouse.move(port[0]+60,port[1]); pg.mouse.click(port[0]+60,port[1]); pg.mouse.dblclick(port[0]+60,port[1]+60); pg.wait_for_timeout(300)
        pg.screenshot(path=f'{OUT}/{T.lower()}-port-pipe.png')
        d1=pipes(); print(T,'pipes',n0,'->',len(d1['pipes']),d1['pipes'][-1])
        pg.close()
    b.close()
