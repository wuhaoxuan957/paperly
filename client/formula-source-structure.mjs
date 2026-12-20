import {groupedInkParts,glyphSignature,matchGlyph,plausibleGlyphBox} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {mathTextToTex} from './math-recognition.mjs?v=20261123-font22';
import {inkComponents} from './formula-handwriting.mjs?v=20261123-font22';

export function formulaTextTex(text){
  return mathTextToTex(text).replace(/(?<![A-Za-z\\])(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|log|ln)(?=\s*(?:[A-Za-z\\(\d]))/g,'\\$1 ');
}

// Every source component must be accounted for. Ambiguous or unsupported
// structures remain original ink; OCR confidence cannot authorize a rewrite.
export function sourceFormulaTex(image,alphabet){
  const {groups,em}=groupedInkParts(image);
  if(!groups.length||groups.length>240)return null;
  if(groups.reduce((n,p)=>n+p.points.length,0)!==inkComponents(image).parts.reduce((n,p)=>n+p.points.length,0))return null;
  const token=p=>{
    const g=matchGlyph(glyphSignature(image,p),p.w/p.h,alphabet);
    if(!g||g.score<.80||!plausibleGlyphBox(g.ch,p.w,p.h))return null;
    return {...p,tex:formulaTextTex(g.ch),ch:g.ch,baseline:p.bottom,letter:/[\p{L}\p{N}]/u.test(g.ch)};
  };
  const bounds=parts=>({left:Math.min(...parts.map(p=>p.left)),right:Math.max(...parts.map(p=>p.right)),top:Math.min(...parts.map(p=>p.top)),bottom:Math.max(...parts.map(p=>p.bottom))});
  const parse=(input,depth=0)=>{
    if(!input.length||depth>8)return null;
    const remaining=new Set(input),nodes=[];
    const bars=input.filter(p=>p.w>Math.max(5,em*.55)&&p.w/p.h>5&&p.h<em*.25).sort((a,b)=>b.w-a.w);
    for(const bar of bars){
      if(!remaining.has(bar))continue;
      const inside=p=>p!==bar&&p.left>=bar.left-1&&p.right<=bar.right+1;
      const above=[...remaining].filter(p=>inside(p)&&p.bottom<bar.top&&bar.top-p.bottom<em*2.2);
      const below=[...remaining].filter(p=>inside(p)&&p.top>bar.bottom&&p.top-bar.bottom<em*2.2);
      if(!above.length||!below.length)continue;
      const box=bounds([bar,...above,...below]);
      if(box.bottom-box.top>em*5||[...remaining].some(p=>!inside(p)&&p!==bar&&p.left<bar.right&&p.right>bar.left&&p.top<box.bottom&&p.bottom>box.top))continue;
      const numerator=parse(above,depth+1),denominator=parse(below,depth+1);
      if(!numerator||!denominator)return null;
      for(const p of [bar,...above,...below])remaining.delete(p);
      nodes.push({...box,w:box.right-box.left+1,h:box.bottom-box.top+1,tex:'\\frac{'+numerator+'}{'+denominator+'}',baseline:bar.bottom+em*.3,letter:false,fraction:true});
    }
    for(const p of remaining){const n=token(p);if(!n)return null;nodes.push(n);}
    nodes.sort((a,b)=>a.left-b.left||a.top-b.top);
    const letters=nodes.filter(n=>n.letter),heights=letters.map(n=>n.h).sort((a,b)=>a-b),height=heights[Math.floor(heights.length*.75)]||em;
    const base=letters.filter(n=>n.h>=height*.82),bottoms=base.map(n=>n.bottom).sort((a,b)=>a-b),baseline=bottoms[Math.floor(bottoms.length*.4)]??nodes.find(n=>n.fraction)?.baseline;
    if(!Number.isFinite(baseline)||base.some(n=>Math.abs(n.bottom-baseline)>height*.55))return null;
    let result='',previous=null,script='',run='';
    const flush=()=>{if(run){result+=script+'{'+run+'}';run='';script='';}};
    for(const n of nodes){
      const superscript=n.letter&&n.h<height*.85&&n.bottom<baseline-height*.22;
      const subscript=n.letter&&n.h<height*.85&&n.bottom>baseline+height*.12;
      const kind=superscript?'^':subscript?'_':'';
      if(kind){
        if(!previous||n.left-previous.right>height*.65||n.left<previous.left)return null;
        if(script&&script!==kind)flush();script=kind;run+=n.tex;
      }else{flush();result+=n.tex;previous=n;}
    }
    flush();return result;
  };
  try{const tex=parse(groups);return tex&&/[=+\-]|\\(?:frac|int|sum|sqrt)|[_^]/.test(tex)?formulaTextTex(tex):null;}catch{return null;}
}
