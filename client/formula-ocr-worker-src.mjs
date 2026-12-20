import * as ort from 'onnxruntime-web/wasm';
import {createRapidFormulaRecognizer} from './formula-ocr-core.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
ort.env.wasm.wasmPaths=new URL('../math-ocr/ort/',import.meta.url).href;
let loading;
async function recognizer(id){
  loading||=(async()=>{
    const manifest=await(await fetch(new URL('models/manifest.json',import.meta.url))).json();
    return createRapidFormulaRecognizer({ort,loadModel:async name=>{
      const expected=manifest.files[name];if(!expected)throw new Error('公式模型清单无效。');
      self.postMessage({id,progress:`正在准备本机公式识别模型（首次约 171 MB）· ${name}`});
      const response=await fetch(new URL('models/'+name+'?v='+expected.sha256.slice(0,12),import.meta.url),{cache:'force-cache'});
      if(!response.ok)throw new Error('公式模型没有完整加载，请重试。');
      const bytes=await response.arrayBuffer();
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
      if(bytes.byteLength!==expected.bytes||hash!==expected.sha256)throw new Error('公式模型校验失败，请刷新重试。');
      return new Uint8Array(bytes);
    }});
  })().catch(e=>{loading=null;throw e;});return loading;
}
self.onmessage=async({data})=>{
  const {id,image}=data;
  try{
    const model=await recognizer(id),result=await model.recognize(image);
    if(!result.terminated)throw new Error('公式未完整识别，已保留原形供核对。');
    self.postMessage({id,result:{tex:result.tex,requiresReview:true}});
  }catch(e){self.postMessage({id,error:e.message||'公式识别未完成。'});}
};
