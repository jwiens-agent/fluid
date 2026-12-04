# Tester real-browser checks for P3-T9 (Inspector multi-edit), headless Chromium.
# Needs: `npx vite --port 15299 --strictPort --host 127.0.0.1` in ui/.
# Run: python3 browser_check.py   (CHROME env var overrides the Chromium path)
import json, os, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = 'http://127.0.0.1:15299/'
CHROME = os.environ.get('CHROME', '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome')
KEY = 'fluid.drawing.v2'
OUT = HERE + '/shots'
os.makedirs(OUT, exist_ok=True)


def P(x, y): return {'x': x, 'y': y}


def coil(i, y, load, dt, mode='heating'):
    return {'id': f'C{i}', 'type': 'coil', 'name': f'Coil {i}', 'position': P(10, y),
            'parameters': {'load_btu_hr': load, 'dt_f': dt, 'mode': mode}}


DOC = {'version': 2,
       'components': [coil(1, 4, 1000, 20), coil(2, 10, 2000, 20), coil(3, 16, 3000, 20),
                      {'id': 'B1', 'type': 'boiler', 'name': 'Boiler 1', 'position': P(30, 4),
                       'parameters': {'supply_temp_f': 120}},
                      {'id': 'B2', 'type': 'boiler', 'name': 'Boiler 2', 'position': P(30, 10),
                       'parameters': {'supply_temp_f': 140}}],
       'nodes': [{'id': 'J1', 'position': P(30, 18)}, {'id': 'J2', 'position': P(46, 18)}],
       'pipes': [{'id': 'P1', 'a': {'id': 'J1'}, 'b': {'id': 'J2'}, 'route': [P(30, 18), P(46, 18)]}]}

results = []


def rec(name, ok, detail=''):
    results.append({'case': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('PASS ' if ok else 'FAIL ') + name + (' :: ' + str(detail)[:400] if not ok or detail else ''))


def doc(p):
    p.wait_for_timeout(1100)
    return json.loads(p.evaluate("k=>localStorage.getItem(k)", KEY))


def comp(p, cid):
    return next(c for c in doc(p)['components'] if c['id'] == cid)


def params(p, ids, f):
    d = doc(p)
    return [next(c for c in d['components'] if c['id'] == i)['parameters'][f] for i in ids]


def node(p, cid):
    return p.locator('.component-node').filter(has=p.locator('xpath=.')).nth(0)


def click_comp(p, cid, shift=False):
    # components are in doc order == DOM order
    idx = [c['id'] for c in DOC['components']].index(cid)
    loc = p.locator('.component-node').nth(idx)
    loc.click(position={'x': 40, 'y': 3}, force=True, modifiers=['Control'] if shift else [])
    p.wait_for_timeout(120)


def select(p, ids):
    p.mouse.click(900, 800)  # empty canvas
    p.wait_for_timeout(100)
    for k, i in enumerate(ids):
        if i.startswith('J'):
            p.locator(f'[data-node-id={i}]').click(force=True, modifiers=['Control'] if k else [])
        elif i.startswith('P'):
            p.locator(f'.pipe-hit[data-pipe-id={i}]').first.click(force=True, modifiers=['Control'] if k else [])
        else:
            click_comp(p, i, shift=k > 0)


def title(p):
    t = p.locator('.inspector-title')
    return t.text_content() if t.count() else None


def field(p, label):
    return p.get_by_label(label, exact=True)


def calc_disabled(p):
    return p.get_by_role('button', name='Calculate').is_disabled()


def undo(p):
    p.locator('body').click(position={'x': 900, 'y': 850})
    p.keyboard.press('Control+z')
    p.wait_for_timeout(150)


def insp_text(p):
    return p.locator('.inspector').inner_text()


def open_doc(b, d):
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}, device_scale_factor=1)
    p = ctx.new_page()
    errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.goto(URL)
    p.evaluate("([k,s])=>localStorage.setItem(k,s)", [KEY, json.dumps(d)])
    p.reload()
    p.wait_for_selector('.component-node')
    p.wait_for_timeout(500)
    p.errs = errs
    return p


def shot(p, name):
    p.screenshot(path=f'{OUT}/{name}.png')


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    p = open_doc(b, DOC)
    C = ['C1', 'C2', 'C3']

    # 1. shared and mixed display
    select(p, C)
    t = title(p)
    rec('1 title "3 coils selected"', t == '3 coils selected', t)
    rec('1 dT shows shared 20', field(p, 'Design dT (F)').input_value() == '20')
    ld = field(p, 'Load (BTU/hr)')
    rec('1 Load empty with placeholder mixed', ld.input_value() == '' and ld.get_attribute('placeholder') == 'mixed')
    rec('1 Mode shows heating', field(p, 'Mode').input_value() == 'heating')
    txt = insp_text(p)
    rec('1 no Name/ID field', p.get_by_label('Name', exact=True).count() == 0 and p.get_by_label('ID', exact=True).count() == 0)
    rec('1 Connectors group + Delete + colour visible',
        p.locator('.connectors-group').count() == 1 and p.get_by_role('button', name='Delete').count() == 1
        and 'olour' in txt or 'olor' in txt, txt[:200])
    shot(p, '1_same_type_coils')

    # 2. one edit changes all; one undo restores all
    dt = field(p, 'Design dT (F)')
    dt.click(); dt.press('End'); dt.type('5')
    rec('2 dT draft 205', dt.input_value() == '205')
    rec('2 all three dT 205, loads kept', params(p, C, 'dt_f') == [205] * 3 and params(p, C, 'load_btu_hr') == [1000, 2000, 3000],
        params(p, C, 'dt_f'))
    rec('2 other fields unchanged (mode)', params(p, C, 'mode') == ['heating'] * 3)
    undo(p)
    rec('2 one undo restores all dT to 20', params(p, C, 'dt_f') == [20] * 3, params(p, C, 'dt_f'))
    select(p, C)
    rec('2 field shows 20 after undo', field(p, 'Design dT (F)').input_value() == '20')

    # 3. mixed field edit
    ld = field(p, 'Load (BTU/hr)')
    ld.click(); ld.type('750')
    rec('3 all loads 750', params(p, C, 'load_btu_hr') == [750] * 3, params(p, C, 'load_btu_hr'))
    rec('3 dT unchanged', params(p, C, 'dt_f') == [20] * 3)
    undo(p)
    rec('3 undo restores 1000/2000/3000 in one step', params(p, C, 'load_btu_hr') == [1000, 2000, 3000], params(p, C, 'load_btu_hr'))
    select(p, C)
    ld = field(p, 'Load (BTU/hr)')
    rec('3 field is mixed again', ld.input_value() == '' and ld.get_attribute('placeholder') == 'mixed')
    field(p, 'Mode').select_option('cooling')
    rec('3 mode cooling on all', params(p, C, 'mode') == ['cooling'] * 3, params(p, C, 'mode'))
    undo(p)
    rec('3 mode undo one step', params(p, C, 'mode') == ['heating'] * 3, params(p, C, 'mode'))

    # mode mixed shows disabled "mixed"
    select(p, ['C1'])
    p.get_by_label('Mode', exact=True).select_option('cooling')
    select(p, C)
    mode = field(p, 'Mode')
    rec('3 mode mixed shows disabled "mixed"', mode.input_value() == 'mixed' and
        mode.locator('option[value=mixed]').is_disabled(), mode.input_value())
    undo(p)  # restore C1 to heating
    select(p, C)

    # 4. invalid values
    before = doc(p)
    dt = field(p, 'Design dT (F)')
    dt.fill('')
    err = p.locator('.field-error').all_inner_texts()
    rec('4 empty -> "Enter a number." and Calculate disabled', err == ['Enter a number.'] and calc_disabled(p), err)
    rec('4 nothing committed on empty', doc(p)['components'] == before['components'])
    shot(p, '4_invalid_empty')
    dt.fill('0')
    err = p.locator('.field-error').all_inner_texts()
    rec('4 0 -> "Must be greater than 0." still disabled', err == ['Must be greater than 0.'] and calc_disabled(p), err)
    dt.fill('abc')
    err = p.locator('.field-error').all_inner_texts()
    rec('4 abc refused, Calculate disabled', len(err) == 1 and calc_disabled(p) and params(p, C, 'dt_f') == [20] * 3, err)
    dt.fill('25')
    rec('4 25 valid: message gone, Calculate enabled, all 25',
        p.locator('.field-error').count() == 0 and not calc_disabled(p) and params(p, C, 'dt_f') == [25] * 3, params(p, C, 'dt_f'))
    # mixed untouched
    undo(p); select(p, C)
    ld = field(p, 'Load (BTU/hr)')
    ld.click(); ld.press('Space')
    rec('4 mixed field click/Space: no message, Calculate enabled, nothing committed',
        p.locator('.field-error').count() == 0 and not calc_disabled(p) and params(p, C, 'load_btu_hr') == [1000, 2000, 3000])
    # pending invalid then change selection
    dt = field(p, 'Design dT (F)'); dt.fill('0')
    rec('4 pending invalid disables Calculate', calc_disabled(p))
    select(p, ['C1'])
    rec('4 selection change re-enables Calculate', not calc_disabled(p))
    # invalid dT never reached stored doc
    rec('4 stored dT never 0', 0 not in params(p, C, 'dt_f'), params(p, C, 'dt_f'))

    # 5. boilers
    select(p, ['B1', 'B2'])
    rec('5 title 2 boilers selected', title(p) == '2 boilers selected', title(p))
    sup = field(p, 'Supply temperature (F)')
    rec('5 supply empty mixed', sup.input_value() == '' and sup.get_attribute('placeholder') == 'mixed')
    sup.click(); sup.type('150')
    rec('5 150 sets both', params(p, ['B1', 'B2'], 'supply_temp_f') == [150, 150], params(p, ['B1', 'B2'], 'supply_temp_f'))
    sup.fill('300')
    err = p.locator('.field-error').all_inner_texts()
    rec('5 300 refused with message', err == ['Must be between 32 and 250 F.'] and params(p, ['B1', 'B2'], 'supply_temp_f') == [150, 150]
        and calc_disabled(p), err)
    shot(p, '5_boilers_invalid')

    # 6. connectors group
    select(p, C)
    def sw(): return [json.dumps(c.get('connectors')) for c in doc(p)['components'] if c['id'] in C]
    base = sw()
    g = p.locator('.connectors-group')
    g.locator('input[type=checkbox]').click()
    after = sw()
    rec('6 Switch in/out changes all three', all(a != x for a, x in zip(after, base)) and len(set(after)) == 1, after)
    undo(p)
    rec('6 one undo restores all', sw() == base, sw())
    select(p, C)
    g.locator('[role=radio][aria-label="Same side"]').click()
    g.locator('[role=radio][aria-label="Top"]').click()
    s2 = sw()
    rec('6 Same side + Top applies to all', len(set(s2)) == 1 and 'top' in s2[0], s2)
    shot(p, '6_connectors')

    # 7. mixed types
    select(p, ['B1', 'C1'])
    txt = insp_text(p)
    rec('7 boiler+coil: "2 objects selected"', title(p) == '2 objects selected', title(p))
    rec('7 no fields / no connectors group, has Delete + colour',
        p.locator('.inspector input[type=text]').count() == 0 and p.locator('.connectors-group').count() == 0
        and p.get_by_role('button', name='Delete').count() == 1 and 'olo' in txt, txt)
    shot(p, '7_mixed_types')

    # 8. junction / pipe
    for label, ids in [('2 coils + junction', ['C1', 'C2', 'J1']), ('2 coils + pipe', ['C1', 'C2', 'P1']),
                       ('coil + junction', ['C1', 'J1']), ('boiler + pipe', ['B1', 'P1'])]:
        select(p, ids)
        txt = insp_text(p)
        rec(f'8 {label}: count view only', p.locator('.inspector input[type=text]').count() == 0
            and p.locator('.connectors-group').count() == 0 and p.get_by_role('button', name='Delete').count() == 1
            and 'selected' in (title(p) or ''), f'{title(p)} | {txt[:120]!r}')
    select(p, ['C1', 'C2', 'P1'])
    shot(p, '8_coils_plus_pipe')

    # 9. delete acts on all
    select(p, C)
    p.get_by_role('button', name='Delete').click()
    ids = [c['id'] for c in doc(p)['components']]
    rec('9 Delete removes all three coils', not any(i in ids for i in C), ids)
    undo(p)
    ids = [c['id'] for c in doc(p)['components']]
    rec('9 one undo restores all three', all(i in ids for i in C), ids)

    # single coil unchanged
    select(p, ['C1'])
    rec('single coil: Name field present', p.get_by_label('Name', exact=True).count() == 1)
    rec('no page errors', not p.errs, p.errs)
    b.close()

json.dump(results, open(HERE + '/results.json', 'w'), indent=1)
bad = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(bad)}/{len(results)} passed')
sys.exit(1 if bad else 0)
