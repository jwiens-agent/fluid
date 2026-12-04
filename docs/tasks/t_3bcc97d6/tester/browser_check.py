# Tester real-browser checks for P3-T8 (Inspector Connectors group), headless Chromium.
# Needs: `npm run dev -- --port 15199 --host 127.0.0.1` in ui/ and fluid-api on :8080 (for Calculate).
# Run: python3 browser_check.py   (CHROME env var overrides the Chromium path)
import json, os, copy
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
URL = 'http://127.0.0.1:15199/'
CHROME = os.environ.get('CHROME', '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome')
KEY = 'fluid.drawing.v2'
OUT = HERE + '/shots'
os.makedirs(OUT, exist_ok=True)

PARAMS = {'boiler': {'supply_temp_f': 120}, 'chiller': {'supply_temp_f': 44},
          'coil': {'load_btu_hr': 60000, 'dt_f': 10, 'mode': 'cooling'}}


def P(x, y): return {'x': x, 'y': y}


def make_doc(kind, with_out=True):
    pipes = [
        {'id': 'P1', 'a': {'id': 'J1'}, 'b': {'id': 'X1', 'port': 'in'},
         'route': [P(10, 12), P(14, 12), P(14, 9), P(18, 9), P(18, 12)]},
        {'id': 'P0', 'a': {'id': 'K1'}, 'b': {'id': 'K2'}, 'route': [P(10, 22), P(32, 22)]},
    ]
    if with_out:
        pipes.insert(1, {'id': 'P2', 'a': {'id': 'X1', 'port': 'out'}, 'b': {'id': 'J2'},
                         'route': [P(22, 12), P(26, 12), P(26, 16), P(32, 16), P(32, 12)]})
    return {'version': 2,
            'components': [{'id': 'X1', 'type': kind, 'name': kind.title() + ' 1', 'position': P(20, 12),
                            'parameters': PARAMS[kind]}],
            'nodes': [{'id': 'J1', 'position': P(10, 12)}, {'id': 'J2', 'position': P(32, 12)},
                      {'id': 'K1', 'position': P(10, 22)}, {'id': 'K2', 'position': P(32, 22)}],
            'pipes': pipes}


results = []


def rec(name, ok, detail=''):
    results.append({'case': name, 'ok': bool(ok), 'detail': str(detail)[:300]})
    print(('PASS ' if ok else 'FAIL ') + name + (' :: ' + str(detail)[:300] if not ok or detail else ''))


def stored(p):
    p.wait_for_timeout(1100)
    return json.loads(p.evaluate("k=>localStorage.getItem(k)", KEY))


def open_doc(b, doc, scheme='light'):
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}, color_scheme=scheme, device_scale_factor=2,
                        accept_downloads=True)
    p = ctx.new_page()
    errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.goto(URL)
    p.evaluate("([k,s])=>localStorage.setItem(k,s)", [KEY, json.dumps(doc)])
    p.reload()
    p.wait_for_selector('.component-node')
    p.wait_for_timeout(500)
    p.errs = errs
    return p


def select_comp(p):
    p.locator('.component-node').first.click(position={'x': 40, 'y': 3}, force=True)
    p.wait_for_selector('.connectors-group')
    p.wait_for_timeout(150)


def state(p):
    g = p.locator('.connectors-group')
    arr = g.locator('[role=radiogroup][aria-label=Arrangement] [role=radio]')
    sides = g.locator('[role=radiogroup][aria-label=Sides] [role=radio]')
    return {
        'switch': g.locator('input[type=checkbox]').is_checked(),
        'arr_labels': [arr.nth(i).get_attribute('aria-label') for i in range(arr.count())],
        'arr_checked': [arr.nth(i).get_attribute('aria-label') for i in range(arr.count()) if arr.nth(i).get_attribute('aria-checked') == 'true'],
        'sides_labels': [sides.nth(i).get_attribute('aria-label') for i in range(sides.count())],
        'sides_checked': [sides.nth(i).get_attribute('aria-label') for i in range(sides.count()) if sides.nth(i).get_attribute('aria-checked') == 'true'],
    }


def markers(p):
    return p.evaluate("""()=>{const n=document.querySelector('.component-node');const r=n.getBoundingClientRect();
      const o={box:[r.left,r.top,r.width,r.height]};
      for(const g of n.querySelectorAll('polygon[data-port]')){const q=g.getBoundingClientRect();
        o[g.dataset.port]={cx:q.left+q.width/2-r.left,cy:q.top+q.height/2-r.top}}
      return o}""")


def edge_of(m, port):
    c = m[port]; w, h = m['box'][2], m['box'][3]
    d = {'left': abs(c['cx']), 'right': abs(c['cx'] - w), 'top': abs(c['cy']), 'bottom': abs(c['cy'] - h)}
    e = min(d, key=d.get)
    return e if d[e] < 8 else None


def expected_edges(sides, sw):
    if sides == 'left-right': a, b = 'left', 'right'
    elif sides == 'top-bottom': a, b = 'top', 'bottom'
    else: a = b = sides
    return (b, a) if sw and a != b else (a, b)


SIDE_LABEL = {'left-right': 'Horizontal', 'top-bottom': 'Vertical', 'top': 'Top', 'right': 'Right', 'bottom': 'Bottom', 'left': 'Left'}


def arr_of(s): return 'Opposite sides' if s in ('left-right', 'top-bottom') else 'Same side'


def check_state(p, kind, tag, sides, sw):
    st = state(p); m = markers(p)
    exp_n = 2 if arr_of(sides) == 'Opposite sides' else 4
    ok = (st['switch'] == sw and st['arr_checked'] == [arr_of(sides)] and st['sides_checked'] == [SIDE_LABEL[sides]]
          and len(st['arr_labels']) == 2 and len(st['sides_labels']) == exp_n)
    ein, eout = expected_edges(sides, sw)
    got = (edge_of(m, 'in'), edge_of(m, 'out'))
    ok2 = got == (ein, eout)
    rec(f'{kind} {tag}: radios/switch (sw={sw}, {sides})', ok, json.dumps(st))
    rec(f'{kind} {tag}: canvas markers in={ein}, out={eout}', ok2, f'got {got}')


def shot_group(p, name):
    bb = p.locator('.connectors-group').bounding_box()
    p.screenshot(path=f'{OUT}/{name}.png', clip={'x': bb['x'] - 6, 'y': bb['y'] - 6, 'width': bb['width'] + 12, 'height': bb['height'] + 12})


def set_theme(p, name):
    p.get_by_role('button', name=name, exact=True).click()
    p.wait_for_timeout(200)


def pic(p, group, label):
    return p.locator(f'.connectors-group [role=radiogroup][aria-label={group}] [role=radio][aria-label="{label}"]')


def pic_triangles(p, group, label):
    return pic(p, group, label).evaluate("e=>[...e.querySelectorAll('polygon')].map(g=>g.dataset.port+':'+g.getAttribute('points'))")


def notice(p):
    return ' | '.join(p.locator('.canvas-notice').all_inner_texts())


def undo(p):
    p.mouse.click(700, 700)  # empty canvas: focus (deselects)
    p.keyboard.press('Control+z')
    p.wait_for_timeout(300)


def reselect(p):
    select_comp(p)


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

    for kind in ['boiler', 'chiller', 'coil']:
        # ---------- A: every picture + switch, both themes, pipe-free comp states ----------
        for scheme in ['light', 'dark']:
            p = open_doc(b, make_doc(kind), scheme)
            set_theme(p, 'Light' if scheme == 'light' else 'Dark')
            select_comp(p)
            sides, sw = 'left-right', False
            check_state(p, kind, f'[{scheme}] default', sides, sw)
            shot_group(p, f'{kind}-{scheme}-01-default')
            p.screenshot(path=f'{OUT}/{kind}-{scheme}-00-page.png')
            tri0 = pic_triangles(p, 'Sides', 'Horizontal')
            # switch
            p.locator('.connectors-group input[type=checkbox]').click(); p.wait_for_timeout(200); sw = True
            check_state(p, kind, f'[{scheme}] switch on', sides, sw)
            tri1 = pic_triangles(p, 'Sides', 'Horizontal')
            rec(f'{kind} [{scheme}] picture triangles flip with switch', tri0 != tri1, f'{tri0} -> {tri1}')
            shot_group(p, f'{kind}-{scheme}-02-switched')
            p.locator('.connectors-group input[type=checkbox]').click(); p.wait_for_timeout(200); sw = False
            check_state(p, kind, f'[{scheme}] switch off', sides, sw)
            # each picture
            steps = [('Sides', 'Vertical', 'top-bottom'), ('Arrangement', 'Same side', 'top'), ('Sides', 'Right', 'right'),
                     ('Sides', 'Bottom', 'bottom'), ('Sides', 'Left', 'left'), ('Sides', 'Top', 'top'),
                     ('Arrangement', 'Opposite sides', 'top-bottom'), ('Sides', 'Horizontal', 'left-right')]
            for i, (grp, lab, ns) in enumerate(steps):
                pic(p, grp, lab).click(); p.wait_for_timeout(200)
                sides = ns
                check_state(p, kind, f'[{scheme}] click {grp}/{lab}', sides, sw)
                shot_group(p, f'{kind}-{scheme}-{i+3:02d}-{grp.lower()}-{lab.lower().replace(" ", "-")}')
            # again with switch on for same-side pictures
            p.locator('.connectors-group input[type=checkbox]').click(); sw = True
            pic(p, 'Arrangement', 'Same side').click(); sides = 'left'; p.wait_for_timeout(200)
            check_state(p, kind, f'[{scheme}] switched + same side left', sides, sw)
            shot_group(p, f'{kind}-{scheme}-11-switched-same-left')
            pic(p, 'Sides', 'Top').click(); sides = 'top'; p.wait_for_timeout(200)
            check_state(p, kind, f'[{scheme}] switched + top', sides, sw)
            pic(p, 'Arrangement', 'Opposite sides').click(); sides = 'top-bottom'; p.wait_for_timeout(200)
            check_state(p, kind, f'[{scheme}] switched + opposite (top-bottom)', sides, sw)
            shot_group(p, f'{kind}-{scheme}-12-switched-vertical')
            rec(f'{kind} [{scheme}] no page errors', not p.errs, p.errs)
            p.context.close()

        # ---------- B: switching keeps pipes attached (P3-5) ----------
        doc0 = make_doc(kind)
        p = open_doc(b, doc0)
        select_comp(p)
        before = stored(p)
        p.locator('.connectors-group input[type=checkbox]').click()
        after = stored(p)
        p1b = next(x for x in after['pipes'] if x['id'] == 'P1'); p2a = next(x for x in after['pipes'] if x['id'] == 'P2')
        p1o = next(x for x in before['pipes'] if x['id'] == 'P1'); p2o = next(x for x in before['pipes'] if x['id'] == 'P2')
        rec(f'{kind} switch: pipes keep routes', p1b['route'] == p1o['route'] and p2a['route'] == p2o['route'])
        rec(f'{kind} switch: pipe ends swap ports (P1 end in->out, P2 end out->in)',
            p1b['b'] == {'id': 'X1', 'port': 'out'} and p2a['a'] == {'id': 'X1', 'port': 'in'}, f"{p1b['b']} {p2a['a']}")
        rec(f'{kind} switch: no notice', notice(p) == '', notice(p))
        iss = p.evaluate("document.querySelectorAll('[data-drawing=open-end]').length")
        # select pipe P1: Ends text
        p.locator('path.pipe-hit[data-pipe-id="P1"]').first.click(force=True); p.wait_for_timeout(300)
        ins = p.locator('aside, .inspector, [data-testid=inspector]').first.inner_text().replace('\n', ' ')
        print('  pipe inspector:', ins[:200])
        rec(f'{kind} switch: Ends text shows X1 out for P1', 'X1' in ins and 'out' in ins, ins[:200])
        # one undo
        undo(p)
        rec(f'{kind} switch: one Ctrl+Z restores', stored(p) == before)
        p.context.close()

        # ---------- C: side change removes only moved ends' sections ----------
        for with_out in (True, False):
            doc0 = make_doc(kind, with_out)
            p = open_doc(b, doc0)
            select_comp(p)
            before = stored(p)
            pic(p, 'Sides', 'Vertical').click()
            after = stored(p)
            n = notice(p)
            exp_removed = 2 if with_out else 1
            exp_notice = f'Connector layout changed: {exp_removed} pipe section{"s" if exp_removed > 1 else ""} removed.'
            tag = f'{kind} side change ({"both ends" if with_out else "in end only"})'
            rec(f'{tag}: notice text', n == exp_notice, n)
            rb = {x['id']: x for x in before['pipes']}; ra = {x['id']: x for x in after['pipes']}
            rec(f'{tag}: P1 lost only its end section', len(ra['P1']['route']) == len(rb['P1']['route']) - 1 and ra['P1']['route'] == rb['P1']['route'][:-1], ra['P1']['route'])
            rec(f'{tag}: P0 untouched', ra['P0'] == rb['P0'])
            if with_out:
                rec(f'{tag}: P2 lost only its end section', len(ra['P2']['route']) == len(rb['P2']['route']) - 1 and ra['P2']['route'] == rb['P2']['route'][1:], ra['P2']['route'])
            else:
                rec(f'{tag}: no P2 present', 'P2' not in ra)
            p.get_by_role('tab', name='Issues').click(); p.wait_for_timeout(200)
            nopen = p.evaluate("document.querySelectorAll('[data-drawing=open-end]').length")
            rec(f'{tag}: open-end errors listed ({exp_removed})', nopen == exp_removed, nopen)
            if with_out: p.screenshot(path=f'{OUT}/{kind}-side-change-issues.png')
            undo(p)
            rec(f'{tag}: one Ctrl+Z restores doc', stored(p) == before)
            p.get_by_role('tab', name='Issues').click()
            nopen2 = p.evaluate("document.querySelectorAll('[data-drawing=open-end]').length")
            rec(f'{tag}: open-end errors gone after undo', nopen2 == 0, nopen2)
            p.context.close()

        # ---------- D: no-op click; one undo step per change ----------
        doc0 = make_doc(kind, False)
        p = open_doc(b, doc0)
        select_comp(p)
        d0 = stored(p)
        p.locator('.connectors-group input[type=checkbox]').click(); d1 = stored(p)          # switch
        pic(p, 'Sides', 'Horizontal').click(); d1b = stored(p)                                # no-op (checked)
        rec(f'{kind} no-op click on checked picture changes nothing', d1b == d1)
        pic(p, 'Arrangement', 'Opposite sides').click(); rec(f'{kind} no-op click on checked arrangement', stored(p) == d1)
        pic(p, 'Arrangement', 'Same side').click(); d2 = stored(p)                            # arrangement
        pic(p, 'Sides', 'Right').click(); d3 = stored(p)                                      # side
        undo(p); rec(f'{kind} undo 1 -> before side click', stored(p) == d2)
        undo(p); rec(f'{kind} undo 2 -> before arrangement click', stored(p) == d1)
        undo(p); rec(f'{kind} undo 3 -> original (no extra step from no-ops)', stored(p) == d0)
        p.context.close()

        # ---------- E: persistence: reload, save/open file ----------
        p = open_doc(b, make_doc(kind, False))
        select_comp(p)
        pic(p, 'Arrangement', 'Same side').click(); pic(p, 'Sides', 'Bottom').click()
        p.locator('.connectors-group input[type=checkbox]').click(); dd = stored(p)
        p.reload(); p.wait_for_selector('.component-node'); select_comp(p)
        st = state(p)
        rec(f'{kind} reload keeps layout', st['switch'] and st['sides_checked'] == ['Bottom'], json.dumps(st))
        with p.expect_download() as dl:
            p.get_by_role('button', name='Save to file').click()
        path = f'{OUT}/{kind}-saved.json'; dl.value.save_as(path)
        saved = json.load(open(path))
        rec(f'{kind} saved file keeps layout', saved['components'][0].get('connectors') == dd['components'][0].get('connectors') and 'connectors' in saved['components'][0], saved['components'][0].get('connectors'))
        p.get_by_role('button', name='New drawing').click(); p.wait_for_timeout(300)
        p.on('dialog', lambda d: d.accept())
        p.locator('input[type=file]').first.set_input_files(path); p.wait_for_timeout(600)
        select_comp(p); st = state(p)
        rec(f'{kind} Open file keeps layout', st['switch'] and st['sides_checked'] == ['Bottom'], json.dumps(st))
        # copy / paste
        p.keyboard.press('Control+c'); p.keyboard.press('Control+v'); p.wait_for_timeout(600)
        d = stored(p)
        if len(d['components']) == 2:
            rec(f'{kind} copy/paste keeps layout', d['components'][1].get('connectors') == d['components'][0].get('connectors'), d['components'][1].get('connectors'))
        else:
            rec(f'{kind} copy/paste keeps layout (paste produced {len(d["components"])} components)', False, 'paste did not create a copy via Ctrl+C/V')
        p.context.close()

    # ---------- F: not shown for pipes / junctions ----------
    p = open_doc(b, make_doc('boiler'))
    p.locator('path.pipe-hit[data-pipe-id="P0"]').first.click(force=True); p.wait_for_timeout(200)
    rec('pipe selected: no Connectors group', p.locator('.connectors-group').count() == 0)
    p.locator('[data-node-id=J1]').first.click(force=True); p.wait_for_timeout(200)
    rec('junction selected: no Connectors group', p.locator('.connectors-group').count() == 0)
    p.context.close()

    # ---------- G: Calculate AC5, default vs layouts ----------
    def calc(p):
        p.get_by_role('button', name='Calculate').click(); p.wait_for_timeout(2500)
        return p.locator('.calc-status').inner_text(), p.evaluate("Object.fromEntries([...document.querySelectorAll('.node-result')].map(n=>[n.parentElement.dataset.testid,n.innerText.replace(/\\s+/g,' ')]))")
    ac5 = json.load(open(ROOT + '/schema/examples/v2/valid/ac5-bent.json'))
    p = open_doc(b, ac5); base = calc(p)
    p.screenshot(path=f'{OUT}/ac5-default-calculated.png'); p.context.close()
    rec('AC5 default calculates with 6 result cards', base[0] == 'Calculated' and len(base[1]) == 6, base)
    lay = json.load(open(ROOT + '/schema/examples/v2/connectors/valid/ac5-layouts.json'))
    p = open_doc(b, lay); r = calc(p); p.screenshot(path=f'{OUT}/ac5-layouts-calculated.png'); p.context.close()
    rec('AC5 with non-default layouts (fixture): same results', r == base, f'{r}')
    # UI-driven: switch every component of default AC5 via the Inspector, then Calculate
    p = open_doc(b, ac5)
    names = p.evaluate("[...document.querySelectorAll('.component-node')].map(n=>n.dataset.nodeId)")
    for nid in names:
        p.locator(f'[data-node-id={nid}]').click(position={'x': 40, 'y': 3}, force=True)
        p.wait_for_selector('.connectors-group'); p.locator('.connectors-group input[type=checkbox]').click(); p.wait_for_timeout(150)
    sw = stored(p)
    rec('AC5 UI: all components switched', all(c.get('connectors', {}).get('switched') for c in sw['components']), [c.get('connectors') for c in sw['components']])
    r2 = calc(p); p.screenshot(path=f'{OUT}/ac5-ui-switched-calculated.png')
    # Switching every component mirrors the loop: the spots stay put, so J1 (spot of B1 out) now meets B1 'in'
    # and the two junction cards trade their temperatures. Component results must be identical.
    comp = lambda r: {k: v for k, v in r[1].items() if not k.endswith(('J1', 'J2'))}
    rec('AC5 UI-switched (all 4): component results identical to default', comp(r2) == comp(base), f'{r2}')
    rec('AC5 UI-switched (all 4): junction cards J1/J2 trade (loop mirrored)',
        r2[1]['rf__node-J1'] == base[1]['rf__node-J2'] and r2[1]['rf__node-J2'] == base[1]['rf__node-J1'], f"{r2[1]['rf__node-J1']} / {r2[1]['rf__node-J2']}")
    # Control: a side change on one coil cuts its pipes, so Calculate must not report success.
    p.context.close()
    p = open_doc(b, ac5)
    p.locator('[data-node-id=C2]').click(position={'x': 40, 'y': 3}, force=True)
    p.wait_for_selector('.connectors-group'); pic(p, 'Sides', 'Vertical').click(); p.wait_for_timeout(300)
    r3 = calc(p)
    print('  AC5 after C2 vertical (pipes cut):', r3[0])
    rec('AC5 UI: after side change (pipes cut) Calculate does not report Calculated', r3[0] != 'Calculated', r3[0])
    rec('AC5 UI-switched: no pipe lost', len(sw['pipes']) == len(ac5['pipes']))
    p.context.close()
    b.close()

json.dump(results, open(HERE + '/results.json', 'w'), indent=1)
fails = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(fails)}/{len(results)} passed')
for f in fails: print('FAILED:', f['case'], f['detail'])
