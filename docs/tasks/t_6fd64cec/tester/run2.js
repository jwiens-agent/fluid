const { chromium } = require('/tmp/pw/node_modules/playwright');
const fs=require('fs');
const OUT='/root/fluid-t9/docs/tasks/t_6fd64cec/tester/';
const R=[]; const say=(...a)=>{const s=a.join(' ');console.log(s);R.push(s)};
(async()=>{
 const b = await chromium.launch(); const ctx=await b.newContext({viewport:{width:1400,height:850}}); const p = await ctx.newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
 const dlg=[]; let act='accept'; p.on('dialog',async d=>{dlg.push(d.type()+': '+d.message()); act==='accept'?await d.accept():await d.dismiss();});
 await p.goto('http://localhost:5173'); await p.waitForTimeout(800);
 const shot=n=>p.screenshot({path:OUT+n+'.png'});
 const cards=()=>p.evaluate(()=>[...document.querySelectorAll('.result-card, .pipe-label')].map(n=>n.textContent.trim()));
 const openDlg=async()=>{await p.click('.prefs-button'); await p.waitForTimeout(250);};
 const closeDlg=async()=>{await p.click('[role=dialog] >> text=Close'); await p.waitForTimeout(250);};
 const fs_=()=>p.evaluate(()=>[...document.querySelectorAll('.result-card, .pipe-label, .result-text, [class*=result] text')].slice(0,1).map(n=>getComputedStyle(n).fontSize));
 const jsonText=async()=>{await p.click('button.tab:has-text("JSON")'); await p.waitForTimeout(200); return p.evaluate(()=>document.querySelector('pre,textarea,.json-view,[class*=json]')?.textContent||'');};
 await p.setInputFiles('input[type=file]','/root/fluid-t9/schema/examples/v2/valid/ac5-parallel-coils.json'); await p.waitForTimeout(800);
 await p.click('.calculate-button'); await p.waitForTimeout(1500);
 const base=await cards(); say('base cards',base.length,JSON.stringify(base.slice(0,3)));
 const json0=await jsonText(); say('json length',json0.length);
 // step 3
 const textSize=()=>p.evaluate(()=>{const n=document.querySelector('[class*=result-card] , [class*=card-text], .pipe-label'); return n?getComputedStyle(n).fontSize:null});
 const rootVar=()=>p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--result-font')||getComputedStyle(document.querySelector('[data-testid=canvas]')).getPropertyValue('--result-font'));
 say('3 --result-font before',await rootVar());
 await openDlg(); await p.locator('[role=dialog] select').nth(0).selectOption('16'); await p.waitForTimeout(250); say('3 --result-font after 16:',await rootVar()); await shot('s3-16pt'); await closeDlg();
 const cv=await p.locator('[data-testid=canvas]').boundingBox();
 await p.mouse.move(cv.x+500,cv.y+300); const w=()=>p.evaluate(()=>{const n=document.querySelector('.result-card, .pipe-label');const r=n.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});
 const nodeW=()=>p.evaluate(()=>{const n=document.querySelector('.component-node').getBoundingClientRect();return Math.round(n.width)});
 const cw0=await w(), nw0=await nodeW(); await p.mouse.wheel(0,400); await p.waitForTimeout(400); const cw1=await w(), nw1=await nodeW();
 say('3 card box before/after zoom-out:',cw0,cw1,'component width',nw0,nw1); await shot('s3-zoomed');
 await p.mouse.wheel(0,-400); await p.waitForTimeout(300);
 // step 4
 await p.click('.results-toggle'); await p.waitForTimeout(300); say('4 cards after Show results off:',(await cards()).length, 'arrows present:',await p.evaluate(()=>document.querySelectorAll('[data-testid*=arrow],.arrow,[class*=arrow]').length));
 await openDlg(); say('4 dialog Show results checked:',await p.getByLabel('Show results').last().isChecked()); await p.getByLabel('Show results').last().check(); await closeDlg();
 say('4 cards back:',(await cards()).length,'pressed',await p.getAttribute('.results-toggle','aria-pressed'));
 await openDlg(); await p.locator('[role=dialog] select').nth(0).selectOption('10'); await closeDlg();
 // step 5
 await openDlg(); await p.getByLabel('Flow',{exact:true}).uncheck(); await p.waitForTimeout(250); await closeDlg();
 const c5=await cards(); say('5 GPM in cards:',c5.filter(x=>/GPM/.test(x)).length); await shot('s5-noflow');
 await p.locator('.component-node').nth(2).click({force:true}); await p.click('button.tab:has-text("Inspector")'); await p.waitForTimeout(250);
 say('5 inspector results:',(await p.evaluate(()=>document.querySelector('aside,.inspector,[class*=inspector]')?.innerText||'')).replace(/\n/g,' | ').slice(0,500));
 await openDlg(); await p.getByLabel('Flow',{exact:true}).check(); await closeDlg();
 // step 6
 await openDlg(); await p.locator('[role=dialog] select').nth(1).selectOption('3'); await closeDlg();
 const c6=await cards(); say('6 decimals 3 cards:',JSON.stringify(c6.slice(0,5))); await shot('s6-dec3');
 say('6 inspector:',(await p.evaluate(()=>document.querySelector('aside,.inspector,[class*=inspector]')?.innerText||'')).replace(/\n/g,' | ').slice(0,500));
 await openDlg(); await p.locator('[role=dialog] select').nth(1).selectOption('standard'); await closeDlg();
 // step 7
 await openDlg(); await p.locator('[role=dialog] select').nth(2).selectOption('16'); await closeDlg(); await shot('s7-label16');
 say('7 node label font:',await p.evaluate(()=>getComputedStyle(document.querySelector('.node-label')).fontSize),'node-label centered text-align:',await p.evaluate(()=>getComputedStyle(document.querySelector('.node-label')).textAlign));
 await openDlg(); await p.locator('[role=dialog] select').nth(2).selectOption('8'); await closeDlg();
 // step 8
 await openDlg(); await p.locator('[role=dialog] button:has-text("Dark")').click(); await p.waitForTimeout(250);
 say('8 data-theme:',await p.evaluate(()=>document.documentElement.dataset.theme),'toolbar Dark active:',await p.evaluate(()=>document.querySelector('.theme-option.active').textContent)); await shot('s8-dark');
 await p.locator('[role=dialog] button:has-text("System")').click(); await closeDlg();
 // step 9
 const grid=()=>p.evaluate(()=>document.querySelectorAll('[data-testid=canvas] line, .grid line, [class*=grid] line, pattern').length);
 say('9 grid elements before:',await grid()); await openDlg(); await p.getByLabel('Show grid').uncheck(); await p.waitForTimeout(250); say('9 grid elements off:',await grid()); await closeDlg(); await shot('s9-nogrid');
 await openDlg(); await p.getByLabel('Show grid').check(); await closeDlg(); say('9 grid back:',await grid());
 // step 14 json unchanged
 const json1=await jsonText(); say('14 JSON unchanged after prefs:',json0===json1);
 await p.click('button.tab:has-text("Inspector")');
 say('errors',JSON.stringify(errs),'dialogs',JSON.stringify(dlg));
 await b.close(); fs.writeFileSync(OUT+'run2-log.txt',R.join('\n'));
})();
