import { chromium } from 'playwright';
const css = `*{box-sizing:border-box;font-family:Inter,system-ui,sans-serif}body{margin:0;background:#0f1110;color:#f5f5f4}.wrap{padding:20px 16px 96px}.h{font-size:28px;font-weight:700}.sub{color:#a3a3a3;font-size:14px;margin:4px 0 18px}.chips{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}.chip,.card{background:#171918;border:1px solid #2a2d2b}.chip{height:44px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:14px}.card{border-radius:24px;padding:16px;margin-top:16px}.title{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:650}.dot{width:10px;height:10px;border-radius:50%;background:#22c55e}.badge{margin-left:auto;background:rgba(34,197,94,.14);color:#4ade80;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700}.week{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-top:16px}.day{background:#222524;border-radius:16px;min-height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center}.day.today{background:#15803d;color:white}.day small{font-size:11px;text-transform:uppercase;color:#a3a3a3}.day.today small{color:#dcfce7}.day b{font-size:16px}.row{display:flex;align-items:center;gap:12px;min-height:44px;border-bottom:1px solid #2a2d2b}.row:last-child{border:0}.bar{width:3px;height:32px;border-radius:99px;background:#22c55e}.time{width:104px;color:#a3a3a3;font-size:13px}.name{flex:1;font-weight:550}.meta{color:#a3a3a3;font-size:13px}.fab{position:fixed;right:20px;bottom:24px;width:56px;height:56px;border-radius:50%;background:#15803d;color:white;display:grid;place-items:center;font-size:30px;box-shadow:0 10px 24px rgba(21,128,61,.35)}.actions{position:fixed;right:24px;bottom:92px;display:grid;gap:10px}.action{background:#171918;border:1px solid #2a2d2b;border-radius:999px;padding:11px 16px;font-weight:600}.field{margin-top:14px}.label{font-size:12px;color:#a3a3a3;margin-bottom:6px}.input{height:44px;border:1px solid #2a2d2b;background:#101211;border-radius:12px;display:flex;align-items:center;padding:0 12px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.pills{display:flex;gap:6px;flex-wrap:wrap}.pill{height:44px;border-radius:999px;background:#222524;display:flex;align-items:center;padding:0 12px;font-size:12px;font-weight:650}.pill.on{background:#15803d;color:white}.colors{display:flex;gap:8px}.color{width:44px;height:44px;border-radius:50%}.attach{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}.attach div{height:44px;border:1px solid #2a2d2b;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:650}.save{height:48px;background:#15803d;color:white;border-radius:14px;display:flex;align-items:center;justify-content:center;font-weight:700;margin-top:18px}`;
const overview = `<div class=wrap><div class=h>Good evening, Karn</div><div class=sub>Thursday, 25 December · 3 classes today · 2 pending</div>
<div class=chips><div class=chip>Timetable</div><div class=chip>Agenda</div><div class=chip>Calendar</div></div>
<section class=card><div class=title><span class=dot></span>Weekly report<span class=badge>18 classes · 5 pending</span></div><div class=week>
${[['Sun',21,0],['Mon',22,3],['Tue',23,3],['Wed',24,3],['Thu',25,4],['Fri',26,3],['Sat',27,2]].map(([d,n,c])=>`<div class="day ${d==='Thu'?'today':''}"><small>${d}</small><b>${n}</b><small>${c||'-'}</small></div>`).join('')}</div></section>
<section class=card><div class=title>Today<span class=badge>2 pending</span></div>
<div class=row><span class=dot></span><span class=name>Finance assignment</span><span class=meta>9:00 PM</span></div>
<div class=row><span class=dot style="background:#2563eb"></span><span class=name>Exam revision</span><span class=meta>10:30 PM</span></div></section>
<section class=card><div class=title>Tomorrow<span class=badge>1 pending</span></div><div class=row><span class=dot style="background:#ea580c"></span><span class=name>Banking homework</span></div></section>
<section class=card><div class=title>Daily schedule<span class=badge>Show more</span></div>
<div class=row><span class=bar></span><span class=time>9:00 - 10:30 AM</span><span class=name>Assurance Services</span><span class=meta>R-204</span></div>
<div class=row><span class=bar style="background:#2563eb"></span><span class=time>11:00 AM - 12:30 PM</span><span class=name>Financial Markets</span><span class=meta>R-301</span></div>
<div class=row><span class=bar style="background:#7c3aed"></span><span class=time>2:00 - 3:30 PM</span><span class=name>Bank Management</span><span class=meta>R-105</span></div></section></div>
<div class=actions><div class=action>Reminder</div><div class=action>Exam</div><div class=action>Homework</div></div><div class=fab>+</div>`;
const form = `<div class=wrap><div class=h>Add Exam</div><div class=sub>Finance · Thursday, 25 December</div>
<div class=field><div class=input style="font-size:18px">Midterm exam</div></div>
<div class=grid2><div class=field><div class=label>Category</div><div class=input>Written</div></div>
<div class=field><div class=label>Duration (min)</div><div class=input>90</div></div></div>
<div class=field><div class=label>Remind me</div><div class=pills><span class=pill>Off</span><span class=pill>At time</span><span class="pill on">15 min before</span><span class=pill>1 hour before</span><span class=pill>1 day before</span></div></div>
<div class=field><div class=label>Color</div><div class=colors>${['#15803d','#2563eb','#7c3aed','#db2777','#ea580c','#ca8a04'].map(c=>`<span class=color style="background:${c}"></span>`).join('')}</div></div>
<div class=field><div class=label>Subtasks</div><div class=row><span class=name>Revise chapter 4</span></div><div class=row><span class=name>Practice past questions</span></div><div class=input>Add subtask</div></div>
<div class=field><div class=label>Attachments</div><div class=attach><div>PDF</div><div>Photo</div><div>Camera</div></div></div>
<div class=save>Save</div></div>`;
const browser = await chromium.launch();
for (const [name, body] of [['overview-dark-393', overview], ['exam-form-dark-393', form]]) {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
  await page.setContent(`<style>${css}</style>${body}`);
  await page.screenshot({ path: `evidence/planner-phase1-2-dec25/${name}.png`, fullPage: name.startsWith('overview') });
  await page.close();
}
await browser.close();
console.log('screenshots done');
