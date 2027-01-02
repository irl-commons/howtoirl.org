import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {movedUrl,pickPlatform} from '../src/scripts/addresses.ts';
import {countText,fuzzy,guidesHash,parseHash} from '../src/scripts/help-query.ts';
import {parseAdvanced,stackHash} from '../src/scripts/help-advanced.ts';
import {ROOM,flowOf,flowSvg,wrap} from '../src/scripts/stack-flow.ts';
import path from 'node:path';
import {HtmlValidate} from 'html-validate';
import {parse} from 'yaml';
import {pngSize,readCard} from './share-card.mjs';
const root=path.resolve('dist');
const config=JSON.parse(await readFile('site.json','utf8'));
const authored=parse(await readFile('src/pages.yaml','utf8'));
const docs=new Map(await Promise.all(config.pages.map(async name=>[name,await readFile(path.join(root,name),'utf8')])));
const ids=text=>new Set([...text.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
const decode=s=>s.replaceAll('&amp;','&');
// Pages are files x.html served at /x, the home page at /; links use those addresses from the site root, so a page in a
// folder (fix/x.html at /fix/x) works too (shared/addresses.py).
const addr=name=>name==='index.html'?'':name.replace(/\.html$/,'');
const link=name=>'/'+addr(name);
// Answers in a folder: the problem answers are at fix/<id>.
const FIX=['picture-frozen','no-sound-or-alerts','live-not-on-platform','second-link-idle','picture-blocky','sound-out-of-sync','stuck-on-brb'];
// Home shows the first four, Fix all of them.
const HOME_FIX=FIX.slice(0,4);
const answerFile=id=>FIX.includes(id)?`fix/${id}.html`:`${id}.html`;
const fileOf=value=>{const p=value.replace(/^\.?\//,'');return !p?'index.html':/\.[a-z0-9]+$/.test(p)?p:`${p}.html`;};
test('Every page has its canonical URL, metadata, one h1 and unique ids',()=>{
 for(const [name,text] of docs){
  assert.equal((text.match(/<h1\b/g)||[]).length,1,name);
  const all=[...text.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(all).size,all.length,name);
  const url=`https://${config.domain}/${addr(name)}`;
  assert.ok(text.includes(`rel="canonical" href="${url}"`),name);
  assert.ok(text.includes(`property="og:url" content="${url}"`),name);
  assert.ok(!text.includes('name="robots"'),name);
  assert.ok(!text.includes('OpenStreamBox Initiative'),name);
  assert.ok(!text.includes('>Data and standards</a>'),name);
 }
});
test('Every page has complete link preview tags and a current 1200x630 share image',async()=>{
 const share=JSON.parse(await readFile('.generated/share.json','utf8'));
 const unescape=s=>s.replaceAll('&quot;','"').replaceAll('&#x27;',"'").replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
 const seen={'og:title':new Map(),'og:description':new Map()},used=new Set();
 for(const [name,text] of docs){
  const one=(attr,key)=>{
   const found=[...text.matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)">`,'g'))].map(m=>unescape(m[1]));
   assert.equal(found.length,1,`${name}: one ${key}`);assert.ok(found[0].trim(),`${name}: ${key} is empty`);return found[0];
  };
  const url=`https://${config.domain}/${addr(name)}`;
  const lang=/<html lang="([a-z]+)"/.exec(text)[1];
  assert.equal(one('property','og:type'),'website',name);
  assert.equal(one('property','og:site_name'),config.name,name);
  assert.equal(one('property','og:url'),url,name);
  assert.equal(one('property','og:locale'),{en:'en_GB',de:'de_DE'}[lang],name);
  assert.equal(one('property','og:description'),one('name','description'),name);
  for(const key of ['og:title','og:description']){
   const value=one('property',key);assert.ok(!seen[key].has(value),`${name} repeats the ${key} of ${seen[key].get(value)}`);seen[key].set(value,name);
  }
  assert.equal(one('property','og:image:width'),'1200',name);
  assert.equal(one('property','og:image:height'),'630',name);
  assert.equal(one('name','twitter:card'),'summary_large_image',name);
  const alt=one('property','og:image:alt');
  assert.equal(one('name','twitter:image:alt'),alt,name);
  assert.doesNotMatch(alt,/[.?!]: /,name);
  const image=one('property','og:image');
  assert.equal(one('name','twitter:image'),image,name);
  const m=new RegExp(`^https://${config.domain.replaceAll('.','\\.')}/(assets/share/[a-z0-9-]+\\.png)\\?v=([0-9a-f]{10})$`).exec(image);
  assert.ok(m,`${name}: ${image}`);
  const [,file,v]=m;used.add(file);
  assert.equal(share.pages[name],file,name);
  const png=await readFile(`dist/${file}`).catch(()=>assert.fail(`${name}: ${file} is missing; run npm run build`));
  assert.deepEqual(pngSize(png),[1200,630],file);
  assert.equal(readCard(png),share.cards[file].hash,`${file} no longer matches its page; run npm run build`);
  assert.equal(v,share.cards[file].hash.slice(0,10),`${name}: the address of ${file} carries an old hash; build again`);
 }
 for(const file of await readdir('dist/assets/share'))assert.ok(used.has(`assets/share/${file}`),`dist/assets/share/${file} is used by no page`);
 await assert.rejects(stat('public/assets/share'),'share images are build output (dist/assets/share/), not files in public/');
});
test('The homepage preview keeps its river scene and short line separate from the shared site card',async()=>{
 const {cards,pages}=JSON.parse(await readFile('.generated/share.json','utf8'));
 const home=cards[pages['index.html']],site=cards[pages['contact.html']];
 assert.equal(home.icon,'river');
 assert.equal(home.line,'Free setup guides and help when you’re live.');
 assert.equal(site.icon,'mark');
 assert.notEqual(site.line,home.line);
});
test('A link preview changes with its daytime drawing and ignores the night version',async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c',`
import pathlib, sys, tempfile
sys.path.insert(0, 'scripts')
import share
with tempfile.TemporaryDirectory() as tmp:
    share.ROOT = pathlib.Path(tmp)
    art = share.ROOT / 'public/assets/art'
    art.mkdir(parents=True)
    card = dict(kind='page', page='phone.html', title='Phone', line='', icon='phone', url='', category='guide')
    (art / 'phone.webp').write_bytes(b'day')
    first = share.card_hash(card, 'template')
    (art / 'phone-night.webp').write_bytes(b'night')
    assert share.card_hash(card, 'template') == first
    (art / 'phone.webp').write_bytes(b'new drawing')
    assert share.card_hash(card, 'template') != first
`]);
});
test('Local links and fragments resolve',async()=>{
 for(const [name,text] of docs)for(const match of text.matchAll(/(?:href|src)="([^\"]+)"/g)){
  const value=decode(match[1]);if(/^(https?:|mailto:|tel:)/.test(value))continue;
  // From the site root, so the same link works on a page in a folder.
  assert.ok(/^[\/#?]/.test(value)&&!value.startsWith('//'),`${name}: ${value} is relative; links and assets start at the site root`);
  const [file,hash]=value.split('#');const target=file?fileOf(file):name;
  assert.ok(!target.includes('..'),value);
  assert.ok(!/\.html$/.test(file||''),`${name}: ${value} links an old .html address; link the page without .html`);
  await stat(path.join(root,target));
  if(hash&&docs.has(target))assert.ok(ids(docs.get(target)).has(hash),`${name}: ${value}`);
 }
});
test('Strict CSP: one first-party script, no inline executable code or third-party resources',async()=>{
 const scripts=new Set();
 for(const [name,text] of docs){
  assert.ok(!/<style\b|\sstyle=|\son\w+=/i.test(text),name);
  const pageScripts=[...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(pageScripts.length,1,name);
  for(const m of pageScripts){
   assert.match(m[1],/\btype="module"/);
   assert.match(m[1],/\bblocking="render"/);
   assert.equal(m[2].trim(),'');const src=/src="([^"]+)"/.exec(m[1]);assert.ok(src);assert.ok(src[1].startsWith('/assets/'));scripts.add(src[1]);
  }
  assert.ok(!/<(?:img|script|iframe|video|audio)[^>]+src="(?:https?:|\/\/)|<link[^>]+href="(?:https?:|\/\/)(?![^>]*rel="canonical")/i.test(text.replace(/<link rel="(?:canonical|alternate)"[^>]*>/g,'')),name);
 }
 assert.equal(scripts.size,1);
 assert.ok((await readFile('public/_headers','utf8')).includes("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"));
});
test('Page styles load after the shared stylesheet and only where needed',()=>{
 const extra={'links.html':'links-filters','index.html':'hubs','fix.html':'hubs','one-phone.html':'phone','help.html':'help-advanced'};
 for(const [name,text] of docs){
  const styles=[...text.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match=>match[1]);
  const sheet=name.startsWith('fix/')?'fix-detail':extra[name];
  assert.deepEqual(styles.map(file=>/^\/assets\/([\w-]+)\.[\w-]{8}\.css$/.exec(file)?.[1]),sheet?['site',sheet]:['site'],name);
 }
});
test('Every icon reference resolves to a symbol in the local sprite',async()=>{
 const symbols=ids(await readFile('dist/assets/icons.svg','utf8'));
 for(const [name,text] of docs){
  for(const [,icon] of text.matchAll(/<use href="\/assets\/icons.svg#([^"]+)"/g))assert.ok(symbols.has(icon),name+' missing '+icon);
 }
});
test('Every illustrated heading or card has matching day and night images',()=>{
 for(const [name,text] of docs){
  assert.doesNotMatch(text,/<!--art:|class="(?:sec-ill|ill big)"/,name);
  const images=[...text.matchAll(/<img\b[^>]*\bclass="[^"]*\b(?:day|night)-art\b[^"]*"[^>]*>/g)].map(m=>m[0]);
  const day=images.filter(tag=>tag.includes('day-art'));
  const night=images.filter(tag=>tag.includes('night-art'));
  for(const tag of day){
   assert.match(tag,/alt=""/,name);
   assert.match(tag,/loading="lazy"/,name);
   assert.match(tag,/width="\d+" height="\d+"/,name);
  }
  assert.deepEqual(night,day.map(tag=>tag.replace('day-art','night-art').replace('.webp','-night.webp')),name);
 }
});
test('Data entries offer text-field-only edit forms',()=>{
 for(const [name,text] of docs){
  if(['glossary.html','help.html','links.html','standards.html'].includes(name))assert.ok(text.includes('Suggest an edit'),name);
  for(const m of text.matchAll(/href="([^\"]*template=edit-entry.yml[^\"]*)"/g)){
   const url=new URL(decode(m[1]));for(const key of url.searchParams.keys())assert.ok(['template','title','entry','source','changes'].includes(key),key);
  }
 }
});
test('HTML validates',async()=>{
 const validator=new HtmlValidate({extends:['html-validate:recommended'],rules:{'aria-label-misuse':'off','void-style':'off','no-trailing-whitespace':'off','wcag/h32':'off','svg-focusable':'off','long-title':'off','prefer-native-element':'off','no-inline-style':'error','attr-quotes':'off'}});
 for(const [name,text] of docs){const result=await validator.validateString(text,name);assert.ok(result.valid,JSON.stringify(result.results.flatMap(r=>r.messages).slice(0,15)));}
});
test('Sitemap covers the complete page list and schemas retain canonical ids',async()=>{
 const map=await readFile('dist/sitemap.xml','utf8');assert.equal((map.match(/<loc>/g)||[]).length,config.pages.length);
 if(config.domain==='irlcommons.org')for(const repo of ['stream-status','stream-session']){const s=JSON.parse(await readFile(`dist/schemas/${repo}/v0.json`,'utf8'));assert.equal(s.$id,`https://irlcommons.org/schemas/${repo}/v0.json`);}
});

test('Search and naming rendering use explicit names, service evidence and see links', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import sys
sys.path.insert(0, 'shared')
import render as r
w = {'id':'sample', 'term':'Sample', 'also_called':['Synonym'], 'search_terms':['Search only'], 'aliases':['Deprecated only'], 'plain':'A sample.', 'naming':{'label':'Sample label','plural':'Sample labels','case':'sentence','status':'draft','scope':'A setting.','why':'A reason.','translation_note':'A note.','alternatives':[{'term':'Other name','status':'ambiguous','why':'Another meaning.','see':'other'}],'evidence':[{'service':'sample-service','label':'Observed label','support':'context-only','note':'A context source.','url':'https://example.org/source','read_on':'2026-11-15'}]}}
names=r.word_names(w)
assert all(x in names for x in ['Synonym','Search only','Other name','Sample labels'])
assert 'Deprecated only' not in names
target={'id':'other','term':'Other name','plain':'Another meaning.'}
out=r.naming_entry(w,[w,target],[{'id':'sample-service','name':'Sample service'}])
assert 'Where seen' in out and 'Context only' in out and 'Observed label' in out
assert 'Sample service' in out and 'makers' not in out
assert 'Other name usually means Another meaning.' in out
assert 'glossary.html#other' in out
`],{stdio:'pipe'});
});

test('Glossary card links use the word target and accessible name', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import sys
sys.path.insert(0, 'shared')
import render as r
body = '<dl><div class="entry" id="sample"><dt data-word="sample">Sample &amp; word</dt><dd>Meaning.</dd></div></dl>'
out = r.add_permalinks(body)
assert 'href="#sample" aria-label="Link to Sample &amp; word"' in out
assert not r.permalink_problems('sample.html', out)
assert r.add_permalinks(out) == out
`],{stdio:'pipe'});
});

test('Home leads to the phone setup and checklist, followed by fixes, upgrades and further reading',()=>{
 const home=docs.get('index.html').split('<main')[1].split('</main>')[0];
 assert.equal(plain(home.match(/<h1>[\s\S]*?<\/h1>/)[0]),'Start streaming IRL with one phone.');
 assert.deepEqual([...home.matchAll(/<h2 id="([^"]+)"[^>]*>([^<]+)/g)].map(m=>[m[1],m[2]]),
  [['fix','Live and stuck?'],['improve','Improve your setup'],['learn','Learn more']]);
 assert.ok(home.includes('id="start"')&&home.includes('id="grp-start-or-add-something"'));
 assert.ok(!home.includes('class="pager')&&!home.includes('class="steps"'));
 assert.match(home,/<img class="river day-art" src="\/assets\/art\/river\.webp" width="\d+" height="\d+" alt=""/);
 assert.equal([...home.matchAll(/<img src="\/assets\/art\/[^"]+" class="day-art" [^>]+loading="lazy" alt=""/g)].length,4);
 const learn=home.split('<ul id="sims">')[1].split('</ul>')[0];
 assert.deepEqual([...learn.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]),
  ['/cloud','/satellite','/several-cameras','/glossary','/help','/data-plans','/why-bonding','/something-wrong','/protocols','/power','/phone-setup','/action-camera',
   '/stream-settings','/crowds','/chat-and-crew']);
});

test('The homepage and app directory explain what is free before listing products',()=>{
 const home=docs.get('index.html').split('<main')[1].split('</main>')[0];
 const apps=docs.get('links.html').split('<main')[1].split('</main>')[0];
 assert.ok(home.split('<ul class="setup-guides">')[0].includes('Our guides are free. We don’t sell anything.'));
 assert.ok(apps.split('id="apps"')[0].includes('We don’t sell anything. Some apps and services listed here cost money.'));
});

test('Each page explains sales once and links to the open data and source code in the footer',()=>{
 for(const [name,text] of docs){
  const de=text.includes('<html lang="de"');
  const foot=text.slice(text.indexOf('<footer'),text.indexOf('</footer>'));
  assert.equal(text.split(de?'Wir verkaufen nichts':'We don’t sell anything').length-1,1,name);
  assert.match(foot,de?/unabhängig.*keine Affiliate-Links/:/independent.*affiliate links/,name);
  assert.ok(foot.includes('href="https://irlcommons.org/data"'),name);
  assert.ok(foot.includes('href="https://github.com/irl-commons/howtoirl.org"'),name);
 }
});

test('The site\'s own text names no prices', async()=>{
 // No prices until three stewards look after the data (GOVERNANCE.md in irl-commons/irl-commons). This covers content/
 // and src/pages.yaml; descriptions in the data package are changed there.
 const own=['src/pages.yaml',...(await readdir('content',{recursive:true})).filter(f=>/\.(html|yaml)$/.test(f)).map(f=>'content/'+f)];
 assert.ok(own.length>20);
 for(const file of own){
  const price=/.{0,40}(?:(?:[$€£¥]|\b(?:EUR|USD|GBP|CHF))\s?\d|\d\s?(?:[$€£¥]|(?:EUR|USD|GBP|CHF|dollars?|euros?|pounds?)\b)).{0,20}/i.exec(await readFile(file,'utf8'));
  assert.equal(price,null,`${file}: ${price}`);
 }
});

test('Answer blocks are collapsible, with the first one open; step-by-step answers have no folds', ()=>{
 const text=allAnswers();
 const open={'better-picture':[true,false,false,false],'build':[true,true],'receiver':[true,true]};
 for(const m of text.matchAll(/<section class="step result" id="([^"]+)"[\s\S]*?<\/section>/g)){
  const blocks=[...m[0].matchAll(/<details class="block"( open)?>/g)];
  assert.ok(blocks.length>0,m[1]);
  assert.deepEqual(blocks.map(b=>!!b[1]),open[m[1]]||blocks.map((_,i)=>i===0),m[1]);
 }
 const hybrid=answerHtml(text,'hybrid');
 assert.ok(hybrid.startsWith('<section class="step result steps" id="hybrid"')&&!hybrid.includes('<details class="block"'));
});

const answerHtml=(_text,id)=>docs.get(answerFile(id)).match(new RegExp(`<section class="step [a-z ]+" id="${id}"[\\s\\S]*?<\\/section>`))[0];
const answerPages=()=>[...docs].filter(([f,t])=>t.includes('class="wrap page fits-page answer-page"'));
const allAnswers=()=>answerPages().map(([,t])=>t).join('\n');
const plain=(html)=>html.replace(/<span class="vh">Watch out: <\/span>/g,'! ').replace(/<a class="permalink"[^>]*>#<\/a>/g,'').replace(/<[^>]+>/g,'').replaceAll('&nbsp;',' ').replaceAll('&#39;',"'").replaceAll('&quot;','"').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();

test('Desktop and IRL: one opening, five numbered steps, the home/cloud chooser and the scene-control list', ()=>{
 const h=answerHtml(docs.get('index.html'),'hybrid');
 assert.ok(h.includes('<h1 id="hybrid-h">Desktop and IRL in one stream'));
 assert.ok(plain(h).includes('To switch between desktop and IRL without ending your stream, send both to a hub: a server or an OBS instance that lets you switch between different sources. Only the hub goes live on Twitch, YouTube or Kick.'));
 const steps=[...h.matchAll(/<h2 class="num"[^>]*><span class="n" aria-hidden="true">(\d)<\/span><span class="vh">Step \d: <\/span>([^<]+)</g)].map(m=>`${m[1]} ${m[2]}`);
 assert.deepEqual(steps,['1 Pick where the hub runs','2 Set up scenes in the hub','3 Send to the hub from where you are','4 Switch scenes while you are away','5 During the stream']);
 assert.deepEqual([...h.matchAll(/<li class="opt">\s*<h3>([^<]+)/g)].map(m=>m[1]),['On your PC at home','In the cloud']);
 assert.ok(h.includes('href="#hybrid-home"')&&h.includes('id="hybrid-home"')&&h.includes('href="#hybrid-cloud"')&&h.includes('id="hybrid-cloud"'));
 const remote=h.slice(h.indexOf('Switch scenes while you are away'),h.indexOf('During the stream'));
 // The list follows the data, so a release may add or drop an app.
 const tagged=JSON.parse(readFileSync('node_modules/@irl-commons/data/data/services.json','utf8')).services.filter(s=>s.tags.includes('scene-control')).map(s=>s.name).sort();
 const listed=[...remote.matchAll(/<li><a href="[^"]+">([^<]+)<\/a>/g)].map(m=>m[1]);
 assert.deepEqual([...listed].sort(),tagged);
 for(const name of ['Moblin','NOALBS','OBS Blade']) assert.ok(listed.includes(name),name);
 assert.ok(!h.includes('SimpleStreamer')&&!h.includes('NoDrop')&&!/two starts/i.test(h));
 for(const w of ['hub','scene','brb','relay','cloud-obs','drop-protection']) assert.ok(h.includes(`class="gl" href="/glossary#${w}"`),w);
});

test('Watch-out marks: a visually hidden "Watch out:" on every marked line, in all three answers', ()=>{
 const text=allAnswers();
 const want={'hybrid':9,'one-phone':4,'better-picture':5,'second-network':3,'build':1,'several-cameras':2,'cloud':2,'receiver':2,'into-obs':3,'satellite':3};
 for(const [id,n] of Object.entries(want)){
  const h=answerHtml(text,id);
  const marks=[...h.matchAll(/<li class="w">(.*?)<\/li>/g)];
  assert.equal(marks.length,n,id);
  for(const m of marks) assert.ok(m[1].startsWith('<span class="vh">Watch out: </span>'),id);
  assert.ok(/<ul class="picks mix[^"]*">/.test(h),id);
 }
 const all=plain(text);
 for(const line of ['! Keep the stream key secret. Anyone who has it can go live on your channel.',
  '! On YouTube, switch on live streaming a day early. The first time can take up to 24 hours.',
  "! If the mic receiver plugs into your phone's charging port, check that it can pass power through to the phone while you stream.",
  'A power bank, in case your phone runs empty. Plug everything in before you go live. ! Unplug it when the phone gets hot: charging adds heat.',
  '! Coming back: switch to the desktop scene first. Check that viewers see and hear the desk before you stop the phone feed.',
  "! Check that your app or backpack uses the camera's sound. Not all do."])
  assert.ok(all.includes(line),line);
 assert.ok(!all.includes('Every backpack and encoder'));
 for(const [f,t] of docs) assert.ok(!t.includes('class="legend"')&&!/= what to do|= watch out/.test(t),f);
 assert.ok(/\.picks\.mix li\.w::before[^{]*\{[^}]*var\(--caution\)/.test(readFileSync('src/styles/site.css','utf8')));
});

test('One phone: first stream steps, an iPhone/Android switch that works without script, and the data line', ()=>{
 const h=answerHtml(docs.get('index.html'),'one-phone');
 const switcher=h.match(/<div class="seg" role="group" aria-label="Phone" hidden>([\s\S]*?)<\/div>/)[1];
 assert.deepEqual([...switcher.matchAll(/<button type="button" data-platform="([^"]+)" aria-pressed="false">(.*?)<\/button>/g)].map(m=>[m[1],plain(m[2])]),[['ios','iPhone'],['android','Android']]);
 const platform=p=>h.slice(h.indexOf(`<div class="plat" data-platform="${p}">`)).split('</div>')[0];
 const list=p=>[...platform(p).matchAll(/<li><a href="[^"]+">([^<]+)/g)].map(m=>m[1]);
 for(const both of ['Larix Broadcaster','TVU Go']) assert.ok(list('ios').includes(both)&&list('android').includes(both),both);
 for(const [p,example] of [['ios','Moblin'],['android','IRL Pro']]){
  assert.ok(platform(p).includes('class="app-site" href="https://')&&platform(p).includes('>'+example+' website '));
  assert.ok(platform(p).includes('<details class="other-apps">')&&!list(p).includes(example));
 }
 assert.ok(!platform('android').includes('Moblin website')&&!platform('ios').includes('IRL Pro website'));
 assert.ok(!/<div class="plat"[^>]* hidden/.test(h),'both lists show without script');
 assert.ok(plain(h).includes('At 6 Mbit/s, an hour of streaming uses about 2.7 GB.')&&h.includes('href="/data-plans#calculator"'));
 assert.ok(h.includes('href="/phone-setup#private-test"'));
 assert.ok(!h.includes("platforms' own apps")&&!h.includes('carry nothing extra'));
});

test('A standalone camera: the camera checklist, the Moblin note and the side line to several cameras', ()=>{
 const t=plain(answerHtml(docs.get('index.html'),'better-picture'));
 for(const line of ['! A capture adapter draws from the phone, so the phone empties faster.',
  'Hands. Filming, talking and reading chat at once is hard. An action camera, or a phone, on a chest mount keeps your hands free.',
  "On iPhone, a camera that streams over Wi-Fi can send to Moblin's local ingest.",
  'A camera with a USB webcam mode plugs in without one.','Next: to show the camera and your phone together, see several cameras.'])
  assert.ok(t.includes(line),line);
 assert.ok(!/into the hub|through the receiver/i.test(t));
});

test('The platform switch starts on the visitor\'s own phone',()=>{
 assert.equal(pickPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)',['ios','android']),'android');
 assert.equal(pickPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',['ios','android']),'ios');
 assert.equal(pickPlatform('Mozilla/5.0 (Windows NT 10.0)',['ios','android']),'ios');
 // A moved page forwards to the clean address of the page it names.
 assert.equal(movedUrl('index.html','#second-network'),'./#second-network');
 assert.equal(movedUrl('glossary.html',''),'glossary');
 assert.equal(movedUrl('https://evil.example/',''),null);
});

test('setup.yaml checks catch unknown values, untagged homes, stale notes and bad hold_back entries', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import sys, json, pathlib, copy
sys.path.insert(0, 'scripts')
import setup as st
pkg = pathlib.Path('node_modules/@irl-commons/data')
base, found = st.check(pkg)
assert found == [], found
services = json.loads((pkg / 'data/services.json').read_text())['services']
allowed = st.allowed_values(json.loads((pkg / 'schema/json/services.schema.json').read_text()), services)
def run(change):
    s, sv = copy.deepcopy(base), copy.deepcopy(services)
    change(s, sv)
    return ' | '.join(st.problems(s, sv, allowed))
def block(s, aid, title):
    return next(b for a in s['answers'] if a['id'] == aid for b in a['blocks'] if b['title'] == title)
assert 'tags "dslr" is not in IRL Commons' in run(lambda s, sv: block(s, 'better-picture', 'Into your phone')['select'][0].update(tags='dslr'))
apps = lambda s: block(s, 'one-phone', 'Pick a streaming app')
assert 'class "phones" is not in IRL Commons' in run(lambda s, sv: apps(s)['select'][0].update({'class': 'phones'}))
assert 'unknown field "colour"' in run(lambda s, sv: apps(s)['select'][0].update(colour='red'))
assert 'is tagged camera-in, but no block' in run(lambda s, sv: next(x for x in sv if x['id'] == 'speedify')['tags'].append('camera-in'))
assert 'note for "irlplus-cast", which this block no longer selects' in run(lambda s, sv: next(x for x in sv if x['id'] == 'irlplus-cast')['tags'].remove('camera-in'))
assert 'no such service' in run(lambda s, sv: block(s, 'better-picture', 'In a backpack').update(pre='{no-such-app}'))
answer = lambda s, aid: next(a for a in s['answers'] if a['id'] == aid)
assert 'no such service' in run(lambda s, sv: answer(s, 'picture-frozen')['check']['choices']['moving'].update(text='{no-such-app}'))
assert 'back link to #nowhere, which is no answer' in run(lambda s, sv: answer(s, 'build').update(back={'to': 'nowhere', 'label': 'Nowhere'}))
assert 'back is "#more"' in run(lambda s, sv: answer(s, 'build').update(back='#more'))
assert 'jumps to #nowhere' in run(lambda s, sv: block(s, 'hybrid', 'Pick where the hub runs')['choose'][0]['go'].update(href='#nowhere'))
assert 'split by "windows"' in run(lambda s, sv: apps(s).update(split=['ios', 'windows']))
assert 'not in the android list' in run(lambda s, sv: apps(s)['examples'].update(android='moblin'))
assert 'needs a short note' in run(lambda s, sv: apps(s)['notes'].pop('moblin'))
assert 'starts with a watch-out' in run(lambda s, sv: block(s, 'one-phone', 'Connect your channel').update(ordered=True))
assert 'an ordered block lists steps only' in run(lambda s, sv: apps(s).update(ordered=True))
ordered = st.steps_list(['One', '! Careful.', 'Two'], {})
assert '<ol class="picks steps">' in ordered and ordered.count('<li>') == 2 and '</ul></li>' in ordered
assert 'a lead line without services' in run(lambda s, sv: block(s, 'build', 'What you need').update(lead='These:'))
assert 'hold_back: "no-such-app" is no service' in run(lambda s, sv: s.update(hold_back={'no-such-app': 'Gone.'}))
assert 'needs the reason it is held back' in run(lambda s, sv: s.update(hold_back={'moblin': ''}))
assert 'held back in hold_back' in run(lambda s, sv: s.update(hold_back={'obs-irl-source': 'Test.'}))
held = copy.deepcopy(base); held['hold_back'] = {'irlhosting': 'Test.'}
assert all(s['id'] != 'irlhosting' for b in [block(held, 'cloud', 'Cloud hubs')] for s in st.selected(b, st.shown(held, services)))
name = next(s['name'] for s in services if s['id'] == 'irlhosting')
assert name in ''.join(st.answer_pages(base, services).values()) and name not in ''.join(st.answer_pages(held, services).values())
assert 'is tagged scene-control, but no block' in run(lambda s, sv: block(s, 'hybrid', 'Switch scenes while you are away').update(select=[{'id': 'moblin'}], notes={}))
`],{stdio:'pipe'});
});

test('Answers: exactly one back link at the top that names where it goes, no steps or bottom nav', ()=>{
 const text=allAnswers();
 assert.ok(!/class="(?:steps|step-bar|step-nav|back-to)"/.test(text)&&!text.includes('Back to:'));
 const want={'more':['/','All starting points'],'build':['/more','Build or buy'],'ready-made':['/more','Build or buy'],
  'receiver':['/','Back'],'into-obs':['/','Back'],'one-phone':['/help#guides','All guides'],...Object.fromEntries(FIX.map(id=>[id,['/fix','All fixes']]))};
 const found=[...text.matchAll(/<section class="step [a-z ]+" id="([^"]+)"[\s\S]*?<\/section>/g)];
 assert.equal(found.length,answerPages().length);
 for(const m of found){
  const links=[...m[0].matchAll(/<(?:p class="go-back"|div class="answer-toolbar")>\s*<a href="([^"]+)"( data-back="history")?>([\s\S]*?)<\/a>/g)];
  assert.equal(links.length,1,m[1]);
  assert.ok(links[0].index<m[0].indexOf('<h1 '),m[1]);
  const [href,label]=want[m[1]]||['/','All starting points'];
  assert.deepEqual([links[0][1],plain(links[0][3]).replace(/^←\s*/,'')],[href,label],m[1]);
  assert.equal(!!links[0][2],label==='Back',m[1]);
  assert.ok(m[0].includes('Link to send')||m[1]==='more',m[1]);
 }
});


test('Phone setup keeps both warnings in the channel step before testing', ()=>{
 const h=answerHtml(docs.get('index.html'),'one-phone');
 assert.deepEqual([...h.matchAll(/<span class="vh">Step (\d): <\/span>([^<]+)/g)].map(m=>m[1]+' '+m[2]),
   ['1 Pick a streaming app','2 Connect your channel','3 Run a private test']);
 const channel=h.slice(h.indexOf('Connect your channel'),h.indexOf('Run a private test'));
 assert.ok(plain(channel).includes('! Keep the stream key secret.')&&plain(channel).includes('! On YouTube, switch on live streaming a day early.'));
 assert.ok(!/<ol class="picks mix/.test(allAnswers()),'an ordered list never drops its numbers');
 const css=readFileSync('src/styles/site.css','utf8');
 assert.ok(/ol\.picks\.steps[^{]*\{[^}]*list-style: decimal/.test(css));
});

test('Round 4: titles, summaries, steps, lead lines and side lines of the nine answers', ()=>{
 const text=allAnswers();
 const want={
  'second-network':['Add a second network',"Add a second internet connection on a different mobile network, and let your streaming app use both at once. That's called bonding. If one network has a bad moment, your stream can keep going over the other."],
  'more':['Keep the phone going','When heat or an empty battery ends your stream, try these first.'],
  'build':['Build your own backpack','You put the backpack together from parts and run one of these systems on it. You set it up and fix it yourself.'],
  'ready-made':['A ready-made backpack, with support','Ready to use when it arrives. Some fit in a backpack, others mount on the camera. Rentals and warranties depend on the package.'],
  'several-cameras':['Several cameras in one scene','Something has to put the pictures together: an app on the phone, OBS on a PC or server, a hub in the cloud, or a box in your backpack.'],
  'cloud':['Move the hub to the cloud','With the hub on a rented server, your away stream keeps running even if the PC, power or internet at home fails. The hub is OBS on that server, or a hosted service.'],
  'receiver':['A receiver for your bonded stream',"Bonding splits your stream over several connections. A receiver (relay server) is the server that joins it back together before OBS or the platform. Some apps and cloud hubs include one. If yours doesn't, pick one here."],
  'into-obs':['Into OBS','Your app or backpack sends the stream to a receiver (relay server). OBS gets it from there. You go live when you press Start Streaming in OBS.'],
  'satellite':['Add a satellite dish',"Satellite internet works far from cell towers. Use it on its own where there's no mobile signal, or as one more connection where mobile networks are busy."]};
 for(const [id,[title,sum]] of Object.entries(want)){
  const h=answerHtml(text,id);
  assert.equal(plain(h.match(new RegExp(`<h1 id="${id}-h">[\\s\\S]*?<\\/h1>`))[0]),title,id);
  assert.equal(plain(h.match(/<p class="sum">[\s\S]*?<\/p>/)[0]),sum,id);
 }
 const sn=answerHtml(text,'second-network');
 assert.deepEqual([...sn.matchAll(/<span class="vh">Step \d: <\/span>([^<]+)/g)].map(m=>m[1]),['Get a second connection','Bond them','Test it']);
 const helper=sn.slice(sn.indexOf('Or a helper that bonds for your app or adds spare phones:'));
 assert.ok(/^Or a helper[^<]*\n\s*<ul class="picks mix">\s*<li><a /.test(helper),'catalogue list nested under the helper line');
 assert.ok(!sn.includes('class="sims-ref"'));
 const sc=plain(answerHtml(text,'several-cameras'));
 for(const l of ['When your phone app can show those cameras.','When you mix on a computer, at home or on a server.','When the show has to keep running if your PC at home fails.',"When you mix while you're out.",'with a receiver (relay server) for bonded streams, and drop protection.','Desktop and IRL.']) assert.ok(sc.includes(l),l);
 const more=answerHtml(text,'more');
 assert.equal(plain(more.match(/<h2 class="q" id="more-q">[\s\S]*?<\/h2>/)[0]),'Still too hot or too short?');
 assert.ok(plain(more).includes('Still too hot or too short? A backpack carries a small streaming computer, mobile modems and a battery, so the phone no longer does that work. Do you want to build and look after one yourself?'));
 assert.ok(plain(more).includes('Extra cooling Tips from other streamers:')&&!more.includes("I haven't tested")&&!more.includes('Work in progress'));
 assert.equal((more.match(/class="tip-src"/g)||[]).length,5);
 const obs=plain(answerHtml(text,'into-obs'));
 assert.ok(obs.includes('OBS IRL Source or Smooth Media Source (Windows), reconnects on its own.')&&obs.includes('Give one tool control of automatic scene changes for this feed.')&&!obs.includes('Choose something else'));
});

test('The first receiver in a page\'s text names the real term too, as part of its link; only the site\'s own word is underlined', async()=>{
 const real=/<a (?:class="gl" href="\/glossary#relay"|href="\/receiver")><span class="word">receivers?<\/span> \(relay servers?\)<\/a>/g;
 const shows=[...docs].filter(([,h])=>h.includes('relay server)')).map(([f])=>f);
 for(const f of ['into-obs.html','receiver.html','second-network.html','phone-setup.html','protocols.html','something-wrong.html','why-bonding.html','data-plans.html','links.html']) assert.ok(shows.includes(f),f);
 for(const f of shows) assert.equal((docs.get(f).match(real)||[]).length,1,`${f}: once, in the link`);
 // A microphone's receiver is something else, and index lists are no text.
 for(const f of ['one-phone.html','fix.html','help.html','glossary.html','index.html']) assert.ok(!shows.includes(f),f);
 const {execFileSync}=await import('node:child_process');
 const text=(last)=>`<p>A receiver stick for your microphone. The moo RIST receiver. Check the receiver statistics. Enter your ${last}.</p>\n`;
 assert.equal(execFileSync('python3',['-c',"import sys;sys.path.insert(0,'scripts');import real_terms;print(real_terms.add(sys.argv[1],[('relay','Receiver','relay server','relay servers')]),end='')",text('receiver')],{encoding:'utf8'}),
  text('<a class="gl" href="glossary.html#relay"><span class="word">receiver</span> (relay server)</a>'));
 const css=readFileSync('src/styles/site.css','utf8');
 assert.ok(css.includes('a:has(> .word) { text-decoration-line: none;')&&css.includes('a.gl > .word { text-decoration: underline dotted 1.5px; }'));
 // Every glossary link in a text has the dotted line, whether its author thought of it or not.
 for(const f of ['phone-setup.html','something-wrong.html','why-bonding.html','protocols.html','hybrid.html'])
  for(const [tag] of docs.get(f).matchAll(/<a [^>]*href="\/glossary#[^>]*>/g)) assert.ok(tag.includes('class="gl"'),`${f}: ${tag}`);
});
test('Site copy says receiver; relay is the other name beside it, in the glossary and part of product names', ()=>{
 const ok=[/IRLrelays/g,/Moblink relays/g,/self-hosted relay workflows/g,/relay ID/g,/BELABOX Cloud Relay/g,/OpenIRL Relay/g,/Swae Relay/g];
 for(const [f,t] of docs){
  let txt=plain(t.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<(?:[^>"]|"[^"]*")*>/g,' '));
  for(const r of ok) txt=txt.replace(r,'');
  if(f==='glossary.html') txt=txt.replace('Also called: Relay server, Bonding server','');
  else txt=txt.replace('(relay server)','');
  assert.ok(!/relay/i.test(txt),`${f}: ${(txt.match(/.{0,60}relay.{0,30}/i)||[''])[0]}`);
 }
});

const helpMain=()=>{const t=docs.get('help.html');return t.slice(t.indexOf('<main'),t.indexOf('</main>'));};

test('Help: four part boxes, rows A-Z with one best-channel button, toggles and search only with script', ()=>{
 const h=helpMain();
 const boxes=[...h.matchAll(/<section class="part-box" data-st="([a-z]+)"[\s\S]*?<\/section>/g)];
 assert.deepEqual(boxes.map(b=>b[1]),['sender','connections','receiver','tools']);
 assert.deepEqual(boxes.map(b=>plain(b[0].match(/<h2[\s\S]*?<\/h2>/)[0]).replace(/\s*\(?(\d+) apps\)?/,' $1').replace(/ \(and \+\d+ building blocks\)$/,'')),
  boxes.map(b=>{const n=(b[0].match(/<li class="row"/g)||[]).length;return `${{sender:'Camera and sender',connections:'Connections',receiver:'Receiver or cloud',tools:'OBS and tools'}[b[1]]} ${n}`;}));
 for(const b of boxes){
  const names=[...b[0].matchAll(/<span class="rn-n">([^<]+)<\/span>/g)].map(m=>plain(m[1]));
  assert.deepEqual(names,[...names].sort((x,y)=>x.toLowerCase()<y.toLowerCase()?-1:1),b[1]);
  for(const row of b[0].matchAll(/<li class="row"[\s\S]*?<\/li>/g)){
   const r=row[0];
   assert.equal((r.match(/class="rb"/g)||[]).length,1,r.slice(0,80));
   const types=[...r.matchAll(/data-ct="([A-Za-z]+)"/g)].map(m=>m[1]);
   assert.equal(new Set(types).size,types.length,'one link per type');
   const order=['Discord','Forum','Help','Contact','GitHub','Website'];
   assert.deepEqual(types,[...types].sort((x,y)=>order.indexOf(x)-order.indexOf(y)),'Discord, forum, help, contact, then the website');
   if(types.includes('GitHub')) assert.deepEqual(types.filter(t=>t!=='Website'),['GitHub'],'GitHub only when it is the only way');
   assert.ok(/<button type="button" class="tog sm" data-t="[a-z0-9-]+" aria-pressed="false" aria-label="Add [^"]+ to my apps" hidden>\+<\/button>/.test(r));
  }
 }
 assert.ok(/<div class="search" hidden><label class="sbox">[\s\S]*?placeholder="Find your app"/.test(h));
 assert.ok(/<section class="mine" id="my-stack" hidden/.test(h)&&/<div class="filters" hidden>/.test(h));
});

test('Help: My apps bar is Share link, Share, Saved on this device, Clear; no helper wording', ()=>{
 const h=helpMain();
 const bar=plain(h.match(/<div class="mine-bar">[\s\S]*?<\/div><\/section>/)[0].replace(/<input[^>]*>/g,'').replace(/<\/(?:button|span)>/g,' '));
 assert.equal(bar,'Share link Share Saved on this device Clear');
 assert.ok(!/helper/i.test(plain(h.replace(/<[^>]+>/g,' '))));
 const css=readFileSync('src/styles/site.css','utf8');
 assert.ok(/\.myapps \.mine-bar > \.share-wrap > #share, \.myapps \.mine-bar > #nshare \{[^}]*height: 36px;[^}]*line-height: 1;/.test(css),'Share link and Share have one height');
});

test('Help: Guides list the site\'s own pages first, then every IRL Commons guide; old addresses still land', ()=>{
 const h=helpMain();
 const own=h.slice(h.indexOf('id="g-own"'),h.indexOf('id="g-other"'));
 assert.deepEqual([...own.matchAll(/<a class="tt" href="([^"]+)">/g)].map(m=>m[1]),['/one-phone','/second-network','/hybrid','/better-picture',
  '/several-cameras','/cloud','/more','/satellite','/receiver','/into-obs','/build','/ready-made',
  '/fix/live-not-on-platform','/fix/picture-frozen','/fix/no-sound-or-alerts','/fix/second-link-idle','/fix/picture-blocky','/fix/sound-out-of-sync','/fix/stuck-on-brb','/data-plans','/why-bonding',
  '/something-wrong','/protocols','/power','/phone-setup','/action-camera','/stream-settings','/crowds','/chat-and-crew',...Object.entries(authored).filter(([,meta])=>meta.part).map(([name])=>link(name))]);
 for(const m of own.matchAll(/<a class="tt"[^>]*>([^<]+)<\/a><span class="by">([^<]*)</g)) assert.ok(m[2]&&!m[2].toLowerCase().startsWith(m[1].toLowerCase()),m[1]);
 const guides=JSON.parse(readFileSync('node_modules/@irl-commons/data/data/guides.json','utf8')).guides;
 const other=h.slice(h.indexOf('id="g-other"'));
 assert.deepEqual([...other.matchAll(/<li class="gi" id="([^"]+)"/g)].map(m=>m[1]),guides.map(g=>g.id));
 const ids=new Set([...docs.get('help.html').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 for(const a of ['start-here','guides','my-stack','where-to-ask','guides-camera','guides-obs','guides-platform','kind-video','kind-article','kind-docs','for-moblin']) assert.ok(ids.has(a),a);
 assert.ok(/<p class="gcount"><span id="gcount" role="status">All 39 guides<\/span>/.test(h)||/All \d+ guides/.test(h));
});

test('Help and Fix index the same local pages and keep app guide counts accurate',()=>{
 const help=helpMain();
 const own=[...help.matchAll(/<li class="gi" [^>]+data-own=""[^>]*data-c="([^"]*)" data-search="([^"]+)"[^>]*>[\s\S]*?<a class="tt" href="([^"]+)">/g)];
 assert.equal(own.length,help.match(/data-own=""/g).length);
 const fix=docs.get('fix.html');
 for(const [,apps,terms,href] of own) {
  assert.ok(fix.includes('data-search="'+terms+'"><a href="'+href+'">'),href);
  for(const id of apps.split(' ').filter(Boolean)) assert.ok(help.includes('id="for-'+id+'"'),id);
 }
 const coverage=[...help.matchAll(/<li class="gi" [^>]*data-c="([^"]*)"/g)].map(m=>m[1].split(' '));
 for(const [,id,n] of help.matchAll(/data-g="([^"]+)">(\d+) guides?/g)){
  assert.equal(coverage.filter(ids=>ids.includes(id)).length,Number(n),id);
 }
});

test('Help script: typo-tolerant search and the addresses it understands', ()=>{
 const hit=(q,s)=>fuzzy(q,s)>0;
 for(const [q,s] of [['irlpro','IRL Pro irl-pro'],['streamerbot','Streamer.bot streamer-bot'],['moblni','Moblin moblin'],['mobln','Moblin moblin'],['obs studo','OBS Studio obs-studio'],['BELABOX','BELABOX belabox']]) assert.ok(hit(q,s),q);
 for(const [q,s] of [['zzzz','Moblin moblin'],['speedify','OBS Studio obs-studio']]) assert.ok(!hit(q,s),q);
 assert.deepEqual(parseHash('#stack=moblin,irl-pro'),{tab:'help',stack:['moblin','irl-pro'],f:null,open:'',row:''});
 assert.deepEqual(parseHash('#ask-moblin'),{tab:'help',stack:null,f:null,open:'moblin',row:''});
 assert.equal(parseHash('#guides-obs').f.st,'tools');assert.equal(parseHash('#guides-camera').f.st,'sender');assert.equal(parseHash('#guides-platform').f.st,'receiver');
 assert.equal(parseHash('#for-moblin').f.app,'moblin');assert.equal(parseHash('#kind-video').f.k,'video');
 assert.deepEqual(parseHash('#guides?part=obs&kind=video&for=moblin&q=set%20up').f,{src:'',st:'tools',k:'video',app:'moblin',q:'set up'});
 assert.equal(parseHash('#where-to-ask').tab,'help');assert.equal(parseHash('#dimadesu-three-android-apps').row,'dimadesu-three-android-apps');
 assert.equal(guidesHash({src:'',st:'',k:'',app:'moblin',q:''}),'#for-moblin');
 assert.equal(guidesHash({src:'own',st:'',k:'',app:'',q:''}),'#guides?from=own');
 assert.equal(guidesHash({src:'',st:'tools',k:'video',app:'',q:'obs'}),'#guides?part=tools&kind=video&q=obs');
 assert.equal(countText(39,39),'All 39 guides');assert.equal(countText(3,39),'3 of 39 guides');
});

test('Help, Advanced: one switch that works without script; building blocks and three drawn examples wait behind it', ()=>{
 const h=helpMain();
 assert.ok(/<label><input type="checkbox" role="switch" id="adv" data-nojs-ok aria-describedby="adv-n"> Advanced<\/label>/.test(h));
 assert.ok(readFileSync('src/styles/help-advanced.css','utf8').includes('.myapps:not(:has(#adv:checked)) .adv { display: none; }'));
 const receivers=h.match(/<section class="part-box" data-st="receiver"[\s\S]*?<\/section>/)[0];
 const services=JSON.parse(readFileSync('node_modules/@irl-commons/data/data/services.json','utf8')).services;
 assert.deepEqual([...receivers.matchAll(/<li class="row adv" id="app-([a-z0-9-]+)"/g)].map(m=>m[1]).sort(),
  services.filter(s=>s.class==='building-block'&&s.part.includes('receiver')).map(s=>s.id).sort());
 const blocks=receivers.match(/<li class="row adv"/g).length;
 assert.equal(h.match(/<li class="row adv"/g).length,blocks,'building blocks only sit with the receivers');
 assert.ok(receivers.includes(`<span class="bn adv"><span class="vh">(and </span>+${blocks}<span class="vh"> building blocks)</span></span></h2>`));
 // The last row of every box is for a part that isn't in the list. Naming it needs script, so it is hidden without.
 const boxes=[...h.matchAll(/<section class="part-box" data-st="([a-z]+)"[\s\S]*?<\/section>/g)];
 assert.deepEqual(boxes.map(([box,step])=>new RegExp(`<li class="row adv own" data-id="own-${step}"[^>]* hidden><span[^<]*</span>(?:(?!</li>).)*My own or custom(?:(?!</li>).)*</li></ul></section>$`).test(box)),[true,true,true,true]);
 // Every app has a place in the drawing, or an empty one that says it isn't part of it.
 for(const row of h.match(/<li class="row[^>]*>/g)) assert.ok(/ data-fl="(?:camera|send|leg|net|join|hub|mix|plugin|control|steer|chat|platform)?:[a-z ]*"/.test(row),row);
 const flow=h.match(/<section class="flow adv" id="flow"[\s\S]*?<\/details><\/section>/)[0];
 assert.equal(flow.match(/<svg class="line-svg flow-svg" viewBox="0 0 400 \d+" role="img" aria-label="Drawing: [^"]+ The steps follow as a list\.">/g).length,3);
 assert.equal(flow.match(/<\/svg>[\s\S]*?<ol class="flow-words"><li>/g).length,3,'each drawing is followed by the same in words');
});

test('Help, Advanced: the drawing follows what is listed for each app, and says what isn\'t', ()=>{
 const part=(name,kind,links='')=>({name,kind,links:links.split(' ').filter(Boolean)});
 const way=f=>f.nodes.map(n=>n.lines.join(' + '));
 const END='Twitch, YouTube or Kick';
 const phone=part('Phone','send','srtla srt'),spare=part('Spare','leg'),obs=part('OBS','mix','srt rtmp');
 const bonded=flowOf([obs,part('Switcher','control','stats'),spare,part('Receiver','join','srtla srt stats'),phone]);
 assert.deepEqual(way(bonded),['Phone','Spare + Your own connections','Receiver','OBS',END],'the order of the chain, not of the clicks');
 assert.deepEqual([bonded.hops,bonded.strands,bonded.checks],[['','SRTLA','SRT','RTMP'],2,[]]);
 assert.deepEqual(bonded.side,[{lines:['Switcher'],kind:'control',from:2,to:3}]);
 const direct=flowOf([phone]);
 assert.deepEqual([way(direct),direct.hops,direct.strands],[['Phone',END],['RTMP'],0]);
 // Nothing here joins two connections, or takes what the phone sends: the drawing stays plain and says so.
 const plain=flowOf([phone,spare,part('Server','join','srt'),obs]);
 assert.deepEqual([way(plain),plain.hops,plain.strands],[['Phone','Server','OBS',END],['SRT','SRT','RTMP'],0]);
 assert.match(plain.checks.join(),/^Server isn't listed for joining several connections\./);
 // What can go live on a platform can send RTMP to a server too, and RTMP stays RTMP. What nobody lists is a check.
 const old=flowOf([phone,part('Server','join','rtmp'),obs]);
 assert.deepEqual([old.hops,old.strands,old.checks],[['RTMP','RTMP','RTMP'],0,[]]);
 assert.deepEqual(flowOf([part('App','send'),part('Server','join','srt rtmp'),obs]).hops,['RTMP','RTMP','RTMP'],'RTMP stays RTMP');
 assert.match(flowOf([part('Encoder','send','rist'),part('Server','join','srt'),obs]).checks.join(),/^Server is listed for SRT\. Check that Encoder can send that\.$/);
 assert.match(flowOf([phone,spare,part('My box','join'),obs]).checks.join(),/^Check that My box can join several connections into one stream\.$/);
 assert.match(flowOf([phone,spare]).checks.join(),/you need a receiver or a cloud hub/);
 assert.match(flowOf([phone,part('Receiver','join','srtla srt'),obs,part('Switcher','control','stats')]).checks.join(),/^Switcher needs a stats URL\./);
 // Receivers that join a split stream come before those that can't, whatever was added first.
 const receiver=part('Receiver','join','srtla rist srt stats');
 assert.deepEqual(way(flowOf([phone,part('Server','join','srt'),receiver,obs])),['Phone','Mobile data, Wi-Fi and more','Receiver','Server','OBS',END]);
 // RIST can bond, but only some apps use it for that.
 assert.deepEqual([flowOf([part('App','send','rist'),receiver]).strands,flowOf([part('App','send','rist bonds'),receiver]).strands],[0,2]);
 // Bonding that costs extra at its maker counts once there is a second connection.
 const extra=part('App','send','plan'),dish=part('Dish','leg');
 assert.deepEqual([flowOf([extra]).strands,flowOf([extra,dish]).strands],[0,2]);
 assert.match(flowOf([part('Plain app','send','srt'),phone,dish,part('Receiver','join','srtla srt')]).checks.join(),/but Plain app isn't listed for bonding\. Only Phone can use Dish together/);
 // A backpack sends SRTLA to a receiver, never straight to OBS: a missing one is drawn, dashed.
 const pack=part('Backpack','send','srtla receiver'),alone=flowOf([pack,obs]);
 assert.deepEqual([way(alone),alone.hops],[['Backpack','Mobile data, Wi-Fi and more','SRTLA receiver','OBS',END],['','SRTLA','SRT','RTMP']]);
 assert.deepEqual(alone.nodes.map(n=>!!n.open),[false,false,true,false,false]);
 assert.ok(!way(flowOf([pack,receiver,obs])).includes('SRTLA receiver'));
 // A helper app splits the stream for an app that can't, so the lines leave it and not the app. Others don't need it.
 const helper=part('Helper','leg','srtla srt'),helped=flowOf([part('App','send','srt'),helper,receiver]);
 assert.deepEqual([way(helped).slice(0,4),helped.hops.slice(0,3),helped.split],[['App','Helper','Mobile data, Wi-Fi and more','Receiver'],['SRT','','SRTLA'],1]);
 assert.deepEqual(flowOf([phone,helper,receiver]).checks,['Phone can bond without Helper.']);
 // Two protocols don't fit beside several lines, so the second one starts a line of its own.
 assert.match(flowSvg(flowOf([part('App','send','srtla rist srt bonds'),receiver,obs])),/>SRTLA<\/text><text class="fl-p"[^>]*>or RIST<\/text>/);
 // An app that combines the connections: several lines go in, one comes out.
 const both=flowSvg(flowOf([phone,part('Combiner','net'),receiver]));
 assert.equal(both.match(/<path class="tw-line" d="M[\d.]+ [\d.]+C/g).length,2);
 assert.match(flowOf([phone,part('Plugin','plugin')]).checks.join(),/^Plugin works inside OBS\./);
 assert.match(flowOf([phone,part('Switcher','control')]).checks.join(),/^Switcher switches scenes in OBS, at home or in the cloud\. Add it\.$/);
 // A hub with scenes of its own isn't OBS, and how it hands the stream to OBS isn't listed anywhere.
 const hub=part('Hub','hub','srtla srt scenes'),inHub=flowOf([phone,hub,part('Switcher','control','stats')]);
 assert.deepEqual([inHub.side,inHub.checks],[[],["Switcher switches scenes in OBS. Hub isn't OBS, so there is nothing to switch there."]]);
 const through=flowOf([phone,hub,obs]);
 assert.deepEqual([through.hops,through.checks[0]],[['','SRTLA','','RTMP'],'Check how OBS gets the stream from Hub.']);
 assert.deepEqual(flowOf([phone,obs,part('Hub','hub','srtla rist srt rtmp')]).hops,['SRT','RTMP','RTMP'],'OBS sends RTMP');
 // Parts that need a certain other part: a guest's camera, a spare phone with Moblink, a remote for BELABOX.
 assert.ok(flowOf([phone,obs,part('Guest','plugin','guest')]).words.includes("Guest brings one more camera into OBS. This stream doesn't pass through it."));
 const second=part('Second phone','leg','spare'),remote=part('Remote','steer'),able=part('Encoder','send','srtla moblink belabox');
 assert.deepEqual(flowOf([phone,second,receiver]).checks,["Second phone only works with an app that has Moblink built in, or with moblink-rust on the encoder. Phone isn't listed for it."]);
 assert.deepEqual(flowOf([phone,remote]).checks,["Remote is made for BELABOX. Phone isn't listed for it."]);
 const fits=flowOf([able,second,remote,receiver]);
 assert.deepEqual([fits.checks,fits.side],[[],[{lines:['Remote'],kind:'control',from:-1,to:0}]]);
 assert.ok(!way(flowOf([phone,second,receiver])).join().includes('Second phone'),'a spare phone no app can use carries nothing');
 assert.deepEqual(flowOf([{...phone,said:'your own sender'},remote]).checks,["Remote is made for BELABOX. Your own sender isn't listed for it."]);
 // Two senders don't need a protocol in common, if the receiver takes both. Some receivers take nothing but SRTLA.
 const simple=part('Plain app','send','srt'),apart=flowOf([able,simple,receiver,obs]);
 assert.deepEqual([apart.hops[0],apart.nodes[0].note,apart.words[1],apart.checks],['SRTLA or SRT','send the video','Encoder uses SRTLA and Plain app uses SRT.',[]]);
 assert.deepEqual(flowOf([simple,part('Receiver','join','srtla srt only'),obs]).checks,['Receiver is listed for SRTLA. Check that Plain app can send that.']);
 assert.match(flowOf([phone,part('My app','send'),part('Receiver','join','srtla srt rtmp'),obs]).checks.join(),/^No protocol is listed for My app\./);
 assert.match(flowOf([simple,dish]).checks.join(),/you need an app that bonds, and Plain app isn't listed for that\. You also need a receiver/);
 assert.match(flowOf([part('Box','send','srt own cloud'),part('Server','join','srt'),obs]).checks.join(),/^Box sends SRT only from the maker's cloud,/);
 // A receiver that can go live itself needs no OBS, unless scenes have to be switched.
 const pushes=part('Receiver','join','srtla srt stats push'),switcher=part('Switcher','control','stats');
 assert.deepEqual(way(flowOf([phone,pushes])),['Phone','Mobile data, Wi-Fi and more','Receiver',END]);
 assert.ok(way(flowOf([phone,pushes,switcher])).includes('OBS or a cloud hub'));
 // A scene switcher reads the receiver that publishes figures, and only one in front of OBS helps it.
 const server=part('Server','join','srt stats'),figures=flowOf([phone,part('Joiner','join','srtla srt'),server,obs,switcher]);
 assert.equal(figures.nodes[figures.side[0].from].lines[0],'Server');
 for(const after of [[],[part('Hub','hub','srtla srt rtmp stats')]]) assert.match(flowOf([phone,obs,...after,switcher]).checks.join(),/Switcher needs the stats URL of a receiver in front of OBS\./);
 assert.match(flowOf([phone,part('Hub','hub','srtla srt'),part('Plugin','plugin')]).checks.join(),/Check that Hub lets you add it to the OBS it runs for you\.$/);
 // The marks these sentences need are on the page's own rows.
 const marks={nodrop:'scenes','vdo-ninja':'guest',moblink:'spare',moblin:'moblink',belabox:'belabox','streamlabs-mobile':'plan',srtla:'only','irl-com-de':'push','liveu-solo':'cloud'};
 const marked=[...helpMain().matchAll(/ id="app-([a-z0-9-]+)"[^>]* data-fl="[a-z]*:([a-z ]*)"/g)].filter(([,id])=>marks[id]);
 assert.ok(marked.length>6);
 for(const [,id,links] of marked) assert.ok(links.split(' ').includes(marks[id]),`${id}: ${marks[id]}`);
 assert.match(flowOf([phone,obs,part('Hub','hub','srt')]).checks.join(),/drawn in the order you added them/);
 const open=flowOf([part('Receiver','join','srtla srt')]);
 assert.deepEqual(open.nodes.map(n=>!!n.open),[true,false,true,false],'parts that are missing stand out');
 for(const f of [bonded,direct,plain,open,helped,alone,flowOf([])]) assert.equal(f.hops.length,f.nodes.length-1);
 const shop=flowOf([phone,part('Shop','')]);
 assert.equal(shop.words.at(-1),'Not in the drawing: Shop.');
 assert.ok(!flowSvg(shop).includes('Shop'));
 assert.ok(flowSvg(flowOf([part('<b>"Box"</b>','send')])).includes('&lt;b&gt;&quot;Box&quot;&lt;/b&gt;'));
 // No app's name is cut. A name you type can be longer than a line; then its end is.
 const apps=[...helpMain().matchAll(/<li class="row[^>]* data-fl="([a-z]*):([a-z ]*)"[\s\S]*?<span class="rn-n"[^>]*>([^<]+)</g)].map(([,kind,links,name])=>part(decode(name),kind,links));
 assert.ok(apps.length>60);
 for(const {name,kind} of apps) assert.equal(wrap(name,['control','steer','chat'].includes(kind)?ROOM.side:ROOM.name).join(' '),name);
 // Whatever you combine, every app is in the drawing or named below it, and a line without a protocol says why.
 apps.forEach((a,i)=>{for(const b of apps.slice(i)){
  const f=flowOf(a===b?[a]:[a,b]),text=[...f.nodes.flatMap(n=>n.lines),...f.side.flatMap(s=>s.lines),...f.words,...f.checks].join('\n');
  for(const {name} of [a,b]) assert.ok(text.includes(name),`${a.name} and ${b.name}: ${name} is missing`);
  f.hops.forEach((hop,at)=>assert.ok(hop||f.strands&&at===f.split||f.checks.length||f.nodes[0].open||f.nodes[at+1].open||f.words.some(w=>w.includes("the maker's own")),`${a.name} and ${b.name}: a line says nothing`));
 }});
 assert.deepEqual(wrap('x'.repeat(40),ROOM.side).map(line=>line.length<14&&line.endsWith('…')),[true]);
});

test('Help, Advanced: a share link carries the switch and the names, and older links still open', ()=>{
 const ids=['moblin','own-receiver','obs-studio'],names={'own-receiver':'My SRT box, 2 & "more": 100%'};
 const hash=stackHash(ids,{on:true,names});
 assert.deepEqual(parseHash(hash).stack,ids);
 assert.deepEqual(parseAdvanced(hash),{on:true,names});
 assert.equal(stackHash(['moblin','irl-pro'],{on:false,names:{}}),'#stack=moblin,irl-pro');
 assert.deepEqual(parseAdvanced('#stack=moblin,irl-pro'),{on:false,names:{}});
 // Only own parts can carry a name, no longer than the field allows; a broken one is left out.
 assert.deepEqual(parseAdvanced('#stack=moblin:Evil,own-sender:%E0%A4%A,own-tools:'+'a'.repeat(99)+'&adv=1').names,{'own-tools':'a'.repeat(40)});
 assert.deepEqual(parseHash('#stack=moblin:Evil,own-sender:%E0%A4%A&adv=1').stack,['moblin','own-sender']);
 // What a chat app adds to the end of a link doesn't cost the last app, and a name cut inside an emoji can be shared again.
 for(const end of ['.',')','?utm_source=x']){
  assert.deepEqual(parseHash('#stack=moblin,irl-pro'+end).stack,['moblin','irl-pro']);
  assert.ok(parseAdvanced('#stack=moblin,irl-pro&adv=1'+end).on,end);
 }
 assert.equal(parseAdvanced('#stack=moblin&adv=10').on,false);
 assert.equal(stackHash(['own-sender'],parseAdvanced('#stack=own-sender:'+'a'.repeat(39)+'%F0%9F%93%B7&adv=1')),'#stack=own-sender:'+'a'.repeat(39)+'&adv=1');
});

test('Privacy pages say what "My apps", Back and the checklists keep, in English and German', ()=>{
 assert.ok(plain(docs.get('privacy.html')).includes('So that “Back” on an answer returns to the page you came from, your browser keeps the address of the last page of this site you opened, until you close the tab.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Damit „Back“ auf einer Antwortseite zur vorigen Seite zurückführt'));
 assert.ok(readFileSync('src/scripts/answers.ts','utf8').includes('"howtoirl.last"'));
 assert.ok(plain(docs.get('privacy.html')).includes('Ticks you set in a “Before you go live” list stay only in your browser on your device; “Clear ticks” removes them.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Haken, die Sie in einer Liste „Before you go live“ setzen, bleiben nur in Ihrem Browser auf Ihrem Gerät; „Clear ticks“ entfernt sie.'));
 assert.ok(readFileSync('src/scripts/answers.ts','utf8').includes('"howtoirl.golive.v1"'));
 assert.ok(plain(docs.get('privacy.html')).includes('If you save apps under “My apps” on the Help page, your browser keeps that list only on your device; “Clear” removes it.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Apps, die Sie auf der Hilfeseite unter „My apps“ speichern, bleiben nur in Ihrem Browser auf Ihrem Gerät; „Clear“ entfernt sie.'));
 assert.ok(plain(docs.get('privacy.html')).includes('If you turn on “Advanced” there, your browser keeps that and the names you give your own parts in the same way; “Clear” removes the names.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Wenn Sie dort „Advanced“ einschalten, merkt sich Ihr Browser das und die Namen, die Sie eigenen Teilen geben, auf dieselbe Weise; „Clear“ entfernt die Namen.'));
});

test('Support channel types come from the catalogue, with legacy labels as fallback', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import sys
sys.path.insert(0, 'shared')
import render as r
service = {'support': [
    {'label': 'Help with an account', 'url': 'https://example.org/account', 'kind': 'contact'},
    {'label': 'Chat with us', 'url': 'https://example.org/chat', 'kind': 'discord'},
    {'label': 'GitHub issues', 'url': 'https://github.com/example/example/issues', 'kind': 'github'},
], 'links': []}
assert r.channels(service) == service['support']
assert r.help_channels(service) == [('Discord', 'https://example.org/chat'), ('Contact', 'https://example.org/account')]
assert r.channel_type('GitHub discussions', 'https://github.com/example/example/discussions') == 'Forum'
assert r.channel_type('Manual', 'https://example.org/manual', 'docs') == 'Help'
assert not hasattr(r, 'SITE_SUPPORT_EXTRA')
`],{stdio:'pipe'});
});

test('The glossary publishes exactly the selected words, independently of package additions',()=>{
 const text=docs.get('glossary.html');
 const entries=[...text.matchAll(/<dt data-word="([^"]+)"/g)].map(m=>m[1]);
 const links=[...text.matchAll(/<li data-for="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual([...entries].sort(),[...config.glossaryWords].sort());
 assert.deepEqual([...links].sort(),[...config.glossaryWords].sort());
});

test('Each fix gives a guided route and keeps the full checks in the page',()=>{
 for(const id of FIX) {
  const page=docs.get('fix/'+id+'.html');
  assert.match(page,/<details class="more fold" id="check"><summary>Check one step at a time<\/summary>/);
  assert.ok(page.match(/name="check"/g).length>=2,id);
  assert.ok(page.includes('Still stuck?'),id);
 }
});

test('Every answer has its own page, title, description and share image; old home links still land', async()=>{
 const pages=answerPages();
 assert.equal((docs.get('index.html').match(/<p class="moved" id="[^"]+">/g)||[]).length,pages.length+2,'one moved line per answer and per anchor inside one (hybrid-home, hybrid-cloud)');
 for(const [name,text] of pages){
  const id=name.replace(/\.html$/,''),flat=id.replace('/','-');
  const title=plain(text.match(/<h1 id="[^"]+">[\s\S]*?<\/h1>/)[0]);
  assert.ok(text.includes(`<title>${title.replaceAll("'",'&#39;')} · How to IRL</title>`)||text.includes(`<title>${title} · How to IRL</title>`),name);
  assert.ok(text.includes(`<meta property="og:image" content="https://howtoirl.org/assets/share/${flat}.png?v=`),name);
  assert.equal((text.match(/class="copy-link"/g)||[]).length,1,name);
  assert.ok(text.includes(`class="copy-link" data-copy="https://howtoirl.org/${id}" hidden>`),name);
  const fallback=id==='one-phone'||id.startsWith('fix/')?
   `<a class="send-link" href="/${id}">Link to send</a>`:
   `Link to send: <a href="/${id}">howtoirl.org/<wbr>${id}</a>`;
  assert.ok(text.includes(fallback),name);
  assert.ok(!/href="#(?:one-phone|second-network|hybrid|more|receiver|into-obs|build|ready-made|cloud|satellite)"/.test(text),name);
 }
 const home=docs.get('index.html');
 assert.ok(!home.includes('class="step result')&&home.includes('<p class="moved" id="second-network">This answer has its own page now: <a href="/second-network">Add a second network</a></p>'));
 assert.ok(home.includes('<p class="moved" id="hybrid-home">This answer has its own page now: <a href="/hybrid#hybrid-home">'));
 assert.ok(/<a href="\/second-network"><img src="\/assets\/art\/hotspot.webp"/.test(home),'home cards link to the answer pages');
});

test('Each live problem has checks, sources and a way to get more help', ()=>{
 const home=docs.get('index.html');
 for(const id of FIX){
  const h=answerHtml(home,id);
  assert.ok(h.includes('<details class="more fold sources" open><summary>Sources</summary><p class="tip-src"><a href="https://'),id);
  assert.ok(h.includes('Still stuck?')&&h.includes('href="/something-wrong"')&&h.includes('Crop your stream key out of screenshots'),id);
  if(id==='picture-frozen'){
   assert.match(h,/<div class="fix-branches"><h2>Is the picture still moving in the preview on your phone\?<\/h2>/);
   assert.match(docs.get('fix.html'),/data-search="[^"]*wi-fi camera[^"]*noalbs[^"]*"><a href="\/fix\/picture-frozen"/);
   const branches=h.split('<div class="fix-branch">').slice(1);
   assert.equal(branches.length,2);
   assert.ok(branches[0].includes('Wi-Fi camera')&&branches[0].includes('href="/action-camera#wifi"'));
   assert.ok(branches[1].includes('!fix')&&branches[1].includes('href="/into-obs"'));
  }else assert.ok((h.match(/<h2 class="num"/g)||[]).length>=2,id);
 }
});

test('Guide pages: each section with claims ends in its Sources, each has a checklist, Home and Help link them', ()=>{
 const sourced={'something-wrong.html':['chain','drops'],'protocols.html':['pick','caller-listener','setups','latency'],'power.html':['runtime','cables','power-or-not','flying'],
  'phone-setup.html':['phone-only','private-test','second-connection','link-test'],
  'action-camera.html':['usb-or-wifi','wifi'],'stream-settings.html':['upload','size','platforms','encoder','codec','weak-signal','recording'],'crowds.html':['event-upload','venue-wifi','when-it-drops','event-rules','music','heat-and-ears'],
  'chat-and-crew.html':['hear-chat','driving','alerts','helpers','moderators','switch-scenes','remote-obs','signals']};
 const home=docs.get('index.html');
 for(const [name,ids] of Object.entries(sourced)){
  const text=docs.get(name);
  for(const id of ids){
   const start=text.indexOf(`<section class="part" id="${id}"`);
   assert.ok(start>0,`${name}#${id}`);
   const part=text.slice(start,text.indexOf('</section>',start));
   assert.ok(/<details class="more fold sources" open><summary>Sources<\/summary><p class="tip-src">[^<]*<a href="https:\/\//.test(part),`${name}#${id} has its Sources`);
  }
  assert.ok(text.includes(`data-checklist="guide-${name.replace('.html','')}"`),name);
  assert.ok(home.includes(`href="${link(name)}"`),`Home links ${name}`);
 }
 assert.ok(/Tips from other streamers/.test(docs.get('power.html')));
});

test('Guides with a part in pages.yaml: each section with claims has its Sources and a Checked date, each page a checklist', ()=>{
 const guides=Object.entries(authored).filter(([name,meta])=>meta.part&&!name.startsWith('tips/')).map(([name])=>name);
 const help=docs.get('help.html');
 for(const name of guides){
  const text=docs.get(name),parts=[...text.matchAll(/<section class="part" id="([^"]+)"[\s\S]*?<\/section>/g)];
  assert.ok(/<p class="lede">[^<]/.test(text),`${name}: says first what it is about`);
  assert.deepEqual(parts.slice(-2).map(part=>part[1]),['go-live','next-steps'],name);
  for(const [part,id] of parts.slice(0,-2)){
   assert.ok(part.includes('<strong>In short:</strong>'),`${name}#${id}: the short answer first`);
   assert.ok(/<details class="more fold sources" open><summary>Sources<\/summary><p class="tip-src">[\s\S]*?<a href="https:\/\//.test(part),`${name}#${id}: Sources`);
   assert.ok(/<p class="stamp">Checked <time datetime="/.test(part),`${name}#${id}: Checked`);
  }
  const list=text.match(new RegExp(`<div class="golive" id="[^"]+" role="group" aria-labelledby="[^"]+" data-checklist="guide-${name.replace('.html','')}">[\\s\\S]*?</ul>`));
  const items=list?.[0].match(/<input type="checkbox" value="\d+" data-nojs-ok>/g)??[];
  assert.ok(items.length>=3&&items.length<=7,`${name}: a checklist of three to seven`);
  assert.equal(help.split(`<a class="tt" href="${link(name)}">`).length-1,1,`${name}: one row in Help`);
 }
});

test('Checked stamps: a date and Report a mistake, only where the last fact-check left nothing open', ()=>{
 const line=/<p class="stamp">Checked <time datetime="(\d{4}-\d\d-\d\d)">\d{1,2} [A-Z][a-z]+ \d{4}<\/time> · <a href="\/contact">Report a mistake<\/a><\/p>/g;
 const stamped=name=>[...docs.get(name).matchAll(line)].length;
 assert.equal(stamped('data-plans.html'),10);
 assert.equal(stamped('why-bonding.html'),3);
 assert.equal(stamped('phone-setup.html'),4);
 // The symptom answers have no date yet.
 const unstamped=FIX.map(answerFile);
 for(const [name] of answerPages())assert.equal(stamped(name),unstamped.includes(name)?0:1,name);
 for(const [name,text] of docs){
  assert.ok(!text.includes('data-checked='),name);
  assert.equal((text.match(/class="stamp"/g)||[]).length,[...text.matchAll(line)].length,name);
 }
});

test('The hybrid guide explains how to check for sound on a break and after the broadcast',()=>{
 const hybrid=docs.get('hybrid.html');
 assert.match(hybrid,/id="break"[\s\S]*Settings → Audio/);
 assert.match(hybrid,/id="ending"[\s\S]*channel is offline/);
});

test('Before you go live: a checklist on every answer but the symptom checks, that ticks without script', ()=>{
 const symptoms=FIX;
 const pages=answerPages();
 assert.equal(pages.length,19);
 for(const [name,text] of pages){
  const id=name.replace(/\.html$/,'').split('/').pop();
  const box=id==='one-phone'
   ? text.match(/<details class="golive" id="one-phone-before-you-go-live" data-checklist="([^"]+)" open>[\s\S]*?<\/details>/)
   : text.match(/<div class="golive" id="[^"]+" role="group" aria-labelledby="[^"]+" data-checklist="([^"]+)">[\s\S]*?<\/ul>[\s\S]*?<\/div>/);
  if(symptoms.includes(id)){assert.ok(!box,id);continue;}
  assert.ok(box&&box[1]===id,id);
  const items=[...box[0].matchAll(/<li><label><input type="checkbox" value="([a-z0-9-]+)" data-nojs-ok> /g)];
  assert.ok(items.length>=3&&items.length<=7,id);
  const keys=items.map(m=>m[1]);
  assert.equal(new Set(keys).size,keys.length,id);
  if(id==='hybrid')assert.deepEqual(keys,['0','break-sound','2','3','4','restore-sound']);
  if(id==='into-obs')assert.deepEqual(keys,['0','1','silent-break','3','4','check-return']);
  assert.ok(/<(p|span) class="golive-count" hidden><\/\1>/.test(box[0])&&/<p class="golive-note" hidden>/.test(box[0]),'count and storage note only with script');
  if(id==='one-phone')assert.ok(box[0].includes('<progress aria-label="Pre-stream checklist" hidden>'));
 }
});

test('Pages answer at addresses without .html; old .html addresses answer 301 to them, query kept', async()=>{
 const {serve,cleanPath}=await import('./serve.mjs');
 assert.equal(cleanPath('/phone-setup.html'),'/phone-setup');
 assert.equal(cleanPath('/index.html'),'/');
 assert.equal(cleanPath('/index'),'/');
 assert.equal(cleanPath('/phone-setup'),null);
 assert.equal(cleanPath('//evil.example/x.html'),null);
 const server=await serve('dist');
 try{
  const get=p=>fetch(server.origin+p,{redirect:'manual'});
  for(const name of config.pages){
   const r=await get(`/${addr(name)}`);
   assert.equal(r.status,200,name);assert.equal(await r.text(),docs.get(name),name);
   const old=await get(`/${name}?a=1&b=2`);
   assert.equal(old.status,301,name);assert.equal(old.headers.get('location'),`/${addr(name)}?a=1&b=2`,name);
  }
  assert.equal((await get('/index')).headers.get('location'),'/');
  const stylesheet=docs.get('index.html').match(/<link rel="stylesheet" href="([^"]+)"/)[1];
  for(const p of [stylesheet,'/sitemap.xml','/robots.txt'])assert.equal((await get(p)).status,200,p);
  assert.equal((await get('/no-such-page')).status,404);
  assert.equal((await get('/phone-setup/')).status,404);
 }finally{await server.close();}
});

test('Links to pages of either site drop .html; other links stay as written', async()=>{
 const {execFileSync}=await import('node:child_process');
 const out=execFileSync('python3',['-c',`
import sys; sys.path.insert(0, 'shared')
from addresses import clean_links, url
print(url('howtoirl.org', 'index.html'), url('howtoirl.org', 'help.html'))
print(clean_links('<a href="index.html">a</a> <a href="index.html#x">b</a> <a href="glossary.html#srt">c</a> <a href="help.html?tab=1">d</a>'))
print(clean_links('<a href="https://irlcommons.org/standards.html#shared">e</a> <link rel="canonical" href="https://howtoirl.org/index.html">'))
print(clean_links('changes=On%20https%3A%2F%2Fhowtoirl.org%2Fcloud.html%3A%20 data-copy="https://howtoirl.org/cloud.html"'))
print(clean_links('<a href="https://example.com/a.html">f</a> <a href="assets/x.css">g</a> <a href="https://howtoirl.org/assets/share/a.png">h</a>'))
`]).toString().trim().split('\n');
 assert.deepEqual(out,[
  'https://howtoirl.org/ https://howtoirl.org/help',
  '<a href="/">a</a> <a href="/#x">b</a> <a href="/glossary#srt">c</a> <a href="/help?tab=1">d</a>',
  '<a href="https://irlcommons.org/standards#shared">e</a> <link rel="canonical" href="https://howtoirl.org/">',
  'changes=On%20https%3A%2F%2Fhowtoirl.org%2Fcloud%3A%20 data-copy="https://howtoirl.org/cloud"',
  '<a href="https://example.com/a.html">f</a> <a href="/assets/x.css">g</a> <a href="https://howtoirl.org/assets/share/a.png">h</a>']);
});

test('Top navigation marks Start, Improve, Fix and App help and includes the glossary',()=>{
 const nav=name=>docs.get(name).split('<nav class="site-nav"')[1].split('</nav>')[0];
 assert.deepEqual([...nav('index.html').matchAll(/<a href="([^"]+)" data-label="([^"]+)"[^>]*>([^<]+)</g)].map(m=>[m[1],m[2],m[3]]),
  [['/','Start','Start'],['/#improve','Improve','Improve'],['/fix','Fix','Fix'],['/help','App help','App help']]);
 assert.ok(nav('index.html').includes('<a href="/" data-label="Start" aria-current="page">'));
 assert.ok(nav('one-phone.html').includes('<a href="/" data-label="Start" aria-current="true">'));
 assert.ok(nav('second-network.html').includes('<a href="/#improve" data-label="Improve" aria-current="true">'));
 assert.ok(nav('help.html').includes('<a href="/help" data-label="App help" aria-current="page">'));
 assert.ok(nav('data-plans.html').includes('<a href="/help" data-label="App help" aria-current="true">'));
 const home=docs.get('index.html');
 assert.ok(home.split('</header>')[0].includes('class="glossary-link" href="/glossary"'));
 assert.ok(/<footer[\s\S]*<a href="\/glossary"/.test(home),'Glossary stays in the footer');
});

test('Pages in folders work at any depth: links, assets, canonical, share card, edit link and sitemap entry', async()=>{
 const sitemap=await readFile('dist/sitemap.xml','utf8');
 for(const name of [...FIX.map(answerFile),...config.pages.filter(n=>n.startsWith('tips/'))]){
  const text=docs.get(name),at=addr(name),flat=at.replace('/','-');
  assert.ok(text.includes(`<link rel="canonical" href="https://howtoirl.org/${at}">`)&&text.includes(`<meta property="og:url" content="https://howtoirl.org/${at}">`),name);
  assert.ok(/<link rel="stylesheet" href="\/assets\/site\.[\w-]{8}\.css">/.test(text)&&text.includes('<link rel="icon" href="/favicon.svg"')&&/<script[^>]*\bsrc="\/assets\/[^"]+\.js"><\/script>/.test(text),name);
  assert.ok(text.includes(`<meta property="og:image" content="https://howtoirl.org/assets/share/${flat}.png?v=`),name);
  await stat(`dist/assets/share/${flat}.png`);
  assert.ok(text.includes(`changes=On%20https%3A%2F%2Fhowtoirl.org%2F${at.replace('/','%2F')}%3A%20`),name);
  assert.ok(sitemap.includes(`<loc>https://howtoirl.org/${at}</loc>`),name);
  assert.ok(!/\s(?:href|src)="(?!\/|#|\?|https?:|mailto:)/.test(text),`${name}: every link and asset starts at the site root`);
 }
 const nav=name=>{const t=docs.get(name);const i=t.indexOf('<nav class="site-nav"');return t.slice(i,t.indexOf('</nav>',i));};
 assert.ok(nav('fix.html').includes('<a href="/fix" data-label="Fix" aria-current="page">'),'Fix is the current item on /fix');
 for(const name of FIX.map(answerFile))assert.ok(nav(name).includes('<a href="/fix" data-label="Fix" aria-current="true">'),`${name} marks Fix`);
});

test('Home shows the first four symptoms and Fix all seven. Both share setup guides and phone shortcuts. Fix adds a copy button per problem',()=>{
 for(const name of ['index.html','fix.html']){
  const text=docs.get(name);
  const links=section=>[...section.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  const symptoms=text.split('<ul class="symptoms">')[1].split('</ul>')[0];
  const shown=name==='fix.html'?FIX:HOME_FIX;
  const targets=shown.map(id=>'/fix/'+id);
  const labels=['Picture frozen','No sound or alerts','Nobody sees my stream','Second connection idle','Picture blocky','Sound out of sync','Stuck on the BRB scene'].slice(0,shown.length);
  assert.deepEqual(links(symptoms).map(m=>m[1]),targets);
  assert.deepEqual(links(symptoms).map(m=>plain(m[2])),labels);
  const buttons=[...symptoms.matchAll(/<button [^>]*class="copy-link" data-copy="([^"]+)" aria-label="([^"]+)"[^>]* hidden>/g)];
  assert.deepEqual(buttons.map(m=>[m[1],m[2]]),name==='fix.html'?targets.map((href,i)=>['https://howtoirl.org'+href,'Copy link for '+labels[i]]):[]);
  const setup=text.split('<ul class="setup-guides">')[1].split('</ul>')[0];
  assert.deepEqual(links(setup).map(m=>m[1]),['/second-network','/more','/better-picture','/hybrid']);
  const phone=text.split('<div class="first-actions">')[1].split('</div>')[0];
  assert.deepEqual(links(phone).map(m=>m[1]),['/one-phone','/one-phone#one-phone-before-you-go-live']);
 }
 const fix=docs.get('fix.html');
 assert.ok(fix.includes('id="every-time-h"')&&fix.includes('id="not-listed-h"'));
 assert.match(fix,/<a href="\/something-wrong">Find what broke while you(?:&#39;|')re live<\/a>/);
 const home=docs.get('index.html');
 assert.ok(home.includes('<a class="hub-link" href="/fix">All fixes'));
 const foot=home.slice(home.indexOf('<footer'));
 assert.ok(foot.includes('<a href="/fix">Something not working?</a>')&&foot.includes('<a href="/tips">Tips</a>'));
});

test('/tips lists every tip; each tip has its answer, three steps, a check, its scope, its guide, sources and a Checked date', ()=>{
 const tips=docs.get('tips.html');
 const listed=[...tips.matchAll(/<ul class="tip-list">[\s\S]*?<\/ul>/g)].flatMap(m=>[...m[0].matchAll(/<a href="([^"]+)">/g)].map(x=>x[1]));
 assert.deepEqual(listed,config.pages.filter(n=>n.startsWith('tips/')).map(link));
 const tip=docs.get('tips/twitch-test-mode.html');
 assert.ok(tip.includes('<code>?bandwidthtest=true</code>'));
 assert.equal((tip.match(/<ol class="checklist">/g)||[]).length,1);
 assert.ok(/<li class="w"><span class="vh">Watch out: <\/span>Take <code>\?bandwidthtest=true<\/code> out again before the real stream/.test(tip));
 assert.ok(/<details class="more fold sources" open><summary>Sources<\/summary><p class="tip-src">Twitch: <a href="https:\/\/dev\.twitch\.tv\/docs\/video-broadcast\/">/.test(tip)&&tip.includes('href="https://inspector.twitch.tv/"'));
 assert.equal((tip.match(/<p class="stamp">Checked <time datetime="2026-11-22">/g)||[]).length,1);
 for(const name of config.pages.filter(n=>n.startsWith('tips/')&&n!=='tips/twitch-test-mode.html')){
  const page=docs.get(name),how=page.slice(page.indexOf('<section class="part" id="how"'),page.indexOf('</section>',page.indexOf('<section class="part" id="how"')));
  assert.ok(/<p class="lede">[^<]+/.test(page),`${name}: a one-line answer`);
  assert.equal((how.match(/<ol class="checklist">(?:\s*<li>[\s\S]*?<\/li>){3}\s*<\/ol>/g)||[]).length,1,`${name}: three steps`);
  assert.ok(how.includes('<p><strong>Check:</strong> '),`${name}: the check`);
  assert.ok(/<ul class="bul">\s*<li/.test(how),`${name}: when it doesn't help`);
  assert.ok(/<p>More in <a href="\/(?:phone-setup|one-phone|power|something-wrong|fix\/[a-z-]+)(?:#[a-z-]+)?">/.test(how),`${name}: links the guide it comes from`);
  assert.ok(/<details class="more fold sources" open><summary>Sources<\/summary><p class="tip-src">[^<]*<a href="https:\/\//.test(how),`${name}: Sources`);
  assert.equal((how.match(/<p class="stamp">Checked <time datetime="\d{4}-\d{2}-\d{2}">/g)||[]).length,1,`${name}: Checked`);
 }
 assert.ok(/<li>If the picture looks hazy or lights have halos, gently wipe the lens/.test(docs.get('phone-setup.html'))&&docs.get('phone-setup.html').includes('href="https://support.apple.com/en-us/102514"'),'Phone setup: the sourced lens line');
});

test('Receivers and hubs: each service quotes its sources, and nothing is about prices or partners', ()=>{
 const text=docs.get('hosting.html'),main=text.slice(text.indexOf('<main'),text.indexOf('</main>'));
 const services=[...main.matchAll(/<tbody id="([a-z0-9-]+)"><tr><th scope="rowgroup"[^>]*><a href="(https:\/\/[^"]+)">([^<]+)<\/a>/g)];
 assert.ok(services.length>=18,String(services.length));
 const tables=main.match(/<table class="ask-table host-table"[\s\S]*?<\/table>/g);
 assert.equal(tables.length,3);
 // A service's facts are quoted in the fold under its table, under its own name.
 for(const [,,,name] of services) assert.ok(main.includes(`<p class="tip-src"><strong>${name}:</strong> <a href="https://`),name);
 assert.ok(!/\(\)|undefined|<!--/.test(main));
 const visible=main.replace(/<[^>]+>/g,' ');
 assert.doesNotMatch(visible,/[$€£]|\b(?:EUR|USD)\b|\d\s*(?:\/|per)\s*mo(?:nth)?\b|affiliate|promo code|discount/i);
 for(const [,url] of main.matchAll(/href="(https:[^"]+)"/g)) assert.ok(!/[?&#;](?:ref(?:_?(?:id|code)|err?al\w*|errer)?|aff\w*|partner\w*|promo\w*|coupon\w*|\w*clickid|a_aid|fpr|tag|via|utm_\w+)=/i.test(url),url);
 const links=docs.get('links.html');
 assert.ok(links.slice(links.indexOf('<main'),links.indexOf('</main>')).includes('href="/hosting"'),'Apps and services links it, not only the footer');
});

test('Receivers and hubs: no source, a price, a partner link or the wrong table stops the build; a service new in the data is named on the page', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import copy, json, sys
sys.path[:0] = ['shared', 'scripts']
import hosting, setup
services = json.load(open('node_modules/@irl-commons/data/data/services.json'))['services']
by_id = {s['id']: s for s in services}
base = setup.load_yaml(hosting.PATH)
assert hosting.problems(base, by_id) == [], hosting.problems(base, by_id)
first = next(iter(base['receivers']['services']))
def stops(reason, change):
    data = copy.deepcopy(base)
    change(data, hosting.facts(data['receivers']['services'][first])[0])
    found = hosting.problems(data, by_id)
    assert any(reason in line for line in found), (reason, found)
stops('a fact needs is, page, url and quote', lambda data, fact: fact.pop('quote'))
stops('a fact needs is, page, url and quote', lambda data, fact: fact.update(quote=' '))
stops('a fact needs is, page, url and quote', lambda data, fact: fact.update(quote=2027))
stops('a fact needs is, page, url and quote', lambda data, fact: fact.update(watch=True))
for day in ['2199-01-01', 'soon', '', None]:
    stops('is not the day the pages were read', lambda data, fact: data.update(checked=day))
for end in ['?ref=howtoirl', '?lang=en&via=howtoirl', '?aff_id=1', '?fpr=howtoirl', '?irclickid=1']:
    stops('is not a plain https address', lambda data, fact: fact.update(url=fact['url'] + end))
    stops('is not a plain https address', lambda data, fact: data['receivers']['services'][first].update(url='https://new.example/' + end))
for price in ['From {} EUR', 'EUR {}', '{} dollars', '{}/month', 'five euros a month', 'a free trial']:
    stops('no prices here', lambda data, fact: fact.update(quote=price.format(5)))
stops('no prices here', lambda data, fact: fact.update(page='Plans from {} euros'.format(5)))
# Limits, and an address that only looks like a partner link, are fine.
assert hosting.PRICE.search('7 hours per month on up to 2 servers') is None
assert hosting.plain('https://gitlab.example/maker/app/-/blob/main/README.md?ref_type=heads')
stops('is listed twice', lambda data, fact: data['hubs']['services'].update({first: {}}))
stops('does not belong under own', lambda data, fact: data['own']['services'].update({first: data['receivers']['services'].pop(first)}))
stops('does not belong under hubs', lambda data, fact: data['hubs']['services'].update({first: data['receivers']['services'].pop(first)}))
stops('does not belong under receivers', lambda data, fact: data['receivers']['services'].update(moblin={}))
stops('needs the reason it is left out', lambda data, fact: data.update(left_out={'moblin': None}))
stops('left_out: new-hub is not in IRL Commons', lambda data, fact: data.update(left_out={'new-hub': 'no page to quote'}))
assert hosting.problems({**base, 'left_out': None}, by_id) == []
new = {**services[0], 'id': 'new-hub', 'name': 'New & Hub', 'url': 'https://new.example/', 'kind': 'hub', 'part': ['platform']}
assert '<a href="https://new.example/">New &amp; Hub</a>' in hosting.waiting(base, {**by_id, 'new-hub': new})
assert hosting.problems(base, {**by_id, 'new-hub': new}) == []
`],{stdio:'pipe'});
});

test('Fix, guide and tip badges identify individual pages, Help listings and share cards', async()=>{
 const share=JSON.parse(await readFile('.generated/share.json','utf8'));
 const want=name=>name.startsWith('fix/')?'fix':name.startsWith('tips/')?'tip':
  ['index.html','help.html','glossary.html','links.html','hosting.html','fix.html','tips.html','contact.html','legal-notice.html','impressum.html','privacy.html','datenschutz.html'].includes(name)?null:'guide';
 const badge=c=>new RegExp(`<span class="cat cat-${c}"><svg viewBox="0 0 16 16" aria-hidden="true">[\\s\\S]*?</svg>${{guide:'Guide',fix:'Fix',tip:'Tip'}[c]}</span>\\s*<h1`);
 for(const [name,text] of docs){
  const main=text.slice(text.indexOf('<main'),text.indexOf('</main>'));
  const c=want(name);
  if(c)assert.ok(badge(c).test(main),`${name}: a ${c} badge right above the h1`);
  else assert.ok(!/<span class="cat cat-[a-z]+">[\s\S]*?<\/span>\s*<h1/.test(main),`${name}: no badge above the h1`);
  const card=share.cards[share.pages[name]];
  assert.equal(card.category,c,`${name}: share card category`);
 }
 for(const name of ['index.html','fix.html'])assert.ok(!docs.get(name).includes('<span class="cat cat-'),name);
 const help=docs.get('help.html');
 assert.ok(/<span class="tx"><span class="cat cat-fix">[\s\S]*?<\/span><a class="tt" href="\/fix\/picture-frozen">/.test(help),'Help: fix rows carry the Fix badge');
 assert.ok(/<span class="tx"><span class="cat cat-guide">[\s\S]*?<\/span><a class="tt" href="\/protocols">/.test(help),'Help: guide rows carry the Guide badge');
 const css=await readFile('src/styles/site.css','utf8').catch(()=>readFile('public/assets/style.css','utf8'));
 for(const c of ['guide','fix','tip'])for(const k of ['','-ink','-tint'])assert.equal(css.split(`--cat-${c}${k}:`).length-1,3,`--cat-${c}${k} in light, dark and the dark theme`);
});

test('Moving the stylesheet to src/styles/ with root font addresses keeps every share card address', async()=>{
 const {execFileSync}=await import('node:child_process');
 execFileSync('python3',['-c', `
import pathlib, shutil, sys, tempfile
sys.path.insert(0, 'scripts')
import share
before = share.template_hash()
with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp)
    for path in share.TEMPLATE:
        if path != 'public/assets/style.css':
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(path, root / path)
    css = share.stylesheet().replace(b'url("fonts/', b'url("/assets/fonts/')
    (root / 'src/styles').mkdir(parents=True)
    (root / 'src/styles/site.css').write_bytes(css)
    share.ROOT = root
    assert share.template_hash() == before, 'moving the stylesheet changed the card hash'
    (root / 'src/styles/site.css').write_bytes(css + b'.x{}')
    assert share.template_hash() != before, 'a stylesheet change must change the card hash'
`],{stdio:'pipe'});
});
