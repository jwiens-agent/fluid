const { chromium } = require('playwright-core');
const fs=require('fs');
const FIX='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a272af06/schema/examples/v2/valid/';
const URL='http://127.0.0.1:15173/';
const res=[]; const rec=(n,ok,d='')=>{res.push(ok);console.log((ok?'PASS ':'FAIL ')+n+(d?'  '+d:''))};
(async()=>{
 const b=await chromium.launch({executablePath:'/opt/playwright/chromium-1255/chrome-linux-arm64/chrome',args:['--no-sandbox']});
 const p=await b.newPage({viewport:{width:1400,height:900}});
 await p.goto(URL);
 const s=JSON.stringify(JSON.parse(fs.readFileSync(FIX+'ac5-bent.json','utf8')));
 await p.evaluate(s=>localStorage.setItem('fluid.drawing.v2',s),s);
 await p.reload(); await p.waitForSelector('.react-flow__node');
 const ls=()=>p.evaluate(()=>localStorage.getItem('fluid.drawing.v2'));
 const json=async()=>{await p.getByRole('tab',{name:'JSON'}).click();let t=await p.locator('[role=tabpanel]').innerText();await p.getByRole('tab',{name:'Inspector'}).click();return JSON.parse(t.slice(t.indexOf('{')))};
 // edit load
 await p.locator('.react-flow__node').filter({hasText:'Coil 1'}).first().click();
 const inp=p.locator('[data-testid="inspector-C1.load_btu_hr"], [aria-label="inspector-C1.load_btu_hr"]').first();
 const load=p.locator('[role=tabpanel] input').nth(1);
 await load.fill('61000'); await p.waitForTimeout(800);
 const st=await ls(); const jd=await json();
 rec('C1 after edit, storage == compact JSON view',st===JSON.stringify(jd));
 rec('D1 JSON view reflects edit live',jd.components.find(c=>c.id==='C1').parameters.load_btu_hr===61000 || JSON.stringify(jd).includes('61000'));
 await p.reload(); await p.waitForSelector('.react-flow__node'); await p.waitForTimeout(800);
 rec('C1 reload shows same drawing, stored string unchanged',(await ls())===st && JSON.stringify(await json())===st);
 // invalid value not committed
 await p.locator('.react-flow__node').filter({hasText:'Coil 1'}).first().click();
 await p.locator('[role=tabpanel] input').nth(1).fill('abc'); await p.waitForTimeout(800);
 rec('Inspector invalid value not committed',(await ls())===st);
 // palette add updates JSON immediately
 await p.getByRole('button',{name:'Boiler'}).click(); await p.waitForTimeout(100);
 const j2=await json(); rec('D1 palette Boiler add appears in JSON at once',j2.components.length===5,'components='+j2.components.length);
 // Calculate: request body check with mocked engine
 let body=null;
 await p.route('**/api/v1/calculate',async r=>{body=r.request().postDataJSON();await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'ok',results:{},errors:[],warnings:[]})})});
 await p.evaluate(s=>localStorage.setItem('fluid.drawing.v2',s),s); await p.reload(); await p.waitForSelector('.react-flow__node');
 await p.getByRole('button',{name:'Calculate'}).click(); await p.waitForTimeout(600);
 rec('B7(mock) Calculate posts the v2 doc',body&&body.version===2&&body.pipes.length===8,JSON.stringify(body).slice(0,80));
 // real engine attempt
 await p.unroute('**/api/v1/calculate');
 await p.getByRole('button',{name:'Calculate'}).click(); await p.waitForTimeout(1500);
 console.log(' B7 real engine (none running) status text:',(await p.locator('body').innerText()).match(/Engine not reachable[^\n]*|Calculated[^\n]*/)?.[0]);
 await b.close(); console.log('FAILS',res.filter(x=>!x).length,'of',res.length);
})().catch(e=>{console.error(e);process.exit(1)});
