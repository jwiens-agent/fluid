import {chromium} from 'playwright'
const OUT='/tmp/pw/out/'
const b=await chromium.launch()
const ctx=await b.newContext({viewport:{width:1400,height:900}})
const p=await ctx.newPage()
const errs=[]; p.on('pageerror',e=>errs.push(String(e))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())})
await p.goto('http://127.0.0.1:5191/'); await p.waitForTimeout(800)
const AIR={coil_type:'air_side',mode:'heating',leaving_air_temp_f:100,nominal:{capacity_btu_hr:60000,water_gpm:12,air_cfm:2500,entering_water_temp_f:180,entering_air_temp_f:60},configuration:'counter_flow',r_nominal:0.6666666666666666,n_w:0.85,n_a:0.8}
const DL={coil_type:'direct_load',load_btu_hr:10000,dt_f:20,mode:'heating'}
await p.evaluate(async({AIR,DL})=>{
  const {useFluidStore:S,EMPTY_DOC}=await import('/src/store.ts'); const {portAnchor}=await import('/src/model/geometry.ts')
  const B={id:'B1',type:'boiler',position:{x:4,y:5},parameters:{supply_temp_f:180}}
  const C1={id:'C1',type:'coil',position:{x:14,y:5},airside:{position:{x:4,y:5}},parameters:AIR}
  const C2={id:'C2',type:'coil',position:{x:14,y:12},airside:{position:{x:4,y:12}},parameters:DL}
  const R1={id:'R1',position:{x:20,y:5},parameters:{mode:'cooling',load_btu_hr:12000,setpoint_f:75}}
  const R2={id:'R2',position:{x:20,y:12},parameters:{mode:'cooling',load_btu_hr:8000,setpoint_f:72}}
  const a=(o,p)=>portAnchor(o,p)
  const c1o=a({position:C1.airside.position},'out'), r1i=a(R1,'in'), r2i=a(R2,'in')
  const J={id:'J1',position:{x:(c1o.x+r1i.x)/2|0,y:c1o.y}}
  window.__d={c1o,r1i,r2i,J}
  const doc={...EMPTY_DOC,components:[B,C1,C2],
   pipes:[{id:'P1',a:{id:'B1',port:'out'},b:{id:'C1',port:'in'},route:[a(B,'out'),a(C1,'in')]}],
   rooms:[R1,R2],duct_nodes:[J],
   ducts:[{id:'D1',a:{id:'C1',port:'out'},b:{id:'J1'},route:[c1o,J.position]},{id:'D2',a:{id:'J1'},b:{id:'R1',port:'in'},route:[J.position,r1i]}]}
  S.getState().resetDocument(doc)
  window.__S=S
},{AIR,DL})
console.log(JSON.stringify(await p.evaluate(()=>window.__d)))
async function setTheme(t){ await p.evaluate(t=>{localStorage.setItem('fluid.theme',t)},t); await p.getByRole('button',{name:new RegExp('^'+t,'i')}).first().click().catch(async()=>{await p.evaluate(t=>document.documentElement.dataset.theme=t,t)}); await p.waitForTimeout(200) }
async function view(v){ await p.getByRole('button',{name:v==='airside'?'Airside':'Water'}).click(); await p.waitForTimeout(300)}
async function zoom(z){ await p.evaluate(z=>window.__S.setState(s=>({viewports:{...s.viewports,water:{...s.viewports.water,zoom:z},airside:{...s.viewports.airside,zoom:z}}})),z); await p.waitForTimeout(400)}
console.log('theme attr', await p.evaluate(()=>document.documentElement.dataset.theme))
const widths=async()=>p.evaluate(()=>{const o={};const g=[...document.querySelectorAll('.canvas path, [data-testid=canvas] path')];
 const pick=sel=>[...document.querySelectorAll(sel)].map(e=>{const cs=getComputedStyle(e);return cs.strokeWidth+' '+cs.stroke+' '+e.getBoundingClientRect().height.toFixed(1)});
 return {duct:pick('path.duct'),allPaths:[...document.querySelectorAll('[data-testid=canvas] path')].slice(0,6).map(e=>e.getAttribute('class')+':'+getComputedStyle(e).strokeWidth)}})
for(const th of ['light','dark']){
  await setTheme(th); console.log('theme',th,await p.evaluate(()=>document.documentElement.dataset.theme))
  await view('water'); await zoom(1); await view('airside')
  await p.screenshot({path:OUT+`airside-${th}.png`})
  for(const z of [0.5,1,2]){
    await zoom(z); await view('water'); await p.screenshot({path:OUT+`zoom-${z}-pipe-${th}.png`}); const w2=await widths(); await view('airside'); await p.screenshot({path:OUT+`zoom-${z}-duct-${th}.png`}); const w1=await widths()
    console.log(th,z,'airside',JSON.stringify(w1),'water',JSON.stringify(w2))
  }
}
// refusal (light theme, zoom 1)
await setTheme('light'); await view('water'); await zoom(1); await view('airside')
await p.getByRole('button',{name:'Duct',exact:true}).click()
const before=await p.evaluate(()=>JSON.stringify(window.__S.getState().doc))
const rect=await p.evaluate(()=>{const r=document.querySelector('[data-testid=canvas]').getBoundingClientRect();return {l:r.left,t:r.top}})
const vp=await p.evaluate(()=>window.__S.getState().viewports.airside)
const pa=await p.evaluate(async()=>{const {portAnchor}=await import('/src/model/geometry.ts');return {o:portAnchor({position:{x:4,y:12}},'out'),i:portAnchor({position:{x:10,y:50}},'in')}})
console.log('vp',JSON.stringify(vp),JSON.stringify(pa),JSON.stringify(rect))
const px=g=>({x:rect.l+vp.x+g.x*20*vp.zoom,y:rect.t+vp.y+g.y*20*vp.zoom})
const c=px(pa.o); await p.mouse.click(c.x,c.y); await p.waitForTimeout(300)
await p.screenshot({path:OUT+'direct-load-refused.png'})
const state=await p.evaluate(()=>{const s=window.__S.getState();return {tool:JSON.stringify(s.tool),gesture:JSON.stringify(s.gesture),notice:s.notice,}})
console.log('after click DL out',JSON.stringify(state), 'doc unchanged', before===await p.evaluate(()=>JSON.stringify(window.__S.getState().doc)))
console.log('notice text in DOM:', await p.evaluate(()=>[...document.querySelectorAll('[role=status],[role=alert],.notice')].map(e=>e.textContent)))
// control: air side coil port starts a draft
const c2=px(await p.evaluate(async()=>{const {portAnchor}=await import('/src/model/geometry.ts');return portAnchor({position:{x:4,y:5}},'in')}))
await p.mouse.click(c2.x,c2.y); await p.waitForTimeout(300)
await p.screenshot({path:OUT+'air-side-control-draft.png'})
console.log('after click AirSide out',JSON.stringify(await p.evaluate(()=>{const s=window.__S.getState();return {gesture:JSON.stringify(s.gesture),tool:JSON.stringify(s.tool),notice:s.notice}})))
console.log('errors',JSON.stringify(errs))
await b.close()
