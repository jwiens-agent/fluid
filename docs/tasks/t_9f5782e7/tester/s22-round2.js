const h=require('./h');
const sf=async(p,label,val)=>{const f=p.getByLabel(label);await f.click();await f.press('Control+a');await f.type(String(val));await f.press('Enter');await p.waitForTimeout(300)};
const issues=async p=>{await p.getByRole('tab',{name:'Issues'}).click();await p.waitForTimeout(300);const t=await h.insp(p);await p.getByRole('tab',{name:'Inspector'}).click();return t.replace('React Flow\nInspector\nJSON\nIssues\n','')};
const st=async p=>{const t=await h.txt(p);return t.split('\n').find(l=>/Calculated|invalid|Not calc|error/i.test(l)&&l.length<120)};
const cards=async p=>{const n=await p.locator('.react-flow__node').allInnerTexts();return n.map(x=>x.replace(/\n/g,' | '))};
const res=async p=>{const t=await h.insp(p);return t.slice(t.indexOf('Results'))};
(async()=>{const {b,p}=await h.start();
await h.open(p,'schema/examples/v3/valid/water-only.json');
await h.node(p,'C1');await p.getByLabel('Coil type').selectOption({label:'Air side'});await p.waitForTimeout(400);
await h.view(p,'Airside');
const bb=await h.loc(p,'C1').boundingBox();const z=bb.width/80;const cx=bb.x+bb.width/2,cy=bb.y+bb.height/2,sq=20*z;
console.log('zoom',z,'centre',cx,cy,'C1 class',await h.loc(p,'C1').getAttribute('class'));
await h.shot(p,'step19a');
// S19 place room
await p.getByRole('button',{name:'Room',exact:true}).click();
await p.mouse.click(cx+14*sq,cy);await p.waitForTimeout(500);
console.log('S19 cards',await cards(p));
console.log('S19 insp',(await h.insp(p)).replace(/\n/g,' | ').slice(0,300));
await p.locator('select',{has:p.locator('option[value=heating]')}).first().selectOption('heating');
await sf(p,/Sensible load/,20000);await sf(p,/Room setpoint/,70);
console.log('S19 values',await p.locator('input').evaluateAll(e=>e.map(x=>x.id+'='+x.value).filter(x=>/sens|load|setp/i.test(x)||true).join(' ; ')));
await h.shot(p,'step19b');
// S20 duct tool
await p.getByRole('button',{name:'Duct',exact:true}).click();
const mk=async(id,port)=>{const r=await h.loc(p,id).locator('.port-dot.'+port).boundingBox();return [r.x+r.width/2,r.y+r.height/2]};
const bbC=await h.loc(p,'C1').boundingBox();
let [x1,y1]=await mk('C1','out');await p.mouse.click(x1,y1);await p.waitForTimeout(200);
let [x2,y2]=await mk('R1','in');await p.mouse.click(x2,y2);await p.waitForTimeout(400);
let [x3,y3]=await mk('R1','out');await p.mouse.click(x3,y3);await p.waitForTimeout(200);
for(const [gx,gy] of [[16,5],[-4,5],[-4,0]]){await p.mouse.click(cx+gx*sq,cy+gy*sq);await p.waitForTimeout(200)}
let [x4,y4]=await mk('C1','in');await p.mouse.click(x4,y4);await p.waitForTimeout(400);
await h.shot(p,'step20a');
await p.keyboard.press('Escape');await p.waitForTimeout(300);
await p.getByText('JSON',{exact:true}).click();await p.waitForTimeout(300);
const js=await p.locator('pre,textarea,.json').first().innerText();const o=JSON.parse(js);
console.log('S20 rooms',JSON.stringify(o.rooms.map(r=>r.id)),'ducts',JSON.stringify(o.ducts));
await h.shot(p,'step20b');
await p.getByRole('tab',{name:'Inspector'}).click();
await p.getByRole('tab',{name:'Inspector'}).click();
await h.calc(p);
const names=async()=>JSON.stringify(await p.locator('.react-flow__node').evaluateAll(n=>n.map(x=>x.dataset.id)));
const pipes=async()=>JSON.stringify(await p.locator('[data-pipe-id]').evaluateAll(n=>[...new Set(n.map(x=>x.dataset.pipeId))]));
// S22
await p.getByRole('button',{name:'Room',exact:true}).click();await p.mouse.click(cx+14*sq,cy+8*sq);await p.waitForTimeout(400);
console.log('S22 airside after adding room',await names());
await p.keyboard.press('Escape');
await h.view(p,'Water');console.log('S22 water nodes',await names());
await p.mouse.click(900,700);await p.waitForTimeout(300);
await p.keyboard.press('Control+z');await p.waitForTimeout(400);
await h.view(p,'Airside');console.log('S22 after Water Ctrl+Z, airside nodes',await names());
await p.keyboard.press('Control+Shift+z');await p.waitForTimeout(400);console.log('S22 after redo',await names());await h.node(p,'R2');await p.keyboard.press('Delete');await p.waitForTimeout(500);console.log('S22 after R2 delete',await names());
// S22 control: Ctrl+Z again would remove R2 in Airside (to compare): skip
// S23
await h.node(p,'C1');await p.keyboard.press('Delete');await p.waitForTimeout(500);
console.log('S23 airside after Delete',await names(),'pipes/ducts',await pipes());
await h.shot(p,'step23a');
await h.view(p,'Water');console.log('S23 water nodes',await names(),await pipes());await h.shot(p,'step23b');
await p.keyboard.press('Control+z');await p.waitForTimeout(500);
console.log('S23 after Ctrl+Z water',await names(),await pipes());
await h.view(p,'Airside');console.log('S23 airside',await names(),await pipes());
// S24
await h.calc(p);
const [dl]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Save to file'}).click()]);
console.log('download name',dl.suggestedFilename());await dl.saveAs('/root/pw/saved.json');
await p.getByRole('button',{name:'New drawing'}).click();await p.waitForTimeout(500);console.log('after New',await names());
const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:/Open file/}).click()]);await fc.setFiles('/root/pw/saved.json');await p.waitForTimeout(600);
await h.calc(p);console.log('S24 airside cards',(await p.locator('.react-flow__node').allInnerTexts()).map(x=>x.replace(/\n/g,' | ')));
await b.close()})();
