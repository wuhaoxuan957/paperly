import {recognizeFormulaPixels} from './formula-model-m.mjs?v=20261127-model3';
import {recognizeFormulaPixels as recognizeRapidFormula} from './formula-ocr.mjs?v=20261127-v32locked3';
import {verifyFormulaSource} from './formula-source-verify.mjs?v=20261127-v32locked3-recognition4';
import {makeFormula,formulaDrawing} from './formula.mjs?v=20261206-controls1';
import {glyphPathBounds} from './formula-font.mjs?v=20261206-controls1';
import {partitionSourceFractions} from './formula-source-fractions.mjs?v=20261127-v32locked3-recognition4';
import {splitFormulaOperators} from './formula-source-operators.mjs?v=20261127-v32locked3-recognition4';
import {loadSourceFonts,SOURCE_FONTS} from './formula-source-fonts.mjs?v=20261127-v32locked3';
import {inkGlyphHeight} from './ink-cutout.mjs';
let alphabetPromise;
const canvasFactory=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
export function loadSourceAlphabet(){
  alphabetPromise||=fetch(new URL('assets/technical/formula-source-templates.json?v=20261127-v32locked3',import.meta.url)).then(async r=>{
    if(!r.ok)throw new Error('原图核对字形未加载。');const a=await r.json();
    if(a.version!==1||!Array.isArray(a.templates)||a.templates.length>8000)throw new Error('原图核对字形格式无效。');return a.templates;
  }).catch(e=>{alphabetPromise=null;throw e;});return alphabetPromise;
}
export function confusableWitness(text){return String(text).normalize('NFKC').replace(/[^01IlOo]/g,'');}
const functionNames='arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|log|ln|lim';
export function formulaConfusableWitness(tex,witness=null){
  const functions=[...String(tex).matchAll(new RegExp('\\\\('+functionNames+')\\b','g'))].map(m=>m[1]);
  if(witness!==null){let value=String(witness);for(const name of functions)value=value.replace(new RegExp('(^|[^A-Za-z])'+name,'i'),'$1');return confusableWitness(value);}
  // TeX control words are notation, not printed Latin variables. In particular,
  // the i in a pixel-verified sin and the o in cos need no 1/I or 0/O witness.
  return confusableWitness(String(tex).replace(/\\[A-Za-z]+/g,''));
}
export const hasOrphanFormulaScript=tex=>/(?:^|[=+({\-])\s*[\^_]/u.test(tex);
export function splitTopLevelFormula(value){
  let tex=String(value).trim();
  const outer=s=>{if(s[0]!=='{')return false;let depth=0;for(let i=0;i<s.length;i++){if(s[i]==='\\'){i++;continue;}if(s[i]==='{')depth++;if(s[i]==='}'&&--depth===0)return i===s.length-1;}return false;};
  while(outer(tex))tex=tex.slice(1,-1).trim();
  const parts=[];let depth=0,delimiters=0,start=0;
  for(let i=0;i<tex.length;i++){
    if(tex[i]==='\\'){const command=tex.slice(i).match(/^\\([A-Za-z]+|.)/u)?.[0]||'\\';if(command==='\\left')delimiters++;if(command==='\\right')delimiters--;i+=command.length-1;continue;}
    if(tex[i]==='{')depth++;else if(tex[i]==='}')depth--;
    else if(depth===0&&delimiters===0&&['=','+','-'].includes(tex[i])){const child=tex.slice(start,i).trim();if(!child)return null;parts.push({tex:child},{operator:tex[i]});start=i+1;}
    if(depth<0||delimiters<0)return null;
  }
  const last=tex.slice(start).trim();if(!last||depth||delimiters)return null;parts.push({tex:last});return parts;
}
export function alignFormulaOperators(parts,operators){
  if(!parts||!operators.length)return null;
  const matches=[];
  const visit=(n,start,chosen)=>{if(matches.length>1)return;if(n===operators.length){matches.push(chosen);return;}for(let i=start;i<parts.length;i++)if(parts[i].operator===operators[n])visit(n+1,i+1,[...chosen,i]);};
  visit(0,0,[]);if(matches.length!==1)return null;
  const result=[];let start=0;
  for(const at of matches[0]){result.push({tex:parts.slice(start,at).map(p=>p.tex||p.operator).join(' ')},{operator:parts[at].operator});start=at+1;}
  result.push({tex:parts.slice(start).map(p=>p.tex||p.operator).join(' ')});
  return result.every(p=>p.operator||p.tex.trim())?result:null;
}
export function sourceFormulaDrawing(svg){
  const drawing=formulaDrawing(svg),paths=[...svg.querySelectorAll('path[data-c]')];
  for(const item of drawing.commands)if(item.type==='path'&&item.d){
    const raw=paths.find(p=>p.getAttribute('d')===item.d),code=raw?.getAttribute('data-c');if(!/^[\da-f]{2,6}$/i.test(code||''))continue;
    const ch=String.fromCodePoint(parseInt(code,16)),box=glyphPathBounds(item.d);
    if(!item.ch&&box&&(/\p{Sm}/u.test(ch)||ch==='|'))Object.assign(item,{ch,box});
    if(item.ch&&/^[A-Za-zα-ωΑ-Ω0-9′]$/u.test(item.ch))item.sourceFont=parseInt(code,16)>=0x1d400?SOURCE_FONTS.math:SOURCE_FONTS.main;
  }
  return drawing;
}
export async function recognizeSourceFormula(image,{signal,onProgress=()=>{},recognize=recognizeFormulaPixels,fallback,readWitness=null,sourceCharacterSets=[],compile=makeFormula,alphabet=null,witness=null,candidateTex}={}){
  fallback??=recognize===recognizeFormulaPixels?recognizeRapidFormula:null;
  const check=()=>{if(signal?.aborted)throw new DOMException('已取消公式识别','AbortError');};check();
  alphabet||=await loadSourceAlphabet();
  const sourceFonts=await loadSourceFonts();check();
  const families=[...new Set(alphabet.map(t=>(t.family||'mathjax').replace(/^italic /,'')))].map(family=>({family,alphabet:alphabet.filter(t=>(t.family||'mathjax').replace(/^italic /,'')===family||((t.family||'mathjax')==='mathjax'&&!/[\p{L}\p{N}]/u.test(t.ch)))}));
  let calls=0;
  const candidate=async(pixels,reader=recognize)=>{
    check();if(++calls>24)return null;const r=await reader(pixels,{signal,onProgress});check();
    return r?.tex&&r.terminated!==false?r.tex:null;
  };
  const printed=async(pixels,tex)=>{
    if(hasOrphanFormulaScript(tex))return null;
    const cjk=String(tex).replace(/[^\u3400-\u9fff]/gu,'');
    if(cjk){const witnesses=Array.isArray(witness)?witness:[witness];if(!witnesses.some(w=>w!=null&&String(w).replace(/[^\u3400-\u9fff]/gu,'')===cjk))return null;}
    let compiled;try{compiled=await compile(tex);}catch(e){if(e.name==='AbortError')throw e;return null;}
    for(const style of ['compact','display','inline']){
      let drawing=compiled.drawing;
      if(style!=='compact'){
        const mathjax=(globalThis.window||globalThis).MathJax;if(!mathjax?.tex2svgPromise)continue;
        try{drawing=sourceFormulaDrawing((await mathjax.tex2svgPromise(tex,{display:style==='display'})).querySelector('svg'));}catch{continue;}
      }
      check();
      const textFaces=cjk?[{family:'Microsoft YaHei',weight:'bold'},{family:'Microsoft YaHei'},{family:'SimSun'},{family:'Microsoft YaHei',style:'italic'}]:[{family:'SimSun'}];
      const characterSets=cjk?sourceCharacterSets.map(set=>set.filter(s=>s.confidence>=96&&/^[\u3400-\u9fff]$/u.test(s.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0)).filter(set=>set.map(s=>s.text).join('')===cjk):[];
      for(const sourceCharacters of characterSets.length?characterSets:[[]])for(const textFace of textFaces)for(const face of families){const review=verifyFormulaSource(pixels,drawing,face.alphabet,{canvasFactory,sourceFonts,textFace,sourceCharacters});if(review.verified)return{...compiled,sourceReview:{version:2,family:face.family,style,coverage:1,...(cjk?{textFace:textFace.family,sourceAnchors:review.sourceAnchors||0}: {})}};}
    }
    return null;
  };
  const reviewedCandidate=async(pixels,tex)=>{
    if(!tex)return null;
    const plain=tex.replace(/(?<!\\)[.,;]\s*$/u,'').trim();
    // Decoder punctuation is only removed when the remaining complete formula
    // accounts for all original source ink. A real source period cannot vanish.
    const isolated=tex.trim().match(/^[\^_]\s*(?:\{([A-Za-z0-9α-ωΑ-Ω]+)\}|([A-Za-z0-9α-ωΑ-Ω]))$/u),standalone=isolated&&(isolated[1]||isolated[2]);
    for(const variant of new Set([tex,plain,standalone]))if(variant){const result=await printed(pixels,variant);if(result)return result;}
    return null;
  };
  const reviewedOperators=async(pixels,tex)=>{
    const split=splitFormulaOperators(pixels,alphabet);
    const parts=tex&&alignFormulaOperators(splitTopLevelFormula(tex),split.operators.map(p=>p.ch));if(!parts||parts.length<3)return null;
    if(parts.length!==split.segments.length||!split.operators.length)return null;
    for(let i=0;i<parts.length;i++){
      const source=split.segments[i],part=parts[i];
      if(source.operator!== (part.operator||null))return null;
      if(!source.operator&&!await reviewedCandidate(source.imageData,part.tex))return null;
    }
    return{...await compile(tex),sourceReview:{version:2,style:'source-operator-candidate',coverage:1,parts:parts.length}};
  };
  const read=async(pixels,depth=0)=>{
    if(depth>4||calls>=24)return null;check();
    // Read the intact expression first. Splitting it before the model saw it
    // discarded useful context and spent the retry budget on tiny fragments.
    const tex=await candidate(pixels),reviewed=await reviewedCandidate(pixels,tex)||await reviewedOperators(pixels,tex);if(reviewed)return reviewed;
    if(fallback&&depth===0){const alternative=await candidate(pixels,fallback),proof=await reviewedCandidate(pixels,alternative)||await reviewedOperators(pixels,alternative);if(proof)return proof;}
    const partition=partitionSourceFractions(pixels);
    if(partition.parts.length){
      const tex=[];let complete=true;
      for(const part of partition.parts){
        if(part.kind==='fraction'){
          onProgress('正在按原图核对分子、分母及上下标…',76);
          const a=await read(part.numerator,depth+1),b=a&&await read(part.denominator,depth+1);if(!a||!b){complete=false;break;}
          tex.push(`\\frac{${a.tex}}{${b.tex}}`);
        }else{const child=await read(part.image,depth+1);if(!child){complete=false;break;}tex.push(child.tex);}
      }
      if(complete)try{return{...await compile(tex.join('')),sourceReview:{version:2,style:'source-fraction-structure',coverage:1,parts:partition.parts.length}};}catch(e){if(e.name==='AbortError')throw e;}
    }
    if(pixels.width<=600&&pixels.height<=80&&inkGlyphHeight(pixels)<=12&&calls<24){
      // Small scripts can be unreadable to the model at their original raster
      // size. Re-read one enlarged copy, but prove it against untouched pixels.
      const source=canvasFactory(pixels.width,pixels.height),ctx=source.getContext('2d'),copy=ctx.createImageData(pixels.width,pixels.height);copy.data.set(pixels.data);ctx.putImageData(copy,0,0);
      const enlarged=canvasFactory(pixels.width*3,pixels.height*3),out=enlarged.getContext('2d');out.imageSmoothingEnabled=true;out.drawImage(source,0,0,enlarged.width,enlarged.height);
      try{const retry=await candidate(out.getImageData(0,0,enlarged.width,enlarged.height)),verified=await reviewedCandidate(pixels,retry);if(verified)return verified;}finally{source.width=source.height=enlarged.width=enlarged.height=1;}
    }
    if(depth>=3)return null;
    const operators=splitFormulaOperators(pixels,alphabet);
    if(operators.operators.length<2)return null;
    const pieces=[];
    for(const part of operators.segments){
      if(part.operator){pieces.push(part.operator);continue;}
      const child=await read(part.imageData,depth+1);if(!child)return null;pieces.push(child.tex);
    }
    try{return{...await compile(pieces.join('')),sourceReview:{version:2,style:'source-operator-structure',coverage:1,parts:pieces.length}};}catch(e){if(e.name==='AbortError')throw e;return null;}
  };
  const result=candidateTex===undefined?await read(image):await reviewedCandidate(image,candidateTex)||await reviewedOperators(image,candidateTex);if(!result)return null;
  const ambiguous=formulaConfusableWitness(result.tex),witnesses=Array.isArray(witness)?[...witness]:[witness];
  // Separate text OCR corroborates ambiguous characters after the whole structure is assembled.
  if(ambiguous&&!witnesses.some(w=>typeof w==='string'&&formulaConfusableWitness(result.tex,w)===ambiguous)&&readWitness){
    onProgress('正在独立复读已核准公式中的 0/O、1/I 等相似字形…',79);
    const extra=await readWitness(image,{signal,onProgress});check();witnesses.push(...(Array.isArray(extra)?extra:[extra]));
  }
  if(ambiguous&&!witnesses.some(w=>typeof w==='string'&&formulaConfusableWitness(result.tex,w)===ambiguous))return null;
  return{...result,sourceReview:{...result.sourceReview,confusableWitness:!!ambiguous}};
}
