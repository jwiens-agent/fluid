const L=require('./lib');
const res=[];const rec=(n,ok,d='')=>{res.push([n,ok,d]);console.log((ok?'PASS ':'FAIL ')+n+(d?'  '+d:''))};
const SW=['red','orange','green','teal','blue','indigo','purple','pink'];
const S=(p,f)=>p.evaluate(f);
const doc=p=>S(p,()=>JSON.parse(JSON.stringify(window.__S.getState().doc)));
(async()=>{
 // E: invalid draft
 let {b,p}=await L.open(L.base());
 await S(p,()=>window.__S.getState().setSelection(['C1']));
 const load=p.getByLabel('Load',{exact:false}).first();
 console.log('labels',await p.evaluate(()=>[...document.querySelectorAll('.inspector label')].map(l=>l.textContent)));
 await load.fill('-5'); await p.waitForTimeout(150);
 let d0=await doc(p); const c1=d0.components.find(c=>c.id==='C1');
 rec('E1 field keeps -5',await load.inputValue()==='-5');
 const msg=await p.locator('.field-error').first().textContent();
 rec('E2 inline message',/Must be greater than 0/.test(msg),msg);
 rec('E3 not committed',c1.parameters.load_btu_hr===60000&&(await S(p,()=>window.__S.getState().history.past.length))===0);
 const json=await p.evaluate(()=>window.__S.getState().doc.components.find(c=>c.id==='C1').parameters.load_btu_hr);
 rec('E4 Calculate disabled',await p.getByRole('button',{name:'Calculate'}).isDisabled());
 await p.screenshot({path:'invalid.png'});
 await load.fill('12000'); await p.waitForTimeout(150);
 rec('E5 message gone, Calculate enabled',(await p.locator('.field-error').count())===0&&await p.getByRole('button',{name:'Calculate'}).isEnabled());
 rec('E6 committed 12000',(await doc(p)).components.find(c=>c.id==='C1').parameters.load_btu_hr===12000);
 // F undo
 await load.press('Tab');
 await load.fill('12345'); await load.press('Tab'); await p.waitForTimeout(100);
 const past=await S(p,()=>window.__S.getState().history.past.length);
 rec('F1 edit committed',(await doc(p)).components.find(c=>c.id==='C1').parameters.load_btu_hr===12345,'past='+past);
 await S(p,()=>window.__S.getState().undo()); await p.waitForTimeout(150);
 rec('F2 undo one step restores 12000 in doc and field',(await doc(p)).components.find(c=>c.id==='C1').parameters.load_btu_hr===12000&&await load.inputValue()==='12000',await load.inputValue());
 await S(p,()=>window.__S.getState().redo()); await p.waitForTimeout(100);
 await load.fill('abc'); await p.waitForTimeout(100);
 rec('F3 invalid draft pending, Calculate disabled',await p.getByRole('button',{name:'Calculate'}).isDisabled());
 await S(p,()=>window.__S.getState().undo()); await p.waitForTimeout(200);
 const v=await load.inputValue();
 rec('F4 undo resets draft and re-enables Calculate',v==='12000'&&(await p.locator('.field-error').count())===0&&await p.getByRole('button',{name:'Calculate'}).isEnabled(),v);
 await b.close();
 // G error outlines
 for(const scheme of ['light','dark']){
  const o=await L.open(L.base(),scheme); p=o.p;
  await S(p,()=>{window.__S.getState().setResult({version:2,status:'invalid',results:{},warnings:[],errors:[{code:'empty_system',message:'x',object_id:'C3',field:null,related_ids:[]}]})}); await p.waitForTimeout(300);
  const errs=await p.evaluate(()=>[...document.querySelectorAll('.has-error')].map(e=>e.className.toString()+' '+(e.closest('[data-id]')?.dataset.id||e.closest('[data-pipe-id]')?.dataset.pipeId||'')));
  console.log(scheme,'has-error:',JSON.stringify(errs));
  rec(`G0 ${scheme}: error produced`,errs.length>0);
  if(!errs.length){await o.b.close();continue}
  const target=await p.evaluate(()=>{const e=document.querySelector('.react-flow__node .has-error, .react-flow__node.has-error');const n=e&&e.closest('.react-flow__node');return n&&n.dataset.id});
  console.log('target',target);
  if(target){
   for(const sw of SW){
    await S(p,t=>window.__S.getState().setSelection([t]),target).catch(()=>{});
    await p.evaluate(t=>window.__S.getState().setSelection([t]),target);
    await p.getByRole('button',{name:sw,exact:true}).click(); await p.waitForTimeout(80);
    await S(p,()=>{const s=window.__S;s.getState().setSelection([]);s.getState().setResult({version:2,status:'invalid',results:{},warnings:[],errors:[{code:'empty_system',message:'x',object_id:'C3',field:null,related_ids:[]}]})}); await p.waitForTimeout(100);
    const m=await p.evaluate(t=>{const n=document.querySelector(`.react-flow__node[data-id="${t}"] .component-node`);const cs=getComputedStyle(n);return {o:cs.outlineStyle+' '+cs.outlineWidth+' '+cs.outlineColor,border:cs.borderTopColor,cls:n.className}},target);
    const ok=/dashed 2px/.test(m.o)&&!m.o.includes(m.border);
    rec(`G ${scheme}/${sw}: error outline dashed & differs from colour`,ok,JSON.stringify(m));
    if(sw==='orange'||sw==='red')await p.screenshot({path:`err-${scheme}-${sw}.png`});
   }
  }
  await o.b.close();
 }
 console.log('FAILS',res.filter(r=>!r[1]).length,'of',res.length);
})().catch(e=>console.log('ERR',e));
