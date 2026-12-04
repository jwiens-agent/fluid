# Round-1 literal re-walk of docs/OWNER_GUIDE.md 15.1 (steps 1-5), 15.3 and 15.4 after the architect's changes.
# Headless Chromium, real Rust engine behind the Vite proxy. The canvas is clicked ONLY where the guide text says so
# (no hidden clear-selection clicks, no Escape presses other than the ones the text names).
# Run: URL=http://127.0.0.1:5199/ REPO=<fresh clone> python3 walkthrough_r1.py
import json, os, re, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('REPO', os.path.abspath(HERE + '/../../../..'))
URL = os.environ.get('URL', 'http://127.0.0.1:5199/')
CHROME = os.environ.get('CHROME', '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome')
OUT = HERE + '/shots_r1'
os.makedirs(OUT, exist_ok=True)
KEY = 'fluid.drawing.v2'
results = []


def rec(name, ok, detail=''):
    results.append({'case': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('PASS ' if ok else 'FAIL ') + name + ((' :: ' + str(detail)[:600]) if (not ok or detail) else ''), flush=True)


def new_page(b):
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True)
    p = ctx.new_page()
    p.errs, p.dialogs = [], []
    p.on('pageerror', lambda e: p.errs.append(str(e)))

    def on_dialog(d):
        p.dialogs.append(d.message)
        d.accept()
    p.on('dialog', on_dialog)
    p.goto(URL)
    p.wait_for_selector('.react-flow')
    p.wait_for_timeout(500)
    return p


def doc(p):
    p.wait_for_timeout(1100)
    return json.loads(p.evaluate("k=>localStorage.getItem(k)", KEY))


def snap(p):
    d = doc(p)
    return json.dumps([[(c['id'], c['position'], c.get('connectors')) for c in d['components']],
                       [(n['id'], n['position']) for n in d['nodes']],
                       [(q['id'], q['route'], q['a'], q['b']) for q in d['pipes']]], sort_keys=True)


def seg_center(p, pipe, i):
    b = p.locator(f'path.pipe-hit[data-pipe-id="{pipe}"][data-segment="{i}"]').bounding_box()
    return {'x': b['x'] + b['width'] / 2, 'y': b['y'] + b['height'] / 2}


def node_pt(p, nid):
    b = p.locator(f'[data-testid="node-{nid}"]').bounding_box()
    for fx, fy in [(.5, .5), (.15, .15), (.85, .15), (.15, .85), (.85, .85), (.5, .1), (.5, .9), (.1, .5), (.9, .5)]:
        x, y = b['x'] + b['width'] * fx, b['y'] + b['height'] * fy
        if p.evaluate("([x,y,id])=>!!document.elementFromPoint(x,y)?.closest(`[data-testid=\"node-${id}\"]`)", [x, y, nid]):
            return {'x': x, 'y': y}
    raise Exception('no clickable point on ' + nid)


def halos(p):
    return sorted(p.locator('path.pipe-halo-active').evaluate_all(
        "els=>els.map(e=>e.closest('[data-pipe-id]').getAttribute('data-pipe-id')+':'+e.getAttribute('data-active-segment'))"))


def click(p, pt, mod=None):
    if mod: p.keyboard.down(mod)
    p.mouse.click(pt['x'], pt['y'])
    if mod: p.keyboard.up(mod)
    p.wait_for_timeout(150)


def drag(p, frm, dx, dy):
    p.mouse.move(frm['x'], frm['y']); p.mouse.down()
    p.mouse.move(frm['x'] + dx / 2, frm['y'] + dy / 2, steps=5)
    p.mouse.move(frm['x'] + dx, frm['y'] + dy, steps=5)
    p.mouse.up(); p.wait_for_timeout(200)


def undo(p):
    p.keyboard.press('Control+z'); p.wait_for_timeout(200)


def title(p):
    t = p.locator('.inspector-title')
    return t.first.text_content() if t.count() else None


def notice(p):
    n = p.locator('[data-testid=canvas-notice]')
    return n.inner_text() if n.count() else ''


def shot(p, n): p.screenshot(path=f'{OUT}/{n}.png')


def focus_desc(p):
    return p.evaluate("()=>{const e=document.activeElement;return e?e.tagName+'['+(e.getAttribute('type')||e.getAttribute('role')||'')+']':null}")


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

    # ============ 15.1 ============
    p = new_page(b)
    # "click Open file... and choose ac5-bent.json and accept the prompt to replace the drawing"
    p.locator('input[type=file]').set_input_files(os.path.join(REPO, 'schema/examples/v2/valid/ac5-bent.json'))
    p.wait_for_timeout(900)
    rec('15.1 setup: prompt shown (accepted) and ac5-bent loaded', len(p.dialogs) == 1 and p.locator('[data-testid^=node-]').count() == 6, p.dialogs)
    d0 = doc(p); R0 = snap(p)
    segs = p.evaluate("""()=>[...document.querySelectorAll('path.pipe-hit')].map(e=>{const b=e.getBoundingClientRect();
        return {pipe:e.dataset.pipeId,i:+e.dataset.segment,w:b.width,h:b.height}})""")
    vert = [s for s in segs if s['h'] > s['w']]
    s1 = vert[0]; s2 = next(s for s in vert if s['pipe'] != s1['pipe'])
    # step 1
    click(p, seg_center(p, s1['pipe'], s1['i']))
    h = halos(p)
    rec('15.1.1 thick halo on the clicked vertical segment', h == [f"{s1['pipe']}:{s1['i']}"], h)
    thin = p.locator(f'[data-pipe-id="{s1["pipe"]}"] path.pipe-halo').count()
    rec('15.1.1 thin halo on its pipe', thin >= 1, thin)
    rec('15.1.1 pipe in the Inspector', s1['pipe'] in p.locator('.inspector').inner_text(), p.locator('.inspector').inner_text().replace('\n', ' | ')[:200])
    # step 2
    click(p, seg_center(p, s2['pipe'], s2['i']), 'Control')
    click(p, node_pt(p, 'C1'), 'Control')
    rec('15.1.2 all three highlighted, "3 objects selected"', title(p) == '3 objects selected' and len(halos(p)) == 2, (title(p), halos(p)))
    shot(p, '15_1_step2')
    # step 3: press one of the three (the coil) and drag left or right
    cell = abs(p.locator('[data-testid="node-C2"]').bounding_box()['y'] - p.locator('[data-testid="node-C1"]').bounding_box()['y']) / 4
    hb = halos(p)
    drag(p, node_pt(p, 'C1'), 2 * cell, 0)
    d1 = doc(p)
    pos = lambda d, i: next(c for c in d['components'] if c['id'] == i)['position']
    changed = [q['id'] for q in d1['pipes'] if q['route'] != next(x for x in d0['pipes'] if x['id'] == q['id'])['route']]
    rec('15.1.3 coil moved right', pos(d1, 'C1') != pos(d0, 'C1'))
    rec('15.1.3 both selected segments moved', s1['pipe'] in changed and s2['pipe'] in changed, changed)
    rec('15.1.3 highlights stay', halos(p) == hb and title(p) == '3 objects selected', (halos(p), title(p)))
    orth = all(a['x'] == c['x'] or a['y'] == c['y'] for q in d1['pipes'] for a, c in zip(q['route'], q['route'][1:]))
    rec('15.1.3 every pipe horizontal/vertical', orth)
    shot(p, '15_1_step3')
    # step 4
    print('focus before step-4 undo:', focus_desc(p))
    undo(p)
    rec('15.1.4 one Ctrl+Z restores the drawing exactly', snap(p) == R0)
    # step 5: "Select the same three again as in steps 1 and 2 ... then click one of them without moving"
    print('selection after undo:', title(p), halos(p))
    click(p, seg_center(p, s1['pipe'], s1['i']))
    click(p, seg_center(p, s2['pipe'], s2['i']), 'Control')
    click(p, node_pt(p, 'C1'), 'Control')
    rec('15.1.5 setup: the same three selected again', title(p) == '3 objects selected' and len(halos(p)) == 2, (title(p), halos(p)))
    click(p, node_pt(p, 'C1'))
    rec('15.1.5 click without moving: only it selected', (title(p) or '').lower() == 'coil' and halos(p) == [], (title(p), halos(p)))
    rec('15.1 no page errors', not p.errs, p.errs)
    p.context.close()

    # ============ 15.3 ============
    p = new_page(b)
    p.get_by_role('button', name='Boiler', exact=True).click(); p.mouse.click(300, 300); p.wait_for_timeout(250)
    p.keyboard.press('Escape')
    p.get_by_role('button', name='Coil', exact=True).click(); p.mouse.click(760, 480); p.wait_for_timeout(250)
    p.keyboard.press('Escape')
    ids = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all()]
    BO = [i for i in ids if i.startswith('B')][0]; CO = [i for i in ids if i.startswith('C')][0]
    bb, cb = p.locator(f'[data-testid="node-{BO}"]').bounding_box(), p.locator(f'[data-testid="node-{CO}"]').bounding_box()
    d = doc(p)
    gp = {c['id']: c['position'] for c in d['components']}
    print('positions (grid squares)', gp)
    rec('15.3 setup: coil >= 6 squares right and >= 2 rows lower', gp[CO]['x'] - gp[BO]['x'] >= 6 and gp[CO]['y'] - gp[BO]['y'] >= 2, gp)
    p.get_by_role('button', name='Pipe', exact=True).click()

    def port_pt(nid, port):
        r = p.locator(f'[data-testid="node-{nid}"] [data-port="{port}"]').bounding_box()
        return {'x': r['x'] + r['width'] / 2, 'y': r['y'] + r['height'] / 2}
    p.mouse.click(**port_pt(BO, 'out')); p.wait_for_timeout(150)
    p.mouse.click(**port_pt(CO, 'in')); p.wait_for_timeout(250)
    p.keyboard.press('Escape')  # "Press Esc to turn the Pipe tool off."
    d = doc(p)
    rt = d['pipes'][0]['route'] if d['pipes'] else []
    rec('15.3 setup: one pipe, an L of two sections (3 route points)', len(d['pipes']) == 1 and len(rt) == 3, rt)
    shot(p, '15_3_setup')
    base = snap(p)
    click(p, node_pt(p, BO))                                   # "Select the boiler"
    g = p.locator('.connectors-group')
    g.locator('[role=radio][aria-label="Same side"]').click(); p.wait_for_timeout(250)   # "click Same side"
    n = notice(p)
    rec('15.3.1 notice "Connector layout changed: 1 pipe section removed."', n.strip() == 'Connector layout changed: 1 pipe section removed.', n)
    d = doc(p)
    rec('15.3.1 pipe still exists, section boiler->bend gone (route shortened to 2 points)', len(d['pipes']) == 1 and len(d['pipes'][0]['route']) == 2, d['pipes'])
    opens = p.locator('.open-end, [data-testid*=open-end], circle[data-open-end]').count()
    openred = p.evaluate("""()=>[...document.querySelectorAll('circle')].filter(c=>{const s=getComputedStyle(c);return /rgb\\(2[0-9]{2}, ?[0-9]{1,2}, ?[0-9]{1,2}\\)|#d|red/i.test(s.stroke+s.fill)}).length""")
    print('open-end candidate elements', opens, 'red circles', openred)
    rec('15.3.1 open end at the bend (boiler end unattached) and an open-end marker is drawn', d['pipes'][0].get('a') is None and opens > 0,
        (d['pipes'][0].get('a'), opens, openred))
    shot(p, '15_3_step1')
    # step 2: Ctrl+Z straight after clicking Same side (no extra canvas click)
    print('focus before 15.3 step-2 undo:', focus_desc(p))
    undo(p)
    rec('15.3.2 one Ctrl+Z restores layout and pipe together', snap(p) == base, focus_desc(p))
    # step 3: "Select the boiler again if needed, then tick Switch in/out"
    if title(p) is None or 'oiler' not in (title(p) or ''):
        click(p, node_pt(p, BO))
    else:
        print('boiler still selected, no re-select needed:', title(p))
    g = p.locator('.connectors-group')
    pre = p.locator('polygon[data-port]').evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    g.locator('input[type=checkbox]').click(); p.wait_for_timeout(250)
    post = p.locator('polygon[data-port]').evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    d = doc(p)
    rec('15.3.3 triangles swap', pre != post)
    rec('15.3.3 pipe stays attached, no notice', len(d['pipes']) == 1 and d['pipes'][0].get('a') and d['pipes'][0].get('b') and notice(p).strip() == '', (d['pipes'], notice(p)))
    # step 4: select the pipe
    sg = p.locator('path.pipe-hit').first.bounding_box()
    click(p, {'x': sg['x'] + sg['width'] / 2, 'y': sg['y'] + sg['height'] / 2})
    ins = p.locator('.inspector').inner_text()
    rec('15.3.4 Ends row names the other port of the boiler', re.search(rf'{BO}\s*in', ins) is not None, ins.replace('\n', ' | '))
    rec('15.3 no page errors', not p.errs, p.errs)
    p.context.close()

    # ============ 15.4 ============
    p = new_page(b)
    for y in [200, 330, 460]:                                   # "Place three coils"
        p.get_by_role('button', name='Coil', exact=True).click(); p.mouse.click(500, y); p.wait_for_timeout(200)
        p.keyboard.press('Escape')
    cids = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all()]
    for k, cid in enumerate(cids):                              # different Load, same Design dT
        click(p, node_pt(p, cid))
        ld = p.get_by_label('Load (BTU/hr)', exact=True); ld.fill(str(1000 * (k + 1))); ld.press('Tab')
        dt = p.get_by_label('Design dT (F)', exact=True); dt.fill('20'); dt.press('Tab')
    # "Box-select all three": drag over empty canvas
    p.mouse.move(250, 120); p.mouse.down(); p.mouse.move(700, 600, steps=8); p.mouse.up(); p.wait_for_timeout(200)
    dtf = p.get_by_label('Design dT (F)', exact=True); ldf = p.get_by_label('Load (BTU/hr)', exact=True)
    rec('15.4.1 "3 coils selected", dT shown, Load empty with hint mixed',
        title(p) == '3 coils selected' and dtf.input_value() == '20' and ldf.input_value() == '' and ldf.get_attribute('placeholder') == 'mixed',
        (title(p), dtf.input_value(), ldf.get_attribute('placeholder')))
    # step 2: type a new dT
    dtf.click(); dtf.fill('15'); p.wait_for_timeout(200)
    rec('15.4.2 all three change', [c['parameters']['dt_f'] for c in doc(p)['components']] == [15, 15, 15])
    # "Click an empty spot of the canvas (this also clears the selection), press Ctrl/Cmd+Z once, then box-select the three again"
    p.mouse.click(1100, 900); p.wait_for_timeout(200)
    print('focus after empty-spot click:', focus_desc(p), 'selection title:', title(p))
    undo(p)
    p.mouse.move(250, 120); p.mouse.down(); p.mouse.move(700, 600, steps=8); p.mouse.up(); p.wait_for_timeout(200)
    dtf = p.get_by_label('Design dT (F)', exact=True)
    rec('15.4.2 box-select again: all three back to the old dT', title(p) == '3 coils selected' and dtf.input_value() == '20' and
        [c['parameters']['dt_f'] for c in doc(p)['components']] == [20, 20, 20], (title(p), dtf.input_value()))
    # step 3
    dtf.fill('0')
    rec('15.4.3 0 -> red message, Calculate greyed', p.locator('.field-error').count() == 1 and p.get_by_role('button', name='Calculate').is_disabled(), p.locator('.field-error').all_inner_texts())
    dtf.fill('25')
    rec('15.4.3 25 -> message gone', p.locator('.field-error').count() == 0 and not p.get_by_role('button', name='Calculate').is_disabled())
    # step 4: the three are still selected, dT now 25. Record layouts, click Switch.
    B4 = snap(p)
    rec('15.4.4 setup: still three coils selected', title(p) == '3 coils selected', title(p))
    p.locator('.connectors-group input[type=checkbox]').click(); p.wait_for_timeout(250)
    sw = [json.dumps(c.get('connectors'), sort_keys=True) for c in doc(p)['components']]
    rec('15.4.4 all three coils switch', len(set(sw)) == 1 and sw[0] != 'null', sw)
    p.mouse.click(1100, 900); p.wait_for_timeout(200)           # "Click an empty spot of the canvas, then press Ctrl/Cmd+Z once"
    undo(p)
    rec('15.4.4 all three back in one step', snap(p) == B4)
    # step 5: Place a boiler, join it to one coil with the Pipe tool, Esc
    p.get_by_role('button', name='Boiler', exact=True).click(); p.mouse.click(300, 700); p.wait_for_timeout(250)
    p.keyboard.press('Escape')
    bid = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all() if e.get_attribute('data-testid').replace('node-', '').startswith('B')][0]
    p.get_by_role('button', name='Pipe', exact=True).click()

    def port_pt2(nid, port):
        r = p.locator(f'[data-testid="node-{nid}"] [data-port="{port}"]').bounding_box()
        return {'x': r['x'] + r['width'] / 2, 'y': r['y'] + r['height'] / 2}
    p.mouse.click(**port_pt2(bid, 'out')); p.wait_for_timeout(150)
    p.mouse.click(**port_pt2(cids[0], 'in')); p.wait_for_timeout(250)
    p.keyboard.press('Escape')
    rec('15.4.5 setup: boiler joined to a coil by a pipe', len(doc(p)['pipes']) == 1, doc(p)['pipes'])
    click(p, node_pt(p, bid)); click(p, node_pt(p, cids[0]), 'Control')
    rec('15.4.5 boiler + coil: only "2 objects selected", colour, Delete', title(p) == '2 objects selected' and p.get_by_role('button', name='Delete').count() == 1
        and p.locator('.inspector input[type=text]').count() == 0 and p.locator('.connectors-group').count() == 0, title(p))
    click(p, node_pt(p, cids[1]))                               # "Click a coil"
    click(p, node_pt(p, cids[2]), 'Control')                    # "Ctrl/Cmd+click a second coil"
    pc = p.locator('path.pipe-hit').first.bounding_box()
    click(p, {'x': pc['x'] + pc['width'] / 2, 'y': pc['y'] + pc['height'] / 2}, 'Control')   # "and the pipe"
    ins = p.locator('.inspector').inner_text()
    rec('15.4.5 two coils + pipe: count-only view', (title(p) or '').endswith('objects selected') and p.locator('.inspector input[type=text]').count() == 0
        and p.locator('.connectors-group').count() == 0 and p.get_by_role('button', name='Delete').count() == 1, (title(p), ins.replace('\n', ' | ')[:200]))
    shot(p, '15_4_step5')
    rec('15.4 no page errors', not p.errs, p.errs)
    p.context.close()
    b.close()

json.dump(results, open(HERE + '/results_r1.json', 'w'), indent=1)
bad = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(bad)}/{len(results)} passed')
sys.exit(1 if bad else 0)
