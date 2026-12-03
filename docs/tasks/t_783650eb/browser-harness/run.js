const L=require('./lib');
const res=[];const rec=(n,ok,d='')=>{res.push([n,ok,d]);console.log((ok?'PASS ':'FAIL ')+n+(d?'  '+d:''))};
const SW=['red','orange','green','teal','blue','indigo','purple','pink'];
const HEX={red:'#e5484d',orange:'#ed5f00',green:'#30a46c',teal:'#12a594',blue:'#0090ff',indigo:'#3e63dd',purple:'#8e4ec6',pink:'#d6409f'};
const S=(p,f)=>p.evaluate(f);
const doc=p=>S(p,()=>JSON.parse(JSON.stringify(window.__S.getState().doc)));
(async()=>{
 // A: multi-select + colour all + undo
 let {b,p}=await L.open(L.base());
 await S(p,()=>window.__S.getState().setSelection(['C1','C2','P1']));
 await p.waitForTimeout(150);
 const t=await p.locator('[data-testid=inspector-multi]').textContent();
 rec('A1 multi title "3 objects selected"',/^3 objects selected$/i.test(t.trim()),t);
 const past0=await S(p,()=>window.__S.getState().history.past.length);
 await p.getByRole('button',{name:'purple',exact:true}).click();
 let d=await doc(p);
 const get=id=>(d.components.find(c=>c.id===id)||d.pipes.find(c=>c.id===id));
 rec('A2 one swatch colours all selected',['C1','C2','P1'].every(i=>get(i).color===HEX.purple)&&!get('C3').color&&!get('P2').color,JSON.stringify(['C1','C2','P1','C3','P2'].map(i=>get(i).color)));
 rec('A3 one history step',(await S(p,()=>window.__S.getState().history.past.length))===past0+1);
 await S(p,()=>window.__S.getState().undo()); d=await doc(p);
 rec('A4 undo reverts all in one step',['C1','C2','P1'].every(i=>!get(i).color));
 // B Default
 await S(p,()=>window.__S.getState().setSelection(['C3']));
 await p.getByRole('button',{name:'teal',exact:true}).click();
 d=await doc(p); rec('B1 single colour set',get('C3').color===HEX.teal);
 await p.getByRole('button',{name:'Default',exact:true}).click();
 d=await doc(p); rec('B2 Default removes colour (theme default)',get('C3').color===undefined);
 const bg=await p.evaluate(()=>{const n=document.querySelector('.react-flow__node[data-id=C3] .component-node');return getComputedStyle(n).borderTopColor});
 rec('B3 component renders theme default outline',/rgb/.test(bg),bg);
 // C reload persistence
 await S(p,()=>window.__S.getState().setSelection(['C3','P2']));
 await p.getByRole('button',{name:'pink',exact:true}).click();
 await p.waitForTimeout(1500);
 await p.reload(); await p.waitForSelector('[data-testid=canvas]'); await p.waitForTimeout(600);
 await p.evaluate(async()=>{window.__S=(await import('/src/store.ts')).useFluidStore});
 d=await doc(p); rec('C1 colours survive reload',get('C3').color===HEX.pink&&get('P2').color===HEX.pink);
 const col=await p.evaluate(()=>getComputedStyle(document.querySelector('.react-flow__node[data-id=C3] .component-node')).borderTopColor);
 rec('C2 reloaded colour rendered',col==='rgb(214, 64, 159)',col);
 await b.close();
 // D outlines per swatch, both themes
 for(const scheme of ['light','dark']){
  const o=await L.open(L.base(),scheme); p=o.p;
  const theme=await p.evaluate(()=>document.documentElement.dataset.theme);
  for(const sw of SW){
   await S(p,()=>window.__S.getState().setSelection(['C3','P2']));
   await p.getByRole('button',{name:sw,exact:true}).click();
   await p.waitForTimeout(100);
   const m=await p.evaluate(()=>{
     const n=document.querySelector('.react-flow__node[data-id=C3] .component-node');const cs=getComputedStyle(n);
     const pipe=document.querySelector('[data-pipe-id=P2]');const h=pipe&&pipe.querySelector('.pipe-halo');const ho=pipe&&pipe.querySelector('.pipe-halo-outer');
     return {bs:cs.boxShadow,border:cs.borderTopColor,halo:h?getComputedStyle(h).stroke:null,hs:h?getComputedStyle(h).strokeWidth:null,ho:ho?getComputedStyle(ho).stroke:null,sel:n.className}});
   const ok=/0px 0px 0px 3px/.test(m.bs)&&m.bs!==m.border&&m.halo&&m.halo!==m.border&&m.ho&&m.border.length>0;
   rec(`D ${scheme}/${sw}: selection halo distinct from colour`,!!ok&&m.halo!==m.ho,JSON.stringify(m));
   if(sw==='red'||sw==='teal') await p.screenshot({path:`sel-${scheme}-${sw}.png`});
  }
  await o.b.close();
 }
 console.log('FAILS',res.filter(r=>!r[1]).length,'of',res.length);
})().catch(e=>{console.log('ERR',e)});
