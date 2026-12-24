import { chromium } from 'playwright';
const base='http://127.0.0.1:5199';
const user={id:'u1',email:'alex@example.com',name:'Alex'};
const poll={id:'p1',question:'Best mango?',options:[{label:'Himsagor'},{label:'Langra'}],share_code:'123456',created_at:new Date().toISOString(),user_id:'u1'};
let delayPolls=true;
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:393,height:852}});
await page.route('**/api/**', async route=>{
  const url=new URL(route.request().url());
  const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(url.pathname.endsWith('/bootstrap')) return json({state:'ok',user});
  if(url.pathname.endsWith('/auth/get-session')) return json({user});
  if(url.pathname.endsWith('/profile')) return json({profile:{id:'u1',user_id:'u1',name:'Alex',email:user.email,profileSetupCompleted:true}});
  if(url.pathname.endsWith('/resources')){
    const table=url.searchParams.get('table');
    if(table==='polls'){
      if(route.request().method()==='POST') return json({rows:[poll]});
      if(delayPolls) await new Promise(r=>setTimeout(r,2500));
      return json({rows:[poll]});
    }
    if(table==='poll_votes') return json({rows:[]});
    return json({rows:[]});
  }
  if(url.pathname.endsWith('/rpc')) return json({result:1});
  return json({});
});
await page.goto(base+'/tools/quick-poll',{waitUntil:'domcontentloaded'});
await page.getByText('Loading polls…').waitFor({timeout:15000});
await page.screenshot({path:'evidence/dec24-poll-minor/my-polls-loading-393.png'});
delayPolls=false;
await page.getByText('Best mango?').waitFor({timeout:15000});
await page.screenshot({path:'evidence/dec24-poll-minor/my-polls-loaded-393.png'});
// Create -> live screen -> Vote tab must navigate to voting
await page.getByRole('button',{name:/Create Poll/}).first().click();
await page.getByPlaceholder('What do you want to ask?').fill('Best mango?');
const opts=page.locator('input[placeholder^="Option"]');
console.log('option inputs',await opts.count());
if(await opts.count()>=2){await opts.nth(0).fill('Himsagor');await opts.nth(1).fill('Langra');}
await page.screenshot({path:'evidence/dec24-poll-minor/create-393.png'});
const createBtn=page.locator('button.h-11.w-full').first();
await createBtn.click();
await page.getByText('Poll is Live!').waitFor({timeout:15000});
await page.screenshot({path:'evidence/dec24-poll-minor/poll-live-393.png'});
await page.getByRole('button',{name:'Vote',exact:true}).click();
await page.waitForTimeout(800);
const body=await page.locator('body').innerText();
console.log(body.slice(0,600));
await page.screenshot({path:'evidence/dec24-poll-minor/vote-after-live-393.png'});
await browser.close();
