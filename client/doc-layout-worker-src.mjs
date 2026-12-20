import * as ort from 'onnxruntime-web/wasm';
import {layoutTensorPixels,decodeDocumentBoxes} from './doc-layout-core.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.wasmPaths=new URL('ort/',import.meta.url).href;
let loading;
async function load(){
  loading||=(async()=>{
    self.postMessage({progress:'首次准备本地公式与图形检测模型（约 5 MB），以后复用缓存…'});
    const [model,config]=await Promise.all([fetch(new URL('layout.onnx?v=c2336493',import.meta.url)),fetch(new URL('layout-config.json',import.meta.url)).then(r=>r.json())]);
    if(!model.ok)throw new Error('公式区域检测模型未加载，请重试。');
    const bytes=await model.arrayBuffer();
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!=='c2336493a0a13cd9b9b457ca68aea370b327c362a4a7da4917c2bba96029bceb')throw new Error('文档模型校验失败，请刷新重试。');
    return{session:await ort.InferenceSession.create(bytes,{executionProviders:['wasm']}),labels:config.label_list};
  })().catch(e=>{loading=null;throw e;});return loading;
}
self.onmessage=async({data})=>{
  try{
    const {session,labels}=await load(),input=new ort.Tensor('float32',layoutTensorPixels(data.image),[1,3,480,480]),scale=new ort.Tensor('float32',Float32Array.of(480/data.height,480/data.width),[1,2]);
    let output;try{output=await session.run({image:input,scale_factor:scale});self.postMessage({boxes:decodeDocumentBoxes(output[session.outputNames[0]].data,labels,data.width,data.height)});}finally{input.dispose();scale.dispose();for(const tensor of Object.values(output||{}))tensor.dispose();}
  }catch(e){self.postMessage({error:e.message||'文档结构识别失败。'});}
};
