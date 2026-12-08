const h=require('./h');
const sf=async(p,label,val)=>{const f=p.getByLabel(label);await f.click();await f.press('Control+a');await f.type(String(val));await f.press('Enter');await p.waitForTimeout(300)};
const issues=async p=>{await p.getByRole('tab',{name:'Issues'}).click();await p.waitForTimeout(300);const t=await h.insp(p);await p.getByRole('tab',{name:'Inspector'}).click();return t.replace('React Flow\nInspector\nJSON\nIssues\n','')};
const lines=async(p,re)=>(await h.txt(p)).split('\n').filter(l=>re.test(l)).join(' ; ');
const res=async p=>{const t=await h.insp(p);return t.slice(t.indexOf('Results'))};
const st=async p=>{const t=await h.txt(p);return t.split('\n').find(l=>/Calculated|invalid|Not calc|error/i.test(l)&&l.length<120)};
(async()=>{const {b,p}=await h.start();
// S12
await h.open(p,'schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json');await h.view(p,'Airside');await h.calc(p);
console.log('S12 status',await st(p));console.log('S12 issues:',await issues(p));await h.shot(p,'step12');
// S13
await h.node(p,'R2');console.log('R2 insp',(await h.insp(p)).replace(/\n/g,' | ').slice(0,300));
await sf(p,/Sensible load/,16000);await h.calc(p);
console.log('S13 status',await st(p));console.log('S13 issues:',await issues(p));
await h.node(p,'R3');console.log('S13 R3:',(await res(p)).replace(/\n/g,' | '));await h.shot(p,'step13');
// S14
await h.open(p,'schema/examples/v3/engine-invalid/rc-k-capacity-exceeded.json');await h.calc(p);
console.log('S14 view pressed water?',await p.getByRole('button',{name:'Water',exact:true}).getAttribute('aria-pressed'));
console.log('S14 status',await st(p));console.log('S14 issues:',await issues(p));await h.shot(p,'step14');
// S15
await h.view(p,'Water');await h.node(p,'C1');console.log('C1 insp',(await h.insp(p)).replace(/\n/g,' | ').slice(0,600));
await sf(p,/Leaving air temperature/,110);await h.calc(p);
console.log('S15 status',await st(p));console.log('S15 issues',await issues(p));
let t=await h.txt(p);console.log('S15 water lines',t.split('\n').filter(l=>/lb\/hr|GPM| → /.test(l)).slice(0,5).join(' ; '));
await h.view(p,'Airside');await h.node(p,'C1');console.log('S15 airside C1 res',(await res(p)).replace(/\n/g,' | '));await h.shot(p,'step15');
// S16
await h.view(p,'Water');await h.node(p,'C1');
const adv=p.getByText('Advanced',{exact:true});await adv.click();await p.waitForTimeout(300);
console.log('S16 after Advanced:',(await h.insp(p)).replace(/\n/g,' | ').slice(0,900));
const mf=p.getByLabel(/Maximum water flow/);console.log('placeholder',await mf.getAttribute('placeholder'),'value',JSON.stringify(await mf.inputValue()));
await h.shot(p,'step16a');
await sf(p,/Maximum water flow/,14.5);await h.calc(p);
console.log('S16 status',await st(p));console.log('S16 issues',await issues(p));await h.shot(p,'step16b');
await h.node(p,'C1');const mf2=p.getByLabel(/Maximum water flow/);await mf2.click();await mf2.press('Control+a');await mf2.press('Delete');await mf2.press('Enter');await p.waitForTimeout(300);
console.log('placeholder back',await mf2.getAttribute('placeholder'),JSON.stringify(await mf2.inputValue()));
await h.calc(p);console.log('S16 end status',await st(p));console.log('S16 end issues',await issues(p));
await b.close()})();
