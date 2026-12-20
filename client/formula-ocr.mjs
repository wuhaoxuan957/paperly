let worker=null,pending=null,sequence=0;
export function recognizeFormulaPixels(image,{signal,onProgress=()=>{}}={}){
  if(typeof Worker==='undefined')return Promise.reject(new Error('当前环境不支持本机公式识别。'));
  if(pending)return Promise.reject(new Error('公式识别正在进行，请稍候。'));
  const pixels={width:image.width,height:image.height,data:new Uint8ClampedArray(image.data)},id=++sequence;
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{signal?.removeEventListener('abort',abort);pending=null;};
    const abort=()=>{worker?.terminate();worker=null;cleanup();reject(new DOMException('已取消公式识别','AbortError'));};
    if(signal?.aborted){abort();return;}
    pending=id;try{worker||=new Worker(new URL('assets/formula-ocr/formula-worker.mjs?v=20261126-import2',import.meta.url),{type:'module'});}catch(error){cleanup();reject(error);return;}
    worker.onmessage=({data})=>{
      if(data.id!==id)return;
      if(data.progress){onProgress(data.progress,72);return;}
      cleanup();if(data.error)reject(new Error(data.error));else resolve(data.result);
    };
    worker.onerror=()=>{worker?.terminate();worker=null;cleanup();reject(new Error('本机公式识别未能完成，请重试或保留原形。'));};
    signal?.addEventListener('abort',abort,{once:true});worker.postMessage({id,image:pixels},[pixels.data.buffer]);
  });
}
