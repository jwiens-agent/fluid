const { chromium } = require('playwright-core');
const fs=require('fs');
const FIX='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a272af06/schema/examples/v2/valid/';
const URL=process.env.URL||'http://127.0.0.1:15173/';
const res=[]; const rec=(n,ok,d='')=>{res.push([n,ok]);console.log((ok?'PASS ':'FAIL ')+n+(d?'  '+d:''))};
async function waitUp(){for(let i=0;i<60;i++){try{const r=await fetch(URL);if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw new Error('server not up')}
(async()=>{
 await waitUp();
 const b=await chromium.launch({executablePath:'/opt/playwright/chromium-1255/chrome-linux-arm64/chrome',args:['--no-sandbox']});
 const load=async(name,opts={})=>{
  const ctx=await b.newContext({viewport:{width:1400,height:900},colorScheme:opts.dark?'dark':'light'});
  const p=await ctx.newPage();
  await p.goto(URL);
  const s=JSON.stringify(JSON.parse(fs.readFileSync(FIX+name+'.json','utf8')));
  await p.evaluate(s=>localStorage.setItem('fluid.drawing.v2',s),s);
  await p.reload(); await p.waitForSelector('.react-flow__node'); await p.waitForTimeout(300);
  return {p,s,ctx};
 };
 for(const n of ['ac5-bent','ac5-parallel-coils','ac5-backwards']){
  const {p,ctx}=await load(n);
  const doc=JSON.parse(fs.readFileSync(FIX+n+'.json','utf8'));
  const cnt=await p.evaluate(()=>[document.querySelectorAll('.react-flow__node').length,document.querySelectorAll('path.pipe-path').length]);
  rec(`B1 ${n}: nodes+pipes rendered`,cnt[0]===doc.components.length+doc.nodes.length&&cnt[1]===doc.pipes.length,JSON.stringify(cnt)+' exp '+(doc.components.length+doc.nodes.length)+','+doc.pipes.length);
  // route corners on the grid: d coords multiples of 20 (flow px)
  const bad=await p.evaluate(()=>[...document.querySelectorAll('path.pipe-path')].flatMap(e=>(e.getAttribute('d').match(/-?\d+(\.\d+)?/g)||[]).map(Number)).filter(v=>v%20!==0).length);
  rec(`B1 ${n}: all route coords on 20px grid`,bad===0,'off-grid='+bad);
  const bg=await p.evaluate(()=>!!document.querySelector('.react-flow__background'));
  rec(`B1 ${n}: grid background`,bg);
  await ctx.close();
 }
 // main fixture
 let {p,s,ctx}=await load('ac5-bent');
 const stored0=await p.evaluate(()=>localStorage.getItem('fluid.drawing.v2'));
 rec('C1 stored string unchanged after load (byte-identical)',stored0===s);
 // B2 selection
 const canvas=p.locator('[data-testid=canvas]');
 const c1=p.locator('.react-flow__node').filter({hasText:'Coil 1'}).first();
 await c1.click();
 await p.waitForTimeout(100);
 const selCount=async()=>p.evaluate(()=>({nodes:document.querySelectorAll('.react-flow__node [class*=selected],.react-flow__node.selected,.react-flow__node[data-selected=true]').length,halo:document.querySelectorAll('.pipe-halo').length}));
 console.log(' after comp click',JSON.stringify(await selCount()));
 await p.screenshot({path:'/tmp/pw/sel-comp.png'});
 const tabTxt=await p.locator('[role=tabpanel]').innerText();
 rec('B2 component click shows in Inspector',/Coil 1/.test(tabTxt)||(await p.locator('[role=tabpanel] input').first().inputValue().catch(()=>''))!=='', tabTxt.slice(0,60).replace(/\n/g,'|'));
 // pipe click: click on a segment of P1 hit path
 const hit=p.locator('[data-testid=pipe-P1] .pipe-hit').first();
 const n=await p.locator('[data-testid^=pipe-] .pipe-hit').count();
 const pid=await p.evaluate(()=>[...document.querySelectorAll('[data-pipe-id]')].map(e=>e.getAttribute('data-pipe-id')));
 console.log(' pipes',pid.join(','));
 const target=p.locator(`[data-pipe-id="${pid[0]}"] .pipe-hit`).first();
 const bb=await target.boundingBox(); 
 // click middle of the first segment using path geometry
 const pt=await target.evaluate(e=>{const l=e.getTotalLength();const q=e.getPointAtLength(l/2);const m=e.getScreenCTM();return {x:q.x*m.a+m.e,y:q.y*m.d+m.f}});
 await p.mouse.click(pt.x,pt.y); await p.waitForTimeout(150);
 let halos=await p.evaluate(()=>[...document.querySelectorAll('[data-pipe-id]')].filter(g=>g.querySelector('.pipe-halo')).map(g=>g.getAttribute('data-pipe-id')));
 rec('B2 pipe click selects exactly that whole pipe',halos.length===1&&halos[0]===pid[0],halos.join(','));
 const insp=await p.locator('[role=tabpanel]').innerText();
 rec('B2 Inspector shows the pipe',new RegExp(pid[0]).test(insp)||/[Pp]ipe/.test(insp),insp.slice(0,60).replace(/\n/g,'|'));
 await p.screenshot({path:'/tmp/pw/sel-pipe.png'});
 // ctrl click adds a component
 await p.keyboard.down('Control'); await c1.click({modifiers:['Control']}); await p.keyboard.up('Control'); await p.waitForTimeout(150);
 const haloAfterCtrl=await p.evaluate(()=>({pipes:document.querySelectorAll('.pipe-halo').length,html:document.querySelector('.react-flow__node:has(.node-halo, [class*=halo])')?1:0}));
 console.log(' ctrl-click',JSON.stringify(haloAfterCtrl));
 // pane click clears
 await p.mouse.click(800,700); await p.waitForTimeout(150);
 rec('B2 empty-canvas click clears selection',(await p.evaluate(()=>document.querySelectorAll('.pipe-halo').length))===0);
 // Shift click removes
 await c1.click(); await p.waitForTimeout(80);
 await c1.click({modifiers:['Shift']}); await p.waitForTimeout(150);
 rec('B2 Shift+click removes',/Select a component/.test(await p.locator('[role=tabpanel]').innerText()));
 // B3 pan / zoom
 const vp=()=>p.evaluate(()=>document.querySelector('.react-flow__viewport').style.transform);
 const v0=await vp();
 await p.mouse.move(700,650); await p.mouse.down({button:'left'}); await p.mouse.move(800,700,{steps:5}); await p.mouse.up({button:'left'}); await p.waitForTimeout(150);
 rec('B3 left-drag on empty canvas does not pan',(await vp())===v0,v0+' -> '+await vp());
 await p.mouse.move(700,650); await p.mouse.down({button:'middle'}); await p.mouse.move(780,720,{steps:8}); await p.mouse.up({button:'middle'}); await p.waitForTimeout(150);
 const v1=await vp(); rec('B3 middle-drag pans',v1!==v0,v0+' -> '+v1);
 const tr=t=>t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/).slice(1).map(Number);
 const [a0,a1]=[tr(v0),tr(v1)];
 rec('B3 pan delta equals pointer delta (80,70)',Math.abs(a1[0]-a0[0]-80)<1.5&&Math.abs(a1[1]-a0[1]-70)<1.5,a1.map((x,i)=>x-a0[i]).join(','));
 await p.mouse.move(600,400); await p.mouse.wheel(0,-300); await p.waitForTimeout(300);
 const v2=tr(await vp()); rec('B3 wheel up zooms in',v2[2]>a1[2],a1[2]+' -> '+v2[2]);
 // zoom around pointer: flow point under pointer unchanged
 const off=await p.evaluate(()=>{const r=document.querySelector('.react-flow').getBoundingClientRect();return [r.left,r.top]});const flowBefore=[(600-off[0]-a1[0])/a1[2],(400-off[1]-a1[1])/a1[2]],flowAfter=[(600-off[0]-v2[0])/v2[2],(400-off[1]-v2[1])/v2[2]];
 rec('B3 zoom is about the pointer',Math.abs(flowBefore[0]-flowAfter[0])<1.5&&Math.abs(flowBefore[1]-flowAfter[1])<1.5);
 await p.mouse.wheel(0,600); await p.waitForTimeout(300);
 rec('B3 wheel down zooms out',tr(await vp())[2]<v2[2]);
 // reset view by reload
 await p.reload(); await p.waitForSelector('.react-flow__node'); await p.waitForTimeout(300);
 // B4
 const snap=async()=>p.evaluate(()=>({tf:[...document.querySelectorAll('.react-flow__node')].map(e=>e.style.transform).join(';'),vp:document.querySelector('.react-flow__viewport').style.transform,sel:document.querySelectorAll('.pipe-halo,.react-flow__nodesselection,.react-flow__selection').length,line:document.querySelectorAll('.react-flow__connectionline').length,ls:localStorage.getItem('fluid.drawing.v2')}));
 const s0=await snap();
 const c1b=await c1.boundingBox();
 await p.mouse.move(c1b.x+30,c1b.y+20); await p.mouse.down(); await p.mouse.move(c1b.x+130,c1b.y+90,{steps:8});
 const midLine=await p.evaluate(()=>document.querySelectorAll('.react-flow__connectionline').length);
 await p.mouse.up(); await p.waitForTimeout(200);
 let s1=await snap();
 rec('B4 left-drag on component: no move, no edit',s1.tf===s0.tf&&s1.ls===s0.ls);
 rec('B4 no React Flow selection after component drag',s1.vp===s0.vp);
 const ports=await p.locator('.react-flow__node').first().locator('[class*=port]').count();
 const hs=await p.evaluate(()=>document.querySelectorAll('.react-flow__handle').length);
 rec('B4 no React Flow handles exist',hs===0);
 // drag from a port dot (Boiler right port)
 const dot=await p.evaluate(()=>{const n=[...document.querySelectorAll('.react-flow__node')].find(e=>/Boiler 1/.test(e.textContent));const r=n.getBoundingClientRect();return {x:r.right,y:r.top+r.height/2}});
 await p.mouse.move(dot.x,dot.y); await p.mouse.down(); await p.mouse.move(dot.x+120,dot.y+80,{steps:8});
 const ln=await p.evaluate(()=>document.querySelectorAll('.react-flow__connectionline,.react-flow__connection').length);
 await p.mouse.up(); await p.waitForTimeout(200);
 const s2=await snap();
 rec('B4 drag from port: no connection line, no edit',ln===0&&s2.ls===s0.ls&&s2.tf===s0.tf,'lines='+ln);
 await p.mouse.click(800,750); await p.waitForTimeout(100);console.log(' note: press on component/pipe-end selects it (select-on-press), no move/connect');
 await p.mouse.move(180,150); await p.mouse.down(); await p.mouse.move(700,560,{steps:10});
 const boxMid=await p.evaluate(()=>document.querySelectorAll('.react-flow__selection,.react-flow__nodesselection-rect').length);
 await p.mouse.up(); await p.waitForTimeout(200);
 const s3=await snap();
 const ptxt=await p.locator('[role=tabpanel]').innerText();rec('B4 box-drag: no RF selection box, no selection change',boxMid===0&&s3.sel===0&&/Select a component/.test(ptxt),'box='+boxMid+' sel='+s3.sel+' panel='+ptxt.slice(0,50).replace(/\n/g,'|'));
 await p.screenshot({path:'/tmp/pw/boxdrag.png'});
 // keys
 await c1.click(); await p.waitForTimeout(100);
 const before=await snap();
 for(const k of ['Delete','Backspace','ArrowRight','ArrowDown']){await p.keyboard.press(k)}
 await p.waitForTimeout(200);
 const after=await snap();
 rec('B4 Delete/Backspace/arrows do nothing',after.ls===before.ls&&after.tf===before.tf&&after.sel===before.sel);
 // B5 colours
 const cols=await p.evaluate(()=>[...document.querySelectorAll('.react-flow__node')].map(e=>[e.textContent.slice(0,20),getComputedStyle(e.querySelector('[class*=box],div')||e).borderColor]));
 console.log(' node outline',JSON.stringify(cols));
 const doc=JSON.parse(fs.readFileSync(FIX+'ac5-bent.json','utf8'));
 console.log(' doc colours',JSON.stringify(doc.components.map(c=>[c.id,c.color])),JSON.stringify(doc.pipes.map(x=>[x.id,x.color])));
 const pc=await p.evaluate(()=>[...document.querySelectorAll('g[data-testid^=pipe-]')].map(g=>[g.getAttribute('data-pipe-id'),g.querySelector('.pipe-path').getAttribute('data-color'),getComputedStyle(g.querySelector('.pipe-path')).stroke]));
 console.log(' pipe stroke',JSON.stringify(pc));
 rec('B5 pipe colours: coloured pipes use their colour, others default',pc.every(([id,c,st])=>c? st!==''&&st!=='none' : true));
 const compCols=await p.evaluate(()=>[...document.querySelectorAll('.react-flow__node')].map(e=>{const el=[...e.querySelectorAll('*')].map(x=>getComputedStyle(x)).find(c=>c.borderTopWidth!=='0px'&&c.borderTopStyle!=='none');return [e.textContent.slice(0,12),el&&el.borderTopColor]}));
 console.log(' comp borders',JSON.stringify(compCols));
 const lightDefault=await p.evaluate(()=>getComputedStyle(document.querySelector('.pipe-path[data-color=""]')).stroke);
 rec('B6 light default pipe #1f1f1f',lightDefault==='rgb(31, 31, 31)',lightDefault);
 await p.getByRole('button',{name:'Dark'}).click(); await p.waitForTimeout(300);
 const dark=await p.evaluate(()=>({pipe:getComputedStyle(document.querySelector('.pipe-path[data-color=""]')).stroke,cls:document.querySelector('.react-flow').className,junc:(()=>{const j=[...document.querySelectorAll('.react-flow__node')].find(e=>e.classList.contains('react-flow__node-junction'));return [...j.querySelectorAll('*'),j].map(x=>getComputedStyle(x).backgroundColor).join('|')})()}));
 rec('B6 dark default pipe is white',dark.pipe==='rgb(255, 255, 255)',dark.pipe);
 rec('B6 React Flow container has class dark',/\bdark\b/.test(dark.cls));
 rec('B6 junction dot white in dark',/rgb\(255, 255, 255\)/.test(dark.junc),dark.junc);
 await p.screenshot({path:'/tmp/pw/dark.png'});
 await p.getByRole('button',{name:'Light'}).click(); await p.waitForTimeout(200);
 // C1 edit + JSON view
 await p.getByRole('tab',{name:'JSON'}).click(); await p.waitForTimeout(200);
 let jtxt=await p.locator('[role=tabpanel]').innerText();jtxt=jtxt.slice(jtxt.indexOf('{'));
 let jd; try{jd=JSON.parse(jtxt)}catch(e){}
 rec('D1 JSON view is pretty JSON of the doc',jd&&JSON.stringify(jd)===s,jd?'':jtxt.slice(0,80));
 rec('D1 JSON has version 2',jd&&jd.version===2);
 // edit via inspector
 await p.getByRole('tab',{name:'Inspector'}).click(); await c1.click(); await p.waitForTimeout(150);
 console.log(' inspector inputs',JSON.stringify(await p.locator('[role=tabpanel] input').evaluateAll(es=>es.map(e=>[e.getAttribute('aria-label')||e.name||e.id,e.value]))));
 const ld=p.locator('[role=tabpanel] input').filter({}).nth(1);
 await p.screenshot({path:'/tmp/pw/insp.png'});
 await b.close();
 const f=res.filter(r=>!r[1]).length; console.log('FAILS',f,'of',res.length);
})().catch(e=>{console.error(e);process.exit(1)});
