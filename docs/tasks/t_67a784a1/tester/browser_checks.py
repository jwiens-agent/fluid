from lib import *
import sys, re
res=[]
def rec(name,ok,info=''):
    res.append((name,ok)); print('PASS' if ok else 'FAIL',name,info,flush=True)
KEY=None
def stored(pg):
    pg.wait_for_timeout(900)
    raw=pg.evaluate("(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(/fluid/i.test(k)&&localStorage.getItem(k).includes('B1'))return localStorage.getItem(k)}return null})()")
    return json.loads(raw)
def comp(pg,id_):
    d=stored(pg)
    d=d.get('document',d)
    for c in d['components']:
        if c['id']==id_: return {**c['parameters'],'_n':c.get('name')}
def setunits(pg,u):
    pg.click('button[aria-label=Preferences]'); pg.wait_for_timeout(200)
    pg.locator('[role=dialog] input[name=prefs-units]').nth(0 if u=='IP' else 1).check()
    pg.click('button:text-is("Close")'); pg.wait_for_timeout(200)
def sel(pg,id_):
    pg.mouse.click(*rects(pg)[id_]); pg.wait_for_timeout(200)
def field(pg,id_):
    return pg.locator(f'[id="inspector-{id_}"]')
def typekeys(pg,loc,text):
    loc.click(); pg.keyboard.press('ControlOrMeta+a'); 
    for ch in text: pg.keyboard.type(ch); 
def blank(pg): pg.mouse.click(1000,800); pg.wait_for_timeout(150)
def undo(pg): blank(pg); pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
def run(units):
    U=units
    bad,good,same = ('300','150','180') if U=='IP' else ('130','65','82.2222')
    goodstored = 150 if U=='IP' else 149   # 65C = 149F
    okmsg = 'Must be between 32 and 250 F.' if U=='IP' else 'Must be between 0 and 121.1 °C.'
    with sync_playwright() as p:
        b=p.chromium.launch(); pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        if U=='SI': setunits(pg,'SI')
        sel(pg,'B1'); fid='B1.supply_temp_f'; f=field(pg,fid)
        print(U,'initial field',f.input_value())
        def sv(): return comp(pg,'B1')['supply_temp_f']
        v0=sv(); rec(f'{U} initial stored {v0}',v0==180)
        # 1/2 invalid typed key by key
        f.click(); pg.keyboard.press('ControlOrMeta+a')
        for ch in bad:
            pg.keyboard.type(ch); pg.wait_for_timeout(120)
            if ch!=bad[-1]:
                pass
        rec(f'{U} typing {bad}: stored unchanged while focused',sv()==180,f'stored={sv()} field={f.input_value()}')
        pg.screenshot(path=f'{OUT}/{U}-01-typing-{bad}.png')
        pg.keyboard.press('Tab'); pg.wait_for_timeout(150)
        txt=pg.inner_text('[role=tabpanel]')
        rec(f'{U} blur invalid: message shows',okmsg in txt,okmsg)
        rec(f'{U} blur invalid: draft kept',f.input_value()==bad,f.input_value())
        rec(f'{U} blur invalid: stored kept 180',sv()==180)
        rec(f'{U} blur invalid: Calculate disabled',pg.locator('button:text-is("Calculate")').is_disabled())
        pg.screenshot(path=f'{OUT}/{U}-02-invalid-after-blur.png')
        # 3 backspace 80 -> 8, Esc
        f.click(); pg.keyboard.press('ControlOrMeta+a')
        for ch in '80': pg.keyboard.type(ch)
        pg.keyboard.press('Backspace')
        rec(f'{U} backspace 80->8 : draft 8, stored unchanged',f.input_value()=='8' and sv()==180,f.input_value())
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        rec(f'{U} Esc reverts draft',f.input_value()==('180' if U=='IP' else '82.2222'),f.input_value())
        rec(f'{U} Esc clears message',okmsg not in pg.inner_text('[role=tabpanel]'))
        rec(f'{U} Esc keeps B1 selected (no canvas Esc)',pg.evaluate("document.querySelector('[role=tabpanel] h2')?.innerText")=='Boiler')
        rec(f'{U} Esc: Calculate enabled',pg.locator('button:text-is("Calculate")').is_enabled())
        rec(f'{U} Esc: nothing stored',sv()==180)
        pg.screenshot(path=f'{OUT}/{U}-03-esc-revert.png')
        # 4 Enter
        typekeys(pg,f,good); rec(f'{U} typing {good}: not stored yet',sv()==180)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
        rec(f'{U} Enter commits {good}',sv()==goodstored,f'stored={sv()}')
        rec(f'{U} Enter keeps focus',pg.evaluate("document.activeElement.id")=='inspector-'+fid)
        undo(pg); rec(f'{U} one Ctrl+Z restores 180',sv()==180,f'stored={sv()}')
        # 5 click canvas commits
        sel(pg,'B1'); typekeys(pg,field(pg,fid),good); blank(pg)
        rec(f'{U} canvas click commits',sv()==goodstored,f'stored={sv()}')
        undo(pg); rec(f'{U} one Ctrl+Z restores 180 (canvas)',sv()==180)
        # 6 select other component commits to B1
        sel(pg,'B1'); typekeys(pg,field(pg,fid),good)
        c1_before=json.dumps(comp(pg,'C1'),sort_keys=True)
        pg.mouse.click(*rects(pg)['C1']); pg.wait_for_timeout(200)
        rec(f'{U} select C1 commits to B1',sv()==goodstored,f'B1={sv()}')
        rec(f'{U} C1 unchanged',json.dumps(comp(pg,'C1'),sort_keys=True)==c1_before)
        rec(f'{U} C1 now shown',pg.evaluate("document.querySelector('[role=tabpanel]').innerText").find('Coil')>=0)
        pg.screenshot(path=f'{OUT}/{U}-04-select-other.png')
        undo(pg); rec(f'{U} one Ctrl+Z restores B1 180',sv()==180)
        # 7 Calculate with pending draft
        sel(pg,'B1'); typekeys(pg,field(pg,fid),good)
        reqs=[]
        pg.on('request',lambda r: reqs.append(r.post_data) if r.method=='POST' else None)
        pg.click('button:text-is("Calculate")'); pg.wait_for_timeout(1500)
        body=' '.join(x for x in reqs if x)
        rec(f'{U} Calculate commits draft first: request holds {goodstored}',re.search(rf'"supply_temp_f"\s*:\s*{goodstored}(\.0+)?\b',body) is not None,body[:0])
        rec(f'{U} stored after Calculate',sv()==goodstored)
        res_txt=pg.evaluate("document.body.innerText")
        m=re.search(r'→ ([\d.]+) (F|°C)',res_txt); print(' result line',m.group(0) if m else None)
        rec(f'{U} results use new value',m is not None and abs(float(m.group(1))-(goodstored if U=='IP' else 65))<0.06,m.group(0) if m else '')
        pg.screenshot(path=f'{OUT}/{U}-05-calculate-pending.png')
        # 8 unchanged value -> no history entry
        sel(pg,'B1'); typekeys(pg,field(pg,fid),good); blank(pg)
        rec(f'{U} commit {good} for no-history test',sv()==goodstored)
        sel(pg,'B1'); typekeys(pg,field(pg,fid),good); blank(pg)   # same value again
        sel(pg,'B1'); field(pg,fid).click(); pg.keyboard.press('Tab'); blank(pg)  # focus+leave untouched
        undo(pg); rec(f'{U} unchanged value added no undo step (one Ctrl+Z reaches 180)',sv()==180,f'stored={sv()}')
        # multi edit
        pg.close()
        pg=b.new_context(viewport={'width':1500,'height':950}).new_page(); load(pg)
        if U=='SI': setunits(pg,'SI')
        R=rects(pg); pg.mouse.click(*R['C1']); pg.keyboard.down('Control'); pg.mouse.click(*R['C2']); pg.keyboard.up('Control'); pg.wait_for_timeout(300)
        ids=pg.evaluate("[...document.querySelectorAll('[role=tabpanel] input[type=text]')].map(e=>e.id+'='+e.value)"); print(' multi fields',ids)
        pg.screenshot(path=f'{OUT}/{U}-06-multi-selected.png')
        dt=[i.split('=')[0] for i in ids if 'dt' in i.lower() or 'delta' in i.lower()]
        print(' dt field',dt)
        if dt:
            fid2=dt[0]; f2=pg.locator(f'[id="{fid2}"]')
            c1=comp(pg,'C1'); c2=comp(pg,'C2'); key='dt_f'
            o1,o2=c1[key],c2[key]; print(' dt key',key,o1,o2)
            newv='15' if U=='SI' else '30'; exp=(15*1.8) if U=='SI' else 30
            f2.click(); pg.keyboard.press('ControlOrMeta+a')
            for ch in newv: pg.keyboard.type(ch)
            rec(f'{U} multi: typing stores nothing',comp(pg,'C1')[key]==o1 and comp(pg,'C2')[key]==o2)
            blank(pg)
            rec(f'{U} multi: blur stores both ({exp})',abs(comp(pg,'C1')[key]-exp)<1e-6 and abs(comp(pg,'C2')[key]-exp)<1e-6,f'{comp(pg,"C1")[key]} {comp(pg,"C2")[key]}')
            pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
            rec(f'{U} multi: one Ctrl+Z restores both',comp(pg,'C1')[key]==o1 and comp(pg,'C2')[key]==o2,f'{comp(pg,"C1")[key]} {comp(pg,"C2")[key]}')
        b.close()
for u in sys.argv[1:]: run(u)
print('FAILS',[n for n,o in res if not o])
