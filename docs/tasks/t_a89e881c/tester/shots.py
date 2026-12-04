# Real-browser checks for P3-T5 markers. Usage: python3 shots.py  (dev server on :15199)
import json, sys, os
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
ROOT=os.path.abspath(os.path.join(HERE,'../../../..'))
URL='http://127.0.0.1:15199/'
doc=json.load(open(ROOT+'/schema/examples/v2/connectors/valid/all-layouts.json'))
SW=['#d62728','#2ca02c','#9467bd','#ff7f0e']
def coloured(d):
    d=json.loads(json.dumps(d))
    for i,c in enumerate(d['components']): c['color']=SW[i%4]
    return d
res={}
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/opt/playwright/chromium-1255/chrome-linux-arm64/chrome',args=['--no-sandbox'])
    for scheme in ['light','dark']:
        for variant,d in [('plain',doc),('coloured',coloured(doc))]:
            ctx=b.new_context(viewport={'width':1400,'height':900},color_scheme=scheme)
            p=ctx.new_page(); errs=[]
            p.on('pageerror',lambda e:errs.append(str(e)))
            p.goto(URL)
            p.evaluate("([k,s])=>localStorage.setItem(k,s)",['fluid.drawing.v2',json.dumps(d)])
            p.reload(); p.wait_for_selector('[data-testid=canvas]'); p.wait_for_timeout(800)
            p.screenshot(path=f'{HERE}/{scheme}-{variant}-fit.png')
            # geometry check per node
            info=p.evaluate("""()=>[...document.querySelectorAll('.component-node')].map(n=>{
              const r=n.getBoundingClientRect(), z=r.width/84; // 80 + 2*2 border
              const cs=getComputedStyle(n);
              return {name:n.querySelector('.node-name').textContent, z, box:[r.left,r.top,r.width,r.height],
               polys:[...n.querySelectorAll('polygon')].map(g=>{const q=g.getBoundingClientRect();const f=getComputedStyle(g);
                 return {port:g.dataset.port,cx:q.left+q.width/2,cy:q.top+q.height/2,fill:f.fill,stroke:f.stroke,sw:f.strokeWidth,pe:getComputedStyle(g.parentNode).pointerEvents}}),
               outline:cs.borderTopColor}})""")
            res[f'{scheme}-{variant}']={'info':info,'errs':errs}
            if variant=='plain' or True:
                # zoom crops of each node
                for n in p.query_selector_all('.component-node')[:12]:
                    pass
            ctx.close()
    # zoomed element screenshots in light+dark, plain and coloured: use browser zoom via css scale of viewport device factor
    for scheme in ['light','dark']:
        ctx=b.new_context(viewport={'width':1400,'height':900},color_scheme=scheme,device_scale_factor=3)
        p=ctx.new_page(); p.goto(URL)
        p.evaluate("([k,s])=>localStorage.setItem(k,s)",['fluid.drawing.v2',json.dumps(coloured(doc))])
        p.reload(); p.wait_for_selector('[data-testid=canvas]'); p.wait_for_timeout(800)
        nodes=p.query_selector_all('.component-node')
        for i,n in enumerate(nodes):
            bb=n.bounding_box()
            p.screenshot(path=f'{HERE}/{scheme}-layout{i+1:02d}.png',clip={'x':bb['x']-14,'y':bb['y']-14,'width':bb['width']+28,'height':bb['height']+28})
        ctx.close()
    # ghost
    for scheme in ['light','dark']:
        ctx=b.new_context(viewport={'width':1400,'height':900},color_scheme=scheme,device_scale_factor=3)
        p=ctx.new_page(); p.goto(URL)
        p.wait_for_selector('[data-testid=canvas]'); p.wait_for_timeout(500)
        for obj in ['Boiler','Junction']:
            btn=p.get_by_role('button',name=obj)
            if btn.count()==0: btn=p.get_by_text(obj,exact=True)
            btn.first.click()
            p.mouse.move(700,450); p.mouse.move(710,460); p.wait_for_timeout(300)
            g=p.query_selector('.ghost, [class*=ghost]')
            res[f'ghost-{scheme}-{obj}']=g.inner_html() if g else None
            bb=g.bounding_box() if g else None
            if bb: p.screenshot(path=f'{HERE}/{scheme}-ghost-{obj.lower()}.png',clip={'x':bb['x']-20,'y':bb['y']-20,'width':bb['width']+40,'height':bb['height']+40})
            p.keyboard.press('Escape')
        ctx.close()
    # click on marker selects component
    ctx=b.new_context(viewport={'width':1400,'height':900}); p=ctx.new_page(); p.goto(URL)
    p.evaluate("([k,s])=>localStorage.setItem(k,s)",['fluid.drawing.v2',json.dumps(doc)]); p.reload(); p.wait_for_selector('[data-testid=canvas]'); p.wait_for_timeout(800)
    q=p.query_selector('.component-node polygon[data-port=in]').bounding_box()
    p.mouse.click(q['x']+q['width']/2+3,q['y']+q['height']/2); p.wait_for_timeout(300)
    res['click-selected']=p.evaluate("document.querySelectorAll('.component-node.selected').length")
    ctx.close(); b.close()
json.dump(res,open(HERE+'/results.json','w'),indent=1)
# summarise
for k,v in res.items():
    if isinstance(v,dict) and 'info' in v:
        print(k,'errs',v['errs'])
        for n in v['info'][:12]:
            l,t,w,h=n['box']
            out=[]
            for g in n['polys']:
                out.append((g['port'],round(g['cx']-l,1),round(g['cy']-t,1),g['fill'],g['stroke'],g['sw'],g['pe']))
            if k in('light-plain','dark-coloured'): print(' ',n['name'],'z=%.3f'%n['z'],'box %dx%d'%(w,h),out)
    else: print(k,str(v)[:300])
