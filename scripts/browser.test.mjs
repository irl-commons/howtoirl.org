// Browser checks on the built site: every page in site.json at phone and desktop
// width, light and dark, with and without script, in headless Chromium against
// dist/ served with the _headers CSP. Run `npm run build`, then `npm run check:browser`.
// Settings and known problems that are not fixed yet live in browser-checks.json;
// CONTRIBUTING.md explains how to use it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium} from 'playwright-core';
import {serve} from './serve.mjs';
// Pages are served without ".html": phone-setup.html#x at /phone-setup#x, index.html at /.
const address=p=>p.replace(/^index\.html/,'').replace(/\.html(?=#|$)/,'');
const fileOf=pathname=>{const p=pathname.replace(/^\//,'');return !p?'index.html':/\.[a-z0-9]+$/.test(p)?p:`${p}.html`;};

const require=createRequire(import.meta.url);
const axeSource=await readFile(require.resolve('axe-core/axe.min.js'),'utf8');
const config=JSON.parse(await readFile('site.json','utf8'));
const settings=JSON.parse(await readFile('browser-checks.json','utf8'));

const phone={width:390,height:844,phone:true};
const desktop={width:1280,height:800,phone:false};
// "stored" is the theme a visitor picked with the theme button, kept in localStorage.
// Those variants only compare colours with the matching system theme.
const variants=[
 {name:'phone-light',...phone,scheme:'light',js:true},
 {name:'phone-dark',...phone,scheme:'dark',js:true},
 {name:'desktop-light',...desktop,scheme:'light',js:true,colours:true},
 {name:'desktop-dark',...desktop,scheme:'dark',js:true,colours:true},
 {name:'phone-light-nojs',...phone,scheme:'light',js:false},
 {name:'phone-dark-nojs',...phone,scheme:'dark',js:false},
 {name:'desktop-light-nojs',...desktop,scheme:'light',js:false},
 {name:'desktop-dark-nojs',...desktop,scheme:'dark',js:false},
 // WCAG 1.4.10 Reflow: no sideways scroll at 320 CSS pixels.
 {name:'reflow-320',width:320,height:640,phone:true,scheme:'light',js:true},
 {name:'desktop-stored-dark',...desktop,scheme:'light',stored:'dark',js:true,colours:true,only:'colours',same:'desktop-dark'},
 {name:'desktop-stored-light',...desktop,scheme:'dark',stored:'light',js:true,colours:true,only:'colours',same:'desktop-light'},
];
const axeTags=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'];

// Runs in the page, so it only uses DOM APIs.
function inspect({js,colours}){
 const describe=el=>{
  const parts=[];
  for(let e=el;e&&e!==document.documentElement&&parts.length<4;e=e.parentElement){
   if(e.id){parts.unshift(`#${e.id}`);break;}
   parts.unshift(e.tagName.toLowerCase()+[...e.classList].slice(0,2).map(c=>`.${c}`).join(''));
  }
  return parts.join(' > ');
 };
 const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden';};
 const out=[];
 const width=document.documentElement.clientWidth;
 // Sideways scroll: name the outermost elements that stick out on the right and
 // are not inside a box that scrolls or clips them.
 if(document.documentElement.scrollWidth>width+1){
  const clipped=el=>{for(let e=el.parentElement;e&&e!==document.documentElement;e=e.parentElement)if(getComputedStyle(e).overflowX!=='visible')return true;return false;};
  const wide=[...document.body.querySelectorAll('*')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.right>width+1&&!clipped(el);});
  const outer=wide.filter(el=>!wide.some(o=>o!==el&&o.contains(el)));
  const detail=`page is ${document.documentElement.scrollWidth}px wide in a ${width}px viewport`;
  for(const el of outer.slice(0,5))out.push({check:'overflow',target:describe(el),detail:`${detail}; this element ends at ${Math.round(el.getBoundingClientRect().right)}px`});
  if(!outer.length)out.push({check:'overflow',target:'html',detail});
 }
 for(const img of document.images){
  const src=img.getAttribute('src');
  if(!img.hasAttribute('alt'))out.push({check:'image/alt',target:src,detail:`${describe(img)} has no alt attribute`});
  if(!img.hasAttribute('width')||!img.hasAttribute('height'))out.push({check:'image/size',target:src,detail:`${describe(img)} has no width and height attributes, so the layout shifts when it loads`});
  if(img.complete&&img.naturalWidth===0&&img.loading!=='lazy')out.push({check:'image/broken',target:src,detail:`${describe(img)} did not load`});
 }
 // Without script, a visible control must still do something.
 if(!js)for(const el of document.querySelectorAll('button,input:not([type=hidden]),select,textarea')){
  // data-nojs-ok marks a control that is complete without script, such as a checkbox that is only ticked.
  if(!visible(el)||el.matches('button[popovertarget],button[commandfor],[data-nojs-ok]'))continue;
  if(el.form&&el.form.getAttribute('action'))continue;
  const label=(el.getAttribute('aria-label')||el.textContent||el.placeholder||el.name||'').trim().replace(/\s+/g,' ').slice(0,60);
  out.push({check:'nojs/dead-control',target:describe(el),detail:`visible ${el.tagName.toLowerCase()} "${label}" does nothing without script`});
 }
 const props=['color','background-color','background-image','border-top-color','border-bottom-color','outline-color','text-decoration-color','box-shadow','fill','stroke','fill-opacity','opacity','color-scheme'];
 const palette=colours?[document.documentElement,...document.body.querySelectorAll('*')].map(el=>{const s=getComputedStyle(el);return [describe(el),Object.fromEntries(props.map(p=>[p,s.getPropertyValue(p)]))];}):null;
 return {
  findings:out,
  links:[...document.querySelectorAll('a[href]')].map(a=>({href:a.href,from:describe(a)})),
  ids:[...document.querySelectorAll('[id]')].map(e=>e.id).concat([...document.querySelectorAll('a[name]')].map(a=>a.name)),
  palette,
 };
}

async function checkPage(browser,origin,path,variant){
 const findings=[];
 const add=(check,target,detail,impact)=>findings.push({page:path,variant:variant.name,check,target,detail,...(impact?{impact}:{})});
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.phone,hasTouch:variant.phone,deviceScaleFactor:1,colorScheme:variant.scheme,serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',route=>{
  const url=route.request().url();
  // Without script the site's own scripts load as empty files. Neither site uses
  // <noscript> or @media (scripting), so the page is the same as with script
  // switched off, and axe-core can still run (it needs timers).
  if(!variant.js&&url.startsWith(origin+'/')&&new URL(url).pathname.endsWith('.js'))return route.fulfill({status:200,contentType:'text/javascript',body:''});
  if(url.startsWith(origin+'/')||url.startsWith('data:'))return route.continue();
  add('third-party',url,'request to another origin; only first-party resources may load');
  return route.abort();
 });
 if(variant.stored)await context.addInitScript(([key,theme])=>{try{localStorage.setItem(key,theme);}catch{}},[settings.themeStorageKey,variant.stored]);
 const page=await context.newPage();
 const local=text=>text.replaceAll(origin,'');
 // Chrome reports CSP violations (inline handlers, inline styles, other origins) as
 // console errors. Failed loads are reported once, by the response listener.
 page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().startsWith('Failed to load resource'))add('console',local(msg.text()).slice(0,200),local(msg.location().url||''));});
 page.on('pageerror',error=>add('console',local(String(error.message)).slice(0,200),'uncaught exception'));
 page.on('response',response=>{if(response.status()>=400)add('request',local(response.url()),`HTTP ${response.status()}`);});
 const failed=[];
 page.on('requestfailed',request=>{if(request.url().startsWith(origin))failed.push([local(request.url()),request.failure()?.errorText||'failed']);});
 await page.goto(`${origin}/${address(path)}`,{waitUntil:'load'});
 // An old address that site.js forwards to a new page cancels the loads it had started; that is not a failure.
 const forwarded=local(page.url())!==`/${address(path)}`;
 for(const [url,why] of failed)if(!(forwarded&&why==='net::ERR_ABORTED'))add('request',url,why);
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 // Open every fold so that what is inside them is checked too.
 await page.evaluate(()=>{for(const d of document.querySelectorAll('details'))d.open=true;});
 const result=await page.evaluate(inspect,{js:variant.js,colours:!!variant.colours});
 if(variant.only!=='colours'){
  for(const f of result.findings)add(f.check,f.target,f.detail);
  await page.evaluate(axeSource);
  const axe=await page.evaluate(tags=>window.axe.run(document,{runOnly:{type:'tag',values:tags},resultTypes:['violations']}),axeTags);
  for(const v of axe.violations)for(const node of v.nodes)add(`axe/${v.id}`,node.target.join(' '),`${v.help}: ${(node.failureSummary||'').split('\n').slice(1).join(' ').trim().slice(0,200)}`,v.impact);
 }
 await context.close();
 return {findings,links:variant.only?[]:result.links,ids:result.ids,palette:result.palette};
}

// Pages, plus fragment states from browser-checks.json "states": on each listed
// page, every element that matches the selector is also visited as page#id. This
// covers content that only shows when it is the :target.
async function pagesToCheck(){
 const list=[...config.pages];
 for(const [page,selector] of Object.entries(settings.states||{})){
  const html=await readFile(`dist/${page}`,'utf8');
  for(const tag of html.match(/<[a-z]+\b[^>]*>/g)||[])if(matchesSimple(tag,selector))list.push(`${page}#${/\bid="([^"]+)"/.exec(tag)[1]}`);
 }
 return list;
}
// Enough of CSS for "states": tag, classes, [id] and :not(#id), e.g. section.step[id]:not(#start).
function matchesSimple(tag,selector){
 const m=/^([a-z]+)?((?:\.[\w-]+)*)\[id\]((?::not\(#[\w-]+\))*)$/.exec(selector);
 if(!m)throw new Error(`Unsupported state selector (use tag.class[id]:not(#id)): ${selector}`);
 const id=/\bid="([^"]+)"/.exec(tag)?.[1];
 if(!id||(m[1]&&m[1]!==/^<([a-z]+)/.exec(tag)[1]))return false;
 const classes=(/\bclass="([^"]*)"/.exec(tag)?.[1]||'').split(/\s+/);
 if(!m[2].split('.').filter(Boolean).every(c=>classes.includes(c)))return false;
 return ![...m[3].matchAll(/:not\(#([\w-]+)\)/g)].some(n=>n[1]===id);
}

async function pool(items,size,run){
 const results=[];let next=0;
 await Promise.all(Array.from({length:size},async()=>{while(next<items.length){const i=next++;results[i]=await run(items[i]);}}));
 return results;
}

// A baseline entry covers findings with the same page and check, and, when given,
// the same target and one of the listed variants.
function applyBaseline(findings,entries){
 const used=new Set();
 const fresh=findings.filter(f=>{
  const i=entries.findIndex(e=>e.page===f.page&&e.check===f.check&&(e.target===undefined||e.target===f.target)&&(!e.variants||e.variants.includes(f.variant)));
  if(i>=0)used.add(i);
  return i<0;
 });
 return {fresh,stale:entries.filter((_,i)=>!used.has(i))};
}
function group(findings){
 const map=new Map();
 for(const f of findings){
  const k=`${f.page}\n${f.check}\n${f.target}`;
  const {variant,...rest}=f;
  const g=map.get(k)||{...rest,variants:[]};
  if(!g.variants.includes(variant))g.variants.push(variant);
  map.set(k,g);
 }
 return [...map.values()];
}
const show=list=>group(list).map(g=>`${g.page} [${g.variants.join(', ')}] ${g.check}${g.impact?` (${g.impact})`:''}\n  ${g.target}\n  ${g.detail}`).join('\n');

const all=[];
test.before(async()=>{
 const started=Date.now();
 const server=await serve('dist');
 const browser=await chromium.launch();
 let jobs;
 try{
  jobs=(await pagesToCheck()).flatMap(path=>variants.map(variant=>({path,variant})));
  const results=await pool(jobs,Number(process.env.BROWSER_JOBS)||4,({path,variant})=>checkPage(browser,server.origin,path,variant));
  const ids=new Map();const links=[];const palettes=new Map();
  results.forEach((r,i)=>{
   const {path,variant}=jobs[i];
   all.push(...r.findings);
   links.push(...r.links.map(l=>({...l,page:path,variant:variant.name})));
   const file=path.split('#')[0];
   ids.set(file,new Set([...(ids.get(file)||[]),...r.ids]));
   if(r.palette)palettes.set(`${path} ${variant.name}`,r.palette);
  });
  // A theme picked with the theme button must look the same as that system theme.
  for(const {path,variant} of jobs.filter(j=>j.variant.same)){
   const want=palettes.get(`${path} ${variant.same}`),got=palettes.get(`${path} ${variant.name}`);
   if(want.length!==got.length||got.some(([el],i)=>want[i][0]!==el)){all.push({page:path,variant:variant.name,check:'theme/stored',target:'html',detail:`the page has different elements than with ${variant.same}`});continue;}
   const diffs=got.map(([el,style],i)=>[el,Object.keys(style).filter(p=>style[p]!==want[i][1][p]).map(p=>`${p} ${style[p]} instead of ${want[i][1][p]}`)]).filter(([,d])=>d.length);
   for(const [el,d] of diffs.slice(0,5))all.push({page:path,variant:variant.name,check:'theme/stored',target:el,detail:`looks different from ${variant.same}: ${d.join('; ')}`.slice(0,300)});
  }
  // Links and fragments, including those that script adds.
  const status=new Map();
  for(const l of links){
   const url=new URL(l.href);if(url.origin!==server.origin)continue;
   const file=fileOf(url.pathname);
   if(!status.has(url.pathname))status.set(url.pathname,(await fetch(server.origin+url.pathname,{method:'HEAD',redirect:'manual'})).status);
   // A link to an old ".html" address only works through a redirect; links go to the page's own address.
   if(status.get(url.pathname)>=300)all.push({page:l.page,variant:l.variant,check:'link',target:l.from,detail:`${url.pathname} answers HTTP ${status.get(url.pathname)}`});
   const hash=decodeURIComponent(url.hash.slice(1));
   if(hash&&ids.has(file)&&!ids.get(file).has(hash))all.push({page:l.page,variant:l.variant,check:'anchor',target:l.from,detail:`${url.pathname}#${hash} has no element with that id`});
  }
 }finally{await browser.close();await server.close();}
 if(process.env.BROWSER_REPORT)await writeFile(process.env.BROWSER_REPORT,JSON.stringify(group(all),null,1)+'\n');
 console.log(`# ${jobs.length} page loads, ${all.length} findings before the baseline, ${((Date.now()-started)/1000).toFixed(1)} s`);
});

const categories=[
 ['Accessibility: no axe-core violations (WCAG 2.2 A and AA plus best practice: contrast, names, target size, heading order, landmarks)',f=>f.check.startsWith('axe/')],
 ['Layout: no sideways scroll at 320, 390 and 1280 pixels',f=>f.check==='overflow'],
 ['Console: no errors, uncaught exceptions or CSP violations',f=>f.check==='console'],
 ['Requests: every request succeeds and stays first-party',f=>f.check==='request'||f.check==='third-party'],
 ['Links and fragments in the rendered page resolve',f=>f.check==='link'||f.check==='anchor'],
 ['Images have alt text, width and height, and load',f=>f.check.startsWith('image/')],
 ['Without script, no visible control depends on script',f=>f.check.startsWith('nojs/')],
 ['A theme picked with the theme button matches the system theme',f=>f.check.startsWith('theme/')],
];
for(const [name,match] of categories)test(name,()=>{
 const {fresh}=applyBaseline(all.filter(match),settings.baseline||[]);
 assert.equal(fresh.length,0,`New findings. Fix them, or list them in browser-checks.json "baseline" with a reason:\n${show(fresh)}`);
});
test('Every baseline entry in browser-checks.json still matches a finding',()=>{
 const {stale}=applyBaseline(all,settings.baseline||[]);
 assert.equal(stale.length,0,`These look fixed; remove them from browser-checks.json "baseline":\n${JSON.stringify(stale,null,1)}`);
});

test('A saved theme applies before first paint even when the script is slow',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({colorScheme:'light'});
  page.setDefaultTimeout(5000);
  await page.addInitScript(key=>{
   localStorage.setItem(key,'dark');
   const observer=new MutationObserver(()=>{
    if(document.documentElement?.dataset.theme==='dark'){
     performance.mark('saved-theme-applied');
     observer.disconnect();
    }
   });
   observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-theme']});
  },settings.themeStorageKey);
  await page.route('**/assets/*.js',async route=>{
   await new Promise(resolve=>setTimeout(resolve,350));
   await route.continue();
  });
  await page.goto(server.origin);
  await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0);
  const {applied,paint}=await page.evaluate(()=>({
   applied:performance.getEntriesByName('saved-theme-applied')[0]?.startTime,
   paint:performance.getEntriesByName('first-contentful-paint')[0].startTime,
  }));
  assert.ok(applied>0&&applied<=paint,`Theme applied at ${applied} ms, first contentful paint at ${paint} ms`);
 }finally{await browser.close();await server.close();}
});

test('Switching themes keeps the same illustrations in place on cards and guide headings',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({colorScheme:'light',reducedMotion:'reduce'});
  const art=()=>page.locator('main img:visible').evaluateAll(async images=>{
   await document.fonts.ready;
   return Promise.all(images.map(async img=>{
    // Include lazy drawings in sections beyond the viewport.
    img.loading='eager';
    await img.decode();
    const {x,y,width,height}=img.getBoundingClientRect();
    return {src:img.getAttribute('src'),x,y,width,height};
   }));
  });
  for(const [path,count] of [['/',5],['/one-phone',1],['/second-network',1],['/more',3],['/data-plans',10]]){
   await page.goto(server.origin+path);
   const day=await art();
   assert.equal(day.length,count,path);
   await page.getByRole('button',{name:'Switch to dark theme'}).click();
   assert.deepEqual(await art(),day.map(image=>({...image,src:image.src.replace('.webp','-night.webp')})),path);
   await page.getByRole('button',{name:'Switch to light theme'}).click();
  }
 }finally{await browser.close();await server.close();}
});

test('Help ranks matching tips and guides, supports app filters and restores editorial order',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(4000);
  await page.goto(server.origin+'/help#guides');
  const input=page.locator('#gq');
  const first=page.locator('#g-own + ul .gi:visible a.tt').first();
  await input.fill('Can chat hear me on BRB?');
  assert.equal(await first.getAttribute('href'),'/hybrid#break');
  await input.fill('I stopped my phone. Am I still live?');
  assert.equal(await first.getAttribute('href'),'/hybrid#ending');
  await input.fill('bitra');
  assert.ok(await page.locator('#h-phone-setup').isVisible());
  await input.fill('mobl');
  assert.ok(await page.locator('#h-phone-setup').isVisible());
  await input.fill('Twitch test');
  assert.equal(await first.getAttribute('href'),'/tips/twitch-test-mode');
  await input.fill('no audio');
  assert.equal(await first.getAttribute('href'),'/fix/no-sound-or-alerts');
  await input.fill('zzzzzz');
  assert.ok(await page.locator('#gnone').isVisible());
  await input.fill('');
  assert.equal(await first.getAttribute('href'),'/one-phone');
  await page.selectOption('#f-prod','moblin');
  assert.ok(await page.locator('#h-phone-setup').isVisible());
  assert.equal(await page.locator('#h-hybrid').isVisible(),false);
  await page.reload();
  assert.ok(await page.locator('#h-phone-setup').isVisible());
  assert.equal(await page.locator('#f-prod').inputValue(),'moblin');
 }finally{await browser.close();await server.close();}
});

test('On desktop, guide search stays level with the Help tabs when results run out',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:desktop.width,height:desktop.height}});
  page.setDefaultTimeout(4000);
  await page.goto(server.origin+'/help');
  await page.locator('#t-guides').click();
  await page.locator('#gq').fill('zzzzzz');
  assert.ok(await page.locator('#gnone').isVisible());
  const tabs=await page.locator('.help-rail .tabs').boundingBox();
  const search=await page.locator('#gq').boundingBox();
  assert.equal(search.y,tabs.y);
 }finally{await browser.close();await server.close();}
});

test('Help, Advanced: the drawing passes the page checks with and without script, in both themes',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const setups=variants.filter(v=>!v.only);
  await pool(setups,Number(process.env.BROWSER_JOBS)||4,async({name:label,js,width,height,phone:isMobile,scheme:colorScheme})=>{
   const context=await browser.newContext({viewport:{width,height},isMobile,colorScheme,reducedMotion:'reduce'});
   // Without script the site's script loads empty, as in the sweep above, so that axe-core can run.
   if(!js)await context.route('**/*.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:''}));
   const page=await context.newPage();
   await page.goto(server.origin+'/help'+(js?'#stack=belabox,own-connections:Second%20SIM,mediamtx,own-receiver:My%20box,obs-studio,noalbs-tool,own-tools,pocketchat&adv=1':''));
   if(!js){
    assert.equal(await page.locator('#flow').isVisible(),false,label);
    await page.locator('#adv').check();
   }
   assert.ok(await page.locator('#app-mediamtx').isVisible(),label);
   await page.evaluate(()=>{for(const d of document.querySelectorAll('details'))d.open=true;});
   assert.equal(await page.locator('#flow svg:visible').count(),js?4:3,label);
   const {findings}=await page.evaluate(inspect,{js,colours:false});
   await page.evaluate(axeSource);
   const axe=await page.evaluate(tags=>window.axe.run(document,{runOnly:{type:'tag',values:tags},resultTypes:['violations']}),axeTags);
   assert.deepEqual([...findings,...axe.violations.flatMap(v=>v.nodes.map(n=>`${v.id} ${n.target.join(' ')}`))],[],label);
   await context.close();
  });
 }finally{await browser.close();await server.close();}
});

test('Help, Advanced: your own part keeps its name, and the share link opens the same setup for someone else',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:phone.width,height:phone.height}});
  page.setDefaultTimeout(5000);
  const name='My <b>SRT</b> box, 2';
  const card=p=>p.locator('#mine-grid .card .ct b');
  await page.goto(server.origin+'/help');
  await page.locator('#app-moblin .tog').click();
  await page.locator('#adv').check();
  await page.getByRole('button',{name:'Add my own receiver to my apps'}).click();
  await page.getByLabel('Name it').fill(name);
  assert.deepEqual(await card(page).allInnerTexts(),['Moblin',name]);
  assert.match(await page.locator('#flow-mine .flow-words').innerText(),/My <b>SRT<\/b> box, 2 receives it and passes it on\./);
  await page.locator('#share').click();
  const link=await page.locator('#share-url').inputValue();
  const visitor=await (await browser.newContext()).newPage();
  await visitor.goto(link);
  assert.deepEqual(await card(visitor).allInnerTexts(),['Moblin',name]);
  assert.ok(await visitor.locator('#adv').isChecked());
  assert.equal(await visitor.evaluate(()=>localStorage.length),0,'opening a link saves nothing');
  // The same parts under another name are a different setup, and the card that opens as a dialog can name a part too.
  await page.goto(link.replace('My%20','Her%20'));
  assert.deepEqual(await card(page).allInnerTexts(),['Moblin',name.replace('My','Her')]);
  assert.ok(await page.locator('#shared').isVisible());
  await page.goto(server.origin+'/help');
  await page.locator('#mine-grid [data-open="own-receiver"], [data-id="own-receiver"] .rn').first().click();
  await page.locator('#sheet').getByLabel('Name it').fill('Box');
  await page.keyboard.press('Escape');
  assert.deepEqual(await card(page).allInnerTexts(),['Moblin','Box']);
  await page.locator('#mine-grid').getByLabel('Name it').fill(name);
  // Switched off, the part leaves the page and the link, and comes back with its name.
  await page.locator('#adv').uncheck();
  assert.deepEqual(await card(page).allInnerTexts(),['Moblin']);
  await page.locator('#share').click();
  await page.locator('#share').click();
  assert.equal(new URL(await page.locator('#share-url').inputValue()).hash,'#stack=moblin');
  await page.reload();
  assert.equal(await page.locator('#flow').isVisible(),false);
  await page.locator('#adv').check();
  assert.deepEqual(await card(page).allInnerTexts(),['Moblin',name]);
  await page.locator('#clear').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('howtoirl.ownnames')),null);
 }finally{await browser.close();await server.close();}
});

test('Fix search works by keyboard, dismisses results and opens the selected guide',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:phone.width,height:phone.height}});
  page.setDefaultTimeout(5000);
  await page.goto(server.origin+'/fix');
  const input=page.getByRole('searchbox');
  const results=page.locator('#guide-results');
  await page.keyboard.press('/');
  assert.equal(await input.evaluate(el=>document.activeElement===el),true);
  await input.fill('GoPro has video but no audio');
  assert.equal(await results.locator('a').first().getAttribute('href'),'/action-camera#usb-or-wifi');
  await input.fill('audio');
  await input.press('ArrowDown');
  assert.equal(await results.locator('a:focus').getAttribute('href'),'/fix/no-sound-or-alerts');
  await page.keyboard.press('Escape');
  assert.equal(await results.isVisible(),false);
  assert.equal(await input.evaluate(el=>document.activeElement===el),true);
  await input.fill('zzzzzz');
  assert.match(await results.innerText(),/No matches/);
  await input.fill('frozen');
  await input.press('Enter');
  await page.waitForURL(server.origin+'/fix/picture-frozen');
 }finally{await browser.close();await server.close();}
});

test('The frozen picture question sits with its answers before the optional walkthrough',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  for(const viewport of [{width:320,height:640},{width:1280,height:800}]){
   await page.setViewportSize(viewport);
   await page.goto(server.origin+'/fix/picture-frozen');
   await page.evaluate(()=>document.fonts.ready.then(()=>true));
   const title=await page.locator('.fix-intro h1').boundingBox();
   const question=await page.locator('.fix-branches > h2').boundingBox();
   const first=await page.locator('.fix-branch').first().boundingBox();
   const second=await page.locator('.fix-branch h3').last().boundingBox();
   const guided=await page.locator('#check').boundingBox();
   assert.ok(first.y-question.y-question.height < question.y-title.y-title.height);
   assert.ok(second.y+second.height<=viewport.height);
   assert.ok(guided.y>=second.y+second.height);
  }
 }finally{await browser.close();await server.close();}
});

test('Guided fixes work with and without script on a small phone',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try {
  for (const javaScriptEnabled of [true,false]) {
   const page=await browser.newPage({javaScriptEnabled, viewport:{width:320,height:640}});
   page.setDefaultTimeout(4000);
   const scenarios=[
    ['fix/picture-frozen',['check','moving','via-hub','hub-frozen'],/bitrate alone/],
    ['fix/no-sound-or-alerts',['check','voice','silent-meter'],/USB webcam/],
    ['fix/live-not-on-platform',['check','missing','direct'],/test mode/],
    ['fix/second-link-idle',['check','listed','zero'],/private test/],
    ['fix/picture-blocky',['check','motion','clears'],/go down one size/],
    ['fix/sound-out-of-sync',['check','constant','two-devices'],/before your hands meet\? Delay the mic/],
    ['fix/stuck-on-brb',['check','arriving','returns'],/switch by hand/],
   ];
   for (const [path,ids,expected] of scenarios) {
    await page.goto(server.origin+'/'+path);
    for(const id of ids) await page.locator('#'+id+' > summary').click();
    const result=page.locator('#'+ids.at(-1)+' > p');
    assert.ok(await result.isVisible(),path);
    assert.match(await result.innerText(),expected);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=320),path);
    if(path==='fix/picture-frozen'){
     await page.locator('#direct > summary').click();
     assert.equal(await result.isVisible(),false);
     assert.match(await page.locator('#direct > p').innerText(),/platform preview/);
    }
   }
   if(javaScriptEnabled){
    await page.goto(server.origin+'/fix/picture-frozen#hub-moving');
    assert.ok(await page.locator('#hub-moving > p').isVisible());
   }
   await page.close();
  }
 }finally{await browser.close();await server.close();}
});

test('On a phone, the home checklist link opens the list above the setup steps',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:phone.width,height:phone.height}});
  page.setDefaultTimeout(5000);
  const list=page.locator('#one-phone-before-you-go-live');
  await page.goto(server.origin+'/one-phone');
  assert.equal(await list.evaluate(el=>el.open),false);
  await page.goto(server.origin);
  await page.locator('a[href="/one-phone#one-phone-before-you-go-live"]').click();
  await list.getByRole('checkbox').first().check();
  assert.equal(await list.evaluate(el=>el.open),true);
  assert.equal(await list.getByRole('progressbar').evaluate(el=>el.value),1);
  await list.locator('summary').click();
  assert.equal(await list.evaluate(el=>el.open),false);
 }finally{await browser.close();await server.close();}
});

test('Go-live ticks persist per answer, then clear from the existing storage key',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(server.origin+'/one-phone');
  const list=page.locator('.golive[data-checklist]');
  const id=await list.getAttribute('data-checklist');
  const first=list.getByRole('checkbox').first();
  await first.check();
  const value=await first.inputValue();
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('howtoirl.golive.v1')||'{}'));
  assert.deepEqual(await stored(),{[id]:[value]});
  await page.goto(server.origin+'/second-network');
  assert.equal(await page.locator('.golive').getByRole('checkbox').first().isChecked(),false);
  await page.goto(server.origin+'/one-phone');
  assert.equal(await first.isChecked(),true);
  assert.match(await list.locator('.golive-count').innerText(),/^1 of \d+ ready$/);
  await list.locator('.golive-clear').click();
  assert.equal(await first.isChecked(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('howtoirl.golive.v1')),null);
  // A tick from the old three-scene list doesn't confirm the new break and sound tests.
  await page.evaluate(()=>localStorage.setItem('howtoirl.golive.v1', JSON.stringify({hybrid:['0','1','5']})));
  await page.goto(server.origin+'/hybrid');
  assert.ok(await list.locator('[value="0"]').isChecked());
  assert.equal(await list.locator('[value="break-sound"]').isChecked(),false);
  assert.equal(await list.locator('[value="restore-sound"]').isChecked(),false);
 }finally{await browser.close();await server.close();}
});

test('Power and Wi-Fi precautions work with and without script on a small phone',async()=>{
 const server=await serve('dist'), browser=await chromium.launch();
 try {
  for(const javaScriptEnabled of [true,false]){
   const page=await browser.newPage({javaScriptEnabled, viewport:{width:320,height:640}});
   page.setDefaultTimeout(4000);
   for(const [path,id,expected] of [
    ['tips/wifi-off-test','wifi-camera',/Leave Wi-Fi on/],
    ['tips/plug-in-before-live','power-unsure',/separate bank/],
   ]){
    await page.goto(server.origin+'/'+path);
    await page.locator('#'+id+' > summary').click();
    const result=page.locator('#'+id+' > p');
    assert.ok(await result.isVisible(),path);
    assert.match(await result.innerText(),expected);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=320),path);
   }
   await page.close();
  }
 }finally{await browser.close();await server.close();}
});
