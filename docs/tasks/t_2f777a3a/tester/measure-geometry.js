const {chromium}=require('playwright');
const FILE='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2f777a3a/schema/examples/v2/connectors/valid/ac5-layouts.json';
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1400,height:900}});
p.on('dialog',d=>d.accept());
await p.goto('http://127.0.0.1:5199/');await p.setInputFiles('input[type=file]',FILE);await p.waitForTimeout(500);
await p.getByRole('button',{name:/Calculate/}).click();await p.waitForSelector('.node-result');
const box=await p.locator('[data-testid=canvas]').boundingBox();
const geo=()=>p.evaluate(()=>{
 const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom}};
 const ov=(a,c)=>a.l<c.r&&c.l<a.r&&a.t<c.b&&c.t<a.b;
 const out={cards:[],labelArrow:[]};
 const nodes=[...document.querySelectorAll('.react-flow__node')];
 for(const n of nodes){const c=n.querySelector('.node-result');if(!c)continue;
  const nr=R(n),cr=R(c);
  // card text box: use first child range
  const mk=[...n.querySelectorAll('.connector-markers *')].map(R);
  const bad=mk.filter(m=>ov(m,cr)&&(m.b-m.t)>0).length;
  out.cards.push({id:n.dataset.id,dx:+((cr.l+cr.r)/2-(nr.l+nr.r)/2).toFixed(2),gap:+(cr.t-nr.b).toFixed(2),markerOverlap:bad});}
 // labels vs own pipe arrows
 for(const g of document.querySelectorAll('.pipe-layer g, .pipe-layer > *')){const l=g.querySelector&&g.querySelector('text.pipe-label');if(!l)continue;const a=g.querySelector('.pipe-arrow');if(!a)continue;
  out.labelArrow.push(ov(R(l),R(a)));}
 return out;});
await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
for(const z of [1,0.5,2]){
 if(z===0.5)for(let i=0;i<30;i++){await p.mouse.wheel(0,400);await p.waitForTimeout(30)}
 if(z===2)for(let i=0;i<60;i++){await p.mouse.wheel(0,-400);await p.waitForTimeout(30)}
 await p.waitForTimeout(300);const g=await geo();console.log('zoom',z,JSON.stringify(g));}
// pan with middle button at zoom 2
const s0=await p.evaluate(()=>getComputedStyle(document.querySelector('.node-result')).fontSize+' '+document.querySelector('.node-result').getBoundingClientRect().height);
await p.mouse.move(600,500);await p.mouse.down({button:'middle'});await p.mouse.move(700,560,{steps:5});await p.mouse.up({button:'middle'});await p.waitForTimeout(300);
const s1=await p.evaluate(()=>getComputedStyle(document.querySelector('.node-result')).fontSize+' '+document.querySelector('.node-result').getBoundingClientRect().height);
console.log('pan before',s0,'after',s1,JSON.stringify((await geo()).cards));
await b.close()})()
