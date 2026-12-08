// Round 1 tester probes: run from /tmp/pw (playwright installed), UI dev server on :5191.
import {chromium} from 'playwright'
import fs from 'fs'
const OUT=process.env.OUT
const DEMO=JSON.parse(fs.readFileSync(process.env.DEMO,'utf8'))
const b=await chromium.launch()
const p=await (await b.newContext({viewport:{width:1400,height:900}})).newPage()
const errs=[]; p.on('pageerror',e=>errs.push(String(e))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())})
await p.goto('http://127.0.0.1:5191/'); await p.waitForTimeout(800)
await p.evaluate(async(demo)=>{
  const {useFluidStore:S}=await import('/src/store.ts'); const {parseDrawing}=await import('/src/model/checkDrawing.ts')
  const r=parseDrawing(demo); if(!r.ok&&!r.doc&&!r.drawing) throw new Error('parse '+JSON.stringify(r).slice(0,300))
  window.__r=r; window.__S=S
  S.getState().resetDocument(r.doc??r.drawing??r.value)
},DEMO)
async function setTheme(t){ await p.evaluate(t=>{localStorage.setItem('fluid.theme',t);document.documentElement.dataset.theme=t},t); await p.waitForTimeout(200) }
async function view(v){ await p.getByRole('button',{name:v==='airside'?'Airside':'Water'}).click(); await p.waitForTimeout(300)}
async function zoom(z,gx,gy){ const cs=await p.evaluate(()=>{const r=document.querySelector('[data-testid=canvas]').getBoundingClientRect();return {w:r.width,h:r.height}})
  await p.evaluate(({z,x,y})=>window.__S.setState(s=>({viewports:{...s.viewports,water:{...s.viewports.water,zoom:z,x,y},airside:{...s.viewports.airside,zoom:z,x,y}}})),{z,x:cs.w/2-gx*20*z,y:cs.h/2-gy*20*z}); await view('water'); await view('airside'); await p.waitForTimeout(300)}
const rect=await p.evaluate(()=>{const r=document.querySelector('[data-testid=canvas]').getBoundingClientRect();return {l:r.left,t:r.top}})
const px=async(gx,gy)=>{const vp=await p.evaluate(()=>window.__S.getState().viewports.airside);return {x:rect.l+vp.x+gx*20*vp.zoom,y:rect.t+vp.y+gy*20*vp.zoom,z:vp.zoom}}
// crop around the union of the data-testid elements, padded by padx/pady CANVAS px (scaled by zoom)
async function crop(name,ids,padx,pady=padx){
  const bb=await p.evaluate(ids=>{let l=1e9,t=1e9,r=-1e9,b=-1e9;for(const id of ids){const e=document.querySelector(`[data-testid="${id}"]`);if(!e)throw new Error('missing '+id);const q=e.getBoundingClientRect();l=Math.min(l,q.left);t=Math.min(t,q.top);r=Math.max(r,q.right);b=Math.max(b,q.bottom)}return {l,t,r,b}},ids)
  const z=(await px(0,0)).z
  const x=Math.max(0,bb.l-padx*z), y=Math.max(0,bb.t-pady*z)
  await p.screenshot({path:OUT+name,clip:{x,y,width:Math.min(1400-x,bb.r-bb.l+2*padx*z),height:Math.min(900-y,bb.b-bb.t+2*pady*z)}})
}
const info=async()=>p.evaluate(()=>({sel:JSON.stringify(window.__S.getState().selection??null).slice(0,200),
  halo:[...document.querySelectorAll('.duct-halo,.duct-halo-outer,.duct-halo-active')].map(e=>e.getAttribute('class')+':'+getComputedStyle(e).strokeWidth+':'+getComputedStyle(e).strokeLinecap),
  duct:[...document.querySelectorAll('path.duct')].length}))
async function gcrop(name,gx,gy,hw,hh){ const c=await px(gx,gy); const z=c.z
  await p.screenshot({path:OUT+name,clip:{x:Math.max(0,c.x-hw*20*z),y:Math.max(0,c.y-hh*20*z),width:2*hw*20*z,height:2*hh*20*z}}) }
for(const th of ['light','dark']){
  await setTheme(th)
  for(const z of [0.5,1,2]){
    // probe 1 + 2: crossing X1/X2 (grid 11,23), unselected then real mouse box-select of X2
    await zoom(z,11,23)
    await p.evaluate(()=>window.__S.getState().setSelection([],[])); await p.waitForTimeout(150)
    await gcrop(`r1-a-crossing-${th}-z${z}.png`,11,23,7,5)
    const s=await px(9.5,19), e=await px(12.5,27.5)
    await p.mouse.move(s.x,s.y); await p.mouse.down(); await p.mouse.move((s.x+e.x)/2,(s.y+e.y)/2,{steps:5}); await p.mouse.move(e.x,e.y,{steps:5}); await p.mouse.up(); await p.waitForTimeout(250)
    console.log(th,z,JSON.stringify(await info()))
    await gcrop(`r1-b-boxselect-${th}-z${z}.png`,11,23,7,5)
    // probe 3: straight approach to coil outlet and room inlets
    await zoom(z,10,9); await p.evaluate(()=>window.__S.getState().setSelection([],[])); await p.waitForTimeout(150)
    await gcrop(`r1-c-ports-coilout-${th}-z${z}.png`,10,9,4,3)
    await zoom(z,24,9); await p.evaluate(()=>window.__S.getState().setSelection([],[])); await p.waitForTimeout(150)
    await gcrop(`r1-c-ports-roomin-R1-${th}-z${z}.png`,24,9,4,3)
    await zoom(z,24,17); await p.evaluate(()=>window.__S.getState().setSelection([],[])); await p.waitForTimeout(150)
    await gcrop(`r1-c-ports-roomin-R2-${th}-z${z}.png`,24,17,4,3)
  }
}
console.log('errors',JSON.stringify(errs))
await b.close()
