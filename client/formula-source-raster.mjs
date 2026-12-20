import {glyphSignature} from './formula-glyphs.mjs';
const cache=new Map();
// Match the rasterization of small source print at its observed resolution.
// Thresholds stay unchanged; these are independent font renders, never source
// pixels relabelled as the model's proposed character.
export function sourceRasterTemplates(chars,height,canvasFactory,families=['PaperlySourceKaTeXMain','Arial','Times New Roman']){
  if(!canvasFactory||height<1||height>100)return[];
  const key=chars+'|'+height+'|'+families.join('|');if(cache.has(key))return cache.get(key);
  const templates=[],canvas=canvasFactory(Math.ceil(height*32)+16,Math.ceil(height*3)+16),ctx=canvas.getContext('2d');
  for(const ch of chars)for(const printed of ch==='-'?['-','−']:ch==='·'?['·','⋅']:[ch])for(const family of families){
    ctx.font=`1000px "${family}"`;const metrics=ctx.measureText(printed),inkHeight=metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent;if(!inkHeight)continue;
    for(const delta of [-.5,0,.5])for(const phase of [0,.5]){
      const size=(height+delta)/inkHeight*1000;if(size<=0)continue;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.font=`${size}px "${family}"`;ctx.fillStyle='#000';const m=ctx.measureText(printed);ctx.fillText(printed,8+phase+(m.actualBoundingBoxLeft||0),8+phase+m.actualBoundingBoxAscent);
      const image=ctx.getImageData(0,0,canvas.width,canvas.height);let left=canvas.width,top=canvas.height,right=-1,bottom=-1;
      for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(image.data[(y*image.width+x)*4+3]>=65){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
      if(right>=left){const box={left,top,w:right-left+1,h:bottom-top+1};templates.push({ch,ratio:box.w/box.h,rows:glyphSignature(image,box)});}
    }
  }
  if(cache.size>250)cache.delete(cache.keys().next().value);cache.set(key,templates);return templates;
}
