const { chromium } = require('/tmp/pw/node_modules/playwright');
const fs=require('fs');
const REPO='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_cf0aec36';
const OUT=REPO+'/docs/tasks/t_6fd64cec/tester/r3-';
const R=[]; const say=(...a)=>{const s=a.join(' ');console.log(s);R.push(s)};
(async()=>{
 const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1400,height:850}}); const p=await ctx.newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
 const dlg=[]; let act='accept'; p.on('dialog',async d=>{dlg.push(d.type()+': '+d.message()); act==='accept'?await d.accept():await d.dismiss();});
 const W=ms=>p.waitForTimeout(ms||250);
 const shot=n=>p.screenshot({path:OUT+n+'.png'});
 const isOpen=()=>p.evaluate(()=>!!document.querySelector('[role=dialog]'));
 const focusGear=()=>p.evaluate(()=>document.activeElement&&document.activeElement.classList.contains('prefs-button'));
 const gear=async()=>{await p.click('.prefs-button');await W();};
 const close=async()=>{await p.click('[role=dialog] >> text=Close');await W();};
 const sel=(label,v)=>p.getByLabel(label).selectOption(v);
 const cardsN=()=>p.locator('.node-result').count();
 const cardTexts=()=>p.evaluate(()=>[...document.querySelectorAll('.node-result,.pipe-label,.result-card')].map(n=>n.textContent.trim()));
 const clickNode=async(id,fy)=>{const bb=await p.locator('[data-testid=node-'+id+']').boundingBox();await p.mouse.click(bb.x+bb.width*.5,bb.y+bb.height*(fy||.2));await W();};
 const hdr=()=>p.evaluate(()=>{const a=document.querySelector('aside,.inspector,[class*=inspector]');const m=a&&a.innerText.match(/Issues\n+(\w+)/);return m?m[1]:'?'});
 const insp=()=>p.evaluate(()=>document.querySelector('aside,.inspector,[class*=inspector]')?.innerText.replace(/\n/g,' | ').slice(0,700));
 const nx=id=>p.evaluate(i=>Math.round(document.querySelector('[data-testid=node-'+i+']').getBoundingClientRect().x),id);
 const cnt=()=>p.evaluate(()=>[document.querySelectorAll('.component-node').length,document.querySelectorAll('[data-testid^=pipe],.pipe').length]);
 const json=async()=>{await p.click('button.tab:has-text("JSON")');await W(200);return p.evaluate(()=>(document.querySelector('pre,textarea,[class*=json]')||{}).textContent||'');};
 const inspTab=async()=>{await p.click('button.tab:has-text("Inspector")');await W(150);};
 const status=()=>p.evaluate(()=>document.body.innerText.match(/Calculated|Not calculated|Engine not reachable|Calculating/g));
 const ports=s=>p.evaluate(s=>[...document.querySelectorAll(s)].map(n=>[...n.querySelectorAll('polygon')].map(g=>g.dataset.port+':'+g.getAttribute('points')).join(' ; ')),s);
 await p.goto('http://localhost:5173');await W(800);
 // 17.1 clean start
 await gear(); await p.locator('[role=dialog] button:has-text("Reset to defaults")').click();await W(); await close();
 dlg.length=0; await p.click('text=New drawing');await W(400); say('17.1 reset, Close, New drawing; confirms:',JSON.stringify(dlg),'dialog open:',await isOpen(),'components',(await cnt())[0]);
 // 17.6.1
 dlg.length=0; await p.setInputFiles('input[type=file]',REPO+'/schema/examples/v2/valid/ac5-parallel-coils.json');await W(800);
 await p.click('.calculate-button');await W(1500);
 const t1=await cardTexts(); say('17.6.1 confirms:',JSON.stringify(dlg),'status',JSON.stringify(await status()),'.node-result count',await cardsN()); say('17.6.1 texts',JSON.stringify(t1)); await shot('s1');
 // 17.6.2
 await gear(); const t=await p.evaluate(()=>document.querySelector('[role=dialog]').innerText.replace(/\n/g,' / ').slice(0,200)); say('17.6.2 gear opens:',t);
 await p.keyboard.press('Escape');await W(); say('17.6.2 Esc: open',await isOpen(),'gear focused',await focusGear());
 await p.keyboard.press('Control+,');await W(); say('17.6.2 Ctrl+, open',await isOpen());
 await p.mouse.click(5,5);await W(); say('17.6.2 click outside: open',await isOpen(),'gear focused',await focusGear());
 // 17.6.3
 await gear(); const fs0=await p.evaluate(()=>getComputedStyle(document.querySelector('.node-result')).fontSize); await sel('Result text size','16'); await W();
 const fs1=await p.evaluate(()=>getComputedStyle(document.querySelector('.node-result')).fontSize);
 const rb=()=>p.evaluate(()=>{const r=document.querySelector('.node-result').getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});
 const nb=()=>p.evaluate(()=>{const r=document.querySelector('.component-node').getBoundingClientRect();return Math.round(r.width)});
 const rb1=await rb(),nb1=await nb(); await close();
 const cv=await p.locator('[data-testid=canvas]').boundingBox(); await p.mouse.move(cv.x+cv.width/2,cv.y+cv.height/2);
 await p.mouse.wheel(0,400);await W(400); const rb2=await rb(),nb2=await nb();
 await p.mouse.wheel(0,-400);await W(400);
 say('17.6.3 font',fs0,'->',fs1,'; after zoom out card box',JSON.stringify(rb1),'->',JSON.stringify(rb2),'component box',nb1,'->',nb2); await shot('s3');
 // 17.6.4
 await p.click('.results-toggle');await W(); say('17.6.4 after toolbar Show results: .node-result',await cardsN(),'arrows',await p.locator('.pipe-arrow,[data-testid^=arrow],polygon').count());
 await gear(); const sr=p.getByLabel('Show results',{exact:true}); say('17.6.4 dialog Show results checked',await sr.isChecked()); await sr.check();await W();
 say('17.6.4 after tick: .node-result',await cardsN(),'toolbar pressed',await p.getAttribute('.results-toggle','aria-pressed'));
 // 17.6.5 (dialog still open)
 await p.getByLabel('Flow',{exact:true}).uncheck();await W(); const tx=(await cardTexts()).join(' '); say('17.6.5 Flow unticked: GPM on canvas?',/GPM/.test(tx),'.node-result',await cardsN());
 await close(); await clickNode('C1'); say('17.6.5 Inspector header',await hdr(),'| Results has GPM:',/GPM/.test(await insp())); say('17.6.5 insp:',await insp());
 await gear(); await p.getByLabel('Flow',{exact:true}).check();await W(); say('17.6.5 Flow re-ticked: GPM on canvas',/GPM/.test((await cardTexts()).join(' ')));
 // 17.6.6
 await sel('Decimal places','3');await W(); const t6=await cardTexts(); say('17.6.6 dec 3 texts',JSON.stringify(t6.slice(0,12))); say('17.6.6 contains 6.165 GPM:',t6.some(x=>x.includes('6.165 GPM')),'insp:',await insp()); await sel('Decimal places','standard');await W();
 // 17.6.7
 await sel('Component label size','16');await W(); say('17.6.7 .node-label px',await p.evaluate(()=>getComputedStyle(document.querySelector('.node-label')).fontSize)); await shot('s7'); await sel('Component label size','8');await W();
 // 17.6.8
 await p.locator('[role=dialog] button:has-text("Dark")').click();await W(); say('17.6.8 data-theme',await p.evaluate(()=>document.documentElement.dataset.theme),'toolbar Dark active',await p.evaluate(()=>document.querySelector('.theme-option.active').textContent)); await p.locator('[role=dialog] button:has-text("System")').click();await W(); say('17.6.8 back: toolbar active',await p.evaluate(()=>document.querySelector('.theme-option.active').textContent));
 // 17.6.9
 const grid=()=>p.evaluate(()=>document.querySelectorAll('[data-testid*=grid],.grid,pattern').length);
 const g0=await grid(); await p.getByLabel('Show grid',{exact:true}).uncheck();await W(); const g1=await grid(); await p.getByLabel('Show grid',{exact:true}).check();await W(); say('17.6.9 grid elements on/off/on',g0,g1,await grid());
 // 17.6.10
 const defPorts=(await ports('.component-node'))[0];
 await p.locator('[role=dialog] [aria-label="Same side"]').click();await W(); await close();
 await p.click('nav.palette >> text=Boiler'); const cv2=await p.locator('[data-testid=canvas]').boundingBox();
 await p.mouse.move(cv2.x+300,cv2.y+600);await p.mouse.move(cv2.x+320,cv2.y+620,{steps:4});await W();
 const ghost=(await ports('[data-testid=placement-ghost]'))[0]; await shot('s10');
 await p.mouse.click(cv2.x+320,cv2.y+620);await W(300); const placed=(await ports('.component-node')).pop();
 say('17.6.10 ghost==placed',ghost===placed,'differs from existing B1',placed!==defPorts,'B1 unchanged',(await ports('.component-node'))[0]===defPorts,'count',(await cnt())[0]);
 await p.keyboard.press('Control+z');await W(300); say('17.6.10 Ctrl+Z count',(await cnt())[0]);
 // 17.6.11
 await clickNode('C1'); say('17.6.11 header',await hdr()); const x0=await nx('C1'); await p.keyboard.press('Shift+ArrowRight');await W(300); const x1=await nx('C1');
 await p.keyboard.press('Control+z');await W(300); say('17.6.11 C1 x',x0,'->',x1,'delta',x1-x0,'; after Ctrl+Z',await nx('C1'));
 // 17.6.12
 await gear(); await p.getByLabel('Confirm large deletes',{exact:true}).check(); await sel('Ask when deleting more than','2'); await close();
 const before=await cnt(); await clickNode('B1'); say('17.6.12 header',await hdr());
 act='dismiss'; dlg.length=0; await p.keyboard.press('Delete');await W(400); say('17.6.12 confirm text',JSON.stringify(dlg),'cancel: counts',JSON.stringify(await cnt()),'before',JSON.stringify(before));
 act='accept'; await p.keyboard.press('Delete');await W(400); say('17.6.12 accept counts',JSON.stringify(await cnt()));
 await p.keyboard.press('Control+z');await W(400); say('17.6.12 one Ctrl+Z',JSON.stringify(await cnt()));
 await gear(); await p.getByLabel('Confirm large deletes',{exact:true}).uncheck(); await close();
 // 17.6.13
 await p.reload();await W(800); await gear();
 say('17.6.13 after reload: drawing comps',(await cnt())[0],'Same side pressed',await p.getAttribute('[role=dialog] [aria-label="Same side"]','aria-pressed'));
 await p.locator('[role=dialog] button:has-text("Reset to defaults")').click();await W(); say('17.6.13 reset: open',await isOpen(),'stored',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 // 17.6.14
 await close(); await clickNode('C1'); say('17.6.14 header',await hdr()); const y0=await nx('C1'); await p.keyboard.press('ArrowRight');await W(300); const y1=await nx('C1');
 const j0=await json(); await gear(); await sel('Decimal places','2'); await close(); const j1=await json();
 say('17.6.14 C1 x',y0,'->',y1,'; JSON same after decimals 2:',j0===j1);
 await clickNode('C1'); await p.keyboard.press('Control+z');await W(300); await gear(); say('17.6.14 after Ctrl+Z C1 x',await nx('C1'),'decimals still',await p.getByLabel('Decimal places').inputValue()); await sel('Decimal places','standard'); say('17.6.14 comps',(await cnt())[0]);
 // 17.7 ("ac5 open and calculated as in step 1": state carried over) 
 await close(); await inspTab(); await W();
 say('17.7 state before: status',JSON.stringify(await status()),'.node-result',await cardsN());
 await p.click('.calculate-button');await W(1500); say('17.7 precondition Calculate (guide: calculated as in step 1): status',JSON.stringify(await status()),'.node-result',await cardsN());
 await gear(); await p.getByLabel('SI',{exact:false}).first().check().catch(async()=>{await p.locator('[role=dialog] input[type=radio]').nth(1).check()}); await close();
 const sc=await cardTexts(); say('17.7.1 SI texts',JSON.stringify(sc.slice(0,10)),'IP units:',/lb\/hr|GPM| F\b/.test(sc.join(' '))); await shot('si');
 await clickNode('B1'); say('17.7.2 header',await hdr()); const f=p.getByLabel('Supply temperature (°C)'); say('17.7.2 value',await f.inputValue()); await f.fill('80');await f.press('Tab');await W(300);
 let j=await json(); say('17.7.2 JSON supply_temp_f',JSON.stringify(j.match(/"supply_temp_f":\s*[\d.]+/g))); await inspTab();
 await clickNode('C1'); say('17.7.3 header',await hdr()); const l=p.getByLabel('Load (kW)'),d=p.getByLabel('Design dT (K)'); say('17.7.3 load',await l.inputValue(),'dT',await d.inputValue());
 await d.fill('10');await d.press('Tab');await W(300); j=await json(); say('17.7.3 JSON dt_f',JSON.stringify(j.match(/"dt_f":\s*[\d.]+/g))); await inspTab();
 await clickNode('B1'); const f2=p.getByLabel('Supply temperature (°C)'); await f2.fill('130');await W(300);
 say('17.7.4 message',(await p.evaluate(()=>document.body.innerText.match(/Must be between[^\n]*/g)))?.join(' || '),'Calculate disabled',await p.locator('.calculate-button').isDisabled());
 await gear(); await p.locator('[role=dialog] input[type=radio]').nth(0).check(); await close();
 await clickNode('B1'); say('17.7.5 B1 header',await hdr(),'insp',await insp()); j=await json(); say('17.7.5 JSON',JSON.stringify(j.match(/"(supply_temp_f|dt_f)":\s*[\d.]+/g)),'Calculate disabled',await p.locator('.calculate-button').isDisabled()); await inspTab();
 await clickNode('C1'); say('17.7.5 C1 insp',await insp());
 say('page errors',JSON.stringify(errs));
 await b.close(); fs.writeFileSync(OUT+'walk-log.txt',R.join('\n'));
})().catch(e=>{console.log('SCRIPT ERR',e.message.slice(0,500));fs.writeFileSync(OUT+'walk-log.txt',R.join('\n')+'\nERR '+e.message)});
