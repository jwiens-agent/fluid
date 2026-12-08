const h=require('./h');
const sf=async(p,label,val)=>{const f=p.getByLabel(label);await f.click();await f.press('Control+a');await f.type(String(val));await f.press('Enter');await p.waitForTimeout(300)};
const issues=async p=>{await p.getByRole('tab',{name:'Issues'}).click();await p.waitForTimeout(300);const t=await h.insp(p);await p.getByRole('tab',{name:'Inspector'}).click();return t.replace('React Flow\nInspector\nJSON\nIssues\n','')};
const lines=async(p,re)=>(await h.txt(p)).split('\n').filter(l=>re.test(l)).join(' ; ');
const res=async p=>{const t=await h.insp(p);return t.slice(t.indexOf('Results'))};
(async()=>{const {b,p}=await h.start();
await h.open(p,'schema/examples/v3/valid/rc-v1-series-pair.json');await h.view(p,'Airside');await h.calc(p);
await h.node(p,'R2');
console.log('S7 R2 insp:',(await h.insp(p)).replace(/\n/g,' | '));
console.log('S7 R2 airflow field',await p.getByLabel(/^Airflow \(/).inputValue().catch(e=>'ERR '+e.message.slice(0,60)));
// S8
await sf(p,/^Airflow \(/,1250);await h.calc(p);
console.log('S8 status',(await h.status(p)).slice(60,200));console.log('S8 issues:',await issues(p));await h.shot(p,'step08');
// S9
await h.node(p,'R2');
await p.getByLabel('Airflow mode').selectOption({label:'Transfer'});await p.waitForTimeout(400);
console.log('S9 insp after Transfer:',(await h.insp(p)).replace(/\n/g,' | ').slice(0,500));
await h.calc(p);console.log('S9 issues:',await issues(p));
console.log('S9 lines',await lines(p,/ → /));await h.node(p,'R2');console.log('S9 R2 res:',(await res(p)).replace(/\n/g,' | '));await h.shot(p,'step09');
// S10
await h.open(p,'schema/examples/v3/valid/rc-v4-setpoint-miss.json');await h.view(p,'Airside');await h.calc(p);
console.log('S10 status',(await h.status(p)).slice(60,200));console.log('S10 issues:',await issues(p));
await h.node(p,'R2');console.log('S10 R2 res:',(await res(p)).replace(/\n/g,' | '));
console.log('S10 outlines',await p.locator('.react-flow__node').evaluateAll(n=>n.map(x=>x.dataset.id+':'+x.className.replace(/react-flow__node\S*/g,'').trim()+':'+(x.firstElementChild?.className||''))));
await h.shot(p,'step10');
// S11
await h.open(p,'schema/examples/v3/engine-invalid/rc-v12-all-transfer-ring.json');await h.view(p,'Airside');await h.calc(p);
console.log('S11 status',(await h.status(p)).slice(60,200));console.log('S11 issues:',await issues(p));
await h.node(p,'R1');await p.getByLabel('Airflow mode').selectOption({label:'Calculated'});await p.waitForTimeout(300);await h.calc(p);
console.log('S11 after Calculated status',(await h.status(p)).slice(60,200));console.log('S11 issues:',await issues(p));await h.shot(p,'step11');
await b.close()})();
