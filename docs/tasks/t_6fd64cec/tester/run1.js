const { chromium } = require('/tmp/pw/node_modules/playwright');
const fs=require('fs');
const OUT='/root/fluid-t9/docs/tasks/t_6fd64cec/tester/'; fs.mkdirSync(OUT,{recursive:true});
const R=[]; const say=(...a)=>{const s=a.join(' ');console.log(s);R.push(s)};
(async()=>{
 const b = await chromium.launch(); const ctx=await b.newContext({viewport:{width:1400,height:850}}); const p = await ctx.newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
 const dlg=[]; let dlgAction='accept'; p.on('dialog',async d=>{dlg.push(d.type()+': '+d.message()); dlgAction==='accept'?await d.accept():await d.dismiss();});
 await p.goto('http://localhost:5173'); await p.waitForTimeout(800);
 const txt=()=>p.evaluate(()=>[...document.querySelectorAll('.result-card, .pipe-label, [class*=result], [class*=pipe-label]')].map(n=>n.textContent.trim()).filter(Boolean));
 const shot=n=>p.screenshot({path:OUT+n+'.png'});
 const status=()=>p.evaluate(()=>document.body.innerText.match(/Calculated|Engine not reachable|Calculating[^\n]*/g));
 const openDlg=async()=>{await p.click('.prefs-button'); await p.waitForTimeout(250);};
 const dialogOpen=()=>p.evaluate(()=>!!document.querySelector('[role=dialog]'));
 const focusIsGear=()=>p.evaluate(()=>document.activeElement&&document.activeElement.classList.contains('prefs-button'));
 const jsonTab=async()=>{await p.click('button.tab:has-text("JSON")'); await p.waitForTimeout(200); const t=await p.evaluate(()=>document.body.innerText); return t;};
 // STEP 1
 await p.setInputFiles('input[type=file]','/root/fluid-t9/schema/examples/v2/valid/ac5-parallel-coils.json'); await p.waitForTimeout(800);
 say('17.6.1 dialogs after open:',JSON.stringify(dlg));
 await p.click('.calculate-button'); await p.waitForTimeout(1500);
 say('17.6.1 status:',JSON.stringify(await status())); const t1=await txt(); say('17.6.1 result texts:',JSON.stringify(t1.slice(0,12))); await shot('s1-calculated');
 // STEP 2
 await openDlg(); say('17.6.2 dialog opens:',await dialogOpen(),'title/groups:',await p.evaluate(()=>{const d=document.querySelector('[role=dialog]');return d?d.innerText.slice(0,200).replace(/\n/g,' / '):null}));
 await shot('s2-dialog');
 await p.keyboard.press('Escape'); await p.waitForTimeout(200); say('17.6.2 Esc closes:',!(await dialogOpen()),'gear focused:',await focusIsGear());
 await p.keyboard.press('Control+,'); await p.waitForTimeout(250); say('17.6.2 Ctrl+, opens:',await dialogOpen());
 await p.keyboard.press('Escape'); await p.waitForTimeout(200);
 await openDlg(); await p.mouse.click(5,400); await p.waitForTimeout(250); say('17.6.2 outside click closes:',!(await dialogOpen()),'gear focused:',await focusIsGear());
 // STEP 3
 await openDlg(); const sel=await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] select,[role=dialog] input')].map(e=>e.tagName+':'+(e.getAttribute('aria-label')||e.id||e.name||'')+':'+(e.type||'')+':'+e.value+':'+e.checked));
 say('17.6.3 controls:',JSON.stringify(sel));
 await b.close(); fs.writeFileSync(OUT+'run1-log.txt',R.join('\n'));
})();
