import {measureAiSource,planAiBatches} from './ai-source-regions.mjs?v=20261202-unified1';
import {sliceCanvasByBlankBands} from './long-image-slicer.mjs';
const check=signal=>{if(signal?.aborted)throw new DOMException('已取消识别','AbortError');};

export function renderCleanSlice(source,slice){
  const zoom=source.width<880?Math.min(1.65,1080/Math.max(1,source.width)):1;
  const pad=18,w=Math.max(1,Math.round(slice.w*zoom)),h=Math.max(1,Math.round(slice.h*zoom));
  const canvas=document.createElement('canvas');
  canvas.width=w+pad*2;
  canvas.height=h+pad*2;
  canvas.frameMeta={pad,zoom,frameW:canvas.width,frameH:canvas.height};
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ffffff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(source,slice.x,slice.y,slice.w,slice.h,pad,pad,w,h);
  return canvas;
}

export function mapSliceBboxToCanvas(bbox,slice,frameMeta,canvasW,canvasH){
  if(!Array.isArray(bbox)||bbox.length!==4||!canvasW||!canvasH)return null;
  const [l,t,r,d]=bbox;
  if(!slice||!frameMeta){
    const x=Math.max(0,Math.min(1,l/1000)),y=Math.max(0,Math.min(1,t/1000));
    return{x,y,w:Math.max(0,Math.min(1-x,(r-l)/1000)),h:Math.max(0,Math.min(1-y,(d-t)/1000))};
  }
  const {pad=18,zoom=1,frameW,frameH}=frameMeta;
  const px0=Math.max(0,Math.min(canvasW,slice.x+((l/1000)*frameW-pad)/zoom));
  const py0=Math.max(0,Math.min(canvasH,slice.y+((t/1000)*frameH-pad)/zoom));
  const px1=Math.max(px0,Math.min(canvasW,slice.x+((r/1000)*frameW-pad)/zoom));
  const py1=Math.max(py0,Math.min(canvasH,slice.y+((d/1000)*frameH-pad)/zoom));
  return{x:px0/canvasW,y:py0/canvasH,w:(px1-px0)/canvasW,h:(py1-py0)/canvasH};
}

// Slice long images strictly at empty horizontal gaps / section dividers and send
// intact, natural context slices to the multimodal vision model.
export async function readAiSlices(canvas,{signal,onProgress=()=>{},request=fetch}={}){
  check(signal);
  const {slices,em,dividers}=sliceCanvasByBlankBands(canvas,{targetAspect:1.24,minSliceHeight:560,maxSliceHeight:1420});
  const blocks=[],warnings=[],usage={inputTokens:0,outputTokens:0};
  let cachedSegments=0,model='deepseek-flash';
  for(const [index,slice] of slices.entries()){
    check(signal);
    onProgress(
      slices.length>1
        ?`已按空白间隙智能切分 ${slices.length} 片 · 正在多模态识别第 ${index+1} / ${slices.length} 片…`
        :'正在多模态识别正文与抽象公式…',
      8+Math.round(index/slices.length*52),
    );
    const frame=renderCleanSlice(canvas,slice);
    const frameMeta=frame.frameMeta;
    let response;
    try{
      const payload={image:frame.toDataURL('image/png'),slice:true};
      if(payload.image.length>18*1024*1024-2048)throw new Error('识别切片过大，请缩小裁剪范围。');
      response=await request('/api/ai/recognize',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal});
    }finally{frame.width=frame.height=1;}
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'AI 识别未完成，当前手稿保留。');
    check(signal);
    if(!Array.isArray(result.blocks)||!result.blocks.length)throw new Error('AI 未返回该切片的识别内容，原稿已保留。');
    model=result.model||model;
    for(const b of result.blocks)blocks.push({...b,slice,frameMeta});
    warnings.push(...(result.warnings||[]));
    if(result.cached)cachedSegments++;
    else{
      usage.inputTokens+=result.usage?.inputTokens||0;
      usage.outputTokens+=result.usage?.outputTokens||0;
    }
  }
  return{blocks,warnings,usage,cachedSegments,segmentCount:slices.length,slices,em,dividersCount:dividers.length,model};
}
export function renderAiBatch(source,regions){
  const zoom=source.width<820?Math.min(1.6,960/Math.max(1,source.width)):1;
  const contentW=Math.round(source.width*zoom),padLeft=68;
  const canvas=document.createElement('canvas');
  canvas.width=contentW+padLeft+16;
  canvas.height=40+regions.reduce((h,r)=>h+Math.max(28,Math.round(r.h*zoom))+18,0);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.font='bold 14px sans-serif';ctx.fillStyle='#b52121';
  ctx.fillText('红色 # 编号仅用于定位，不属于原文',6,22);
  let y=40;
  for(const r of regions){
    const rw=Math.max(1,Math.round(r.w*zoom)),rh=Math.max(1,Math.round(r.h*zoom)),rowH=Math.max(28,rh);
    ctx.fillStyle='#b52121';ctx.fillText('#'+r.id,6,y+Math.min(20,rowH-4));
    ctx.drawImage(source,r.x,r.y,r.w,r.h,padLeft+Math.round(r.x*zoom),y+Math.floor((rowH-rh)/2),rw,rh);
    ctx.fillStyle='#e8e8e8';ctx.fillRect(padLeft-4,y+rowH+8,contentW+8,1);
    y+=rowH+18;
  }
  return canvas;
}
export async function readAiRegions(canvas,{signal,onProgress=()=>{},request=fetch}={}){
  check(signal);const alignment=measureAiSource(canvas),batches=planAiBatches(alignment.regions,canvas.width),blocks=[],warnings=[],usage={inputTokens:0,outputTokens:0};let cachedSegments=0,model='deepseek-flash';
  for(const [index,regions]of batches.entries()){
    check(signal);onProgress(`AI 长图识别：第 ${index+1} / ${batches.length} 段，每段保留完整公式…`,8+Math.round(index/batches.length*47));
    const frame=renderAiBatch(canvas,regions);let response;try{const payload={image:frame.toDataURL('image/png'),rows:regions.map(r=>r.id)};if(payload.image.length>18*1024*1024-2048)throw new Error('识别区域过大，请缩小裁剪范围。');response=await request('/api/ai/recognize',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal});}finally{frame.width=frame.height=1;}
    const result=await response.json();if(!response.ok)throw new Error(result.error||'AI 识别未完成，当前手稿保留。');check(signal);
    if(!Array.isArray(result.blocks)||result.blocks.length!==regions.length||result.blocks.some((b,i)=>b.row!==regions[i].id))throw new Error('AI 识别编号不完整，原稿已保留。');
    model=result.model||model;blocks.push(...result.blocks);warnings.push(...(result.warnings||[]));if(result.cached)cachedSegments++;else{usage.inputTokens+=result.usage?.inputTokens||0;usage.outputTokens+=result.usage?.outputTokens||0;}
  }
  return{blocks,warnings,usage,cachedSegments,segmentCount:batches.length,model,sourceAlignment:alignment};
}
