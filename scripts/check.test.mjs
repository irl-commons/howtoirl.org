import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {movedUrl,pickPlatform} from '../src/scripts/addresses.ts';
import {countText,fuzzy,guidesHash,parseHash} from '../src/scripts/help-query.ts';
import path from 'node:path';
import {HtmlValidate} from 'html-validate';
import {pngSize,readCard} from './share-card.mjs';
// A page's text without its category badges (scripts/category.py), for tests about what is around them.
const noBadge=t=>t.replace(/<span class="cat cat-[a-z]+"><svg[\s\S]*?<\/svg>[A-Za-z]+<\/span>\s*/g,'');
const root=path.resolve('dist');
const config=JSON.parse(await readFile('site.json','utf8'));
const docs=new Map(await Promise.all(config.pages.map(async name=>[name,await readFile(path.join(root,name),'utf8')])));
const ids=text=>new Set([...text.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
const decode=s=>s.replaceAll('&amp;','&');
// Pages are files x.html served at /x, the home page at /; links use those addresses from the site root, so a page in a
// folder (fix/x.html at /fix/x) works too (shared/addresses.py).
const addr=name=>name==='index.html'?'':name.replace(/\.html$/,'');
const link=name=>'/'+addr(name);
// Answers in a folder: the problem answers are at fix/<id>.
const FIX=['live-not-on-platform','picture-frozen','no-sound-or-alerts','second-link-idle'];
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
  assert.equal(one('name','twitter:image:alt'),one('property','og:image:alt'),name);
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
test('The app platform filters load after the site stylesheet and only on Apps and services',()=>{
 for(const [name,text] of docs){
  const styles=[...text.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match=>match[1]);
  assert.match(styles[0],/^\/assets\/site\.[\w-]{8}\.css$/);
  if(name==='links.html')assert.match(styles[1],/^\/assets\/links-filters\.[\w-]{8}\.css$/);
  assert.equal(styles.length,name==='links.html'?2:1,name);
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

test('Home: visible h1, no lede, steps bar, SIMs note or pager, the four groups with the agreed card texts', async()=>{
 const text=docs.get('index.html');
 assert.ok(/<header class="page-head">\s*<h1>How to IRL<\/h1>\s*<\/header>/.test(text));
 assert.ok(!text.includes('sims-note')&&!text.includes('How to pick data plans and SIMs')&&!text.includes('class="pager'));
 assert.ok(/<ul class="choices learn" id="sims"/.test(text),'#sims still lands on the Learn section');
 assert.ok(!text.includes('class="lede"')&&!text.includes('Where does your stream stand today?')&&!text.includes("It doesn't break"));
 const start=text.slice(text.indexOf('id="start"'),text.indexOf('</section>',text.indexOf('id="start"')));
 assert.ok(!start.includes('class="steps"'));
 const cards=[...start.matchAll(/<strong>([^<]+)<\/strong>(?:<span>([^<]+)<\/span>)?<\/a>/g)].map(m=>(m[2]?`${m[1]} — ${m[2]}`:m[1]).replaceAll('&#39;',"'").replaceAll('&quot;','"'));
 assert.deepEqual(cards,[
  'Not started yet — Start with one phone','Desk and away — Hybrid streaming',
  'A better picture — A DSLR or other camera','Several cameras — Mixed in one scene',
  'The signal drops — Crowds, trains, weak spots','The phone gives up — Heat or an empty battery',
  'My home setup fails — PC, power or internet','No signal at all — Far from cell towers',
  'Phone says live, nobody sees it','Picture frozen','No sound or alerts','Second phone or SIM idle',
  'Glossary — IRL terms explained','Help — Guides and app support',
  'Data plans and SIMs — Upload speed and data use','Why more than one network? — A second one covers the gaps',
  "Find what broke while you're live — Trace the stream step by step","RTMP, SRT or SRTLA? — Which one fits your connection","Power, and taking power banks on a flight — Power banks, cables, flights",
  "How to IRL stream with your phone — Set up, then test each connection",
  "Use an action camera in your stream — USB or Wi-Fi"]);
 assert.deepEqual([...noBadge(start).matchAll(/<h2 class="grp[^"]*"[^>]*>([^<]+)</g)].map(m=>m[1]),['Start or add something','Improve your setup',"Trying to stream, but something's not working?",'Learn more']);
});

test('Answer blocks are collapsible, with the first one open; step-by-step answers have no folds', ()=>{
 const text=allAnswers();
 const open={'one-phone':[true,true,true],'better-picture':[true,false,false,false],'build':[true,true],'receiver':[true,true]};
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
 assert.deepEqual(steps,['1 Pick where the hub runs','2 Make three scenes in the hub','3 Send to the hub from where you are','4 Switch scenes while you are away','5 During the stream']);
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
  'A power bank, in case your phone runs empty. ! Unplug it when the phone gets hot: charging adds heat.',
  '! Coming back: switch to the desktop scene first, then stop the phone app. The other way round, viewers see a frozen picture or BRB.',
  "! Check that your app or backpack uses the camera's sound. Not all do."])
  assert.ok(all.includes(line),line);
 assert.ok(!all.includes('Every backpack and encoder'));
 for(const [f,t] of docs) assert.ok(!t.includes('class="legend"')&&!/= what to do|= watch out/.test(t),f);
 assert.ok(/\.picks\.mix li\.w::before[^{]*\{[^}]*var\(--caution\)/.test(readFileSync('src/styles/site.css','utf8')));
});

test('One phone: first stream steps, an iPhone/Android switch that works without script, and the data line', ()=>{
 const h=answerHtml(docs.get('index.html'),'one-phone');
 assert.ok(/<div class="seg" role="group" aria-label="Phone" hidden><button type="button" data-platform="ios" aria-pressed="false">iPhone<\/button><button type="button" data-platform="android" aria-pressed="false">Android<\/button><\/div>/.test(h));
 const list=(p)=>[...h.slice(h.indexOf(`<div class="plat" data-platform="${p}">`)).split('</div>')[0].matchAll(/<li><a href="[^"]+">([^<]+)/g)].map(m=>m[1]);
 for(const both of ['Larix Broadcaster','TVU Go']) assert.ok(list('ios').includes(both)&&list('android').includes(both),both);
 assert.ok(list('ios').includes('Moblin')&&!list('android').includes('Moblin'));
 assert.ok(!/<div class="plat"[^>]* hidden/.test(h),'both lists show without script');
 assert.ok(plain(h).includes('Check your data plan. An hour at 6 Mbit/s uses about 2.7 GB: Data plans and SIMs.'));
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
assert 'class "phones" is not in IRL Commons' in run(lambda s, sv: block(s, 'one-phone', 'Streaming apps')['select'][0].update({'class': 'phones'}))
assert 'unknown field "colour"' in run(lambda s, sv: block(s, 'one-phone', 'Streaming apps')['select'][0].update(colour='red'))
assert 'is tagged camera-in, but no block' in run(lambda s, sv: next(x for x in sv if x['id'] == 'speedify')['tags'].append('camera-in'))
assert 'note for "irlplus-cast", which this block no longer selects' in run(lambda s, sv: next(x for x in sv if x['id'] == 'irlplus-cast')['tags'].remove('camera-in'))
assert 'no such service' in run(lambda s, sv: block(s, 'better-picture', 'In a backpack').update(pre='{no-such-app}'))
answer = lambda s, aid: next(a for a in s['answers'] if a['id'] == aid)
assert 'back link to #nowhere, which is no answer' in run(lambda s, sv: answer(s, 'build').update(back={'to': 'nowhere', 'label': 'Nowhere'}))
assert 'back is "#more"' in run(lambda s, sv: answer(s, 'build').update(back='#more'))
assert 'jumps to #nowhere' in run(lambda s, sv: block(s, 'hybrid', 'Pick where the hub runs')['choose'][0]['go'].update(href='#nowhere'))
assert 'split by "windows"' in run(lambda s, sv: block(s, 'one-phone', 'Streaming apps').update(split=['ios', 'windows']))
assert 'starts with a watch-out' in run(lambda s, sv: block(s, 'one-phone', 'Your first stream')['before'].insert(0, '! Careful.'))
assert 'an ordered block lists steps only' in run(lambda s, sv: block(s, 'one-phone', 'Your first stream').update(select=[{'id': 'moblin'}]))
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
  'receiver':['/','Back'],'into-obs':['/','Back'],...Object.fromEntries(FIX.map(id=>[id,['/fix','All problems']]))};
 const found=[...text.matchAll(/<section class="step (?:result|question)(?: steps)?" id="([^"]+)"[\s\S]*?<\/section>/g)];
 assert.ok(found.length>=10);
 for(const m of found){
  const links=[...m[0].matchAll(/<p class="go-back"><a href="([^"]+)"( data-back="history")?><span aria-hidden="true">←<\/span>([^<]+)<\/a><\/p>/g)];
  assert.equal(links.length,1,m[1]);
  assert.ok(m[0].indexOf('class="go-back"')<m[0].indexOf('class="result-head"'),m[1]);
  const [href,label]=want[m[1]]||['/','All starting points'];
  assert.deepEqual([links[0][1],links[0][3]],[href,label],m[1]);
  assert.equal(!!links[0][2],label==='Back',m[1]);
  assert.ok(m[0].includes('Link to send')||m[1]==='more',m[1]);
 }
});


test('Numbered steps keep their numbers; watch-outs sit under a step without one', ()=>{
 const h=answerHtml(docs.get('index.html'),'one-phone');
 const ol=h.match(/<ol class="picks steps">([\s\S]*?)<\/ol>/)[1];
 const steps=ol.split(/\n            <li>/).slice(1);
 assert.equal(steps.length,2);
 assert.ok(steps[0].startsWith('Install a streaming app')&&steps[1].startsWith('Test at home with Wi-Fi off'));
 const nested=steps[0].match(/<ul class="picks mix">([\s\S]*?)<\/ul>/)[1];
 assert.deepEqual([...nested.matchAll(/<li class="w"><span class="vh">Watch out: <\/span>([^.]+)/g)].map(m=>m[1]),['Keep the stream key secret','On YouTube, switch on live streaming a day early']);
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
  'receiver':['A receiver for your bonded stream',"Bonding splits your stream over several connections. A receiver is the server that joins it back together before OBS or the platform. Some apps and cloud hubs include one. If yours doesn't, pick one here."],
  'into-obs':['Into OBS','Your app or backpack sends the stream to a receiver. OBS gets it from there. You go live when you press Start Streaming in OBS.'],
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
 for(const l of ['When your phone app can show those cameras.','When you mix on a computer, at home or on a server.','When the show has to keep running if your PC at home fails.',"When you mix while you're out.",'with a receiver for bonded streams, and drop protection.','Desktop and IRL.']) assert.ok(sc.includes(l),l);
 const more=answerHtml(text,'more');
 assert.equal(plain(more.match(/<h2 class="q" id="more-q">[\s\S]*?<\/h2>/)[0]),'Still too hot or too short?');
 assert.ok(plain(more).includes('Still too hot or too short? A backpack carries a small streaming computer, mobile modems and a battery, so the phone no longer does that work. Do you want to build and look after one yourself?'));
 assert.ok(plain(more).includes('Extra cooling Tips from other streamers:')&&!more.includes("I haven't tested")&&!more.includes('Work in progress'));
 assert.equal((more.match(/class="tip-src"/g)||[]).length,5);
 const obs=plain(answerHtml(text,'into-obs'));
 assert.ok(obs.includes('OBS IRL Source or Smooth Media Source (Windows), reconnects on its own.')&&obs.includes('Give one tool control of automatic scene changes for this feed.')&&!obs.includes('Choose something else'));
});

test('Site copy says receiver; relay is only another name in the glossary and part of product names', ()=>{
 const ok=[/IRLrelays/g,/Moblink relays/g,/self-hosted relay workflows/g,/relay ID/g,/BELABOX Cloud Relay/g,/OpenIRL Relay/g,/Swae Relay/g];
 for(const [f,t] of docs){
  let txt=plain(t.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<(?:[^>"]|"[^"]*")*>/g,' '));
  for(const r of ok) txt=txt.replace(r,'');
  if(f==='glossary.html') txt=txt.replace('Also called: Relay server, Bonding server','');
  assert.ok(!/relay/i.test(txt),`${f}: ${(txt.match(/.{0,60}relay.{0,30}/i)||[''])[0]}`);
 }
});

const helpMain=()=>{const t=docs.get('help.html');return t.slice(t.indexOf('<main'),t.indexOf('</main>'));};

test('Help: four part boxes, rows A-Z with one best-channel button, toggles and search only with script', ()=>{
 const h=helpMain();
 const boxes=[...h.matchAll(/<section class="part-box" data-st="([a-z]+)"[\s\S]*?<\/section>/g)];
 assert.deepEqual(boxes.map(b=>b[1]),['sender','connections','receiver','tools']);
 assert.deepEqual(boxes.map(b=>plain(b[0].match(/<h2[\s\S]*?<\/h2>/)[0]).replace(/\s*\(?(\d+) apps\)?/,' $1')),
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
  '/fix/live-not-on-platform','/fix/picture-frozen','/fix/no-sound-or-alerts','/fix/second-link-idle','/data-plans','/why-bonding',
  '/something-wrong','/protocols','/power','/phone-setup','/action-camera']);
 for(const m of own.matchAll(/<a class="tt"[^>]*>([^<]+)<\/a><span class="by">([^<]*)</g)) assert.ok(m[2]&&!m[2].toLowerCase().startsWith(m[1].toLowerCase()),m[1]);
 const guides=JSON.parse(readFileSync('node_modules/@irl-commons/data/data/guides.json','utf8')).guides;
 const other=h.slice(h.indexOf('id="g-other"'));
 assert.deepEqual([...other.matchAll(/<li class="gi" id="([^"]+)"/g)].map(m=>m[1]),guides.map(g=>g.id));
 const ids=new Set([...docs.get('help.html').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 for(const a of ['start-here','guides','my-stack','where-to-ask','guides-camera','guides-obs','guides-platform','kind-video','kind-article','kind-docs','for-moblin']) assert.ok(ids.has(a),a);
 assert.ok(/<p class="gcount"><span id="gcount" role="status">All 39 guides<\/span>/.test(h)||/All \d+ guides/.test(h));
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

test('Privacy pages say what "My apps", Back and the checklists keep, in English and German', ()=>{
 assert.ok(plain(docs.get('privacy.html')).includes('So that “Back” on an answer returns to the page you came from, your browser keeps the address of the last page of this site you opened, until you close the tab.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Damit „Back“ auf einer Antwortseite zur vorigen Seite zurückführt'));
 assert.ok(readFileSync('src/scripts/answers.ts','utf8').includes('"howtoirl.last"'));
 assert.ok(plain(docs.get('privacy.html')).includes('Ticks you set in a “Before you go live” list stay only in your browser on your device; “Clear ticks” removes them.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Haken, die Sie in einer Liste „Before you go live“ setzen, bleiben nur in Ihrem Browser auf Ihrem Gerät; „Clear ticks“ entfernt sie.'));
 assert.ok(readFileSync('src/scripts/answers.ts','utf8').includes('"howtoirl.golive.v1"'));
 assert.ok(plain(docs.get('privacy.html')).includes('If you save apps under “My apps” on the Help page, your browser keeps that list only on your device; “Clear” removes it.'));
 assert.ok(plain(docs.get('datenschutz.html')).includes('Apps, die Sie auf der Hilfeseite unter „My apps“ speichern, bleiben nur in Ihrem Browser auf Ihrem Gerät; „Clear“ entfernt sie.'));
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

test('Every answer has its own page, title, description and share image; old home links still land', async()=>{
 const pages=answerPages();
 assert.equal((docs.get('index.html').match(/<p class="moved" id="[^"]+">/g)||[]).length,pages.length+2,'one moved line per answer and per anchor inside one (hybrid-home, hybrid-cloud)');
 for(const [name,text] of pages){
  const id=name.replace(/\.html$/,''),flat=id.replace('/','-');
  const title=plain(text.match(/<h1 id="[^"]+">[\s\S]*?<\/h1>/)[0]);
  assert.ok(text.includes(`<title>${title.replaceAll("'",'&#39;')} · How to IRL</title>`)||text.includes(`<title>${title} · How to IRL</title>`),name);
  assert.ok(text.includes(`<meta property="og:image" content="https://howtoirl.org/assets/share/${flat}.png?v=`),name);
  assert.ok(text.includes(`<div class="send"><p>Link to send: <a href="/${id}">howtoirl.org/<wbr>${id}</a></p><button type="button" class="copy-link" data-copy="https://howtoirl.org/${id}" hidden>Copy link for chat</button></div>`),name);
  assert.ok(!/href="#(?:one-phone|second-network|hybrid|more|receiver|into-obs|build|ready-made|cloud|satellite)"/.test(text),name);
 }
 const home=docs.get('index.html');
 assert.ok(!home.includes('class="step result')&&home.includes('<p class="moved" id="second-network">This answer has its own page now: <a href="/second-network">Add a second network</a></p>'));
 assert.ok(home.includes('<p class="moved" id="hybrid-home">This answer has its own page now: <a href="/hybrid#hybrid-home">'));
 assert.ok(/<a href="\/second-network"><svg class="ill"/.test(home),'home cards link to the answer pages');
});

test("Trying to stream, but something's not working?: four symptom cards, each with checks, sources and a still-stuck line", ()=>{
 const home=docs.get('index.html');
 assert.ok(/<h2 class="grp has-cat" id="fix"[^>]*>Trying to stream, but something's not working\?<\/h2>\s*<ul class="choices symptoms cat-fix"/.test(noBadge(home)));
 for(const id of ['live-not-on-platform','picture-frozen','no-sound-or-alerts','second-link-idle']){
  const h=answerHtml(home,id);
  assert.ok(h.includes('<details class="more fold sources" open><summary>Sources</summary><p class="tip-src"><a href="https://'),id);
  assert.ok(plain(h).includes('Still stuck? Before you ask for help, note your app and its version'),id);
  assert.ok((h.match(/<h2 class="num"/g)||[]).length>=2,id);
 }
});

test('Guide pages: each section with claims ends in its Sources, each has a checklist, Home and Help link them', ()=>{
 const sourced={'something-wrong.html':['chain','drops'],'protocols.html':['pick','caller-listener','setups','latency'],'power.html':['runtime','cables','power-or-not','flying'],
  'phone-setup.html':['phone-only','private-test','second-connection','link-test'],
  'action-camera.html':['usb-or-wifi','wifi']};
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

test('Checked stamps: a date and Report a mistake, only where the last fact-check left nothing open', ()=>{
 const line=/<p class="stamp">Checked <time datetime="(\d{4}-\d\d-\d\d)">\d{1,2} [A-Z][a-z]+ \d{4}<\/time> · <a href="\/contact">Report a mistake<\/a><\/p>/g;
 const stamped=name=>[...docs.get(name).matchAll(line)].length;
 assert.equal(stamped('data-plans.html'),10);
 assert.equal(stamped('why-bonding.html'),3);
 assert.equal(stamped('phone-setup.html'),4);
 // The four symptom answers have no date yet.
 const unstamped=FIX.map(answerFile);
 for(const [name] of answerPages())assert.equal(stamped(name),unstamped.includes(name)?0:1,name);
 for(const [name,text] of docs){
  assert.ok(!text.includes('data-checked='),name);
  assert.equal((text.match(/class="stamp"/g)||[]).length,[...text.matchAll(line)].length,name);
 }
});

test('Before you go live: a checklist on every answer but the symptom checks, that ticks without script', ()=>{
 const symptoms=FIX;
 const pages=answerPages();
 assert.equal(pages.length,16);
 for(const [name,text] of pages){
  const id=name.replace(/\.html$/,'').split('/').pop();
  const box=text.match(/<div class="golive" id="[^"]+" role="group" aria-labelledby="[^"]+" data-checklist="([^"]+)">[\s\S]*?<\/ul>[\s\S]*?<\/div>/);
  if(symptoms.includes(id)){assert.ok(!box,id);continue;}
  assert.ok(box&&box[1]===id,id);
  const items=[...box[0].matchAll(/<li><label><input type="checkbox" value="(\d+)" data-nojs-ok> /g)];
  assert.ok(items.length>=3&&items.length<=7,id);
  assert.deepEqual(items.map(m=>m[1]),items.map((_,i)=>String(i)),id);
  assert.ok(/<p class="golive-count" hidden><\/p>/.test(box[0])&&/<p class="golive-note" hidden>/.test(box[0]),'count and storage note only with script');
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

test('Top navigation: Start, Improve, Fix and Help; Improve goes to its group on Home, Fix to /fix; no jump-link lines between the groups', ()=>{
 const nav=name=>{const t=docs.get(name);const i=t.indexOf('<nav class="site-nav"');return t.slice(i,t.indexOf('</nav>',i));};
 assert.deepEqual([...nav('index.html').matchAll(/<a href="([^"]+)" data-label="([^"]+)"[^>]*>([^<]+)</g)].map(m=>[m[1],m[2],m[3]]),
  [['/','Start','Start'],['/#improve','Improve','Improve'],['/fix','Fix','Fix'],['/help','Help','Help']]);
 assert.ok(/<a href="\/" data-label="Start" aria-current="page">/.test(nav('index.html')),'Start is the current item on Home');
 assert.ok(/<a href="\/help" data-label="Help" aria-current="page">/.test(nav('help.html')),'Help is the current item on Help');
 assert.ok(/<a href="\/help" data-label="Help" aria-current="true">/.test(nav('data-plans.html')),'a page under Help marks Help');
 const home=docs.get('index.html');
 assert.ok(/<h2 class="grp has-cat" id="improve"[^>]*>Improve your setup<\/h2>/.test(noBadge(home))&&/<h2 class="grp has-cat" id="fix"/.test(home));
 assert.ok(!home.includes('grp-note')&&!/href="#(?:fix|improve)"/.test(home),'no jump-link lines on Home');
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

test('/fix: the problems with a link to send each, Improve for what happens every time, and the guide; Home and the footer link it', ()=>{
 const fix=docs.get('fix.html');
 const rows=[...fix.matchAll(/<li><a class="fix-t" href="([^"]+)">[^<]+<\/a><span class="fix-s">[^<]+<\/span><button type="button" class="copy-link" data-copy="([^"]+)" aria-label="Copy link for chat: [^"]+" hidden>Copy link for chat<\/button><\/li>/g)];
 assert.deepEqual(rows.map(m=>[m[1],m[2]]),FIX.map(id=>[`/fix/${id}`,`https://howtoirl.org/fix/${id}`]));
 const band=fix.slice(fix.indexOf('<section class="fix-band"'),fix.indexOf('</section>',fix.indexOf('<section class="fix-band"')));
 assert.ok(/<h2 id="every-time-h" class="has-cat">Happens every time\?/.test(noBadge(band)));
 assert.deepEqual([...band.matchAll(/<li><a href="([^"]+)">/g)].map(m=>m[1]),['/second-network','/more','/cloud','/satellite']);
 assert.ok(fix.includes('<a href="/something-wrong">Find what broke while you&#39;re live</a>')||fix.includes('<a href="/something-wrong">Find what broke while you\'re live</a>'));
 const home=docs.get('index.html');
 assert.ok(!home.includes('class="grp-more"'),'Home: no extra link rows under the groups');
 const foot=home.slice(home.indexOf('<footer'));
 assert.ok(foot.includes('<a href="/fix">Something not working?</a>')&&foot.includes('<a href="/tips">Tips</a>'),'footer links /fix and /tips');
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
  assert.ok(/<p>More in <a href="\/(?:phone-setup|power|fix\/[a-z-]+)(?:#[a-z-]+)?">/.test(how),`${name}: links the guide it comes from`);
  assert.ok(/<details class="more fold sources" open><summary>Sources<\/summary><p class="tip-src">[^<]*<a href="https:\/\//.test(how),`${name}: Sources`);
  assert.equal((how.match(/<p class="stamp">Checked <time datetime="2026-11-22">/g)||[]).length,1,`${name}: Checked`);
 }
 assert.ok(/<li>If the picture looks hazy or lights have halos, gently wipe the lens/.test(docs.get('phone-setup.html'))&&docs.get('phone-setup.html').includes('href="https://support.apple.com/en-us/102514"'),'Phone setup: the sourced lens line');
});

test('Fix, guide and tip badges: above each h1, on Home groups and the /fix band, on Help\'s own guides, and on the share cards', async()=>{
 const share=JSON.parse(await readFile('.generated/share.json','utf8'));
 const want=name=>name.startsWith('fix/')?'fix':name.startsWith('tips/')?'tip':
  ['index.html','help.html','glossary.html','links.html','fix.html','tips.html','contact.html','legal-notice.html','impressum.html','privacy.html','datenschutz.html'].includes(name)?null:'guide';
 const badge=c=>new RegExp(`<span class="cat cat-${c}"><svg viewBox="0 0 16 16" aria-hidden="true">[\\s\\S]*?</svg>${{guide:'Guide',fix:'Fix',tip:'Tip'}[c]}</span>\\s*<h1`);
 for(const [name,text] of docs){
  const main=text.slice(text.indexOf('<main'),text.indexOf('</main>'));
  const c=want(name);
  if(c)assert.ok(badge(c).test(main),`${name}: a ${c} badge right above the h1`);
  else assert.ok(!/<span class="cat cat-[a-z]+">[\s\S]*?<\/span>\s*<h1/.test(main),`${name}: no badge above the h1`);
  const card=share.cards[share.pages[name]];
  assert.equal(card.category,c,`${name}: share card category`);
 }
 const home=docs.get('index.html');
 for(const [id,c] of [['improve','guide'],['fix','fix']])assert.ok(new RegExp(`<h2 class="grp has-cat" id="${id}"[^>]*><span class="cat cat-${c}">`).test(home),`Home ${id}: ${c} badge in the heading`);
 assert.ok(/<ul class="choices learn"/.test(home),'Learn more mixes kinds: no badge, no edge');
 assert.ok(!home.includes('grp live'),'the red dot gave way to the Fix badge');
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
