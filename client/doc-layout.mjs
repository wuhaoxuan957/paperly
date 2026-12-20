import {sliceCanvasByBlankBands} from './long-image-slicer.mjs';
let worker=null,pending=null;
function runSingleLayoutSlice(sliceCanvas,{signal,onProgress=()=>{}}={}){
  const resized=document.createElement('canvas');resized.width=resized.height=480;const ctx=resized.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,480,480);ctx.drawImage(sliceCanvas,0,0,480,480);const image=ctx.getImageData(0,0,480,480);resized.width=resized.height=1;
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{signal?.removeEventListener('abort',abort);};
    const abort=()=>{worker?.terminate();worker=null;cleanup();reject(new DOMException('已取消文档识别','AbortError'));};
    if(signal?.aborted){abort();return;}
    worker||=new Worker(new URL('assets/math-ocr/layout-worker.mjs?v=20261123-font22',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{if(data.progress){onProgress(data.progress,5);return;}cleanup();if(data.error)reject(new Error(data.error));else resolve(data.boxes||[]);};
    worker.onerror=()=>{worker?.terminate();worker=null;cleanup();reject(new Error('文档检测未能完成，请保留原图或重试。'));};
    signal?.addEventListener('abort',abort,{once:true});worker.postMessage({image,width:sliceCanvas.width,height:sliceCanvas.height},[image.data.buffer]);
  });
}
export async function detectDocumentLayout(canvas,{signal,onProgress=()=>{}}={}){
  if(typeof Worker==='undefined')throw new Error('当前环境不支持本地文档检测；请核对原图。');
  if(pending)throw new Error('文档检测正在进行，请稍候。');
  pending=true;
  try{
    const {slices}=sliceCanvasByBlankBands(canvas);
    if(slices.length<=1)return await runSingleLayoutSlice(canvas,{signal,onProgress});
    const allBoxes=[];
    for(const [i,slice] of slices.entries()){
      if(signal?.aborted)throw new DOMException('已取消文档识别','AbortError');
      onProgress(`正在智能分区检测版面与公式：第 ${i+1} / ${slices.length} 段…`,Math.min(18,4+Math.round((i/slices.length)*14)));
      const sub=document.createElement('canvas');sub.width=slice.w;sub.height=slice.h;
      try{
        const sctx=sub.getContext('2d');sctx.fillStyle='#fff';sctx.fillRect(0,0,sub.width,sub.height);
        sctx.drawImage(canvas,slice.x,slice.y,slice.w,slice.h,0,0,slice.w,slice.h);
        const boxes=await runSingleLayoutSlice(sub,{signal,onProgress});
        for(const b of boxes)allBoxes.push({...b,x:b.x+slice.x,y:b.y+slice.y});
      }finally{sub.width=sub.height=1;}
    }
    return allBoxes;
  }finally{pending=false;}
}
