import {inkComponents} from './formula-handwriting.mjs?v=20261123-font22';
let atlasPromise;
const pop=n=>{n-=(n>>>1)&0x55555555;n=(n&0x33333333)+((n>>>2)&0x33333333);return(Math.imul((n+(n>>>4))&0x0f0f0f0f,0x01010101)>>>24);};
export function glyphSignature(image,box) {
  const rows=[];
  for(let y=0;y<32;y++){let row=0;for(let x=0;x<24;x++){
    const px=Math.min(image.width-1,Math.floor(box.left+(x+.5)*box.w/24)),py=Math.min(image.height-1,Math.floor(box.top+(y+.5)*box.h/32));
    if(image.data[(py*image.width+px)*4+3]>=65)row|=1<<x;
  }rows.push(row>>>0);}
  return rows;
}
const dilate=rows=>rows.map((row,y)=>(row|(row<<1)|(row>>>1)|(rows[y-1]||0)|(rows[y+1]||0))&0xffffff);
export function plausibleGlyphBox(ch,w,h,pixelUncertainty=0){
  const ratio=Math.max(0,w-pixelUncertainty)/h;
  if(/[il]/.test(ch)&&ratio>.65)return false;
  if(/[I1]/.test(ch)&&ratio>.9)return false;
  if(/^[a-zA-Z]$/.test(ch)&&!/[mwMW]/.test(ch)&&ratio>1.3)return false;
  return true;
}
export function matchGlyph(rows,ratio,atlas,expected=null) {
  const expanded=dilate(rows),count=rows.reduce((n,row)=>n+pop(row),0),scores=new Map();
  for(const t of atlas){const gap=Math.abs(Math.log(ratio/t.ratio));if(gap>.42)continue;
    let intersection=0,union=0,hit=0,back=0,total=0;const dilation=t.dilation||(t.dilation=dilate(t.rows));
    for(let y=0;y<32;y++){const a=rows[y],b=t.rows[y];intersection+=pop(a&b);union+=pop(a|b);hit+=pop(a&dilation[y]);back+=pop(b&expanded[y]);total+=pop(b);}
    const score=.52*intersection/Math.max(1,union)+.24*hit/Math.max(1,count)+.24*back/Math.max(1,total)-gap*.15;
    if(score>(scores.get(t.ch)||0))scores.set(t.ch,score);
  }
  const sorted=[...scores].sort((a,b)=>b[1]-a[1]),best=sorted[0],next=sorted[1];
  if(expected){const score=scores.get(expected)||0,other=sorted.find(([ch])=>ch!==expected)?.[1]||0;return score>=.72&&score>=other-.015?{ch:expected,score}:null;}
  if(!best||best[1]<.80||(next&&best[1]-next[1]<.065))return null;
  return {ch:best[0],score:best[1]};
}
export function groupedInkParts(image) {
  const {parts}=inkComponents(image),sizes=parts.filter(p=>p.h>=5&&p.w/p.h<4).map(p=>p.h).sort((a,b)=>a-b),em=sizes[Math.floor(sizes.length*.6)]||16;
  const used=new Set(),groups=[];
  for(let i=0;i<parts.length;i++){
    if(used.has(i))continue;const a=parts[i];if(a.points.length<3)continue;let group=a;used.add(i);
    for(let j=i+1;j<parts.length;j++){
      if(used.has(j))continue;const b=parts[j],overlap=Math.min(a.right,b.right)-Math.max(a.left,b.left)+1,gap=Math.max(a.top,b.top)-Math.min(a.bottom,b.bottom)-1;
      const bars=a.w>em*.3&&b.w>em*.3&&a.h<em*.22&&b.h<em*.22;
      const dot=Math.min(a.h,b.h)<em*.3&&Math.max(a.h,b.h)>em*.45;
      // The dot of j is narrower than its hooked stem; keep them one glyph.
      const dottedStem=dot&&Math.max(a.w,b.w)<=em*.55&&overlap/Math.min(a.w,b.w)>=.8&&Math.abs(a.left+a.w/2-b.left-b.w/2)<=em*.2;
      if((overlap/Math.max(a.w,b.w)>.65||dottedStem)&&gap>=0&&gap<em*(bars?.55:.42)&&(bars||dot)){
        const left=Math.min(a.left,b.left),right=Math.max(a.right,b.right),top=Math.min(a.top,b.top),bottom=Math.max(a.bottom,b.bottom);
        group={left,right,top,bottom,w:right-left+1,h:bottom-top+1,points:[...a.points,...b.points]};used.add(j);break;
      }
    }
    groups.push(group);
  }
  return {groups,em};
}
export function calibrateFormulaAlphabet(image,text) {
  const chars=Array.from(String(text).replace(/\s/g,'').replace(/[−–]/g,'-'));
  if(!chars.length||chars.length>160||chars.some(ch=>!/[a-zA-Z0-9()+\-=]/.test(ch)))return [];
  const {groups,em}=groupedInkParts(image),ordered=groups.filter(p=>p.points.length>=3).sort((a,b)=>a.left-b.left);
  if(ordered.length!==chars.length||ordered.some(p=>p.h>em*1.5))return [];
  return ordered.map((p,i)=>({ch:chars[i],ratio:p.w/p.h,rows:glyphSignature(image,p)}));
}
export function formulaGlyphMap(image,atlas) {
  const {groups,em}=groupedInkParts(image),glyphs=[];
  for(const p of groups){if(p.h<Math.max(4,em*.28)||p.w<2||p.w>em*2.4||p.h>em*4)continue;
    const match=matchGlyph(glyphSignature(image,p),p.w/p.h,atlas);if(match&&plausibleGlyphBox(match.ch,p.w,p.h)&&!/[·.,=+−-]/.test(match.ch)&&!(/[mw]/.test(match.ch)&&p.w/p.h>1.45))glyphs.push({ch:match.ch,x:p.left,y:p.top,w:p.w,h:p.h,score:match.score});
  }
  return glyphs;
}
export function compareLinearMathInk(image,text,atlas){
  const chars=Array.from(String(text).replace(/\s/gu,'').replace(/[−–]/g,'-')),{groups}=groupedInkParts(image),parts=groups.filter(p=>p.points.length>=3).sort((a,b)=>a.left-b.left);
  let ink=0;for(let p=0;p<image.width*image.height;p++)if(image.data[p*4+3]>=65)ink++;
  if(parts.reduce((n,p)=>n+p.points.length,0)!==ink)return{verified:false,reason:'unclaimed-source-ink'};
  if(!chars.length||parts.length!==chars.length)return{verified:false,matched:0,total:chars.length,reason:'unresolved-shape-boundaries'};
  let matched=0;
  for(let i=0;i<chars.length;i++){
    const p=parts[i],g=matchGlyph(glyphSignature(image,p),p.w/p.h,atlas,chars[i]);
    if(g&&g.score>=.76&&plausibleGlyphBox(chars[i],p.w,p.h))matched++;
  }
  return{verified:matched===chars.length,matched,total:chars.length,reason:matched===chars.length?'source-shapes-agree':'source-shape-mismatch'};
}
export function verifiedSymbolGlyphs(image,option,lines,origin,atlas) {
  const glyphs=[],sx=(origin.pageWidth||1)/(option.imageWidth||origin.pageWidth||1),sy=(origin.pageHeight||1)/(option.imageHeight||origin.pageHeight||1),scale=origin.scale||1;
  for(const block of option.blocks||[])for(const p of block.paragraphs||[])for(const line of p.lines||[])for(const word of line.words||[])for(const symbol of word.symbols||[]){
    const ch=symbol.text,b=symbol.bbox,confidence=symbol.confidence;if(!b||!ch||Array.from(ch).length!==1||confidence<92||!/[\p{L}\p{N}=+\-()\[\]∫∂√θπρ]/u.test(ch))continue;
    const left=(b.x0*sx-origin.x)*scale,top=(b.y0*sy-origin.y)*scale,w=(b.x1-b.x0)*sx*scale,h=(b.y1-b.y0)*sy*scale;
    if(left<0||top<0||w<1||h<3||left+w>image.width||top+h>image.height||!plausibleGlyphBox(ch,w,h))continue;
    if(/[=+−-]/.test(ch))continue;
    const cjk=/[\u3400-\u9fff]/u.test(ch),agreement=cjk&&w/h>=.7&&w/h<=1.35&&lines.some(l=>l.text.includes(ch)&&b.x0*sx>=l.left-3&&b.x0*sx<=l.right+3&&b.y0*sy>=l.top-4&&b.y1*sy<=l.bottom+4);
    const match=cjk?null:matchGlyph(glyphSignature(image,{left,top,w,h}),w/h,atlas,ch);
    if(!agreement&&!match)continue;
    glyphs.push({ch,x:left,y:top,w,h,score:Math.min(1,(confidence/100+(agreement?1:match.score))/2)});
  }
  return glyphs;
}
export async function loadFormulaAlphabet() {
  atlasPromise ||= fetch(new URL('assets/technical/formula-glyph-templates.json',import.meta.url)).then(async response=>{if(!response.ok)throw new Error('公式字形组件未加载');const value=await response.json();if(value.version!==1||!Array.isArray(value.templates)||value.templates.length>3000)throw new Error('公式字形组件格式无效');return value.templates;}).catch(error=>{atlasPromise=null;throw error;});
  return atlasPromise;
}
function bodyInkHeight(model){
  const glyphs=model.sourceGlyphs||[],lower=glyphs.filter(g=>/^[acemnorsuvwxz]$/.test(g.ch)).map(g=>g.h).sort((a,b)=>a-b),cjk=glyphs.filter(g=>/[\u3400-\u9fff]/u.test(g.ch)).map(g=>g.h).sort((a,b)=>a-b),digits=glyphs.filter(g=>/^\d$/.test(g.ch)).map(g=>g.h).sort((a,b)=>a-b);
  return Math.max(lower.length>=3?lower[Math.floor(lower.length*.6)]:0,cjk.length?cjk[Math.floor(cjk.length/2)]*.56:0,digits.length?digits.at(-1)*.7:0)||model.inkHeight;
}
export async function prepareFormulaGlyphs(model,canvasFactory) {
  if(model.sourceKind!=='formula'||model.kind!=='image')return model;
  if(model.glyphMapVersion===2){model.bodyInkHeight=bodyInkHeight(model);return model;}
  try{const alphabet=await loadFormulaAlphabet(),canvas=canvasFactory(model.width,model.height);try{
    const ctx=canvas.getContext('2d');ctx.drawImage(model.image,0,0);const pixels=ctx.getImageData(0,0,model.width,model.height),existing=model.glyphCheckVersion===2?model.sourceGlyphs||[]:[],extra=formulaGlyphMap(pixels,alphabet);
    const candidates=[...existing,...extra.filter(g=>!existing.some(p=>Math.min(g.x+g.w,p.x+p.w)>Math.max(g.x,p.x)&&Math.min(g.y+g.h,p.y+p.h)>Math.max(g.y,p.y)))],{parts}=inkComponents(pixels);
    // A replacement must own complete source strokes. OCR boxes that split a
    // joined pair of letters or include a neighbour never erase that neighbour.
    model.sourceGlyphs=candidates.filter(g=>parts.every(p=>{
      const inside=p.points.filter(q=>{const x=q%pixels.width,y=Math.floor(q/pixels.width);return x>=g.x-1&&x<=g.x+g.w&&y>=g.y-1&&y<=g.y+g.h;}).length;
      return !inside||inside/p.points.length>=.96;
    }));
    model.bodyInkHeight=bodyInkHeight(model);
    model.glyphMapVersion=2;
  }finally{canvas.width=1;canvas.height=1;}}catch{ /* Retain source shapes when matching is unavailable. */ }
  return model;
}
