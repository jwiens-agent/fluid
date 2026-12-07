const { chromium } = require('/tmp/pw/node_modules/playwright');
const fs=require('fs');
const OUT='/root/fluid-t9/docs/tasks/t_6fd64cec/tester/';
const R=[]; const say=(...a)=>{const s=a.join(' ');console.log(s);R.push(s)};
(async()=>{
 const b = await chromium.launch(); const ctx=await b.newContext({viewport:{width:1400,height:850}}); const p = await ctx.newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
 const dlg=[]; let act='accept'; p.on('dialog',async d=>{dlg.push(d.type()+': '+d.message()); act==='accept'?await d.accept():await d.dismiss();});
 await p.goto('http://localhost:5173'); await p.waitForTimeout(800);
 const clickNode=async id=>{const bb=await p.locator('[data-testid=node-'+id+']').boundingBox(); await p.mouse.click(bb.x+bb.width*.5,bb.y+bb.height*.2);};
 const shot=n=>p.screenshot({path:OUT+n+'.png'});
 const openDlg=async()=>{await p.click('.prefs-button'); await p.waitForTimeout(250);};
 const closeDlg=async()=>{await p.click('[role=dialog] >> text=Close'); await p.waitForTimeout(250);};
 const nx=id=>p.evaluate(i=>Math.round(document.querySelector('[data-testid=node-'+i+']').getBoundingClientRect().x),id);
 const cnt=()=>p.evaluate(()=>[document.querySelectorAll('.component-node').length,document.querySelectorAll('[data-testid^=pipe],.pipe').length]);
 const ports=sel=>p.evaluate(s=>[...document.querySelectorAll(s)].map(n=>[...n.querySelectorAll('polygon')].map(g=>g.dataset.port+':'+g.getAttribute('points')).join(' ; ')),sel);
 const json=async()=>{await p.click('button.tab:has-text("JSON")'); await p.waitForTimeout(200); const t=await p.evaluate(()=>document.querySelector('pre,textarea,[class*=json]')?.textContent||''); return t;};
 await p.setInputFiles('input[type=file]','/root/fluid-t9/schema/examples/v2/valid/ac5-parallel-coils.json'); await p.waitForTimeout(800);
 await p.click('.calculate-button'); await p.waitForTimeout(1500);
 const json0=await json(); await p.click('button.tab:has-text("Inspector")');
 // step 10
 const defNode=(await ports('.component-node'))[0];
 await openDlg(); await p.locator('[role=dialog] [aria-label="Same side"]').click(); await closeDlg();
 await p.click('nav.palette >> text=Boiler'); const cv=await p.locator('[data-testid=canvas]').boundingBox();
 await p.mouse.move(cv.x+300,cv.y+600); await p.mouse.move(cv.x+320,cv.y+620,{steps:4}); await p.waitForTimeout(200);
 const ghost=(await ports('[data-testid=placement-ghost]'))[0]; await shot('s10-ghost');
 await p.mouse.click(cv.x+320,cv.y+620); await p.waitForTimeout(300);
 const placed=(await ports('.component-node')).pop();
 say('10 ghost in/out',ghost); say('10 placed boiler',placed,'ghost==placed',ghost===placed,'differs from existing B1',placed!==defNode);
 say('10 existing B1 unchanged:',(await ports('.component-node'))[0]===defNode,'count',(await cnt())[0]);
 await p.keyboard.press('Control+z'); await p.waitForTimeout(300); say('10 after Ctrl+Z count',(await cnt())[0]);
 await openDlg(); await p.locator('[role=dialog] [aria-label="Opposite sides"]').click(); await closeDlg();
 // step 11
 await clickNode('C1'); await p.waitForTimeout(200);
 const x0=await nx('C1'); await p.keyboard.press('Shift+ArrowRight'); await p.waitForTimeout(300); const x1=await nx('C1');
 say('11 C1 x',x0,'->',x1,'(delta px; grid square px?)');
 await p.keyboard.press('Control+z'); await p.waitForTimeout(300); say('11 after Ctrl+Z x',await nx('C1'));
 // step 12
 await openDlg(); await p.getByLabel('Confirm large deletes').check(); await p.getByLabel('Ask when deleting more than').selectOption('2'); await closeDlg();
 const before=await cnt(); await clickNode('B1'); await p.waitForTimeout(200);
 act='dismiss'; dlg.length=0; await p.keyboard.press('Delete'); await p.waitForTimeout(400); say('12 dialog text',JSON.stringify(dlg),'counts after cancel',JSON.stringify(await cnt()),'before',JSON.stringify(before));
 act='accept'; await p.keyboard.press('Delete'); await p.waitForTimeout(400); say('12 after accept counts',JSON.stringify(await cnt()));
 await p.keyboard.press('Control+z'); await p.waitForTimeout(400); say('12 after one Ctrl+Z',JSON.stringify(await cnt()));
 await openDlg(); await p.getByLabel('Confirm large deletes').uncheck(); await closeDlg();
 // step 13
 await openDlg(); await p.locator('[role=dialog] select').nth(0).selectOption('12'); await closeDlg();
 await p.reload(); await p.waitForTimeout(800); await openDlg(); say('13 after reload size',await p.locator('[role=dialog] select').nth(0).inputValue());
 await p.locator('[role=dialog] button:has-text("Reset to defaults")').click(); await p.waitForTimeout(250);
 say('13 after reset size',await p.locator('[role=dialog] select').nth(0).inputValue(),'dialog still open',await p.evaluate(()=>!!document.querySelector('[role=dialog]')),'stored',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 await closeDlg();
 await p.evaluate(()=>localStorage.removeItem('fluid.preferences.v1')); await p.reload(); await p.waitForTimeout(500); await openDlg(); say('17.5 removeItem+reload default size',await p.locator('[role=dialog] select').nth(0).inputValue()); await closeDlg();
 say('errors',JSON.stringify(errs));
 await b.close(); fs.writeFileSync(OUT+'run4-log.txt',R.join('\n'));
})();
