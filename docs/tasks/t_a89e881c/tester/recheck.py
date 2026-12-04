# Round-1 re-check for P3-T5 (result card vs bottom marker; all-layouts at 3 zooms).
# Usage: python3 recheck.py   (vite dev server on :15199). Evidence goes next to this file.
import json, os, io
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
V = ROOT + '/schema/examples/v2/connectors/valid/'
URL = 'http://127.0.0.1:15199/'
CHROME = '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome'
ac5 = json.load(open(V + 'ac5-layouts.json'))
result = open(ROOT + '/schema/examples/v2/results/ac5.result.json').read()


def reflect(d):
    """y -> 34 - y; swap top/bottom, invert switched for top-bottom/left/right; reroute P1."""
    d = json.loads(json.dumps(d))
    swap = {'top': 'bottom', 'bottom': 'top'}
    for c in d['components']:
        c['position']['y'] = 34 - c['position']['y']
        cn = c.get('connectors')
        if cn:
            s = cn['sides']
            if s in swap:
                cn['sides'] = swap[s]
            elif s in ('top-bottom', 'left', 'right'):
                cn['switched'] = not cn.get('switched', False)
    for n in d['nodes']:
        n['position']['y'] = 34 - n['position']['y']
    for p in d['pipes']:
        for pt in p.get('route', []):
            pt['y'] = 34 - pt['y']
    for p in d['pipes']:
        if p['id'] == 'P1':
            p['route'] = [{'x': 10, 'y': 23}, {'x': 7, 'y': 23}, {'x': 7, 'y': 28}, {'x': 10, 'y': 28}]
    return d


def open_file(p, doc, name):
    path = f'/tmp/{name}'
    json.dump(doc, open(path, 'w'))
    p.set_input_files('input[aria-label="Open drawing file"]', path)
    p.wait_for_timeout(1500); print('open', name, p.evaluate("document.querySelectorAll('.component-node').length"), p.inner_text('.storage-notice') if p.query_selector('.storage-notice') else '')
    p.wait_for_selector('.component-node'); p.wait_for_timeout(600)


def set_zoom(p, target):
    box = p.query_selector('[data-testid=canvas]').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    p.mouse.move(cx, cy)
    for _ in range(60):
        z = p.query_selector('.component-node').bounding_box()['width'] / 84
        if abs(z - target) < 0.03: return z
        p.mouse.wheel(0, 40 if z > target else -40); p.wait_for_timeout(120)
    return p.query_selector('.component-node').bounding_box()['width'] / 84


def marker_pts(p, comp_name, port):
    return p.evaluate("""([n,port])=>{const node=[...document.querySelectorAll('.component-node')].find(x=>x.querySelector('.node-name').textContent===n);
      const g=node.querySelector('polygon[data-port='+port+']').getBoundingClientRect();
      const b=node.getBoundingClientRect(); const card=node.parentElement.querySelector('.node-result')||node.querySelector('.node-result');
      const c=card?card.getBoundingClientRect():null;
      return {poly:[g.left,g.top,g.right,g.bottom],box:[b.left,b.top,b.right,b.bottom],card:c?[c.left,c.top,c.right,c.bottom]:null}}""", [comp_name, port])


def px(p, x, y):
    im = Image.open(io.BytesIO(p.screenshot(clip={'x': x, 'y': y, 'width': 1, 'height': 1}))).convert('RGB')
    return im.getpixel((0, 0))


report = {}
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for fx, doc in [('ac5', ac5), ('reflected', reflect(ac5))]:
        for scheme in ['light', 'dark']:
            ctx = b.new_context(viewport={'width': 1400, 'height': 900}, color_scheme=scheme, device_scale_factor=3)
            p = ctx.new_page(); errs = []; p.on('dialog', lambda d: d.accept())
            p.on('pageerror', lambda e: errs.append(str(e)))
            p.route('**/api/v1/calculate', lambda r: r.fulfill(status=200, content_type='application/json', body=result))
            p.goto(URL); p.wait_for_selector('[data-testid=canvas]')
            open_file(p, doc, f'{fx}.json')
            z = set_zoom(p, 1.0)
            # B1 is top-bottom: for ac5 (switched) bottom = in; reflected (unswitched) bottom = out.
            port = 'in' if fx == 'ac5' else 'out'
            before = marker_pts(p, 'Boiler 1', port)
            # sample pixels along the polygon's vertical centre line, inside its box
            l, t, r, bt = before['poly']
            pts = [(l + (r - l) * fx_, t + (bt - t) * fy_) for fx_ in (0.5,) for fy_ in (0.15, 0.4, 0.6, 0.8, 0.92)]
            pre = [px(p, x, y) for x, y in pts]
            bb = before['box']
            clip = {'x': bb[0] - 30, 'y': bb[1] - 30, 'width': bb[2] - bb[0] + 60, 'height': bb[3] - bb[1] + 120}
            p.screenshot(path=f'{HERE}/r1-{fx}-{scheme}-before.png', clip=clip)
            p.get_by_role('button', name='Calculate').click()
            p.wait_for_selector('.node-result'); p.wait_for_timeout(600)
            after = marker_pts(p, 'Boiler 1', port)
            post = [px(p, x, y) for x, y in pts]
            p.screenshot(path=f'{HERE}/r1-{fx}-{scheme}-after.png', clip=clip)
            card = after['card']
            report[f'{fx}-{scheme}'] = {
                'zoom': round(z, 3), 'port': port, 'poly_before': before['poly'], 'poly_after': after['poly'],
                'card': card, 'card_top_minus_poly_bottom_px': (card[1] - after['poly'][3]) if card else None,
                'pixels_before': pre, 'pixels_after': post, 'identical': pre == post, 'errs': errs}
            ctx.close()
    # all-layouts at three zooms, both themes
    allj = json.load(open(V + 'all-layouts.json'))
    for scheme in ['light', 'dark']:
        ctx = b.new_context(viewport={'width': 1400, 'height': 900}, color_scheme=scheme)
        p = ctx.new_page(); errs = []; p.on('dialog', lambda d: d.accept())
        p.on('pageerror', lambda e: errs.append(str(e)))
        p.goto(URL); p.wait_for_selector('[data-testid=canvas]')
        open_file(p, allj, 'all-layouts.json')
        for tz in (0.5, 1.0, 2.0):
            z = set_zoom(p, tz)
            p.wait_for_timeout(300)
            polys = p.evaluate("document.querySelectorAll('.component-node polygon.port-dot').length")
            vis = p.evaluate("""()=>{const c=document.querySelector('[data-testid=canvas]').getBoundingClientRect();
              return [...document.querySelectorAll('.component-node')].filter(n=>{const r=n.getBoundingClientRect();return r.left>=c.left&&r.right<=c.right&&r.top>=c.top&&r.bottom<=c.bottom}).length}""")
            p.screenshot(path=f'{HERE}/r1-all-{scheme}-z{tz}.png')
            report[f'all-{scheme}-z{tz}'] = {'zoom': round(z, 3), 'polygons': polys, 'nodes_fully_in_canvas': vis, 'errs': errs}
        ctx.close()
    b.close()
json.dump(report, open(HERE + '/r1-results.json', 'w'), indent=1)
for k, v in report.items():
    print(k, json.dumps({a: v[a] for a in v if a not in ('pixels_before', 'pixels_after')}))
    if 'identical' in v: print('   pixels before', v['pixels_before'], '\n   pixels after ', v['pixels_after'])
