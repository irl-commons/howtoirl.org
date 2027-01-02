// How well the site's own search answers real questions. search-questions.json holds made-up questions and
// the page, or the part of a page, that answers each. Everything runs on the built Fix page, with no network:
//   npm run search-eval            the scores, and every tuning question whose first result isn't right
//   npm run search-eval -- --all   also lists the held-out questions
// scripts/search-eval.test.mjs keeps the scores above "minimum". CONTRIBUTING.md explains the numbers.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {matchScore,sectionFor,wordWeights} from '../src/scripts/guide-rank.ts';

const decode=text=>text.replace(/&(#x27|amp|quot|lt|gt);/g,(_,name)=>({'#x27':"'",amp:'&',quot:'"',lt:'<',gt:'>'})[name]);

/** The search rows of the built Fix page, read the way src/scripts/guide-search.ts reads them. */
export function readIndex(html){
 const list=/<ul id="guide-results" hidden>([\s\S]*?)<\/ul>/.exec(html)?.[1];
 if(!list)throw new Error('The built Fix page has no search index');
 const rows=[...list.matchAll(/<li([^>]*)><a href="([^"]+)"><span>([^<]+)<\/span>/g)].map(([,attributes,href,title])=>{
  const data=name=>decode(new RegExp(` data-${name}="([^"]*)"`).exec(attributes)?.[1]??'');
  const path=href.split('#')[0];
  return {href,path,title:decode(title),keywords:path.replace(/[-/]/g,' ')+' '+data('search'),
   sections:data('sections')&&JSON.parse(data('sections')),fix:path.startsWith('/fix/')};
 });
 return {rows,weight:wordWeights(rows)};
}

/** The addresses the search lists for a question, best first, with their scores. */
export const search=(question,{rows,weight})=>rows
 .map(({href,path,title,keywords,sections,fix})=>({
  href:sections?path+sectionFor(question,sections):href,score:matchScore(question,title,keywords,fix,weight)}))
 .filter(result=>result.score>0).sort((a,b)=>b.score-a.score);

// Glossary words and apps each have a row of their own on a shared page, so the whole address counts as the page.
const pageOf=address=>/^\/(glossary|help)#/.test(address)?address:address.split('#')[0];
const rightPage=(address,open)=>open.some(wanted=>pageOf(wanted)===pageOf(address));
// A page without a part accepts every part of it.
const rightPart=(address,open)=>open.some(wanted=>wanted===address||wanted===pageOf(address));

/** Scores one way of answering. `answer` returns addresses for a question, best first, or an empty list. */
export function evaluate(questions,answer){
 const sum={first:0,wrong:0,three:0,reciprocal:0,part:0,empty:0,abstained:0},misses=[];
 const answerable=questions.filter(q=>q.open),unanswerable=questions.filter(q=>!q.open);
 for(const {ask,open} of answerable){
  const found=answer(ask),rank=found.findIndex(address=>rightPage(address,open))+1;
  const exact=found.length>0&&rightPart(found[0],open);
  if(rank===1)sum.first++;
  if(rank>=1&&rank<=3)sum.three++;
  if(rank)sum.reciprocal+=1/rank;
  if(exact)sum.part++;
  if(!found.length)sum.empty++;else if(rank!==1)sum.wrong++;
  if(!exact)misses.push({ask,open,found:found.slice(0,3)});
 }
 for(const {ask} of unanswerable)if(!answer(ask).length)sum.abstained++;
 const share=(part,all)=>all?Math.round(part/all*1000)/1000:null;
 return {misses,scores:{
  answerable:answerable.length,
  'recall@1':share(sum.first,answerable.length),
  'recall@3':share(sum.three,answerable.length),
  MRR:share(sum.reciprocal,answerable.length),
  citation:share(sum.part,answerable.length),
  wrong:share(sum.wrong,answerable.length),
  empty:share(sum.empty,answerable.length),
  unanswerable:unanswerable.length,
  abstained:share(sum.abstained,unanswerable.length),
 }};
}

export const loadQuestions=async()=>JSON.parse(await readFile('search-questions.json','utf8'));
export const loadIndex=async()=>readIndex(await readFile('dist/fix.html','utf8'));

async function main(args){
 const index=await loadIndex(),{tuning,heldOut}=await loadQuestions(),table={};
 for(const [name,questions] of Object.entries({tuning,heldOut})){
  const {scores,misses}=evaluate(questions,ask=>search(ask,index).map(result=>result.href));
  table[name]=scores;
  if(name==='tuning'||args.includes('--all'))for(const {ask,open,found} of misses)console.log(`${name}: ${ask}\n  expected ${open.join(' or ')}\n  found    ${found.join(', ')||'nothing'}`);
 }
 console.table(table);
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href)await main(process.argv.slice(2));
