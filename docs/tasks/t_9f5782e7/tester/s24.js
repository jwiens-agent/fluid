const h=require('./h');
(async()=>{const {b,p}=await h.start();
const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:/Open file/}).click()]);await fc.setFiles('/root/pw/saved.json');await p.waitForTimeout(600);
await h.view(p,'Airside');await h.calc(p);
const t=await h.txt(p);console.log(t.split('\n').find(l=>/Calculated|error|invalid/.test(l)&&l.length<100));
await p.getByRole('tab',{name:'Issues'}).click();console.log((await h.insp(p)).slice(0,600));
console.log((await p.locator('.react-flow__node').allInnerTexts()).map(x=>x.replace(/\n/g,' | ')));
await h.shot(p,'step24');await b.close()})();
