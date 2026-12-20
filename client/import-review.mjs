import {makeFormula} from './formula.mjs?v=20261206-controls1';
import {hydrateFigure,serialFigure,validateFigure,documentIdentity,hasSourceRedraw} from './figures.mjs?v=20261206-controls1';
const references=text=>new Set(String(text).match(/〔[图式][1-9]\d{0,3}〕/gu)||[]);
export function pendingHandwritingRegions(text,figures=[]){
  const used=references(text);return figures.filter(f=>used.has(f.token)&&f.kind==='image'&&f.sourceKind==='formula'&&!hasSourceRedraw(f));
}
export function assertHandwritingImport(text,figures=[]){
  const pending=pendingHandwritingRegions(text,figures);
  if(pending.length)throw new Error(`还有 ${pending.length} 处文字或公式未完成字库重写，请先对照原图校对。原图与当前手稿均保留。`);
}
export async function rewriteImportedRegion(rich,token,{kind,value},compile=makeFormula){
  const original=rich.figures.find(f=>f.token===token);
  if(!original||original.kind!=='image'||original.sourceKind!=='formula'||!references(rich.text).has(token))throw new Error('待校对区域不存在。');
  value=String(value).trim();if(!value||value.length>2000)throw new Error('请填写本段完整内容，最多 2000 字。');
  if(/〔[图式]\d+〕/u.test(value))throw new Error('校对内容不能含有其他素材标记。');
  let figure=null,replacement=value;
  if(kind==='formula'){
    const result=await compile(value),nextToken=token.replace('图','式'),reference=original.bodyInkHeight||original.inkHeight;if(rich.figures.some(f=>f.token===nextToken))throw new Error('公式标记重复。');
    figure={id:original.id,token:nextToken,kind:'formula',sourceKind:'formula',name:'已对照原图校对',...result,width:result.drawing.viewBox[2],height:result.drawing.viewBox[3],inkHeight:453,autoSize:true,percent:75,sourceReview:{version:2,method:'user-reviewed',originalToken:token},...((original.importLayoutVersion===1||hasSourceRedraw(original))?{importLayoutVersion:1,...(reference?{reviewFrameHeight:original.height/reference}:{})}:{})};replacement=nextToken;
  }else if(kind!=='text')throw new Error('请选择普通文字或公式。');
  // Compile first; a failed correction must leave the complete source intact.
  return{...rich,text:rich.text.replaceAll(token,replacement),figures:rich.figures.flatMap(f=>f.token===token?figure?[figure]:[]:[f])};
}

const CACHE='paperly.reviewedImports.v2';
export async function importSourceKey(file){
  const data=await file.arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
}
export function saveReviewedImport(key,rich,storage=globalThis.localStorage){
  if(!/^[a-f0-9]{64}$/.test(key)||typeof rich.text!=='string'||rich.text.length>50000||!Array.isArray(rich.figures)||rich.figures.length>400)throw new Error('校对记录格式无效。');
  const used=references(rich.text);if(rich.figures.some(f=>!used.has(f.token)||(f.kind==='image'&&f.sourceKind==='formula')))throw new Error('还有未完成的原图区域，不能保存为整篇校对记录。');
  const figures=rich.figures.map(f=>validateFigure(serialFigure(f)));documentIdentity(rich.text,figures);
  let entries=[];try{entries=JSON.parse(storage.getItem(CACHE)||'[]');}catch{}
  if(!Array.isArray(entries))entries=[];
  const entry={key,version:2,text:rich.text,figures,method:rich.method||'locally-reviewed'};
  storage.setItem(CACHE,JSON.stringify([entry,...entries.filter(e=>e?.key!==key)].slice(0,3)));
}
export async function readReviewedImport(key,storage=globalThis.localStorage){
  try{
    const entries=JSON.parse(storage.getItem(CACHE)||'[]');if(!Array.isArray(entries))return null;
    const entry=entries.find(e=>e?.key===key&&e.version===2);if(!entry||typeof entry.text!=='string'||entry.text.length>50000||!Array.isArray(entry.figures)||entry.figures.length>400)return null;
    const figures=await Promise.all(entry.figures.map(hydrateFigure));if(figures.some(f=>f.kind==='image'&&f.sourceKind==='formula'))return null;assertHandwritingImport(entry.text,figures);documentIdentity(entry.text,figures);
    return{text:entry.text,figures,source:'reviewed-cache',warnings:['已复用本机保存的整篇校对结果。'],recognizedMath:figures.filter(f=>f.kind==='formula').length,preserved:figures.filter(f=>f.kind!=='formula').length,confidence:100,uncertain:[]};
  }catch{return null;}
}
