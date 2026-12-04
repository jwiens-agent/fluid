# Click-through check: clicking inside a marker triangle (inside the box) selects the component, like clicking the node body.
import json,os
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.abspath(HERE+'/../../../..')
doc=json.load(open(ROOT+'/schema/examples/v2/connectors/valid/all-layouts.json')); doc['pipes']=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/opt/playwright/chromium-1255/chrome-linux-arm64/chrome',args=['--no-sandbox'])
    p=b.new_page(viewport={'width':1400,'height':900}); p.goto('http://127.0.0.1:15199/')
    p.evaluate("([k,s])=>localStorage.setItem(k,s)",['fluid.drawing.v2',json.dumps(doc)]); p.reload(); p.wait_for_selector('[data-testid=canvas]'); p.wait_for_timeout(800)
    n=p.query_selector('.component-node'); nb=n.bounding_box()
    sel=lambda: p.evaluate("document.querySelectorAll('.component-node.selected').length")
    p.mouse.click(5,5); print('blank-click selected',sel())
    p.mouse.click(nb['x']+nb['width']/2,nb['y']+nb['height']/2); p.wait_for_timeout(300); print('body-click selected',sel())
    p.mouse.click(5,5); p.wait_for_timeout(200)
    q=p.query_selector('.component-node polygon[data-port=in]').bounding_box()
    x=nb['x']+3; y=nb['y']+nb['height']/2   # 3px inside the box, within the in-triangle
    print('triangle bbox',q,'click',x,y, 'topmost el:',p.evaluate("([x,y])=>{const e=document.elementFromPoint(x,y);return e.tagName+'.'+e.className}",[x,y]))
    p.mouse.click(x,y); p.wait_for_timeout(300); print('marker-click selected',sel())
    b.close()
