import {paperToInk,diagramPaperToInk,inkGlyphHeight} from './ink-cutout.mjs?v=20261214-real12';
import {createPaperCanvas} from './paper-scene.mjs?v=20261214-real12';
import {drawFormula,makeFormula} from './formula.mjs?v=20261207-real3';
import {handInkPixels} from './formula-handwriting.mjs?v=20261123-font22';
import {prepareFormulaGlyphs} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {prepareSourceRedraw,drawSourceRedraw,hasSourceRedraw} from './source-redraw.mjs?v=20261206-controls1';
export {hasSourceRedraw};
const handwritingMasks=new WeakMap();
function handwritingMask(reference,model,options){
  if(model.sourceKind!=='formula')return model.image;
  if(!options.humanize)return model.image;
  const variation=options.humanize?Math.max(0,Math.min(1,(options.naturalness??50)/100)):0,amount=options.humanize&&options.preserveFontShape===false&&(model.bodyInkHeight||model.inkHeight||24)>=14?.14+.12*variation:0;
  const key=`${options.font||'like'}:${options.seed||1}:${options.preserveFontShape!==false}:${Math.round(amount*100)}:${Math.round(variation*100)}`;
  let cache=handwritingMasks.get(model.image);if(!cache){cache=new Map();handwritingMasks.set(model.image,cache);}if(cache.has(key))return cache.get(key);
  const scale=Math.min(2.5,2400/model.width,Math.sqrt(750000/(model.width*model.height)),64/(model.bodyInkHeight||model.inkHeight||24)),w=Math.max(1,Math.round(model.width*scale)),h=Math.max(1,Math.round(model.height*scale)),canvas=createPaperCanvas(reference,w,h),ctx=canvas.getContext('2d');
  ctx.drawImage(model.image,0,0,w,h);const pixels=ctx.getImageData(0,0,w,h),styled=handInkPixels(pixels,{amount,variation,seed:options.seed||1,em:(model.bodyInkHeight||model.inkHeight||24)*scale,pressure:0});pixels.data.set(styled.data);ctx.putImageData(pixels,0,0);
  // Only whole, verified formulas are rewritten in the selected font. An
  // unresolved source must not become a printed/handwritten glyph patchwork.
  if(cache.size>=3){const oldest=cache.keys().next().value,old=cache.get(oldest);old.width=1;old.height=1;cache.delete(oldest);}cache.set(key,canvas);return canvas;
}
const TOKEN=/〔[图式][1-9]\d{0,3}〕/gu;
export function figureReferences(text){return [...String(text).matchAll(TOKEN)].map(m=>({token:m[0],start:m.index,end:m.index+m[0].length}));}
export function nextFigureToken(models,kind='drawing'){
  const numbers=models.map(m=>Number(m.token.match(/\d+/)?.[0])||0);
  return `〔${kind==='formula'?'式':'图'}${Math.max(0,...numbers)+1}〕`;
}
export function figureUnits(text,units,models=[]){
  const lookup=new Map(models.map(m=>[m.token,m])),refs=figureReferences(text),result=[];let i=0;
  for(const ref of refs){
    while(i<units.length&&units[i].start<ref.start)result.push(units[i++]);
    const model=lookup.get(ref.token);if(!model)throw new Error(`${ref.token} 的素材没有加载。请恢复手稿文件，或删除此标记。`);
    while(i<units.length&&units[i].start<ref.end)i++;
    result.push({ch:'',start:ref.start,end:ref.end,figure:model});
  }
  return result.concat(units.slice(i));
}
export function figureSize(model,areaWidth,areaHeight,fontSize=23,style={}){
  const ratio=model.kind==='formula'?model.drawing.viewBox[2]/model.drawing.viewBox[3]:model.width/model.height;
  const formula=model.sourceKind==='formula'||model.kind==='formula',sizeFactor=formula?(style.size||1)*(style.formulaScale||100)/100:1,spacing=1;
  let w=model.autoSize&&model.inkHeight?model.width*fontSize*(style.fontInkRatio||.63)/(model.bodyInkHeight||model.inkHeight):areaWidth*Math.max(.15,Math.min(1,(model.percent||75)/100))*(formula?fontSize/(model.baseFontSize||23):1);
  let h=w/ratio;w*=sizeFactor*spacing;h*=sizeFactor;
  if(w>areaWidth){h*=areaWidth/w;w=areaWidth;}
  if(h>areaHeight){h=areaHeight;w=h*ratio;}
  return {w,h};
}
function wave(n,seed){const x=Math.sin(n*127.1+seed*311.7)*43758.5453;return (x-Math.floor(x))-.5;}
export function strokePoints(stroke,wobble=0,seed=1){
  const [a,b]=[stroke.points[0],stroke.points.at(-1)];if(!a)return [];
  let points=stroke.points;
  if(stroke.tool!=='pen'){
    const [x,y]=a,[ex,ey]=b,dx=ex-x,dy=ey-y;
    if(stroke.tool==='ellipse')points=Array.from({length:81},(_,i)=>[x+dx/2+dx/2*Math.cos(i/80*Math.PI*2),y+dy/2+dy/2*Math.sin(i/80*Math.PI*2)]);
    else if(stroke.tool==='rect')points=[[x,y],[ex,y],[ex,ey],[x,ey],[x,y]];
    else points=[a,b];
  }
  const output=[];
  for(let i=0;i<points.length;i++){
    if(i){const p=points[i-1],q=points[i],count=Math.max(1,Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/10));for(let j=1;j<count;j++)output.push([p[0]+(q[0]-p[0])*j/count,p[1]+(q[1]-p[1])*j/count]);}
    output.push(points[i]);
  }
  return output.map(([x,y],i)=>[x+wave(i,seed)*wobble,y+wave(i+157,seed)*wobble]);
}
export function drawFigure(ctx,model,x,y,w,h,ink,options={}){
  if(model.kind==='formula'){drawFormula(ctx,model.drawing,x,y,w,h,ink,options);return;}
  const matrix=ctx.getTransform(),baseScale=Math.sqrt(Math.abs(matrix.a*matrix.d-matrix.b*matrix.c));
  ctx.save();ctx.translate(x,y);ctx.scale(w/model.width,h/model.height);
  if(model.kind==='image'){
    if(!model.image)throw new Error('原图尚未加载。');
    if(hasSourceRedraw(model))drawSourceRedraw(ctx,model,ink,{...options,baseScale});
    else if(model.renderMode==='ink'){
      const penImage=handwritingMask(ctx.canvas,model,options);
      const mask=createPaperCanvas(ctx.canvas,penImage.width,penImage.height);
      try{
        const c=mask.getContext('2d');
        c.drawImage(penImage,0,0);
        c.globalCompositeOperation='source-in';
        c.fillStyle=ink;
        c.fillRect(0,0,mask.width,mask.height);
        if(model.sourceKind==='formula'&&options.humanize)ctx.globalAlpha*=.91+Math.min(.38,options.pressure||0)*.1;
        ctx.drawImage(mask,0,0,model.width,model.height);
      }finally{mask.width=1;mask.height=1;}
    }else ctx.drawImage(model.image,0,0,model.width,model.height);
  }else{
    ctx.strokeStyle=ink;ctx.lineCap='round';ctx.lineJoin='round';
    model.strokes.forEach((stroke,i)=>{
      const points=strokePoints(stroke,model.wobble||0,i+1);if(!points.length)return;
      ctx.lineWidth=stroke.lineWidth||2.8;ctx.beginPath();points.forEach(([px,py],j)=>j?ctx.lineTo(px,py):ctx.moveTo(px,py));
      if(points.length===1){ctx.lineTo(points[0][0]+.1,points[0][1]);}ctx.stroke();
      if(stroke.tool==='arrow'&&points.length>1){const a=points.at(-2),b=points.at(-1),angle=Math.atan2(b[1]-a[1],b[0]-a[0]);ctx.beginPath();ctx.moveTo(b[0]-14*Math.cos(angle-.4),b[1]-14*Math.sin(angle-.4));ctx.lineTo(...b);ctx.lineTo(b[0]-14*Math.cos(angle+.4),b[1]-14*Math.sin(angle+.4));ctx.stroke();}
    });
  }ctx.restore();
}
export function serialFigure(model){const {image,sourceRedraw,sourceWindow,...stored}=model;return stored;}
export function validateFigure(value){
  const m=structuredClone(serialFigure(value));
  if(m.importLayoutVersion!==undefined&&m.importLayoutVersion!==1)throw new Error('导入排版版本无效。');
  if(m.reviewFrameHeight!==undefined&&(m.kind!=='formula'||!Number.isFinite(m.reviewFrameHeight)||m.reviewFrameHeight<=0||m.reviewFrameHeight>2400))throw new Error('校对区域行高无效。');
  if(!/^〔[图式][1-9]\d{0,3}〕$/u.test(m.token)||!['formula','drawing','image'].includes(m.kind)||typeof m.id!=='string'||m.id.length>100)throw new Error('手稿素材格式无效。');
  if(m.inkHeight!==undefined&&(!Number.isFinite(m.inkHeight)||m.inkHeight<1||m.inkHeight>2400))throw new Error('墨迹字高无效。');if(m.autoSize!==undefined)m.autoSize=m.autoSize===true;
  if(m.inline!==undefined)m.inline=m.inline===true;
  if(m.displayStyle!==undefined)m.displayStyle=m.displayStyle===true;
  if(m.bodyInkHeight!==undefined&&(!Number.isFinite(m.bodyInkHeight)||m.bodyInkHeight<1||m.bodyInkHeight>2400))throw new Error('正文字高无效。');
  if(m.sourceGlyphs!==undefined){if(!Array.isArray(m.sourceGlyphs)||m.sourceGlyphs.length>5000||m.sourceGlyphs.some(g=>typeof g.ch!=='string'||Array.from(g.ch).length!==1||![g.x,g.y,g.w,g.h,g.score].every(Number.isFinite)||g.x<0||g.y<0||g.w<=0||g.h<=0||g.x+g.w>m.width+1||g.y+g.h>m.height+1||g.score<.8||g.score>1))throw new Error('公式字形坐标无效。');}
  if(m.sourceCharacters!==undefined&&(!Array.isArray(m.sourceCharacters)||m.sourceCharacters.length>1000||m.sourceCharacters.some(g=>typeof g.ch!=='string'||!/^[\u3400-\u9fff]$/u.test(g.ch)||![g.x,g.y,g.w,g.h,g.score].every(Number.isFinite)||g.x<0||g.y<0||g.w<=0||g.h<=0||g.x+g.w>m.width+1||g.y+g.h>m.height+1||g.score<.98||g.score>1)))throw new Error('原图文字位置无效。');
  if(m.glyphHints!==undefined){if(!Array.isArray(m.glyphHints)||m.glyphHints.length>160||m.glyphHints.some(g=>typeof g.ch!=='string'||Array.from(g.ch).length!==1||!Number.isFinite(g.ratio)||g.ratio<=0||g.ratio>20||!Array.isArray(g.rows)||g.rows.length!==32||!g.rows.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffff)))throw new Error('公式字形样本无效。');}
  m.percent=Math.max(15,Math.min(100,Number(m.percent)||75));m.name=String(m.name||m.token).slice(0,100);
  if(m.kind==='formula'){
    if(typeof m.tex!=='string'||m.tex.length>2500||!Array.isArray(m.drawing?.viewBox)||m.drawing.viewBox.length!==4||!m.drawing.viewBox.every(Number.isFinite)||m.drawing.viewBox[2]<=0||m.drawing.viewBox[3]<=0||!Array.isArray(m.drawing.commands)||m.drawing.commands.length>16000)throw new Error('公式素材无效。');
    for(const c of m.drawing.commands){if(!['path','rect','text'].includes(c.type)||!Array.isArray(c.m)||c.m.length!==6||!c.m.every(Number.isFinite))throw new Error('公式坐标无效。');if(c.type==='path'&&(typeof c.d!=='string'||c.d.length>200000||!/^[MmLlHhVvCcSsQqTtAaZz\d\s.,+eE-]*$/.test(c.d)))throw new Error('公式路径无效。');if(c.ch!==undefined&&(typeof c.ch!=='string'||Array.from(c.ch).length!==1||!Array.isArray(c.box)||c.box.length!==4||!c.box.every(Number.isFinite)||c.box[2]<=0||c.box[3]<=0||c.box.some(n=>Math.abs(n)>100000)))throw new Error('公式字形边界无效。');if(c.clips!==undefined&&(!Array.isArray(c.clips)||c.clips.length>16||c.clips.some(v=>!Array.isArray(v.m)||v.m.length!==6||![...v.m,v.x,v.y,v.w,v.h].every(Number.isFinite)||v.w<=0||v.h<=0)))throw new Error('公式局部视口无效。');if(c.type==='rect'&&![c.x,c.y,c.w,c.h].every(Number.isFinite))throw new Error('公式尺寸无效。');if(c.type==='text'&&(typeof c.text!=='string'||c.text.length>1000||!Number.isFinite(c.size)))throw new Error('公式字形无效。');}
  }else{
    if(![m.width,m.height].every(n=>Number.isFinite(n)&&n>0&&n<=2400))throw new Error('图形尺寸无效。');
    if(m.kind==='image'){if(m.renderMode!==undefined&&!['original','ink'].includes(m.renderMode))throw new Error('图形墨迹模式无效。');if(typeof m.data!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(m.data)||m.data.length>22000000)throw new Error('原图格式或大小无效。');}
    else{if(!Array.isArray(m.strokes)||m.strokes.length>500||m.strokes.reduce((n,s)=>n+(s.points?.length||0),0)>60000)throw new Error('绘图过于复杂。');for(const s of m.strokes){if(!['pen','line','arrow','rect','ellipse'].includes(s.tool)||!Array.isArray(s.points)||!s.points.length||!Number.isFinite(s.lineWidth)||s.lineWidth<.5||s.lineWidth>12||s.points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(n=>Number.isFinite(n)&&n>=-1&&n<=2401)))throw new Error('绘图笔画无效。');}m.wobble=Math.max(0,Math.min(8,Number(m.wobble)||0));}
  }return m;
}
export async function hydrateFigure(value){
  const m=validateFigure(value);
  if(m.kind==='image'){
    m.image=await createImageBitmap(await (await fetch(m.data)).blob());
    await prepareFormulaGlyphs(m,(w,h)=>createPaperCanvas(null,w,h));
    prepareSourceRedraw(m,(w,h)=>createPaperCanvas(null,w,h));
  }else if(m.kind==='formula'&&m.drawing.fontVersion!==10&&globalThis.window?.document?.head){
    try{
      const compiled=await makeFormula(m.tex,{display:null,inline:Boolean(m.inline)});
      m.drawing=compiled.drawing;
      m.tex=compiled.tex;
      m.displayStyle=Boolean(compiled.displayStyle);
      if(m.autoSize)[m.width,m.height]=m.drawing.viewBox.slice(2);
    }catch{/* Keep a readable saved formula if its old TeX cannot be recompiled. */}
  }
  return m;
}
function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open('paperly.report.figures.v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('models',{keyPath:'id'});r.onerror=()=>reject(new Error('浏览器不允许保存图形，请允许本站本地存储后重试。'));r.onsuccess=()=>resolve(r.result);});}
export async function saveFigure(model){const stored=validateFigure(model),db=await database();try{await new Promise((resolve,reject)=>{const tx=db.transaction('models','readwrite');tx.objectStore('models').put(stored);tx.oncomplete=resolve;tx.onerror=()=>reject(new Error('图形草稿保存失败，可能是浏览器空间不足。'));tx.onabort=tx.onerror;});}finally{db.close();}}
export async function restoreFigures(ids=[]){if(!ids.length)return [];if(ids.length>400)throw new Error('手稿最多保存 400 个图形或公式。');const db=await database();let values;try{values=await Promise.all(ids.map(id=>new Promise((resolve,reject)=>{const r=db.transaction('models').objectStore('models').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);})))}finally{db.close();}return Promise.all(values.filter(Boolean).map(hydrateFigure));}
export async function imageFigure(blob,crop=null,{ink=false,cleanDiagram=false}={}){
  const image=await createImageBitmap(blob);try{
    const region=crop||{x:0,y:0,w:1,h:1},sw=image.width*region.w,sh=image.height*region.h;if(sw<2||sh<2)throw new Error('裁剪区域太小。');
    const scale=Math.min(1,2000/Math.max(sw,sh)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));
    canvas.getContext('2d').drawImage(image,image.width*region.x,image.height*region.y,sw,sh,0,0,canvas.width,canvas.height);
    let output=canvas,inkHeight=0,inkBox={x:0,y:0};
    if(ink){
      const ctx=canvas.getContext('2d'),pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      const box=cleanDiagram?diagramPaperToInk(pixels):paperToInk(pixels);
      inkBox=box;inkHeight=inkGlyphHeight(pixels);ctx.putImageData(pixels,0,0);
      output=document.createElement('canvas');output.width=box.w;output.height=box.h;
      output.getContext('2d').drawImage(canvas,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
    }
    return {kind:'image',width:output.width,height:output.height,data:output.toDataURL('image/png'),percent:75,...(ink?{renderMode:'ink',inkHeight,sourceOrigin:{x:image.width*region.x+inkBox.x/scale,y:image.height*region.y+inkBox.y/scale,scale}}:{})};
  }finally{image.close();}
}
// Body identity includes actual figure content & freeform spot-note text; presentation changes stay free.
export function documentIdentity(text,models=[],spotNotes=[]){
  const lookup=new Map(models.map(m=>[m.token,m]));
  const base=String(text).replace(TOKEN,token=>{const m=lookup.get(token);if(!m)throw new Error(`${token} 的素材缺失。`);return '\n[paperly-figure:'+JSON.stringify(m.kind==='formula'?{kind:m.kind,tex:m.tex}:m.kind==='image'?{kind:m.kind,data:m.data}:{kind:m.kind,strokes:m.strokes.map(s=>({tool:s.tool,points:s.points}))})+']\n';});
  const spots=(Array.isArray(spotNotes)?spotNotes:[]).map(n=>String(n?.text||'').trim()).filter(Boolean);
  return spots.length?`${base}\n[paperly-spots:${JSON.stringify(spots)}]`:base;
}
