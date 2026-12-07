const {chromium}=require('playwright');
const OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2f777a3a/docs/tasks/t_2f777a3a/tester';
const FILE='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2f777a3a/schema/examples/v2/connectors/valid/ac5-layouts.json';
const results=[];
(async()=>{
 const b=await chromium.launch();
 for(const theme of ['Light','Dark']){
  const p=await b.newPage({viewport:{width:1400,height:900}});
  p.on('dialog',d=>d.accept());await p.goto('http://127.0.0.1:5199/');
  await p.getByRole('button',{name:theme,exact:true}).click();
  await p.setInputFiles('input[type=file]',FILE);
  await p.waitForTimeout(500);
  await p.getByRole('button',{name:/Calculate/}).click();
  await p.waitForSelector('.node-result',{timeout:15000});
  await p.waitForTimeout(500);
  const box=await p.locator('[data-testid=canvas]').boundingBox();
  const cx=box.x+box.width/2, cy=box.y+box.height/2;
  const measure=()=>p.evaluate(()=>{
   const cards=[...document.querySelectorAll('.node-result')].map(el=>({id:(el.closest('[data-id]')||{dataset:{}}).dataset.id,px:parseFloat(getComputedStyle(el).fontSize)*el.getBoundingClientRect().height/el.offsetHeight}));
   const labels=[...document.querySelectorAll('text.pipe-label')].map((el,i)=>({id:'label'+i+':'+el.textContent,px:parseFloat(getComputedStyle(el).fontSize)*el.getBoundingClientRect().height/el.getBBox().height}));
   return {scale:getComputedStyle(document.querySelector('[data-testid=canvas]')).getPropertyValue('--result-scale'),cards,labels};
  });
  await p.mouse.move(cx,cy);
  for(const z of [1,0.5,2]){
   if(z===0.5){for(let i=0;i<30;i++){await p.mouse.wheel(0,400);await p.waitForTimeout(30)}}
   if(z===2){for(let i=0;i<60;i++){await p.mouse.wheel(0,-400);await p.waitForTimeout(30)}}
   await p.waitForTimeout(400);
   const m=await measure();
   const zoom=await p.evaluate(()=>{const v=document.querySelector('.react-flow__viewport');return v.style.transform});
   results.push({theme,z,zoom,scale:m.scale,cards:m.cards,labels:m.labels});
   await p.screenshot({path:`${OUT}/zoom${z}-${theme.toLowerCase()}.png`});
  }
  await p.close();
 }
 await b.close();
 require('fs').writeFileSync('/tmp/pw/res.json',JSON.stringify(results,null,1));
 for(const r of results){const all=[...r.cards,...r.labels];const px=all.map(a=>a.px);console.log(r.theme,r.z,r.zoom,r.scale,'n=',px.length,'min',Math.min(...px).toFixed(2),'max',Math.max(...px).toFixed(2),'cards',r.cards.length,'labels',r.labels.length)}
})().catch(e=>{console.error(e);process.exit(1)});
