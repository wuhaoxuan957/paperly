import handwriting from './font-coverage.mjs?v=20261123-font22';
import technical from './technical-font-coverage.mjs?v=20261123-font22';
const pending=new Map();
const files={PaperlyMath:'NotoSansMath-Regular.ttf',PaperlySymbols:'NotoSansSymbols2-Regular.ttf'};
export function inRanges(ranges,code){let a=0,b=(ranges?.length||0)-1;while(a<=b){const m=(a+b)>>1,[lo,hi]=ranges[m];if(code<lo)b=m-1;else if(code>hi)a=m+1;else return true;}return false;}
export function symbolCoverage(ch,font='wenkai'){
  const cp=ch.codePointAt(0);if(inRanges(handwriting[font],cp))return'当前笔迹';
  if(inRanges(handwriting.wenkai,cp))return'后备手写字体';
  if(inRanges(technical.PaperlyMath,cp))return'数学字体';
  if(inRanges(technical.PaperlySymbols,cp))return'符号字体';
  return null;
}
const HAND_FALLBACK_STACKS=Object.freeze({
  PaperlyChenyu:'"LikeJianJianTi", "PaperlyXinye", "WenKai"',
  PaperlyTekitou:'"LikeJianJianTi", "WenKai"',
  PaperlyXinye:'"LikeJianJianTi", "WenKai"',
  PaperlyIansui:'"PingFangSaTuoTi", "LikeJianJianTi", "WenKai"',
  PaperlyChill:'"PingFangSaTuoTi", "LikeJianJianTi", "WenKai"',
  LongCang:'"WQSXT-46231", "PingFangSaTuoTi", "WenKai"',
  PaperlyLiujian:'"WQSXT-46231", "PingFangSaTuoTi", "WenKai"',
  PaperlyZhimang:'"WQSXT-46231", "PingFangSaTuoTi", "WenKai"',
});
export const fontStack=family=>`"${family}", ${HAND_FALLBACK_STACKS[family]||'"LikeJianJianTi", "WenKai"'}, "PaperlyMath", "PaperlySymbols", "KaiTi", "Segoe UI Symbol", serif`;
export async function loadTechnicalFonts(text){
  const required=new Set();
  for(const ch of new Set(String(text))){const cp=ch.codePointAt(0);if(inRanges(handwriting.wenkai,cp))continue;for(const family of Object.keys(files))if(inRanges(technical[family],cp)){required.add(family);break;}}
  await Promise.all([...required].map(family=>{
    if(!pending.has(family))pending.set(family,(async()=>{const face=new FontFace(family,`url("${new URL('assets/technical/'+files[family],import.meta.url)}")`);await face.load();document.fonts.add(face);})().catch(error=>{pending.delete(family);throw new Error('数学/符号字体未加载完成，请重试。',{cause:error});}));
    return pending.get(family);
  }));
}
