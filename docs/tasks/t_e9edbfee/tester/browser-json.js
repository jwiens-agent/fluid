const { chromium } = require('playwright');
(async()=>{
 const b = await chromium.launch(); const p = await (await b.newContext({viewport:{width:1300,height:800}})).newPage();
 await p.goto('http://localhost:5173'); await p.waitForTimeout(800);
 const cv=await p.locator('[data-testid=canvas]').boundingBox();
 const place=async(n,x,y)=>{await p.click(`nav.palette >> text=${n}`);await p.mouse.move(x,y,{steps:3});await p.mouse.click(x,y);await p.waitForTimeout(200)};
 await place('Boiler',cv.x+150,cv.y+150);
 await p.click('.prefs-button'); await p.click('[role=dialog] [aria-label="Same side"]'); await p.click('[role=dialog] >> text=Close');
 await place('Chiller',cv.x+350,cv.y+150);
 await p.click('[role=tab]:has-text("JSON")'); await p.waitForTimeout(300);
 const t=await p.evaluate(()=>document.querySelector('[role=tabpanel]').innerText);
 require('fs').writeFileSync('/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_e9edbfee/docs/tasks/t_e9edbfee/tester/document-json.txt',t);
 console.log(t.slice(0,1500)); await b.close();
})();
