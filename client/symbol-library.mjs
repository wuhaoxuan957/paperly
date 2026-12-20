import symbols from './symbol-data.mjs?v=20261123-font22';
import {symbolCoverage,fontStack,loadTechnicalFonts} from './technical-fonts.mjs?v=20261123-font22';
const categories=[['common','常用'],['computer','计算机与键盘'],['math','数学与逻辑'],['greek','希腊字母'],['arrows','箭头'],['scripts','上下标与字母符号'],['shapes','图形与制表'],['all','全部符号']];
const common='±×÷−=≠≈≡≤≥∞√∛∑∏∫∬∮∂∇∆∈∉∅⊂⊆∪∩∧∨¬⊕⊗∀∃⇒⇔→←↑↓↵⌘⌥⌫⏎αβγδεζηθλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩ°′″℉℃ℓℏℕℤℚℝℂ⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉'.split('');
const aliases={'∑':'求和 sum','∫':'积分 integral','∞':'无穷 infinity','∂':'偏导 partial','√':'根号 square root','≈':'约等于 approximately','≤':'小于等于','≥':'大于等于','⊕':'异或 xor','∧':'逻辑与 and','∨':'逻辑或 or','¬':'逻辑非 not','⌘':'command 命令','⌥':'option alt','⏎':'enter 回车','↵':'return 回车','⌫':'backspace 退格','Ω':'欧姆 ohm omega','μ':'微 micro mu','π':'圆周率 pi'};
const operators=[['==','相等 equality'],['!=','不等 inequality'],['===','严格相等'],['!==','严格不等'],['<=','小于等于'],['>=','大于等于'],['&&','逻辑与 AND'],['||','逻辑或 OR'],['<<','左移'],['>>','右移'],['>>>','无符号右移'],['->','指针箭头'],['=>','映射箭头'],['++','自增'],['--','自减'],['**','幂'],['::','作用域']].map(([ch,name])=>({ch,name,computer:true}));
export const SYMBOL_ENTRIES=symbols.map(([code,name])=>({ch:String.fromCodePoint(code),name,code}));
const byChar=new Map(SYMBOL_ENTRIES.map(item=>[item.ch,item]));
const within=(c,a,b)=>c>=a&&c<=b;
export function symbolCategory(entry,category){const c=entry.code??entry.ch.codePointAt(0);switch(category){case'computer':return entry.computer||c<128||within(c,0x2300,0x23ff)||'∧∨¬⊕⊗⊻⊼⊽⊢⊨'.includes(entry.ch);case'math':return within(c,0x2200,0x22ff)||within(c,0x27c0,0x27ef)||within(c,0x2980,0x2aff)||within(c,0x1d400,0x1d7ff)||/[+−×÷=≠±]/u.test(entry.ch);case'greek':return within(c,0x370,0x3ff)||within(c,0x1f00,0x1fff);case'arrows':return within(c,0x2190,0x21ff)||within(c,0x27f0,0x27ff)||within(c,0x2900,0x297f)||within(c,0x1f800,0x1f8ff);case'scripts':return within(c,0x2070,0x209f)||within(c,0x2100,0x214f)||within(c,0x2460,0x24ff);case'shapes':return within(c,0x2500,0x26ff)||within(c,0x2b00,0x2bff);default:return true;}}
export const SYMBOL_LIBRARY_HTML=`<div class="symbol-library"><p class="paper-upload-note">数学、计算机、键盘与希腊字母可搜索插入。共对照 Unicode 17 的 ${SYMBOL_ENTRIES.length.toLocaleString()} 个符号；字库覆盖不等于图片识别正确率。</p><div class="symbol-filters"><input data-symbol-search type="search" placeholder="搜索符号、英文名或编码，如 alpha、积分、U+2211" aria-label="搜索符号"><select data-symbol-category aria-label="符号分类">${categories.map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></div><label class="checkbox-row"><input data-symbol-covered type="checkbox" checked>只显示已有字体覆盖的符号</label><p data-symbol-status class="paper-upload-note" aria-live="polite"></p><div data-symbol-grid class="symbol-grid"></div><div class="symbol-pagination"><button class="button secondary" data-symbol-prev>上一组</button><span data-symbol-page></span><button class="button secondary" data-symbol-next>下一组</button></div><p class="paper-upload-note">缺字项会标出编码；可改用原图或公式插入，避免导出空框。此处按 Unicode 分类核对，并非搜狗输入法某个版本的官方完整符号清单。</p></div>`;
export function mountSymbolLibrary(root,{font='wenkai',onInsert}={}){
  const q=key=>root.querySelector(`[data-symbol-${key}]`);let page=0;
  const render=()=>{
    const category=q('category').value,search=q('search').value.trim().toLowerCase(),covered=q('covered').checked;
    let entries=category==='common'?common.map(ch=>byChar.get(ch)).filter(Boolean):[...operators,...SYMBOL_ENTRIES].filter(e=>symbolCategory(e,category));
    if(search&&category==='common')entries=[...operators,...SYMBOL_ENTRIES];
    entries=entries.filter(e=>!covered||Array.from(e.ch).every(ch=>symbolCoverage(ch,font))).filter(e=>!search||`${e.ch} ${e.name} ${aliases[e.ch]||''} ${e.code===undefined?'':'u+'+e.code.toString(16)} ${e.code?.toString(16)}`.toLowerCase().includes(search));
    const pages=Math.max(1,Math.ceil(entries.length/64));page=Math.max(0,Math.min(page,pages-1));q('grid').replaceChildren();
    for(const entry of entries.slice(page*64,page*64+64)){
      const support=Array.from(entry.ch).map(ch=>symbolCoverage(ch,font)),okay=support.every(Boolean),button=document.createElement('button');button.type='button';button.className='symbol-item';button.disabled=!okay;
      const code=entry.code===undefined?'运算符':`U+${entry.code.toString(16).toUpperCase()}`;button.title=`${entry.ch} · ${entry.name} · ${okay?[...new Set(support)].join(' / '):'当前字库未覆盖'}`;button.setAttribute('aria-label',button.title);
      const label=document.createElement('span');label.textContent=okay?entry.ch:code;label.style.fontFamily=fontStack('WenKai');const small=document.createElement('small');small.textContent=okay?code:'缺字';button.append(label,small);button.addEventListener('click',()=>onInsert?.(entry.ch));q('grid').append(button);
    }
    q('status').textContent=`当前筛选 ${entries.length.toLocaleString()} 项 · 点击插入光标位置`;q('page').textContent=`${page+1} / ${pages}`;q('prev').disabled=page===0;q('next').disabled=page>=pages-1;
    loadTechnicalFonts(entries.slice(page*64,page*64+64).map(e=>e.ch).join('')).catch(error=>{q('status').textContent=error.message;});
  };
  for(const name of ['search','category','covered'])q(name).addEventListener(name==='search'?'input':'change',()=>{page=0;render();});q('prev').addEventListener('click',()=>{page--;render();});q('next').addEventListener('click',()=>{page++;render();});render();
}
