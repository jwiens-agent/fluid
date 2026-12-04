# Tester walk-through of docs/OWNER_GUIDE.md section 15 (P3-T10), headless Chromium,
# real Rust engine behind the Vite proxy.
# Needs: `target/debug/fluid-api` on :8080 and `npx vite --port 5173 --strictPort --host 127.0.0.1` in ui/.
# Run:   REPO=<fresh clone> python3 walkthrough.py     (CHROME env overrides the Chromium path)
import json, os, re, sys, tempfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('REPO', os.path.abspath(HERE + '/../../../..'))
URL = os.environ.get('URL', 'http://127.0.0.1:5173/')
CHROME = os.environ.get('CHROME', '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome')
OUT = HERE + '/shots'
os.makedirs(OUT, exist_ok=True)
KEY = 'fluid.drawing.v2'
results = []


def rec(name, ok, detail=''):
    results.append({'case': name, 'ok': bool(ok), 'detail': str(detail)[:500]})
    print(('PASS ' if ok else 'FAIL ') + name + ((' :: ' + str(detail)[:500]) if (not ok or detail) else ''), flush=True)


def new_page(b):
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True)
    p = ctx.new_page()
    p.errs = []
    p.dialogs = []
    p.on('pageerror', lambda e: p.errs.append(str(e)))

    def on_dialog(d):
        p.dialogs.append(d.message)
        d.accept()
    p.on('dialog', on_dialog)
    p.goto(URL)
    p.wait_for_selector('.react-flow')
    p.wait_for_timeout(500)
    return p


def open_file(p, rel):
    p.locator('input[type=file]').set_input_files(os.path.join(REPO, rel))
    p.wait_for_timeout(900)


def doc(p):
    p.wait_for_timeout(1100)  # autosave debounce
    return json.loads(p.evaluate("k=>localStorage.getItem(k)", KEY))


def snap(p):
    d = doc(p)
    return json.dumps([[(c['id'], c['position'], c.get('connectors')) for c in d['components']],
                       [(n['id'], n['position']) for n in d['nodes']],
                       [(q['id'], q['route'], q['a'], q['b']) for q in d['pipes']]], sort_keys=True)


def seg(p, pipe, i):
    return p.locator(f'path.pipe-hit[data-pipe-id="{pipe}"][data-segment="{i}"]')


def center(p, pipe, i):
    b = seg(p, pipe, i).bounding_box()
    return {'x': b['x'] + b['width'] / 2, 'y': b['y'] + b['height'] / 2, 'w': b['width'], 'h': b['height']}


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
    p.wait_for_timeout(120)


def drag(p, frm, dx, dy, esc=False):
    p.mouse.move(frm['x'], frm['y']); p.mouse.down()
    p.mouse.move(frm['x'] + dx / 2, frm['y'] + dy / 2, steps=5)
    p.mouse.move(frm['x'] + dx, frm['y'] + dy, steps=5)
    if esc:
        p.keyboard.press('Escape'); p.mouse.move(frm['x'] + dx + 20, frm['y'] + dy, steps=3)
    p.mouse.up(); p.wait_for_timeout(150)


def undo(p):
    p.keyboard.press('Control+z'); p.wait_for_timeout(150)


def clear_sel(p):
    p.keyboard.press('Escape'); p.mouse.click(1100, 900); p.wait_for_timeout(100)


def title(p):
    t = p.locator('.inspector-title')
    return t.first.text_content() if t.count() else None


def notice(p):
    n = p.locator('[data-testid=canvas-notice]')
    return n.inner_text() if n.count() else ''


def shot(p, n): p.screenshot(path=f'{OUT}/{n}.png')


def text_body(p): return p.evaluate('()=>document.body.innerText')


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

    # ---------------- 15.1 ----------------
    p = new_page(b)
    open_file(p, 'schema/examples/v2/valid/ac5-bent.json')
    rec('15.1 setup: Open file asked for confirmation and loaded', len(p.dialogs) == 1 and p.locator('[data-testid^=node-]').count() == 6,
        p.dialogs)
    d0 = doc(p)
    R0 = snap(p)
    # find segments: classify
    segs = p.evaluate("""()=>[...document.querySelectorAll('path.pipe-hit')].map(e=>{const b=e.getBoundingClientRect();
        return {pipe:e.dataset.pipeId,i:+e.dataset.segment,w:b.width,h:b.height}})""")
    vert = [s for s in segs if s['h'] > s['w']]
    horiz = [s for s in segs if s['w'] > s['h']]
    print('segments', len(segs), 'vertical', [(s['pipe'], s['i']) for s in vert], 'horizontal', [(s['pipe'], s['i']) for s in horiz])
    # two segments of DIFFERENT pipes
    s1 = vert[0]
    s2 = next(s for s in vert if s['pipe'] != s1['pipe'])
    clear_sel(p)
    # step 1
    click(p, center(p, s1['pipe'], s1['i']))
    h = halos(p)
    thin = p.locator('path.pipe-halo').count() if p.locator('path.pipe-halo').count() else None
    rec('15.1.1 one thick halo on the clicked segment', h == [f"{s1['pipe']}:{s1['i']}"], h)
    rec('15.1.1 pipe shown in Inspector', 'ipe' in (title(p) or '') or s1['pipe'] in p.locator('.inspector').inner_text(), title(p))
    shot(p, '15_1_step1_segment')
    # step 2
    click(p, center(p, s2['pipe'], s2['i']), 'Control')
    click(p, node_pt(p, 'C1'), 'Control')
    rec('15.1.2 three highlighted, "3 objects selected"', title(p) == '3 objects selected' and len(halos(p)) == 2, (title(p), halos(p)))
    shot(p, '15_1_step2_three')
    # step 3: drag the coil sideways (also try the segment)
    cell = p.locator('[data-testid="node-C2"]').bounding_box()['y'] - p.locator('[data-testid="node-C1"]').bounding_box()['y']
    cell = abs(cell) / 4
    rec('15.1 grid cell estimate sane', 10 <= cell <= 40, cell)
    h_before = halos(p)
    drag(p, node_pt(p, 'C1'), 2 * cell, 0)
    d1 = doc(p)
    moved_c = next(c for c in d1['components'] if c['id'] == 'C1')['position'] != next(c for c in d0['components'] if c['id'] == 'C1')['position']
    pipes_changed = [q['id'] for q in d1['pipes'] if q['route'] != next(x for x in d0['pipes'] if x['id'] == q['id'])['route']]
    rec('15.1.3 coil moved', moved_c)
    rec('15.1.3 both selected segments moved (their pipes changed)', s1['pipe'] in pipes_changed and s2['pipe'] in pipes_changed, pipes_changed)
    rec('15.1.3 highlights stay', halos(p) == h_before and title(p) == '3 objects selected', (halos(p), title(p)))

    def orth(d):
        for q in d['pipes']:
            r = q['route']
            for a, c in zip(r, r[1:]):
                if a['x'] != c['x'] and a['y'] != c['y']: return False
        return True
    rec('15.1.3 every pipe stays horizontal/vertical', orth(d1))
    shot(p, '15_1_step3_dragged')
    # step 4
    undo(p)
    rec('15.1.4 one Ctrl+Z restores exactly', snap(p) == R0)
    # step 5
    clear_sel(p)
    click(p, center(p, s1['pipe'], s1['i']))
    click(p, center(p, s2['pipe'], s2['i']), 'Control')
    click(p, node_pt(p, 'C1'), 'Control')
    click(p, node_pt(p, 'C1'))  # click selected without moving
    rec('15.1.5 click narrows to the clicked object only', (title(p) or '').lower() == 'coil' and halos(p) == [],
        (title(p), halos(p)))
    # shift removes
    clear_sel(p)
    click(p, center(p, s1['pipe'], s1['i']))
    click(p, center(p, s2['pipe'], s2['i']), 'Control')
    click(p, center(p, s2['pipe'], s2['i']), 'Shift')
    rec('15.1 Shift+click removes a segment', halos(p) == [f"{s1['pipe']}:{s1['i']}"], halos(p))
    # step 6: two vertical segments, Right twice
    clear_sel(p)
    # two vertical segments (any pipes)
    click(p, center(p, s1['pipe'], s1['i']))
    click(p, center(p, s2['pipe'], s2['i']), 'Control')
    xs0 = {q['id']: q['route'] for q in doc(p)['pipes']}
    p.keyboard.press('ArrowRight'); p.wait_for_timeout(200)
    d = doc(p)
    ch1 = [q['id'] for q in d['pipes'] if q['route'] != xs0[q['id']]]
    rec('15.1.6 Right moves both vertical segments (their pipes change) once', set(ch1) >= {s1['pipe'], s2['pipe']}, ch1)
    p.keyboard.press('ArrowRight'); p.wait_for_timeout(200)
    snap2 = snap(p)
    undo(p); undo(p)
    rec('15.1.6 undo twice returns them', snap(p) == R0)
    # horizontal segment: Right no-op, Up moves
    clear_sel(p)
    hs = horiz[0]
    click(p, center(p, hs['pipe'], hs['i']))
    p.keyboard.press('ArrowUp'); rec('15.1.6 Up moves the horizontal segment', snap(p) != R0)
    S_UP = snap(p)
    p.keyboard.press('ArrowRight')
    rec('15.1.6 Right on a horizontal segment: nothing happens, no notice', snap(p) == S_UP and notice(p) == '', notice(p))
    undo(p)
    rec('15.1.6 one undo returns to the start: Right added no undo entry', snap(p) == R0)
    # step 7: Esc mid-drag
    clear_sel(p)
    click(p, node_pt(p, 'C2'))
    p.keyboard.press('ArrowDown')
    S_DOWN = snap(p)
    rec('15.1.7 setup: one real move made', S_DOWN != R0)
    clear_sel(p)
    click(p, center(p, s1['pipe'], s1['i']))
    click(p, node_pt(p, 'C1'), 'Control')
    drag(p, node_pt(p, 'C1'), 2 * cell, 0, esc=True)
    rec('15.1.7 Esc before release: nothing changes', snap(p) == S_DOWN)
    undo(p)
    rec('15.1.7 ... and no new undo step (one undo undoes the earlier move)', snap(p) == R0)
    rec('15.1 no page errors', not p.errs, p.errs)
    p.context.close()

    # ---------------- 15.2 ----------------
    p = new_page(b)
    open_file(p, 'schema/examples/v2/connectors/valid/all-layouts.json')
    d = doc(p)
    n_comp = p.locator('[data-testid^=node-]').count()
    rec('15.2.1 all-layouts opens, components with layouts', n_comp == len(d['components']) + len(d['nodes']), (n_comp, len(d['components'])))
    lay = {json.dumps(c.get('connectors'), sort_keys=True) for c in d['components']}
    rec('15.2.1 12 distinct layouts (incl. default) in the file', len(lay) == 12, len(lay))
    tri = p.locator('.component-node polygon[data-port]') if p.locator('.component-node polygon[data-port]').count() else p.locator('polygon[data-port]')
    rec('15.2.1 two triangles (in/out) on each component', tri.count() == 2 * len(d['components']), tri.count())
    pipes_ok = len(d['pipes']) > 0
    rec('15.2.1 pipes attached', pipes_ok, len(d['pipes']))
    shot(p, '15_2_all_layouts_light')
    p.get_by_role('button', name='Dark').click(); p.wait_for_timeout(300)
    vis = p.locator('polygon[data-port]').evaluate_all("els=>els.every(e=>{const c=getComputedStyle(e);return c.display!=='none'&&c.visibility!=='hidden'&&c.opacity!=='0'&&e.getBoundingClientRect().width>0})")
    rec('15.2.2 triangles visible in dark theme', vis)
    shot(p, '15_2_all_layouts_dark')
    p.get_by_role('button', name='Light').click(); p.wait_for_timeout(300)
    rec('15.2.2 and in light theme', p.locator('polygon[data-port]').count() == 2 * len(d['components']))
    p.context.close()

    p = new_page(b)
    p.get_by_role('button', name='Boiler', exact=True).click()
    p.mouse.move(500, 300); p.wait_for_timeout(300)
    ghost = p.locator('.placement-ghost')
    gp = ghost.locator('polygon[data-port]')
    pts = gp.evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    rec('15.2.3 ghost shows two triangles, both pointing right', gp.count() == 2 and
        all(float(pt.split()[0].split(',')[0]) > float(pt.split()[1].split(',')[0]) for _, pt in pts), pts)
    shot(p, '15_2_ghost')
    p.mouse.click(500, 300); p.wait_for_timeout(300)
    p.keyboard.press('Escape')
    placed = p.locator('[data-testid^="node-"]')
    rec('15.2.3 boiler placed', placed.count() == 1)
    pp = p.locator('polygon[data-port]').evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    rec('15.2.3 placed boiler matches the ghost', sorted(pp) == sorted(pts), (pp, pts))
    click(p, node_pt(p, p.locator('[data-testid^="node-"]').first.get_attribute('data-testid').replace('node-', '')))
    g = p.locator('.connectors-group')
    rec('15.2.4 Connectors group shows', g.count() == 1)
    rec('15.2.4 Switch unticked', not g.locator('input[type=checkbox]').is_checked())

    def checked(name): return g.locator(f'[role=radio][aria-label="{name}"]').get_attribute('aria-checked')
    rec('15.2.4 Opposite sides + Horizontal selected', checked('Opposite sides') == 'true' and checked('Horizontal') == 'true',
        (checked('Opposite sides'), checked('Horizontal')))
    g.locator('[role=radio][aria-label="Opposite sides"]').screenshot(path=OUT + '/15_2_opposite_pictures.png') if False else None
    g.locator('[role=radio][aria-label="Same side"]').click(); p.wait_for_timeout(200)
    rec('15.2.5 Same side: four side pictures', g.locator('[role=radiogroup][aria-label=Sides] [role=radio]').count() == 4,
        g.locator('[role=radiogroup][aria-label=Sides] [role=radio]').count())
    rec('15.2.5 Left selected', checked('Left') == 'true', checked('Left'))
    shot(p, '15_2_same_side')
    exp = {'Top': ('top', None), 'Right': ('right', None), 'Bottom': ('bottom', None), 'Left': ('left', None)}
    nid = doc(p)['components'][0]['id']
    seen = []
    for name in ['Top', 'Right', 'Bottom', 'Left']:
        g.locator(f'[role=radio][aria-label="{name}"]').click(); p.wait_for_timeout(150)
        c = doc(p)['components'][0].get('connectors')
        seen.append((name, c))
    rec('15.2.6 each side picture changes the stored layout to that side', all(name.lower() in json.dumps(c).lower() for name, c in seen), seen)
    p.context.close()

    # ---------------- 15.2 table vs the model ----------------
    # offsets of the 12 spots from the polygon points in the canvas for all-layouts.json
    p = new_page(b)
    open_file(p, 'schema/examples/v2/connectors/valid/all-layouts.json')
    # use the app's own function through a vite module import
    offs = p.evaluate("""async()=>{const m=await import('/src/model/connectors.ts');return Object.keys(m)}""")
    print('connectors.ts exports', offs)
    p.context.close()

    # ---------------- 15.3 ----------------
    p = new_page(b)
    p.get_by_role('button', name='Boiler', exact=True).click(); p.mouse.click(300, 300); p.wait_for_timeout(200)
    p.keyboard.press('Escape')
    p.get_by_role('button', name='Coil', exact=True).click(); p.mouse.click(700, 300); p.wait_for_timeout(200)
    p.keyboard.press('Escape')
    ids = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all()]
    print('placed', ids)
    BO = [i for i in ids if i.startswith('B')][0]; CO = [i for i in ids if i.startswith('C')][0]
    p.get_by_role('button', name='Pipe', exact=True).click()

    def port_pt(nid, port):
        bb = p.locator(f'[data-testid="node-{nid}"] [data-port="{port}"]').bounding_box()
        return {'x': bb['x'] + bb['width'] / 2, 'y': bb['y'] + bb['height'] / 2}
    p.mouse.click(**port_pt(BO, 'out')); p.wait_for_timeout(150)
    p.mouse.click(**port_pt(CO, 'in')); p.wait_for_timeout(250)
    p.keyboard.press('Escape'); p.keyboard.press('Escape')
    d = doc(p)
    rec('15.3 setup: boiler and coil joined by a pipe', len(d['pipes']) == 1 and d['pipes'][0]['a'] and d['pipes'][0]['b'], d['pipes'])
    shot(p, '15_3_setup')
    base = snap(p)
    click(p, node_pt(p, BO))
    g = p.locator('.connectors-group')
    g.locator('[role=radio][aria-label="Same side"]').click(); p.wait_for_timeout(200)
    n = notice(p)
    rec('15.3.1 notice is exactly "Connector layout changed: 1 pipe section removed."', n.strip() == 'Connector layout changed: 1 pipe section removed.', n)
    d = doc(p)
    rec('15.3.1 pipe lost its end at the boiler (removed whole: one segment)', len(d['pipes']) == 0, d['pipes'])
    shot(p, '15_3_side_change')
    undo(p)
    rec('15.3.2 one undo restores layout and pipe together', snap(p) == base)
    click(p, node_pt(p, BO))
    g = p.locator('.connectors-group')
    pre = p.locator('polygon[data-port]').evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    g.locator('input[type=checkbox]').click(); p.wait_for_timeout(250)
    post = p.locator('polygon[data-port]').evaluate_all("els=>els.map(e=>[e.dataset.port,e.getAttribute('points')])")
    d = doc(p)
    rec('15.3.3 Switch: pipe stays attached', len(d['pipes']) == 1 and d['pipes'][0]['a'] and d['pipes'][0]['b'], d['pipes'])
    rec('15.3.3 Switch: no notice', notice(p).strip() == '', notice(p))
    rec('15.3.3 Switch: triangles swapped', pre != post, (pre, post))
    ports = json.dumps(d['pipes'][0])
    rec('15.3.3 Switch: boiler end of the pipe now on the other port', ('"out"' not in json.dumps(d['pipes'][0]['a'] if d['pipes'][0]['a']['id'] == BO else d['pipes'][0]['b'])), ports)
    # select the pipe, read Ends row
    seg_el = p.locator('path.pipe-hit').first
    bb = seg_el.bounding_box()
    click(p, {'x': bb['x'] + bb['width'] / 2, 'y': bb['y'] + bb['height'] / 2})
    ins = p.locator('.inspector').inner_text()
    rec('15.3.4 pipe Ends row names the other port of the boiler', re.search(rf'{BO}\s*in', ins) is not None, ins.replace('\n', ' | '))
    undo(p)
    p.context.close()

    # ---------------- 15.4 ----------------
    p = new_page(b)
    for k, y in enumerate([200, 330, 460]):
        p.get_by_role('button', name='Coil', exact=True).click(); p.mouse.click(500, y); p.wait_for_timeout(200)
        p.keyboard.press('Escape')
    cids = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all()]
    rec('15.4.1 setup: three coils placed', len(cids) == 3, cids)
    for k, cid in enumerate(cids):
        click(p, node_pt(p, cid))
        ld = p.get_by_label('Load (BTU/hr)', exact=True)
        ld.fill(str(1000 * (k + 1))); ld.press('Tab')
        dt = p.get_by_label('Design dT (F)', exact=True)
        dt.fill('20'); dt.press('Tab')
    clear_sel(p)
    # box selection by dragging from empty canvas
    p.mouse.move(250, 120); p.mouse.down(); p.mouse.move(700, 600, steps=8); p.mouse.up(); p.wait_for_timeout(200)
    rec('15.4.1 box select: "3 coils selected"', title(p) == '3 coils selected', title(p))
    dtf = p.get_by_label('Design dT (F)', exact=True)
    ldf = p.get_by_label('Load (BTU/hr)', exact=True)
    rec('15.4.1 dT shows shared value', dtf.input_value() == '20', dtf.input_value())
    rec('15.4.1 Load empty with hint "mixed"', ldf.input_value() == '' and ldf.get_attribute('placeholder') == 'mixed')
    shot(p, '15_4_mixed')
    R4 = snap(p)
    dtf.click(); dtf.fill('15'); p.wait_for_timeout(200)
    dts = [c['parameters']['dt_f'] for c in doc(p)['components']]
    rec('15.4.2 one edit changes all three', dts == [15, 15, 15], dts)
    undo(p)
    rec('15.4.2 one undo restores all', [c['parameters']['dt_f'] for c in doc(p)['components']] == [20, 20, 20])
    # reselect
    clear_sel(p)
    p.mouse.move(250, 120); p.mouse.down(); p.mouse.move(700, 600, steps=8); p.mouse.up(); p.wait_for_timeout(200)
    dtf = p.get_by_label('Design dT (F)', exact=True)
    dtf.fill('0')
    rec('15.4.3 0 -> red message and Calculate greyed', p.locator('.field-error').count() == 1 and p.get_by_role('button', name='Calculate').is_disabled(),
        p.locator('.field-error').all_inner_texts())
    shot(p, '15_4_invalid')
    dtf.fill('25')
    rec('15.4.3 25 -> message gone, Calculate enabled', p.locator('.field-error').count() == 0 and not p.get_by_role('button', name='Calculate').is_disabled())
    undo(p)
    clear_sel(p)
    p.mouse.move(250, 120); p.mouse.down(); p.mouse.move(700, 600, steps=8); p.mouse.up(); p.wait_for_timeout(200)
    B4 = snap(p)
    p.locator('.connectors-group input[type=checkbox]').click(); p.wait_for_timeout(200)
    sw = [json.dumps(c.get('connectors'), sort_keys=True) for c in doc(p)['components']]
    rec('15.4.4 Switch applies to all three', len(set(sw)) == 1 and sw[0] != 'null', sw)
    p.mouse.click(1100, 900)  # guide 7.3: shortcuts need canvas focus; the checkbox keeps focus after the click
    undo(p)
    rec('15.4.4 undo (canvas focused) reverts all three in one step', snap(p) == B4)
    # step 5: boiler + coil
    p.get_by_role('button', name='Boiler', exact=True).click(); p.mouse.click(300, 700); p.wait_for_timeout(200)
    p.keyboard.press('Escape')
    bid = [e.get_attribute('data-testid').replace('node-', '') for e in p.locator('[data-testid^="node-"]').all() if e.get_attribute('data-testid').replace('node-', '').startswith('B')][0]
    clear_sel(p)
    click(p, node_pt(p, bid)); click(p, node_pt(p, cids[0]), 'Control')
    ins = p.locator('.inspector').inner_text()
    rec('15.4.5 boiler + coil: only "2 objects selected", colour, Delete', title(p) == '2 objects selected' and p.get_by_role('button', name='Delete').count() == 1
        and p.locator('.inspector input[type=text]').count() == 0 and p.locator('.connectors-group').count() == 0, ins.replace('\n', ' | '))
    shot(p, '15_4_boiler_coil')
    p.context.close()

    # ---------------- 15.5 ----------------
    p = new_page(b)
    open_file(p, 'schema/examples/v2/connectors/valid/all-layouts.json')
    before = doc(p)
    p.reload(); p.wait_for_selector('[data-testid^=node-]'); p.wait_for_timeout(500)
    rec('15.5 reload brings back the same drawing and layouts', doc(p) == before)
    p.get_by_role('tab', name='JSON').click() if p.get_by_role('tab', name='JSON').count() else p.get_by_text('JSON', exact=True).click()
    p.wait_for_timeout(300)
    json_text = lambda: p.locator('.json-view, pre, textarea').first.inner_text() if p.locator('.json-view, pre, textarea').count() else ''
    t0 = json_text()
    with p.expect_download() as dl:
        p.get_by_role('button', name='Save to file').click()
    path = os.path.join(tempfile.gettempdir(), 'fluid-t10-saved.json')
    dl.value.save_as(path)
    p.get_by_role('button', name='New drawing').click(); p.wait_for_timeout(300)
    rec('15.5 New drawing empties the canvas', p.locator('[data-testid^=node-]').count() == 0)
    p.locator('input[type=file]').set_input_files(path); p.wait_for_timeout(900)
    t1 = json_text()
    rec('15.5 JSON tab text identical after Save -> New -> Open', t0 != '' and t0 == t1, (len(t0), len(t1)))
    rec('15.5 saved file equals the example drawing content', json.load(open(path)) == json.load(open(os.path.join(REPO, 'schema/examples/v2/connectors/valid/all-layouts.json'))))
    # copy paste
    p.get_by_role('tab', name='Inspector').click() if p.get_by_role('tab', name='Inspector').count() else None
    ids0 = [c['id'] for c in doc(p)['components']]
    cands = [c for c in doc(p)['components'] if c.get('connectors')][:2]
    clear_sel(p)
    click(p, node_pt(p, cands[0]['id'])); click(p, node_pt(p, cands[1]['id']), 'Control')
    p.keyboard.press('Control+c'); p.wait_for_timeout(100)
    p.keyboard.press('Control+v'); p.wait_for_timeout(300)
    d = doc(p)
    new = [c for c in d['components'] if c['id'] not in ids0]
    rec('15.5 paste adds two copies keeping their layouts', len(new) == 2 and sorted(json.dumps(c.get('connectors'), sort_keys=True) for c in new) ==
        sorted(json.dumps(c.get('connectors'), sort_keys=True) for c in cands), [c.get('connectors') for c in new])
    rec('15.5 no page errors', not p.errs, p.errs)
    p.context.close()

    p = new_page(b)
    open_file(p, 'schema/examples/v2/connectors/valid/ac5-layouts.json')
    p.get_by_role('button', name='Calculate').click(); p.wait_for_timeout(2500)
    body = text_body(p)
    shot(p, '15_5_ac5_layouts_calculated')
    exp = ['2,99', '6.1', '2,66', '5.48', '2,49', '5.13', '8,15', '16.7', '164.7']
    miss = [e for e in exp if e not in body]
    rec('15.5 Calculate on ac5-layouts.json shows the AC5 table numbers', not miss, (miss, re.findall(r'\d[\d,]*\.?\d*', body)[:60]))
    rec('15.5 no issues/errors reported', 'error' not in body.lower().replace('no errors', ''), body[-300:])
    p.context.close()
    b.close()

json.dump(results, open(HERE + '/results.json', 'w'), indent=1)
bad = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(bad)}/{len(results)} passed')
sys.exit(1 if bad else 0)
