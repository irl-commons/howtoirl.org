// The share images chat apps show for a link to a page (og:image): the page's category badge, drawing, title and the
// first sentence of its lede or summary on paper, with the wordmark and address, and a thin edge in the category's
// colour. Pages with `share: site` in src/pages.yaml share one site card. The last step of `npm run build`: it renders
// every card listed in .generated/share.json (scripts/share.py) into dist/assets/share/, inside a built page, so the
// picture uses the site's own stylesheet, fonts and drawings, in the Chromium build playwright-core is pinned to, and
// stops when text would be cut off. The images are build output, not in Git; their addresses carry each card's hash,
// known before the page is built. Cards are always light: a chat app shows the same image in every theme.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {serve} from './serve.mjs';
import {writeCard} from './share-card.mjs';

const {size:[width,height],cards}=JSON.parse(await readFile('.generated/share.json','utf8'));
await mkdir('dist/assets/share',{recursive:true});

const style=`body>*:not(.sc){display:none!important}
 .sc{position:fixed;inset:0;z-index:99;background:var(--bg);color:var(--fg);font-family:var(--sans);display:grid;grid-template-columns:340px 1fr;grid-template-rows:1fr auto;gap:0 48px;padding:60px 72px 44px}
 .sc.no-art{grid-template-columns:1fr}
 .sc[class*=" cat-"]::before{content:"";position:absolute;inset:0 0 auto 0;height:14px;background:var(--c)}
 .sc .cat{font-size:30px;margin:0 0 22px;padding:.3em .66em .3em .52em;border-radius:6px}
 .sc .cat svg{stroke-width:1.6}
 .sc-art{align-self:center;width:340px;height:340px;object-fit:contain;mix-blend-mode:multiply;filter:contrast(1.055)}
 .sc-text{align-self:center;min-width:0}
 .sc-title{font-size:68px;line-height:1.05;font-weight:700;letter-spacing:-0.02em;margin:0 0 24px;text-wrap:balance;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 .sc-line{font-size:34px;line-height:1.3;margin:0;text-wrap:pretty;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 .sc-foot{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:24px}
 .sc-brand{display:flex;align-items:center;gap:14px;margin:0;font-size:34px;font-weight:700}
 .sc-brand svg{width:48px;height:48px}
 .sc-url{margin:0;font-family:var(--mono);font-size:28px;color:var(--muted);white-space:nowrap}
 .sc.first-stream{grid-template-columns:1fr 608px;column-gap:16px;padding-inline:60px 48px}
 .sc.first-stream .sc-art{grid-column:2;grid-row:1;width:100%;height:auto}
 .sc.first-stream .sc-title{font-size:63px;overflow:visible}
 .sc.first-stream .sc-title br{display:none}
 .sc.first-stream .sc-line{text-wrap:balance;color:var(--muted)}
 .sc.site{grid-template-columns:1fr;text-align:center;padding-top:72px}
 .sc.site .sc-text{justify-self:center;max-width:960px}
 .sc.site .sc-mark{width:150px;height:150px;display:block;margin:0 auto 20px}
 .sc.site .sc-title{font-size:112px;margin-bottom:28px}
 .sc.site .sc-line{font-size:40px}
 .sc.site .sc-foot{justify-content:center}
 .sc.site .sc-brand{display:none}`;

const server=await serve('dist');
const browser=await chromium.launch();
const problems=[];
try{
 // bypassCSP: the card is laid out with a few inline styles; the page itself keeps its strict CSP.
 const context=await browser.newContext({viewport:{width,height},colorScheme:'light',reducedMotion:'reduce',bypassCSP:true});
 const page=await context.newPage();
 for(const [image,card] of Object.entries(cards)){
  await page.goto(`${server.origin}/${card.page}`,{waitUntil:'load'});
  const cut=await page.evaluate(async({card,style})=>{
   const el=document.createElement('div');
   const art=card.kind==='page'&&card.icon;
   el.className=`sc ${card.kind}${art?'':' no-art'}${card.category?` cat-${card.category}`:''}`;
   el.innerHTML=(art?`<img class="sc-art" src="/assets/art/${card.icon}.webp" alt="">`:'')
    +`<div class="sc-text">${card.kind==='site'?'<svg class="sc-mark" aria-hidden="true"><use href="#mark"/></svg>':''}${card.badge}<p class="sc-title"></p><p class="sc-line"></p></div>
    <div class="sc-foot"><p class="sc-brand"><svg aria-hidden="true"><use href="#mark"/></svg>How to IRL</p><p class="sc-url"></p></div>`;
   if(art&&card.page==='index.html'){
    const heading=document.querySelector('.first-stream h1');
    el.classList.add('first-stream');
    heading.classList.add('sc-title');
    el.querySelector('.sc-title').replaceWith(heading);
   }else el.querySelector('.sc-title').textContent=card.title;
   el.querySelector('.sc-line').textContent=card.line;
   el.querySelector('.sc-url').textContent=card.url;
   const s=document.createElement('style');s.textContent=style;
   document.head.appendChild(s);document.body.appendChild(el);
   if(art)await el.querySelector('.sc-art').decode();
   await document.fonts.ready;
   // Glyphs reach a little below the last line box; a cut line is a whole line more.
   const over=e=>e.scrollHeight>e.clientHeight+parseFloat(getComputedStyle(e).lineHeight)/2||e.scrollWidth>e.clientWidth+1;
   const box=e=>e.getBoundingClientRect();
   return [...el.querySelectorAll('.sc-title,.sc-line,.sc-url')].filter(e=>over(e)||box(e).right>innerWidth||box(e).bottom>innerHeight).map(e=>`${e.className} ${e.scrollHeight}/${e.clientHeight} ${e.scrollWidth}/${e.clientWidth}`);
  },{card,style});
  if(cut.length)problems.push(`${image}: ${cut.join(', ')} cut off; shorten the text`);
  const png=await page.screenshot({animations:'disabled',caret:'hide'});
  await writeFile(`dist/${image}`,writeCard(png,card.hash));
 }
 await context.close();
}finally{await browser.close();await server.close();}
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
console.log(`share cards: ${Object.keys(cards).length} in dist/assets/share/`);
