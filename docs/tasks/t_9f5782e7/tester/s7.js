const h=require('./h');
const sf=async(p,label,val)=>{const f=p.getByLabel(label);await f.click();await f.press('Control+a');await f.type(String(val));await f.press('Enter');await p.waitForTimeout(300)};
const issues=async p=>{await p.getByRole('tab',{name:'Issues'}).click();await p.waitForTimeout(300);const t=await h.insp(p);await p.getByRole('tab',{name:'Inspector'}).click();return t};
const ci=async p=>{await h.calc(p);const s=await h.status(p);return s};
(async()=>{const {b,p}=await h.start();
// STEP 7
await h.open(p,'schema/examples/v3/valid/rc-v1-series-pair.json');await h.view(p,'Airside');await h.calc(p);
console.log('S7 status',await h.status(p));console.log('S7 issues:',await issues(p));
let t=await h.txt(p);console.log('S7 room lines',t.split('\n').filter(l=>/lb\/hr|CFM| → /.test(l)).slice(0,14).join(' ; '));
await h.shot(p,'step07');
await h.node(p,'Room');
console.log('S7 clicked first Room insp:\n'+(await h.insp(p)).slice(0,900));
await b.close()})();
