const { chromium } = require('playwright');
(async()=>{
 const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1400,height:900}});
 await p.goto('http://localhost:5173/'); await p.waitForTimeout(800);
 const info = async()=>p.evaluate(()=>{
  const vp=document.querySelector('.react-flow__viewport'); const m=new DOMMatrix(getComputedStyle(vp).transform);
  const o=document.querySelector('.react-flow').getBoundingClientRect();
  const toFlow=(x,y)=>[(x-o.left-m.e)/m.a,(y-o.top-m.f)/m.d].map(v=>+v.toFixed(2));
  const nodes=[...document.querySelectorAll('.react-flow__node')].map(n=>{
   const t=new DOMMatrix(getComputedStyle(n).transform);
   const hs=Object.fromEntries([...n.querySelectorAll('.react-flow__handle')].map(h=>{const r=h.getBoundingClientRect();return [h.classList.contains('source')?'out':'in', toFlow(r.left+r.width/2,r.top+r.height/2)]}));
   const rr=n.getBoundingClientRect();
   return {id:n.dataset.id,wrapper:[t.e,t.f],visCentre:toFlow(rr.left+rr.width/2,rr.top+rr.height/2),hs};});
  const edges=[...document.querySelectorAll('.react-flow__edge')].map(e=>({id:e.dataset.id,d:e.querySelector('path.react-flow__edge-path').getAttribute('d'),m:e.querySelector('path.react-flow__edge-path').getAttribute('marker-end')}));
  return {zoom:m.a,nodes,edges};});
 const on=x=>x%20===0;
 let bad=0; const chk=(l,v)=>{ if(!v.every(on)){bad++;console.log('OFFGRID',l,v);} };
 const nodeBox=id=>p.locator(`.react-flow__node[data-id="${id}"]`).boundingBox();
 const names=['Boiler','Chiller','Coil','Junction']; const dest=[[300,200],[300,500],[700,300],[520,400]];
 const ids=[];
 for(let i=0;i<4;i++){
  await p.getByRole('button',{name:names[i],exact:true}).click(); await p.waitForTimeout(200);
  const all=await p.$$eval('.react-flow__node',ns=>ns.map(n=>n.dataset.id)); const id=all[all.length-1]; ids.push(id);
  // drag the node from its centre to dest (screen coords, canvas begins ~237)
  for (const [k,off] of [[0,[0,0]],[1,[13,7]],[2,[37,-23]],[3,[-29,61]],[4,[11,9]],[5,[-17,-3]]]) {
   const bb=await nodeBox(id); const gx=id.startsWith('J')?bb.x+bb.width-2:bb.x+bb.width/2, gy=id.startsWith('J')?bb.y+bb.height/2+3:bb.y+bb.height/2; await p.mouse.move(gx,gy); await p.mouse.down();
   await p.mouse.move(dest[i][0]+off[0],dest[i][1]+off[1],{steps:3});
   if(id.startsWith('J')){ const mid=(await info()).nodes.find(n=>n.id===id); console.log('mid',id,mid.wrapper,'vis',mid.visCentre); chk('mid-wrapper+10',[mid.wrapper[0]+10,mid.wrapper[1]+10]); }
   await p.mouse.move(dest[i][0]+off[0]+2,dest[i][1]+off[1]+3,{steps:2});
   await p.mouse.up(); await p.waitForTimeout(120);
   const s=(await info()).nodes.find(n=>n.id===id); console.log('release',id,JSON.stringify(s));
  }
 }
 const [B,C,K,J]=ids; console.log(ids);
 const h=(id,k)=>p.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle.${k}`).first();
 async function drag(f,t){const a=await f.boundingBox(),c=await t.boundingBox();await p.mouse.move(a.x+a.width/2,a.y+a.height/2);await p.mouse.down();await p.mouse.move(c.x+c.width/2,c.y+c.height/2,{steps:8});await p.mouse.up();await p.waitForTimeout(150);}
 await drag(h(B,'source'),h(J,'target'));
 await drag(h(J,'source'),h(K,'target'));
 await drag(h(C,'source'),h(K,'target')).catch(e=>console.log('e',e.message));
 const f=await info();
 for(const n of f.nodes){ console.log(n.id,'wrapper',n.wrapper,'vis',n.visCentre,'in',n.hs.in,'out',n.hs.out); chk(n.id+' in',n.hs.in); chk(n.id+' out',n.hs.out); chk(n.id+' wrapper'+(n.id[0]==='J'?'+10':''), n.id[0]==='J'?[n.wrapper[0]+10,n.wrapper[1]+10]:n.wrapper); if(n.id[0]==='J'){ if(JSON.stringify(n.hs.in)!==JSON.stringify(n.hs.out)||JSON.stringify(n.hs.in)!==JSON.stringify([n.wrapper[0]+10,n.wrapper[1]+10])){bad++;console.log('JUNCTION HANDLES MISMATCH');} } }
 for(const e of f.edges){ console.log(e.id,e.d,e.m);
   const nums=e.d.match(/-?\d+(\.\d+)?/g).map(Number); const start=nums.slice(0,2), end=nums.slice(-2);
   const [src,tgt]=e.id.match(/(?:xy-edge__)?(.+?)(?:out)?-(.+)/)||[]; console.log(' start',start,'end',end); chk('edge start',start); chk('edge end',end); }
 console.log('edges',f.edges.length,'bad',bad);
 await p.screenshot({path:'/tmp/pw/s2.png'});
 await b.close();})();
