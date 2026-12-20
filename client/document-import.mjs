import {detectDocumentLayout} from './doc-layout.mjs?v=20261214-real12';
import {recognizeImage,recognizeTesseractImage} from './ocr.mjs?v=20261123-font22';
import {imageFigure,hydrateFigure,hasSourceRedraw} from './figures.mjs?v=20261214-real12';
import {orderOcrLines} from './modern-ocr.mjs?v=20261123-font22';
import {readableMathLine} from './math-import-policy.mjs?v=20261124-sheet32';
import {complexMathInk,inkComponents} from './formula-handwriting.mjs?v=20261123-font22';
import {paperToInk,inkGlyphHeight} from './ink-cutout.mjs?v=20261214-real12';
import {makeFormula} from './formula.mjs?v=20261207-real3';
import {sourceFormulaTex,formulaTextTex} from './formula-source-structure.mjs?v=20261125-import1';
import {loadFormulaAlphabet,verifiedSymbolGlyphs,compareLinearMathInk} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {brokenMathText,mathPanel} from './math-source-policy.mjs?v=20261124-sheet32';
import {segmentFormulaSource,splitFormulaLabelPrefix,formulaLabelReference} from './formula-source-rows.mjs?v=20261127-v32locked3-recognition4';
import {recognizeSourceFormula} from './formula-source-recognition.mjs?v=20261206-controls1';
import {recognizeFormulaPixels as recognizeFormulaModelM} from './formula-model-m.mjs?v=20261127-model3';
import {recognizeFormulaPixels as recognizeRapidFormula} from './formula-ocr.mjs?v=20261127-v32locked3';
import {readFormulaWitness} from './formula-source-witness.mjs?v=20261127-v32locked3-recognition4';
import {sourceCharacterHints} from './source-redraw.mjs?v=20261206-controls1';
import {computeImportScale,cleanDocumentCanvas} from './long-image-slicer.mjs';
import {canonicalizeFormulaTex,decomposeRecognizedBlock,parseMixedTextSegments,compactMathLines} from './formula-canonical.mjs?v=20261206-noband3';
const imageLabels=new Set(['formula','table','chart','image','algorithm']);
const canvasBlob=canvas=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('文档图像读取失败。')),'image/png'));
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
export function looksLikeFormula(text){
  const t=String(text),math=(t.match(/[=+∫∑∏√∂∇^_⁰-⁹₀-₉α-ωΑ-Ω≤≥≠≈≡∝±×÷·⊕⊗∧∨¬→←↔⇒⇔\\$]/gu)||[]).length,cjk=(t.match(/[\u3400-\u9fff]/gu)||[]).length;
  const functionTerm=/(?:sin|cos|tan|sec|csc|cot|log|ln|lim)\s*[xyzθφ(]/i.test(t),unknown=/\uFFFD/u.test(t);
  const relation=/[=<>≤≥≠≈≡∝⇒⇔]/u.test(t)&&/[A-Za-z\dα-ωΑ-Ω]/u.test(t);
  return brokenMathText(t)||unknown||((relation||math>=2||(math>=1&&t.trim().length<=12)||(functionTerm&&/[=\d+−-]/u.test(t)))&&cjk<Math.max(5,t.length*.15));
}
export function normalizeImportRegions(boxes,width,height){
  const result=[];
  for(const b of boxes.filter(b=>imageLabels.has(b.label)).sort((a,b)=>b.w*b.h-a.w*a.h)){
    const p=b.padded?0:2,x=Math.max(0,b.x-p),y=Math.max(0,b.y-p),r={...b,x,y,w:Math.min(width,b.x+b.w+p)-x,h:Math.min(height,b.y+b.h+p)-y,padded:true};
    if(result.some(other=>overlap(r,other)>r.w*r.h*.7))continue;result.push(r);
  }
  // A pixel of the source belongs to one retained block. Merging intersecting
  // formula detections prevents duplicate lines and cropped copies of neighbours.
  let changed=true;
  while(changed){changed=false;outer:for(let i=0;i<result.length;i++)for(let j=i+1;j<result.length;j++){
    const a=result[i],b=result[j];if(a.label!=='formula'||b.label!=='formula'||!overlap(a,b))continue;
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),right=Math.max(a.x+a.w,b.x+b.w),bottom=Math.max(a.y+a.h,b.y+b.h);result[i]={...a,x,y,w:right-x,h:bottom-y};result.splice(j,1);changed=true;break outer;
  }}
  return result;
}
function tesseractLines(option,width,height){
  const sx=width/(option.imageWidth||width),sy=height/(option.imageHeight||height),result=[];
  for(const b of option.blocks||[])for(const p of b.paragraphs||[])for(const line of p.lines||[]){
    const box=line.bbox;if(!box)continue;const text=line.text||line.words?.map(w=>w.text).join(' ');if(!text?.trim())continue;
    result.push({text,score:(line.confidence||option.confidence||0)/100,left:box.x0*sx,right:box.x1*sx,top:box.y0*sy,bottom:box.y1*sy});
  }return result;
}
export function sourceOcrWords(option,width,height){
  const sx=width/(option?.imageWidth||width),sy=height/(option?.imageHeight||height);
  return(option?.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>l.words||[]))).flatMap(word=>{
    const b=word.bbox;if(!b||![b.x0,b.x1,b.y0,b.y1].every(Number.isFinite))return[];
    const scaled=b=>({x0:b.x0*sx,x1:b.x1*sx,y0:b.y0*sy,y1:b.y1*sy});
    return[{...word,bbox:scaled(b),symbols:(word.symbols||[]).flatMap(s=>s.bbox?[{...s,bbox:scaled(s.bbox)}]:[])}];
  });
}
export function sourcePdfLines(items,viewport){
  const lines=[];
  for(const item of items){if(!item.str?.trim()||!item.transform)continue;const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]),h=Math.hypot(item.transform[2],item.transform[3])*viewport.scale||item.height*viewport.scale;
    let row=lines.find(r=>Math.abs(r.baseline-y)<Math.max(2,Math.min(r.height,h)*.24));
    const token={text:item.str,left:x,right:x+item.width*viewport.scale,top:y-h,bottom:y,height:h};
    if(row){row.parts.push(token);row.top=Math.min(row.top,token.top);row.bottom=Math.max(row.bottom,y);row.left=Math.min(row.left,x);row.right=Math.max(row.right,token.right);}else lines.push({...token,parts:[token],baseline:y});
  }
  return lines.sort((a,b)=>a.top-b.top||a.left-b.left).map(row=>{row.parts.sort((a,b)=>a.left-b.left);let text='',prev;for(const p of row.parts){const gap=prev?p.left-prev.right:0;const space=prev&&gap>Math.min(prev.height,p.height)*.2&&/[a-z\d]$/i.test(text)&&/^[a-z\d]/i.test(p.text);text+=(space?' ':'')+p.text;prev=p;}return{...row,text,score:1};});
}
export function orderDocumentBlocks(blocks){
  const rows=orderOcrLines(blocks.map((b,index)=>({...b,index,poly:[[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]],text:b.text||'素材'})));
  return rows.map(row=>blocks[row.index]);
}
const lineBox=l=>({x:l.left,y:l.top,w:l.right-l.left,h:l.bottom-l.top});
function regionInk(canvas,region){
  const x=Math.max(0,Math.floor(region.x)),y=Math.max(0,Math.floor(region.y));
  const w=Math.min(canvas.width,Math.ceil(region.x+region.w))-x,h=Math.min(canvas.height,Math.ceil(region.y+region.h))-y;
  // Compare original pixels: scaling a fractional OCR box can change I/j shapes.
  const pixels=canvas.getContext('2d').getImageData(x,y,w,h);paperToInk(pixels);return pixels;
}
function hasComplexInk(canvas,region){
  try{return complexMathInk(regionInk(canvas,region));}catch{return true;}
}
export function refineFormulaRegions(canvas,regions,lines){
  if(!regions.some(r=>r.label==='formula'))return regions;
  const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);paperToInk(pixels);const {parts}=inkComponents(pixels);
  return regions.map(r=>{if(r.label!=='formula')return r;const seed={...r},touching=parts.filter(p=>p.w<canvas.width*.8&&overlap({x:p.left,y:p.top,w:p.w,h:p.h},seed)>0);
    const boxes=[seed,...touching.map(p=>({x:p.left,y:p.top,w:p.w,h:p.h})),...lines.filter(l=>((l.top+l.bottom)/2>=seed.y&&(l.top+l.bottom)/2<=seed.y+seed.h)&&l.bottom-l.top<=Math.max(32,seed.h*1.4)&&overlap(lineBox(l),seed)>0).map(lineBox)];
    const x=Math.max(0,Math.min(...boxes.map(b=>b.x))-1),y=Math.max(0,Math.min(...boxes.map(b=>b.y))-1),right=Math.min(canvas.width,Math.max(...boxes.map(b=>b.x+b.w))+1),bottom=Math.min(canvas.height,Math.max(...boxes.map(b=>b.y+b.h))+1);return{...r,x,y,w:right-x,h:bottom-y};
  });
}
export function splitFormulaRows(canvas,region){
  const pixels=regionInk(canvas,region),em=inkGlyphHeight(pixels),occupied=new Uint8Array(pixels.height);
  const {parts}=inkComponents(pixels),fractionSpans=[];
  for(const bar of parts.filter(p=>p.w>Math.max(5,em*.5)&&p.w/p.h>5&&p.h<em*.25)){
    const near=p=>p!==bar&&p.h>em*.3&&p.left>=bar.left-2&&p.right<=bar.right+2;
    const above=parts.filter(p=>near(p)&&p.bottom<bar.top&&bar.top-p.bottom<em);
    const below=parts.filter(p=>near(p)&&p.top>bar.bottom&&p.top-bar.bottom<em);
    if(above.length&&below.length)fractionSpans.push([Math.min(...above.map(p=>p.top)),Math.max(...below.map(p=>p.bottom))]);
  }
  for(let y=0;y<pixels.height;y++)for(let x=0;x<pixels.width;x++)if(pixels.data[(y*pixels.width+x)*4+3]>8){occupied[y]=1;break;}
  const bands=[];let start=0;
  for(let y=0;y<pixels.height;){
    if(occupied[y]){y++;continue;}const gap=y;while(y<pixels.height&&!occupied[y])y++;
    // Protect numerator/bar/denominator spans even when source line gaps are tight.
    const cut=Math.floor((gap+y)/2);
    if(gap>start&&y<pixels.height&&y-gap>=Math.max(4,em*.35)&&!fractionSpans.some(([a,b])=>cut>a&&cut<b)){bands.push([start,cut]);start=cut;}
  }
  bands.push([start,pixels.height]);if(bands.length<2)return[region];
  return bands.map(([top,bottom])=>({...region,x:Math.floor(region.x),y:Math.floor(region.y)+top,w:pixels.width,h:bottom-top,padded:true}));
}
export async function importDocumentCanvas(canvas,{pdfLines=null,signal,onProgress=()=>{},recognize=recognizeImage,recognizeSymbols=recognizeTesseractImage,recognizeFormula,recognizeFormulaFallback,readFormulaWitness:readWitness=readFormulaWitness,detect=detectDocumentLayout,compileFormula=makeFormula,engine='ppocr-v5',language='chi_sim+eng',quality='best',pageMode='3'}={}){
  const check=()=>{if(signal?.aborted)throw new DOMException('已取消文档识别','AbortError');};check();const warnings=[];let regions=[];
  try{regions=normalizeImportRegions(await detect(canvas,{signal,onProgress}),canvas.width,canvas.height);}catch(e){if(e.name==='AbortError')throw e;warnings.push('自动区域检测未完成，请对照原稿检查图形和符号。');}
  let lines=pdfLines;
  // PDF text cues and OCR geometry supplement the layout model. Formula regions
  // remain visible to OCR, so readable functions are not forced into cutouts.
  if(lines){for(const l of lines)if(looksLikeFormula(l.text)&&!regions.some(r=>overlap({x:l.left,y:l.top,w:l.right-l.left,h:l.bottom-l.top},r)>0))regions.push({label:'formula',score:1,x:l.left,y:l.top,w:l.right-l.left,h:l.bottom-l.top});}
  const blob=await canvasBlob(canvas);let ocrResult;
  if(!lines){
    const masked=document.createElement('canvas');masked.width=canvas.width;masked.height=canvas.height;const ctx=masked.getContext('2d');ctx.drawImage(canvas,0,0);ctx.fillStyle='#fff';for(const r of regions)if(!['formula','algorithm'].includes(r.label))ctx.fillRect(r.x,r.y,r.w,r.h);
    try{const file=new File([await canvasBlob(masked)],'正文.png',{type:'image/png'});ocrResult=await recognize(file,{engine,language,quality,pageMode,signal,onProgress});const option=ocrResult.alternatives[ocrResult.selectedIndex];lines=option.lines||tesseractLines(option,canvas.width,canvas.height);
      if(!lines.length&&option.text.trim()){if(looksLikeFormula(option.text)){regions=[...regions,{label:'formula',score:0,x:0,y:0,w:canvas.width,h:canvas.height}];lines=[];}else lines=[{text:option.text,score:option.confidence/100,left:0,right:canvas.width,top:0,bottom:canvas.height}];}
    }catch(e){if(e.name==='AbortError')throw e;if(!regions.length)throw new Error('未识别出清晰的正文或公式，请重试或选择原页保留。',{cause:e});warnings.push('未识别到独立正文，已保留检测出的公式和图形。');lines=[];}finally{masked.width=1;masked.height=1;}
    for(const l of lines)if(looksLikeFormula(l.text)&&!regions.some(r=>overlap(lineBox(l),r)>(l.right-l.left)*(l.bottom-l.top)*.9))regions.push({label:'formula',score:l.score,...lineBox(l)});
  }
  for(const r of regions.filter(r=>r.label==='algorithm'||r.label==='table'||r.label==='image'||r.label==='chart')){
    const rows=lines.filter(l=>overlap(lineBox(l),r)>Math.max(1,(l.right-l.left)*(l.bottom-l.top))*.4);
    if(r.label==='algorithm'&&rows.length&&rows.every(l=>looksLikeFormula(l.text)&&!/(?:\b(?:for|while|if|else|return|function|class|const|let|var|import|print|printf)\b|[{};]|:=)/u.test(l.text)))r.label='formula';
    // Only reclassify `image` to `formula` when it is a narrow single-band math line, NEVER a 2D circuit/physics drawing!
    else if(r.label==='table'&&r.h<=Math.max(180,canvas.width*.24)&&r.w<=canvas.width*.82&&rows.length&&rows.every(l=>looksLikeFormula(l.text)))r.label='formula';
    else if(r.label==='image'&&r.h<=Math.max(88,canvas.width*.10)&&r.w<=canvas.width*.78&&rows.length&&rows.every(l=>looksLikeFormula(l.text)))r.label='formula';
  }
  // A math-only panel with broken OCR is one intact source, including every
  // numerator, denominator, evaluation bar and small script between OCR rows.
  const panel=mathPanel(lines,{complexInk:regions.some(r=>r.label==='formula'&&hasComplexInk(canvas,r))});
  if(panel)regions=[{label:'formula',score:1,x:0,y:0,w:canvas.width,h:canvas.height,padded:true}];
  for(const l of lines)if(brokenMathText(l.text)&&!regions.some(r=>overlap(lineBox(l),r)>=(l.right-l.left)*(l.bottom-l.top)*.98))regions.push({label:'formula',score:l.score,...lineBox(l)});
  check();regions=normalizeImportRegions(regions,canvas.width,canvas.height);
  // Extend horizontally from a fixed seed only. Growing the vertical box while
  // scanning OCR lines used to cascade into headings and adjacent equations.
  for(const r of regions.filter(r=>r.label==='formula')){
    const seed={...r};for(const l of lines){if(l.top<seed.y-3||l.bottom>seed.y+seed.h+3||!overlap(lineBox(l),seed))continue;
      const right=Math.max(r.x+r.w,l.right);r.x=Math.max(0,Math.min(r.x,l.left)-1);r.w=Math.min(canvas.width,right+1)-r.x;
    }
  }
  regions=normalizeImportRegions(refineFormulaRegions(canvas,regions,lines),canvas.width,canvas.height);
  let symbolOption,symbolOptions=[],alphabet;
  if(regions.some(r=>r.label==='formula')){
    try{const result=ocrResult?.alternatives?.[ocrResult.selectedIndex]?.blocks?ocrResult:await recognizeSymbols(new File([blob],'公式字形.png',{type:'image/png'}),{engine:'tesseract',language:'chi_sim+eng',quality:'best',pageMode:'3',signal,onProgress});symbolOption=result.alternatives[result.selectedIndex];symbolOptions=result.alternatives;}catch(e){if(e.name==='AbortError')throw e;}
  }
  const sourcePartition=[];
  regions=regions.flatMap(r=>{
    if(r.label!=='formula')return[r];
    try{const split=segmentFormulaSource(canvas,{regions:[r],lines});sourcePartition.push({region:{x:r.x,y:r.y,w:r.w,h:r.h},rows:split.rows.map(({x,y,w,h,anchors})=>({x,y,w,h,anchors})),coverage:split.coverage});return split.rows.map(row=>({...r,...row,padded:true}));}catch(e){sourcePartition.push({region:{x:r.x,y:r.y,w:r.w,h:r.h},preservedWhole:true,reason:e.message});return[r];}
  });
  const symbolWords=sourceOcrWords(symbolOption,canvas.width,canvas.height);
  // Keep each independent OCR pass: a higher paragraph confidence can still
  // lose the short Chinese label that another pass read correctly.
  const symbolWordSets=symbolOptions.map(option=>sourceOcrWords(option,canvas.width,canvas.height));
  const labelReferences=regions.filter(r=>r.imageData).flatMap(r=>{
    const split=splitFormulaLabelPrefix(r,{words:symbolWords,alternatives:symbolWordSets});if(!split.split)return[];
    const ref=formulaLabelReference(split.segments.find(s=>s.kind==='label'));return ref?[ref]:[];
  });
  let comparisonAlphabet;
  if(regions.some(r=>r.label==='formula'))try{comparisonAlphabet=await loadFormulaAlphabet();}catch{warnings.push('字形比对未完成，公式已保留原形。');}
  const verifiedLine=(candidates,region)=>{
    const text=readableMathLine(candidates,{complexInk:hasComplexInk(canvas,region)});
    if(!text)return null;
    if(!comparisonAlphabet)return null;
    try{return compareLinearMathInk(regionInk(canvas,region),text,comparisonAlphabet).verified?text:null;}catch{return null;}
  };
  const blocks=[],figures=[],sourceRegions=[],mathDecisions=[],linearLines=new Set();
  const addFormula=(r,compiled,source,{inline=false,displayStyle=false}={})=>{
    const token=`〔式${figures.length+1}〕`,drawing=compiled.drawing;
    figures.push({id:crypto.randomUUID(),token,kind:'formula',sourceKind:'formula',inline,displayStyle,name:'统一手写公式',...compiled,width:drawing.viewBox[2],height:drawing.viewBox[3],inkHeight:453,autoSize:true,percent:75});
    blocks.push({...r,text:token,figure:true});mathDecisions.push({mode:'handwriting',text:source});
    return token;
  };
  const addMixedSegments=async(r,parts,sourceLabel)=>{
    let lineText='';
    const staged=[];
    for(const part of parts){
      if(part.kind==='text'){lineText+=part.text;continue;}
      const {tex,display}=canonicalizeFormulaTex(part.tex,{inline:part.inline});
      const compiled=await compileFormula(tex,{display,inline:Boolean(part.inline&&!display)});
      staged.push({compiled,tex,inline:Boolean(part.inline&&!display),display});
    }
    let cursor=0;
    for(const part of parts){
      if(part.kind==='text')continue;
      const item=staged[cursor++];
      const token=`〔式${figures.length+1}〕`,drawing=item.compiled.drawing;
      figures.push({id:crypto.randomUUID(),token,kind:'formula',sourceKind:'formula',inline:item.inline,displayStyle:item.display,name:'统一手写公式',...item.compiled,width:drawing.viewBox[2],height:drawing.viewBox[3],inkHeight:453,autoSize:true,percent:75});
      part.token=token;
    }
    lineText=parts.map(p=>p.kind==='text'?p.text:p.token).join('').trim();
    if(lineText){blocks.push({...r,text:lineText,figure:parts.length===1&&parts[0].kind==='formula'});mathDecisions.push({mode:'handwriting',text:sourceLabel||lineText});return true;}
    return false;
  };
  for(const r of regions.filter(r=>r.label==='formula')){
    const rows=lines.filter(l=>overlap(lineBox(l),r)>Math.max(1,(l.right-l.left)*(l.bottom-l.top))*.2);
    if(rows.length<2)continue;
    for(const l of rows)if(!panel&&l.right-l.left>=r.w*.6&&/[=<>]/u.test(l.text)&&looksLikeFormula(l.text)&&verifiedLine([l],lineBox(l)))linearLines.add(l);
  }
  let formulaModelUnavailable=false;
  const directFormulaRead=async pixels=>{
    const primary=recognizeFormula||recognizeFormulaModelM;
    const secondary=recognizeFormulaFallback!==undefined?recognizeFormulaFallback:(primary===recognizeFormulaModelM?recognizeRapidFormula:null);
    for(const reader of [primary,secondary].filter(Boolean)){
      try{
        const out=await reader(pixels,{signal,onProgress});
        if(out?.tex&&out.terminated!==false)return out.tex;
      }catch(e){
        if(e.name==='AbortError')throw e;
      }
    }
    return null;
  };
  for(const [index,r] of regions.entries()){
    check();if(r.label!=='formula'){sourceRegions.push(r);continue;}
    const candidates=lines.filter(l=>overlap(lineBox(l),r)>Math.max(1,(l.right-l.left)*(l.bottom-l.top))*.2);
    const text=verifiedLine(candidates,r);
    const baseTex=text?formulaTextTex(text):comparisonAlphabet?sourceFormulaTex(regionInk(canvas,r),comparisonAlphabet):null;
    let compiled=null,handledMixed=false;
    if(baseTex){
      try{
        const norm=canonicalizeFormulaTex(baseTex,{inline:false});
        compiled=await compileFormula(norm.tex,{display:norm.display});check();
      }catch(e){if(e.name==='AbortError')throw e;}
    }
    if(!compiled&&!formulaModelUnavailable){
      try{
        onProgress(`正在识别并统一第 ${index+1} / ${regions.length} 个公式区域…`,72);
        const pixels=r.imageData||regionInk(canvas,r),split=splitFormulaLabelPrefix({...r,imageData:pixels},{words:symbolWords,alternatives:symbolWordSets,references:labelReferences});
        const math=split.split?split.segments.find(s=>s.kind==='math'):null;
        const rowCandidates=candidates.filter(l=>(l.top+l.bottom)/2>=r.y&&(l.top+l.bottom)/2<r.y+r.h),witness=(r.anchors?.length?r.anchors:rowCandidates.map(l=>l.text)).join(' '),detailWitness=rowCandidates.map(l=>l.text).join(' '),wordWitness=symbolWords.filter(w=>w.bbox&&w.bbox.x0>=r.x-2&&w.bbox.x1<=r.x+r.w+2&&w.bbox.y0>=r.y-2&&w.bbox.y1<=r.y+r.h+2).sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text).join(' ');
        const origin=math||r,sourceCharacterSets=symbolWordSets.map(words=>words.flatMap(w=>w.symbols||[]).filter(s=>s.bbox&&(s.bbox.y0+s.bbox.y1)/2>=origin.y&&(s.bbox.y0+s.bbox.y1)/2<origin.y+origin.h&&s.bbox.x0>=origin.x-2&&s.bbox.x1<=origin.x+origin.w+2).map(s=>({...s,bbox:{x0:s.bbox.x0-origin.x,x1:s.bbox.x1-origin.x,y0:s.bbox.y0-origin.y,y1:s.bbox.y1-origin.y}})));
        compiled=await recognizeSourceFormula(math?.imageData||pixels,{signal,onProgress,recognize:recognizeFormula,fallback:recognizeFormulaFallback,readWitness,sourceCharacterSets,compile:compileFormula,witness:[witness,detailWitness,wordWitness]});
        if(compiled&&split.split){
          const label=split.segments.find(s=>s.kind==='label').text;
          if(/^[\u3400-\u9fff\s：:，,。.;；∴•·]+$/u.test(label)){
            handledMixed=await addMixedSegments(r,decomposeRecognizedBlock({kind:'formula',text:`\\text{${label}}${compiled.tex}`}),compiled.tex);
            if(handledMixed){for(const l of candidates)linearLines.delete(l);compiled=null;}
          }
        }
        // When strict pixel-atlas matching rejects valid complex math (\boxed, matrices,
        // integrals, multi-layer fractions), compile the ONNX formula model output directly
        // into the unified handwritten formula representation!
        if(!compiled&&!handledMixed){
          const rawFormulaTex=await directFormulaRead(math?.imageData||pixels);
          if(rawFormulaTex){
            const labelPrefix=split.split?split.segments.find(s=>s.kind==='label')?.text||'':'';
            const fullTex=labelPrefix&&/^[\u3400-\u9fff\s：:，,。.;；∴•·]+$/u.test(labelPrefix)?`\\text{${labelPrefix}}${rawFormulaTex}`:rawFormulaTex;
            const parts=decomposeRecognizedBlock({kind:'formula',text:fullTex});
            if(parts.length){
              handledMixed=await addMixedSegments(r,parts,rawFormulaTex);
              if(handledMixed)for(const l of candidates)linearLines.delete(l);
            }
          }
        }
        check();
      }catch(e){compiled=null;if(e.name==='AbortError')throw e;if(/不支持本机|未能完成|未加载|校验失败|完整加载|模型清单/.test(e.message)){formulaModelUnavailable=true;warnings.push('本机公式模型暂不可用，未核准区域已完整保留。');}}
    }
    if(handledMixed)continue;
    if(compiled){
      const norm=canonicalizeFormulaTex(compiled.tex||baseTex,{inline:false});
      let unifiedCompiled=compiled;
      try{unifiedCompiled=await compileFormula(norm.tex,{display:norm.display});}catch{}
      addFormula(r,unifiedCompiled,text||norm.tex,{displayStyle:norm.display});for(const l of candidates)linearLines.delete(l);
    }else{sourceRegions.push(r);mathDecisions.push({mode:'source',text:candidates.map(l=>l.text).join(' ')});}
  }
  for(const l of lines){
    const b=lineBox(l);
    const cleanedLineText=String(l.text||'').replace(/^[•·▪◦]\s+/u,'').trim();
    if(linearLines.has(l)){
      try{
        const norm=canonicalizeFormulaTex(formulaTextTex(cleanedLineText),{inline:false});
        const compiled=await compileFormula(norm.tex,{display:norm.display});check();
        addFormula(b,compiled,cleanedLineText,{displayStyle:norm.display});
      }catch(e){if(e.name==='AbortError')throw e;linearLines.delete(l);}
      continue;
    }
    if(regions.some(r=>overlap(b,r)>Math.max(1,b.w*b.h)*.2))continue;
    // Also convert inline math expressions inside ordinary Chinese OCR lines into unified inline formulas!
    const mixedParts=parseMixedTextSegments(cleanedLineText);
    if(mixedParts.some(p=>p.kind==='formula')){
      try{
        if(await addMixedSegments(b,mixedParts,cleanedLineText))continue;
      }catch(e){if(e.name==='AbortError')throw e;}
    }
    blocks.push({...b,text:cleanedLineText,score:l.score});
  }
  let formulaBlob=blob;
  if(linearLines.size){const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;try{const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);ctx.fillStyle='#fff';for(const l of linearLines)ctx.fillRect(l.left-1,l.top-1,l.right-l.left+2,l.bottom-l.top+2);formulaBlob=await canvasBlob(c);}finally{c.width=1;c.height=1;}}
  if(sourceRegions.some(r=>r.label==='formula')){
    try{onProgress('正在逐字核对公式字形，保留原有上下标位置…',80);alphabet=await loadFormulaAlphabet();}catch(e){if(e.name==='AbortError')throw e;warnings.push('部分公式字形没有完成交叉核对，已保留原形。');}
  }
  for(const r of sourceRegions){check();
    const isDiagram=r.label==='image'||r.label==='chart';
    const crop={x:r.x/canvas.width,y:r.y/canvas.height,w:r.w/canvas.width,h:r.h/canvas.height};
    const model=await imageFigure(r.label==='formula'?formulaBlob:blob,crop,{ink:true,cleanDiagram:isDiagram}),token=`〔图${figures.length+1}〕`;
    model.id=crypto.randomUUID();model.token=token;
    model.name=r.label==='formula'?'公式原形 · 随当前笔迹':r.label==='table'?'表格原形':'物理 / 电路示意图';
    model.percent=Math.max(20,Math.min(86,Math.round(r.w/canvas.width*88)));
    model.sourceKind=isDiagram?'image':r.label;model.autoSize=r.label==='formula';
    figures.push(model);blocks.push({...r,text:token,figure:true});
    if(r.label==='formula'&&symbolOption&&alphabet){const image=await createImageBitmap(await (await fetch(model.data)).blob()),c=document.createElement('canvas');try{c.width=model.width;c.height=model.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,c.width,c.height);model.sourceGlyphs=symbolOptions.flatMap(option=>verifiedSymbolGlyphs(pixels,option,lines,{...model.sourceOrigin,pageWidth:canvas.width,pageHeight:canvas.height},alphabet));model.glyphCheckVersion=2;}finally{image.close();c.width=1;c.height=1;}}
    if(r.label==='formula'){model.sourceText=lines.filter(l=>overlap(lineBox(l),r)>Math.max(1,r.w*r.h)*.1).map(l=>l.text).join(' ');model.sourceCharacters=sourceCharacterHints(model,lines);const prepared=await hydrateFigure(model);figures[figures.indexOf(model)]=prepared;}
  }
  const ordered=orderDocumentBlocks(blocks),text=compactMathLines(ordered.map(b=>b.text.trim()).filter(Boolean).join('\n'));
  if(!text.trim())throw new Error('没有读取到可用内容，请换一张清晰的原稿。');if(text.length>50000||figures.length>400)throw new Error('文档内容过多，请拆分后导入。');
  const uncertain=(ocrResult?.uncertain||[]).filter(word=>text.includes(word));
  const unresolved=figures.filter(f=>f.kind==='image'&&f.sourceKind==='formula').length;
  const redrawn=figures.filter(hasSourceRedraw).length;
  if(redrawn)warnings.push(`${redrawn} 处按原形重绘为当前笔迹，可对照原图检查；这些内容不是已识别的可编辑公式。`);
  if(unresolved>redrawn)warnings.push(`${unresolved-redrawn} 处尚未完成重绘，请对照原图校对。`);
  for(const model of figures)model.importLayoutVersion=1;
  return{text,figures,warnings,mathDecisions,sourcePartition,recognizedMath:figures.filter(f=>f.kind==='formula').length,redrawn,confidence:ocrResult?.confidence??100,uncertain,preserved:figures.filter(f=>f.kind!=='formula').length};
}
export async function importDocumentImage(file,options={}){
  const image=await createImageBitmap(file,{imageOrientation:'from-image'});const raw=document.createElement('canvas');
  let cleaned={canvas:raw,owned:false};
  try{
    if(image.width*image.height>80000000)throw new Error('图片尺寸过大，请拆分。');
    const r=options.crop||{x:0,y:0,w:1,h:1},w=image.width*r.w,h=image.height*r.h;
    const scale=computeImportScale(w,h,{minWidth:920,maxWidth:1900,maxHeight:28000,maxPixels:26000000});
    raw.width=Math.max(1,Math.round(w*scale));raw.height=Math.max(1,Math.round(h*scale));
    const c=raw.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,raw.width,raw.height);
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(image,image.width*r.x,image.height*r.y,w,h,0,0,raw.width,raw.height);
    cleaned=cleanDocumentCanvas(raw,{removeDividers:true,removeCornerUi:true});
    return await importDocumentCanvas(cleaned.canvas,options);
  }finally{
    image.close();
    if(cleaned.owned)cleaned.canvas.width=cleaned.canvas.height=1;
    raw.width=raw.height=1;
  }
}
