import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {matchScore} from '../src/scripts/guide-rank.ts';

test('Fix search prioritizes the symptom, then other titles, then descriptions', () => {
 const score=(title, fix=false, keywords='')=>matchScore('frozen',title,keywords,fix);
 assert.ok(score('Picture frozen',true)>score('Frozen on stream?'));
 assert.ok(score('Frozen on stream?')>score('Testing',false,'frozen picture'));
 assert.ok(matchScore('irlpro','IRL Pro','',false)>0);
 assert.ok(matchScore('mobln','Moblin','',false)>0);
 assert.equal(matchScore('  ','Picture frozen','',true),0);
 assert.equal(matchScore('zzzzzz','Picture frozen','',true),0);
});

test('Fix search includes every local guide, symptom, tip, app help row and published term', async()=>{
 const load=name=>readFile('dist/'+name+'.html','utf8');
 const [fix,help,glossary,share]=await Promise.all([
  load('fix'),load('help'),load('glossary'),readFile('.generated/share.json','utf8').then(JSON.parse),
 ]);
 const list=fix.match(/<ul id="guide-results" hidden>([\s\S]*?)<\/ul>/)?.[1];
 assert.ok(list);
 const actual=[...list.matchAll(/<a href="([^"]+)">/g)].map(m=>m[1]);
 const expected=[
  ...Object.values(share.cards).filter(card=>card.category).map(card=>'/'+card.page.replace(/\.html$/,'')),
  ...[...help.matchAll(/<li class="row" id="(app-[^"]+)"/g)].map(m=>'/help#'+m[1]),
  ...[...glossary.matchAll(/<dt data-word="([^"]+)"/g)].map(m=>'/glossary#'+m[1]),
 ];
 assert.deepEqual(actual.sort(),expected.sort());
});

test('Questions lead to the relevant page in the built Fix index',async()=>{
 const html=await readFile('dist/fix.html','utf8');
 const decode=text=>text.replaceAll('&#x27;',"'").replaceAll('&amp;','&').replaceAll('&quot;','"');
 const rows=[...html.matchAll(/<li[^>]* data-search="([^"]*)"><a href="([^"]+)"><span>([^<]+)<\/span>/g)]
  .map(([,terms,href,name])=>({href,title:decode(name),keywords:href.split('#')[0].replace(/[-/]/g,' ')+' '+decode(terms)}));
 const top=query=>rows.map(({title,keywords,href})=>({href,score:matchScore(query,title,keywords,href.startsWith('/fix/'))}))
  .filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,3).map(r=>r.href);
 for (const [q,path] of [
  ['no audio','/fix/no-sound-or-alerts'],
  ['my mic stopped working','/fix/no-sound-or-alerts'],
  ['no sound but video works','/fix/no-sound-or-alerts'],
  ['picture stopped','/fix/picture-frozen'],
  ['frozen but audio works','/fix/picture-frozen'],
  ['Is my mic muted on BRB?','/hybrid'],
  ['How do I stop streaming?','/hybrid'],
  ['the stream stopped','/something-wrong'],
  ['stream cuts out','/something-wrong'],
  ['buffering','/something-wrong'],
  ['lag','/something-wrong'],
  ['echo','/fix/no-sound-or-alerts'],
  ['battery died','/more'],
  ['modem restarts','/power'],
  ['battery life','/power'],
  ['mAh to Wh','/power'],
  ['How long will my power bank last?','/power'],
  ['change battery while live','/tips/plug-in-before-live'],
  ['Why is my picture frozen?','/fix/picture-frozen'],
  ['Phone says live, nobody sees it','/fix/live-not-on-platform'],
  ['Second phone or SIM idle','/fix/second-link-idle'],
  ['My GoPro has video but no audio','/action-camera'],
  ['S R T latency','/glossary#srt-latency'],
  ['Can I add a power cable while live?','/tips/plug-in-before-live'],
  ['test on Twitch','/tips/twitch-test-mode'],
  ['Can chat hear me on BRB?','/hybrid'],
  ['My camera is on Wi-Fi. Should I turn Wi-Fi off to test?','/tips/wifi-off-test'],
  ['5G keeps dropping','/tips/try-4g'],
  ['How do I turn off 5G?','/tips/try-4g'],
  ['I stopped my phone. Am I still live?','/hybrid'],
  ['two SIMs in one iPhone','/phone-setup'],
  ['How many GB per hour?','/data-plans'],
  ['jacket rubbing on mic','/tips/watch-the-mic-meter'],
  ['Can people understand me while walking outside?','/tips/watch-the-mic-meter'],
  ['my picture is pixelated','/fix/picture-blocky'],
  ['blurry when I walk','/fix/picture-blocky'],
  ['lips out of sync','/fix/sound-out-of-sync'],
  ['stuck on BRB','/fix/stuck-on-brb'],
  ['what bitrate for 1080p','/stream-settings'],
  ['stream at a concert','/crowds'],
  ['read chat aloud','/chat-and-crew'],
  ['wind noise','/tips/put-on-the-wind-cover'],
 ]) assert.equal(top(q)[0],path,q+' → '+top(q).join(', '));
 for(const {href,title} of rows.filter(r=>r.href.startsWith('/tips/'))) assert.equal(top(title)[0],href,title);
 assert.deepEqual(top('zzzzzz'),[]);
});
