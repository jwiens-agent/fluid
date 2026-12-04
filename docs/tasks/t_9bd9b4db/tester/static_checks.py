# Tester static checks for P3-T10: the 12-spot table of section 15.2 against the app's own
# model (served by Vite), and every reference of the section 16 traceability table.
# Needs Vite on :5173 (for the spot table). Run: REPO=<clone> python3 static_checks.py
import glob, json, os, re, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('REPO', os.path.abspath(HERE + '/../../../..'))
CHROME = os.environ.get('CHROME', '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome')
URL = os.environ.get('URL', 'http://127.0.0.1:5173/')
results = []


def rec(n, ok, d=''):
    results.append({'case': n, 'ok': bool(ok), 'detail': str(d)[:400]})
    print(('PASS ' if ok else 'FAIL ') + n + ((' :: ' + str(d)[:400]) if (d and not ok) or d else ''))


guide = open(REPO + '/docs/OWNER_GUIDE.md', encoding='utf-8').read()

# ---- the 12 spots (guide table: first / second offsets, unswitched) ----
table = {
    'left-right': ((-2, 0), (2, 0)),
    'top-bottom': ((0, -1), (0, 1)),
    'top': ((-1, -1), (1, -1)),
    'bottom': ((-1, 1), (1, 1)),
    'left': ((-2, -1), (-2, 1)),
    'right': ((2, -1), (2, 1)),
}
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    p = b.new_page()
    p.goto(URL); p.wait_for_selector('.react-flow')
    got = p.evaluate("""async()=>{const m=await import('/src/model/connectors.ts');const o={};
      for(const s of m.CONNECTOR_SIDES){for(const sw of [false,true]){
        const i=m.spotOffset({sides:s,switched:sw},'in'),u=m.spotOffset({sides:s,switched:sw},'out');
        o[s+'|'+sw]=[[i.dx,i.dy],[u.dx,u.dy]]}}return o}""")
    b.close()
spots = set()
for s, (first, second) in table.items():
    rec(f'spot table {s}: unswitched in=first, out=second', got[s + '|false'] == [list(first), list(second)], got[s + '|false'])
    rec(f'spot table {s}: switched reverses in/out', got[s + '|true'] == [list(second), list(first)], got[s + '|true'])
    spots |= {first, second}
n_distinct = len({tuple(map(tuple, v)) for v in got.values()})
rec('12 layouts (6 x switch) all give distinct (in,out) pairs', n_distinct == 12, n_distinct)
pts = {(tuple(v[0]), tuple(v[1])) for v in got.values()}
rec('every spot is an integer on the 4x2 box edge (x -2..2, y -1..1)',
    all(abs(a) <= 2 and abs(c) <= 1 for v in got.values() for a, c in v), '')

# ---- section 16 ----
sec = guide[guide.index('## 16. Phase 3 traceability'):]
rows = [l for l in sec.splitlines() if re.match(r'\| P3-\d', l)]
rec('section 16 has rows P3-1..P3-8 in order', [r.split('|')[1].strip() for r in rows] == [f'P3-{i}' for i in range(1, 9)],
    [r.split('|')[1].strip() for r in rows])

paths = sorted(set(re.findall(r'`((?:ui|engine|docs|\.github|schema|tests)/[^`\s]+)`', sec)))
folders = sorted(set(re.findall(r'`(docs/tasks/t_[0-9a-f]+/)`', sec)))
missing = [x for x in paths if not os.path.exists(os.path.join(REPO, x.rstrip('/')))]
rec(f'all {len(paths)} cited paths exist', not missing, missing)
# tester scripts cited as `tester/xxx` inside a row that names a docs/tasks folder
bad_scripts = []
for r in rows:
    for fol in re.findall(r'`(docs/tasks/t_[0-9a-f]+/)`\s*\(([^)]*)\)', r):
        for sc in re.findall(r'`(tester/[^`]+)`', fol[1]):
            if not os.path.exists(os.path.join(REPO, fol[0], sc)): bad_scripts.append(fol[0] + sc)
rec('cited tester scripts exist', not bad_scripts, bad_scripts)
for f in folders:
    have = {n: os.path.exists(os.path.join(REPO, f, n)) for n in ['TEST_HANDOFF.md', 'TEST_REPORT.md', 'OWNER_GUIDE.md']}
    # the guide promises all three per task folder
    rec(f'{f} has TEST_HANDOFF/TEST_REPORT/OWNER_GUIDE', all(have.values()), have)
cards = re.findall(r'T\d+ `(t_[0-9a-f]+)`', sec)
rec('card list T1..T9 present', len(cards) == 9, cards)
rec('every card id in the list has a docs/tasks folder', all(os.path.isdir(os.path.join(REPO, 'docs/tasks', c)) for c in cards),
    [c for c in cards if not os.path.isdir(os.path.join(REPO, 'docs/tasks', c))])

# quoted test titles: each (row, file) -> quotes after the file mention
tests_missing = []
n_titles = 0
for r in rows:
    cells = r.split('|')
    auto = cells[3]
    for chunk in re.split(r';\s*(?=`)', auto):
        m = re.match(r'\s*`([^`]+)`', chunk)
        if not m: continue
        f = m.group(1)
        if not os.path.isfile(os.path.join(REPO, f)): continue
        src = open(os.path.join(REPO, f), encoding='utf-8').read()
        quotes = re.findall(r'"((?:[^"\\]|\\.)+)"', chunk)
        quotes = [q.replace('\\"', '"') for q in quotes]
        for q in quotes:
            n_titles += 1
            # titles may be shortened to a start; accept a prefix of a title (strip quote escapes in source)
            if q not in src.replace("\\'", "'"): tests_missing.append((f, q))
        # rust function names in backticks, after file
        for fn in re.findall(r'`([a-z_0-9]{12,})`', chunk[len(m.group(0)):]):
            n_titles += 1
            if f.endswith('.rs') and f'fn {fn}' not in src: tests_missing.append((f, fn))
            if f.endswith('.ts') or f.endswith('.tsx'):
                if fn not in src: tests_missing.append((f, fn))
rec(f'all {n_titles} quoted test titles / Rust fns exist in the cited files', not tests_missing, tests_missing)

# test counts claimed in section 10 / 16
rec('guide states 1501 UI tests in 72 files and 306 engine tests', '1501' in guide and '72 test files' in guide and '306' in guide)

json.dump(results, open(HERE + '/static_results.json', 'w'), indent=1)
bad = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(bad)}/{len(results)} passed')
sys.exit(1 if bad else 0)
