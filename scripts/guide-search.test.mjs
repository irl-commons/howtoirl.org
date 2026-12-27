import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {matchScore} from '../src/scripts/guide-search.ts';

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
