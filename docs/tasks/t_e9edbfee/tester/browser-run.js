const { chromium } = require('playwright');
const OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_e9edbfee/docs/tasks/t_e9edbfee/tester/';
const log=[]; const say=(...a)=>{const s=a.join(' ');console.log(s);log.push(s)};
(async()=>{
 const b = await chromium.launch(); const ctx=await b.newContext({viewport:{width:1300,height:800},acceptDownloads:true}); const p = await ctx.newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
 await p.goto('http://localhost:5173'); await p.waitForTimeout(800);
 const pts=(sel)=>p.evaluate((s)=>[...document.querySelectorAll(s)].map(n=>[...n.querySelectorAll('polygon')].map(g=>g.dataset.port+':'+g.getAttribute('points')).join(' ; ')),sel);
 const nodes=()=>p.evaluate(()=>[...document.querySelectorAll('.component-node')].map(n=>n.dataset.testid||n.getAttribute('data-testid')));
 const count=()=>p.evaluate(()=>document.querySelectorAll('.component-node').length);
 const place=async(name,x,y)=>{ await p.click(`nav.palette >> text=${name}`); await p.mouse.move(x-20,y-20); await p.mouse.move(x,y,{steps:4}); await p.waitForTimeout(150);
   const g=await pts('[data-testid=placement-ghost]'); const lbl=await p.evaluate(()=>document.querySelectorAll('[data-testid=placement-ghost] .node-label').length);
   await p.screenshot({path:OUT+`ghost-${name}-${x}.png`});
   await p.mouse.click(x,y); await p.waitForTimeout(250); return {ghost:g,lbl}; };
 const setPrefs=async(fn)=>{ await p.click('.prefs-button'); await p.waitForTimeout(200); await fn(); await p.click('[role=dialog] >> text=Close'); await p.waitForTimeout(200); };
 const cv=await p.locator('[data-testid=canvas]').boundingBox(); say('canvas',JSON.stringify(cv));
 // default placement
 let r=await place('Boiler',cv.x+150,cv.y+150); const defPts=(await pts('.component-node'))[0]; say('DEFAULT boiler placed; ghost:',r.ghost[0]);say(' node:',defPts, 'ghost==node', r.ghost[0]===defPts);
 const stored0=await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')); say('prefs before:',stored0);
 // layout 1: Same side + switch
 await setPrefs(async()=>{ await p.click('[role=dialog] [aria-label="Same side"]'); });
 say('LAYOUT1 (Same side) prefs:',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 say('existing boiler unchanged after pref change:', (await pts('.component-node'))[0]===defPts);
 const results={};
 let n0=await count(); r=await place('Boiler',cv.x+350,cv.y+150); results.b=(await pts('.component-node'))[1];
 say('L1 boiler ghost:',r.ghost[0],'label count',r.lbl); say(' placed:',results.b,' match',r.ghost[0]===results.b, 'differs from default', results.b!==defPts);
 // undo one step
 await p.keyboard.press('Control+z'); await p.waitForTimeout(250); say('undo after L1 boiler: count',n0+1,'->',await count());
 await p.keyboard.press('Control+y'); await p.waitForTimeout(250); say('redo count',await count());
 // layout 2: vertical + switch
 await setPrefs(async()=>{ await p.click('[role=dialog] [aria-label="Opposite sides"]'); await p.click('[role=dialog] [aria-label="Vertical"]'); const sw=p.locator('[role=dialog] .layout-picker input[type=checkbox]'); await sw.check(); });
 say('LAYOUT2 prefs:',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 n0=await count(); r=await place('Chiller',cv.x+550,cv.y+150); let allp=await pts('.component-node'); say('L2 chiller ghost:',r.ghost[0]);say(' placed:',allp[n0],' match',r.ghost[0]===allp[n0]);
 await p.keyboard.press('Control+z'); await p.waitForTimeout(250); say('undo after chiller: count',n0+1,'->',await count());
 await p.keyboard.press('Control+y'); await p.waitForTimeout(250);
 n0=await count(); r=await place('Coil',cv.x+150,cv.y+350); allp=await pts('.component-node'); say('L2 coil ghost:',r.ghost[0]);say(' placed:',allp[n0],' match',r.ghost[0]===allp[n0]);
 await p.keyboard.press('Control+z'); await p.waitForTimeout(250); say('undo after coil: count',n0+1,'->',await count());
 await p.keyboard.press('Control+y'); await p.waitForTimeout(250);
 // layout 3
 await setPrefs(async()=>{ await p.click('[role=dialog] [aria-label="Same side"]'); });
 say('LAYOUT3 prefs:',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 n0=await count(); r=await place('Coil',cv.x+350,cv.y+350); allp=await pts('.component-node'); say('L3 coil ghost:',r.ghost[0]);say(' placed:',allp[n0],' match',r.ghost[0]===allp[n0]);
 // existing unchanged
 allp=await pts('.component-node'); say('ALL nodes now:\n  '+allp.join('\n  '));
 say('first boiler still default:',allp[0]===defPts);
 await p.screenshot({path:OUT+'all-placed.png'});
 // paste: select node 1 (default layout) copy/paste with L3 pref
 const ids=await p.evaluate(()=>[...document.querySelectorAll('.component-node')].map(n=>n.getAttribute('data-testid')));
 for (const idx of [0,1]) {
  await p.click(`[data-testid="${ids[idx]}"]`,{position:{x:40,y:20}}); await p.keyboard.press('Control+c'); await p.keyboard.press('Control+v'); await p.waitForTimeout(300);
  const after=await pts('.component-node'); const last=after[after.length-1];
  say(`PASTE of node ${idx} (${allp[idx].slice(0,60)}...): count ${after.length}; pasted==original`, last===allp[idx], 'pasted==pref L3', last===allp[allp.length-1]);
 }
 await p.screenshot({path:OUT+'after-paste.png'});
 // save to file
 await p.click('text=Save to file').catch(()=>{});
 // Reset
 await setPrefs(async()=>{ await p.click('[role=dialog] >> text=Reset to defaults'); });
 say('after reset prefs:',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 n0=await count(); r=await place('Boiler',cv.x+550,cv.y+350); allp=await pts('.component-node'); say('RESET boiler ghost:',r.ghost[0]);say(' placed:',allp[n0],' == default', allp[n0]===defPts, 'ghost==placed', r.ghost[0]===allp[n0]);
 // persistence
 await setPrefs(async()=>{ await p.click('[role=dialog] [aria-label="Opposite sides"]'); await p.click('[role=dialog] [aria-label="Vertical"]'); });
 const pref=await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')); say('set before reload:',pref);
 await p.reload(); await p.waitForTimeout(1000);
 say('after reload prefs:',await p.evaluate(()=>localStorage.getItem('fluid.preferences.v1')));
 await p.click('nav.palette >> text=Boiler'); await p.mouse.move(cv.x+600,cv.y+500); await p.mouse.move(cv.x+610,cv.y+510,{steps:3}); await p.waitForTimeout(150);
 const g2=await pts('[data-testid=placement-ghost]'); say('after reload ghost:',g2[0]); await p.screenshot({path:OUT+'after-reload-ghost.png'});
 await p.mouse.click(cv.x+610,cv.y+510); await p.waitForTimeout(250);
 say('after reload placed:',(await pts('.component-node')).slice(-1)[0], 'count', await count());
 // Esc cancel
 await p.click('nav.palette >> text=Coil'); await p.mouse.move(cv.x+300,cv.y+400,{steps:3}); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
 say('Esc: ghost count', await p.locator('[data-testid=placement-ghost]').count());
 say('page errors:',JSON.stringify(errs));
 require('fs').writeFileSync(OUT+'run-log.txt',log.join('\n')+'\n');
 await b.close();
})();
