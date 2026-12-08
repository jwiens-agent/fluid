const h=require('./h');
(async()=>{const {b,p}=await h.start();
await h.open(p,'schema/examples/v3/valid/rc-s.json');await h.calc(p);await h.view(p,'Airside');
await h.node(p,'Office');
const f=p.getByLabel(/Sensible load/);
await f.click();await f.press('Control+a');await f.type('30000');await f.press('Enter');await p.waitForTimeout(400);
// click on inspector tab "Inspector" (outside any field)
const tab=p.getByRole('tab',{name:'Inspector'});
console.log('tabcount',await tab.count());
await (await tab.count()?tab:p.getByText('Inspector',{exact:true})).first().click();
console.log('active',await p.evaluate(()=>document.activeElement.tagName+'.'+document.activeElement.className));
await p.keyboard.press('Control+z');await p.waitForTimeout(500);
console.log('after Ctrl+Z value',await p.getByLabel(/Sensible load/).inputValue().catch(e=>'nofield (selection?)'));
await p.getByText('JSON',{exact:true}).click();await p.waitForTimeout(300);
const js=await p.locator('pre,textarea,.json').first().innerText().catch(e=>'?');
console.log(js.match(/"R1"[\s\S]{0,300}/)?.[0]);
await p.keyboard.press('Control+Shift+z');await p.waitForTimeout(400);
const js2=await p.locator('pre,textarea,.json').first().innerText();console.log('redo:',js2.match(/sensible[^,]*,/i)?.[0],(js2.match(/"sensible_load[^,]*/g)||[]));
await b.close()})();
