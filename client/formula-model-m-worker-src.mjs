import * as ort from 'onnxruntime-web/wasm';
import {decodeFormulaNetTokens,prepareFormulaNetInput,formulaNetTex} from './formula-model-m-core.mjs';
ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=new URL('../math-ocr/ort/',import.meta.url).href;
let loading;
async function model(id){
  loading||=(async()=>{
    const manifest=await(await fetch(new URL('manifest.json',import.meta.url))).json();
    const read=async name=>{const expected=manifest.files[name];if(!expected)throw Error('公式模型清单无效。');self.postMessage({id,progress:'正在准备本机增强公式模型（首次约 592 MB），图片不会上传…'});const response=await fetch(new URL(name+'?v='+expected.sha256.slice(0,12),import.meta.url),{cache:'force-cache'});if(!response.ok)throw Error('增强公式模型没有完整加载。');const data=await response.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(b=>b.toString(16).padStart(2,'0')).join('');if(data.byteLength!==expected.bytes||hash!==expected.sha256)throw Error('增强公式模型校验失败。');return data;};
    const tokenizer=JSON.parse(new TextDecoder().decode(await read('tokenizer.json'))),session=await ort.InferenceSession.create(new Uint8Array(await read('model.onnx')),{executionProviders:['wasm'],graphOptimizationLevel:'all'});return{tokenizer,session};
  })().catch(e=>{loading=null;throw e;});return loading;
}
self.onmessage=async({data})=>{const{id,image}=data;try{const{session,tokenizer}=await model(id),pixels=prepareFormulaNetInput(image,(w,h)=>new OffscreenCanvas(w,h)),result=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',pixels,[1,1,384,384])}),ids=result[session.outputNames[0]].data;if(!Array.from(ids,Number).includes(2))throw Error('公式未完整识别，保留原形供核对。');const rawTex=decodeFormulaNetTokens(ids,tokenizer);self.postMessage({id,result:{tex:formulaNetTex(rawTex),rawTex,terminated:true,model:'PP-FormulaNet_plus-M',requiresReview:true}});}catch(e){self.postMessage({id,error:e.message||'增强公式识别失败。'});}};
