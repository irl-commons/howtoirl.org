import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {evaluate,loadIndex,loadQuestions,search} from './search-eval.mjs';

const index=await loadIndex(),{minimum,tuning,heldOut}=await loadQuestions();

test('The scores follow their definitions',()=>{
 const questions=[
  {ask:'first',open:['/power#flying']},
  {ask:'wrong part',open:['/power#flying']},
  {ask:'any part',open:['/more','/power']},
  {ask:'second',open:['/glossary#srt']},
  {ask:'fourth',open:['/cloud']},
  {ask:'missing',open:['/build']},
  {ask:'nothing',open:['/build']},
  {ask:'off topic',none:'outside'},
  {ask:'off topic, answered',none:'control'},
 ];
 const found={
  'first':['/power#flying','/more'],'wrong part':['/power#cables'],'any part':['/power#cables'],
  'second':['/glossary#srtla','/glossary#srt'],'fourth':['/a','/b','/c','/cloud'],'missing':['/a'],'nothing':[],
  'off topic':[],'off topic, answered':['/power'],
 };
 const {scores,misses}=evaluate(questions,ask=>found[ask]);
 assert.deepEqual(scores,{
  answerable:7,'recall@1':.429,'recall@3':.571,MRR:.536, // 3 of 7, 4 of 7, (3 + 1/2 + 1/4) of 7
  citation:.286,wrong:.429,empty:.143,unanswerable:2,abstained:.5,
 });
 assert.deepEqual(misses.map(m=>m.ask),['wrong part','second','fourth','missing','nothing']);
});

test('Every question is asked once, and its answer is a page or part that exists',async()=>{
 const all=[...tuning,...heldOut],pages=new Map();
 assert.equal(new Set(all.map(q=>q.ask.toLowerCase())).size,all.length);
 for(const {ask,open,none,...rest} of all){
  assert.deepEqual(rest,{},ask);
  assert.ok(ask.length<=200,`the search reads 200 characters: ${ask}`);
  assert.doesNotMatch(ask,/\u2014|https?:|@/,ask);
  if(!open){assert.ok(['control','live-status','secret','changing-fact','outside'].includes(none),ask);continue;}
  assert.equal(none,undefined,ask);assert.ok(open.length,ask);
  for(const address of open){
   const [path,part]=address.split('#');
   if(!pages.has(path))pages.set(path,await readFile(`dist${path}.html`,'utf8'));
   if(part)assert.ok(pages.get(path).includes(`id="${part}"`),`${address} for "${ask}"`);
  }
 }
});

for(const [name,questions] of Object.entries({tuning,heldOut}))test(`The search keeps its scores on the ${name} questions`,()=>{
 const {scores,misses}=evaluate(questions,ask=>search(ask,index).map(result=>result.href));
 for(const [score,least] of Object.entries(minimum[name]))assert.ok(scores[score]>=least,
  `${score} is ${scores[score]}, at least ${least} is expected. Not right first:\n${misses.map(m=>`${m.ask} → ${m.found.join(', ')||'nothing'}`).join('\n')}`);
});

test('A search about something else finds nothing',()=>{
 for(const ask of ['What is the weather tomorrow?','how do i get a refund for a train ticket','zzzzzz'])assert.deepEqual(search(ask,index),[],ask);
});

test('Synonyms reach every page that uses the term, and a term no page uses stops the build',()=>{
 execFileSync('python3',['-c',`
import sys
sys.path[:0]=['scripts','shared']
import guide_search as g
pages=[{'name':'tips/a.html','description':'Charge your power bank.'},{'name':'tips/b.html','description':'Powerful banks of a river.'}]
def topics():
    return g.topics(pages,[],{'tips/a.html':'','tips/b.html':'<h2>Power bank</h2>'},[])
g.HINTS,g.SECTIONS,g.APPS={},{},{}
g.SYNONYMS={'power bank':'battery pack charge'}
found=topics()
assert found['tips/a.html']=='charge your power bank. battery pack',found
assert found['tips/b.html'].endswith('power bank battery pack charge'),found
assert found==topics()
g.SYNONYMS={'power bank':'battery','river':'stream','unicorn':'horse'}
try: topics()
except ValueError as error: assert 'unicorn' in str(error) and 'river' not in str(error),error
else: raise AssertionError('an unused term was accepted')
`],{env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
});
