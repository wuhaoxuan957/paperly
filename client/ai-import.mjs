import {imageFigure,hydrateFigure,hasSourceRedraw} from './figures.mjs?v=20261214-real12';
import {makeFormula} from './formula.mjs?v=20261207-real3';
import {recognizeSourceFormula} from './formula-source-recognition.mjs?v=20261206-controls1';
import {readAiSlices,mapSliceBboxToCanvas} from './ai-region-reader.mjs?v=20261214-real12';
import {computeImportScale,cleanDocumentCanvas} from './long-image-slicer.mjs';
import {
  decomposeRecognizedBlock,
  canonicalizeFormulaTex,
  fallbackSafeFormulaTex,
  texToReadableText,
  compactMathLines,
} from './formula-canonical.mjs?v=20261206-noband3';

const blob=canvas=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('图片读取失败。')),'image/png'));
const abort=signal=>{if(signal?.aborted)throw new DOMException('已取消识别','AbortError');};

export async function aiStatus({signal,request=fetch}={}){
  const r=await request('/api/ai/status',{signal,cache:'no-store'});
  if(!r.ok)throw new Error('AI 服务尚未连接，本机识别仍可使用。');
  return r.json();
}

export async function importAiImage(file,{crop=null,signal,onProgress=()=>{},request=fetch,proof=recognizeSourceFormula,compile=makeFormula,engine='deepseek-vision'}={}){
  abort(signal);
  const image=await createImageBitmap(file),rawCanvas=document.createElement('canvas');
  let cleaned={canvas:rawCanvas,owned:false};
  try{
    const r=crop||{x:0,y:0,w:1,h:1};
    if(![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>1.001||r.y+r.h>1.001)throw new Error('裁剪区域无效，请恢复全图后重试。');
    const srcW=image.width*r.w,srcH=image.height*r.h;
    if(srcW*srcH>80000000)throw new Error('图片尺寸过大，请先框选一部分。');
    const scale=computeImportScale(srcW,srcH,{minWidth:920,maxWidth:1900,maxHeight:28000,maxPixels:26000000});
    rawCanvas.width=Math.max(1,Math.round(srcW*scale));
    rawCanvas.height=Math.max(1,Math.round(srcH*scale));
    const rawCtx=rawCanvas.getContext('2d');
    rawCtx.fillStyle='#fff';rawCtx.fillRect(0,0,rawCanvas.width,rawCanvas.height);
    rawCtx.imageSmoothingEnabled=true;rawCtx.imageSmoothingQuality='high';
    rawCtx.drawImage(image,image.width*r.x,image.height*r.y,srcW,srcH,0,0,rawCanvas.width,rawCanvas.height);

    cleaned=cleanDocumentCanvas(rawCanvas,{removeDividers:true,removeCornerUi:true});
    const canvas=cleaned.canvas;
    const desktop=engine==='doubao-desktop',provider=desktop?'豆包电脑版':'DeepSeek';
    const result=await readAiSlices(canvas,{signal,onProgress,request:(url,options)=>request(desktop&&url==='/api/ai/recognize'?'/api/doubao/recognize':url,options)});
    abort(signal);
    if(!Array.isArray(result.blocks)||!result.blocks.length||result.blocks.length>500)throw new Error('AI 未返回完整内容，原稿已保留。');

    const source=await blob(canvas);
    const lines=[],figures=[],aiCandidates={},aiCandidateKinds={},aiPendingTokens=[];
    const warnings=[...(result.warnings||[])];
    let recognizedMath=0,formulaCounter=0,imageCounter=0;

    for(const [index,b] of result.blocks.entries()){
      abort(signal);
      onProgress(`正在统一手写字迹与抽象公式：第 ${index+1} / ${result.blocks.length} 段…`,62+Math.round(index/result.blocks.length*34));
      const badText=/[\x00-\x07\x0b\x0e-\x1f\ufffd]/u.test(b.text||'');
      if(b.kind!=='unreadable'&&b.kind!=='diagram'&&!badText&&(b.text||'').trim()){
        const parts=decomposeRecognizedBlock(b);
        if(parts.length){
          let lineBuffer='';
          const stagedModels=[];
          for(const part of parts){
            if(part.kind==='text'){
              lineBuffer+=part.text;
              continue;
            }
            const {tex,display}=canonicalizeFormulaTex(part.tex,{inline:part.inline});
            let compiled=null,finalTex=tex;
            try{
              compiled=await compile(tex,{display,inline:Boolean(part.inline&&!display)});
            }catch(e){
              if(e.name==='AbortError')throw e;
              try{
                finalTex=fallbackSafeFormulaTex(tex);
                if(finalTex)compiled=await compile(finalTex,{display,inline:Boolean(part.inline&&!display)});
              }catch(e2){
                if(e2.name==='AbortError')throw e2;
              }
            }
            if(compiled){
              const token=`〔式${++formulaCounter}〕`;
              const model={
                id:crypto.randomUUID(),
                token,
                kind:'formula',
                sourceKind:'formula',
                inline:Boolean(part.inline&&!display),
                displayStyle:Boolean(display),
                name:'统一手写公式',
                ...compiled,
                tex:finalTex,
                width:compiled.drawing.viewBox[2],
                height:compiled.drawing.viewBox[3],
                inkHeight:453,
                autoSize:true,
                percent:75,
                importLayoutVersion:1,
                sourceReview:{version:2,method:'ai-unified-formula',coverage:1},
              };
              stagedModels.push(model);
              lineBuffer+=token;
            }else{
              lineBuffer+=texToReadableText(part.tex);
            }
          }
          if(lineBuffer.trim()){
            for(const m of stagedModels){figures.push(m);recognizedMath++;}
            lines.push(lineBuffer.trim());
            continue;
          }
        }
      }
      // Extract circuit diagrams, physics drawings (`kind === 'diagram'`), or localized unreadable graphics (`bbox`)
      // cleanly into background-free, ruled-line-free hand-drawn ink figures that follow the user's pen ink & fit ruled lines!
      if(Array.isArray(b.bbox)&&b.bbox.length===4){
        const region=mapSliceBboxToCanvas(b.bbox,b.slice,b.frameMeta,canvas.width,canvas.height);
        if(region&&region.w>0.015&&region.h>0.012&&region.h<0.82){
          try{
            const isDiagram=b.kind==='diagram';
            const original=await imageFigure(source,region,{ink:true,cleanDiagram:isDiagram});
            const token=`〔图${++imageCounter+formulaCounter}〕`;
            const pct=Math.max(20,Math.min(82,Math.round(region.w*86)));
            const inline=Boolean(b.inline&&region.w<=0.46&&region.h<=0.22);
            const figName=isDiagram&&b.text?.trim()?b.text.trim().slice(0,48):isDiagram?'物理 / 电路示意图':'原图图形保留';
            const model=await hydrateFigure({
              ...original,
              id:crypto.randomUUID(),
              token,
              sourceKind:'image',
              inline,
              name:figName,
              autoSize:false,
              percent:pct,
              importLayoutVersion:1,
            });
            figures.push(model);
            if(inline&&lines.length&&!/^〔[图式]\d+〕$/u.test(lines.at(-1))){
              lines[lines.length-1]=`${lines.at(-1)} ${token}`;
            }else{
              lines.push(token);
            }
          }catch{/* Empty ink region skipped safely. */}
        }
      }
    }

    const value=compactMathLines(lines.join('\n'));
    if(!value.trim())throw new Error('未提取到可书写的正文或公式，请检查原图清晰度。');
    if(value.length>50000)throw new Error('识别结果超过 50000 字，请分段。');
    onProgress('多模态识别与手写公式统一完成，正在落到本子上…',100);
    return{
      text:value,
      figures,
      warnings,
      recognizedMath,
      preserved:figures.filter(f=>f.kind!=='formula').length,
      redrawn:figures.filter(f=>f.kind==='image'&&hasSourceRedraw(f)).length,
      source:'ai',
      provider,
      model:result.model,
      uncertain:[],
      confidence:100,
      aiCandidates,
      aiCandidateKinds,
      aiPendingTokens,
      automaticReady:aiPendingTokens.length===0,
      usage:result.usage,
      sourceAlignment:{slices:result.slices,method:'blank-band-slices'},
      segmentCount:result.segmentCount,
      cachedSegments:result.cachedSegments,
    };
  }finally{
    image.close();
    if(cleaned.owned)cleaned.canvas.width=cleaned.canvas.height=1;
    rawCanvas.width=rawCanvas.height=1;
  }
}
