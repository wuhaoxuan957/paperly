import {inkComponents,thinInkMask} from './formula-handwriting.mjs?v=20261128-redraw2';
import {FONTS} from './font-catalog.mjs?v=20261123-font22';
import {fontStack} from './technical-fonts.mjs?v=20261123-font22';
import {drawPenText,randomAt} from './writing-dynamics.mjs?v=20261206-controls1';
import {mathGlyphOpticalScale,mathInkCharacter} from './formula-font.mjs?v=20261206-controls1';
import {createPaperCanvas} from './paper-scene.mjs?v=20261206-controls1';
import {glyphSignature,matchGlyph} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {sourceRasterTemplates} from './formula-source-raster.mjs?v=20261127-v32locked3-recognition4';
const prepared=new WeakSet(),penWidths=new Map(),cjkProofs=new Map();
export const hasSourceRedraw=model=>prepared.has(model);
const zeroReferences=new Map();
// shortcut: source-image zeros need a matching numeral neighbour and raster proof; add source faces instead of guessing symbols.
function numericZeroTemplates(height,make){
  if(zeroReferences.has(height))return zeroReferences.get(height);const out=[],c=make(height*5+20,height*3+20),ctx=c.getContext('2d');ctx.font='1000px Consolas';const m=ctx.measureText('0'),inkHeight=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
  for(const ch of ['0','00','000'])for(const delta of [-.5,-.25,0,.25,.5])for(const px of [0,.25,.5,.75])for(const py of [0,.25,.5,.75]){
    ctx.clearRect(0,0,c.width,c.height);ctx.font=`${(height+delta)*1000/inkHeight}px Consolas`;const metrics=ctx.measureText(ch);ctx.fillText(ch,5+px+metrics.actualBoundingBoxLeft,5+py+metrics.actualBoundingBoxAscent);const image=ctx.getImageData(0,0,c.width,c.height);let left=c.width,right=-1,top=c.height,bottom=-1;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(image.data[(y*c.width+x)*4+3]>=65){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    if(right>=left){const box={left,top,w:right-left+1,h:bottom-top+1};out.push({ch,ratio:box.w/box.h,rows:glyphSignature(image,box)});}
  }
  c.width=c.height=1;if(zeroReferences.size>32)zeroReferences.delete(zeroReferences.keys().next().value);zeroReferences.set(height,out);return out;
}
function numericZeroGlyphs(image,parts,model,canvasFactory){
  if(!/(?:\d[\d.]*0|0[\d.]*\d)/u.test(model.sourceText||''))return[];
  const existing=model.sourceGlyphs||[],digits=existing.filter(g=>/^\d$/u.test(g.ch)),candidates=[];
  for(const p of parts){
    if(p.h<5||p.w/p.h<.35||p.w/p.h>2.8||existing.some(g=>Math.min(g.x+g.w,p.left+p.w)-Math.max(g.x,p.left)>Math.min(g.w,p.w)*.6&&Math.min(g.y+g.h,p.top+p.h)-Math.max(g.y,p.top)>Math.min(g.h,p.h)*.6))continue;
    const match=matchGlyph(glyphSignature(image,p),p.w/p.h,numericZeroTemplates(p.h,canvasFactory));
    if(match?.score>=.90)candidates.push({ch:match.ch,x:p.left,y:p.top,w:p.w,h:p.h,score:match.score,method:'numeric-zero-pixel-proof'});
  }
  const accepted=[];
  for(let changed=true;changed;){changed=false;for(const g of candidates){if(accepted.includes(g))continue;
    if([...digits,...accepted].some(d=>Math.abs(d.y+d.h-g.y-g.h)<=Math.max(d.h,g.h)*.25&&Math.abs(d.h-g.h)<=Math.max(d.h,g.h)*.25&&Math.max(g.x-d.x-d.w,d.x-g.x-g.w)<=Math.max(d.h,g.h)*.8)){accepted.push(g);changed=true;}
  }}
  return accepted;
}
function sourceCjkGlyphs(image,parts,model,canvasFactory){
  const chars=[...new Set(Array.from((model.sourceText||'')+(model.sourceCharacters||[]).map(g=>g.ch).join('')).filter(ch=>/[\u3400-\u9fff]/u.test(ch)))].join('');
  if(!chars)return[];
  const key=model.data+'|'+chars;if(cjkProofs.has(key))return cjkProofs.get(key);
  const starts=[...new Set(parts.map(p=>p.left))].sort((a,b)=>a-b),matches=[];
  for(const left of starts){
    const nearby=parts.filter(p=>p.left>=left&&p.left<left+model.inkHeight*1.5);
    const ends=[...new Set(nearby.map(p=>p.right+1))].sort((a,b)=>a-b);
    for(const right of ends){
      const owned=parts.filter(p=>p.left>=left&&p.right<right),top=Math.min(...owned.map(p=>p.top)),bottom=Math.max(...owned.map(p=>p.bottom)),w=right-left,h=bottom-top+1;
      if(!owned.length||h<model.inkHeight*.7||w/h<.65||w/h>1.3||parts.some(p=>p.left<right&&p.right>=left&&!owned.includes(p)))continue;
      if((model.sourceCharacters||[]).some(g=>Math.min(right,g.x+g.w)-Math.max(left,g.x)>Math.min(w,g.w)*.3))continue;
      const templates=sourceRasterTemplates(chars,h,(cw,ch)=>canvasFactory(Math.min(cw,h*3+16),ch),['Microsoft YaHei','SimSun','KaiTi']),match=matchGlyph(glyphSignature(image,{left,top,w,h}),w/h,templates);
      if(match?.score>=.86)matches.push({ch:match.ch,x:left,y:top,w,h,score:match.score,method:'source-cjk-pixel-proof'});
    }
  }
  if(cjkProofs.size>=50)cjkProofs.delete(cjkProofs.keys().next().value);
  const result=matches.sort((a,b)=>b.score-a.score);cjkProofs.set(key,result);return result;
}
export function sourceCharacterHints(model,lines){
  const origin=model.sourceOrigin||{x:0,y:0,scale:1},scale=origin.scale||1,hints=[];
  for(const line of lines){
    if(!Array.isArray(line.characters)||!(line.right>line.left)||line.height>line.width*.8)continue;
    for(const c of line.characters){
      if(!/^[\u3400-\u9fff]$/u.test(c.text)||c.score<.98||![c.start,c.end].every(Number.isFinite)||c.start<0||c.end>1||c.end<=c.start)continue;
      const left=(line.left+line.width*c.start-origin.x)*scale,right=(line.left+line.width*c.end-origin.x)*scale,top=(line.top-origin.y)*scale,bottom=(line.bottom-origin.y)*scale;
      if(left<-2||right>model.width+2||bottom<0||top>model.height)continue;
      const x=Math.max(0,left),y=Math.max(0,top-2),w=Math.min(model.width,right)-x,h=Math.min(model.height,bottom+2)-y;if(w<2||h<3||w/h>1.6)continue;
      hints.push({ch:c.text,x,y,w,h,score:c.score,method:'ctc-source-character'});
    }
  }
  return hints;
}
function simplify(points){
  if(points.length<3)return points;const out=[points[0]];let previous=points[0];
  for(let i=1;i<points.length-1;i++){const p=points[i],q=points[i+1],dx=q[0]-previous[0],dy=q[1]-previous[1],distance=Math.abs(dy*p[0]-dx*p[1]+q[0]*previous[1]-q[1]*previous[0])/Math.max(.001,Math.hypot(dx,dy));if(distance>.22){out.push(p);previous=p;}}
  return out.concat([points.at(-1)]);
}
function paths(mask,width,height){
  const neighbours=p=>{const x=p%width,y=Math.floor(p/width),out=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy,q=ny*width+nx;if(nx<0||nx>=width||ny<0||ny>=height||!mask[q])continue;if(dx&&dy&&(mask[y*width+nx]||mask[ny*width+x]))continue;out.push(q);}return out;};
  const points=[];for(let p=0;p<mask.length;p++)if(mask[p])points.push(p);
  const links=new Map(points.map(p=>[p,neighbours(p)])),used=new Set(),out=[],key=(a,b)=>a<b?a*mask.length+b:b*mask.length+a;
  const trace=(start,next)=>{const chain=[start];let previous=start,current=next;used.add(key(start,next));for(let n=0;n<=points.length;n++){chain.push(current);const list=links.get(current);if(list.length!==2)break;const following=list.find(p=>p!==previous);if(used.has(key(current,following)))break;used.add(key(current,following));previous=current;current=following;}out.push(simplify(chain.map(p=>[p%width+.5,Math.floor(p/width)+.5])));};
  for(const p of points)if(links.get(p).length!==2){if(!links.get(p).length)out.push([[p%width+.5,Math.floor(p/width)+.5]]);for(const q of links.get(p))if(!used.has(key(p,q)))trace(p,q);}
  for(const p of points)for(const q of links.get(p))if(!used.has(key(p,q)))trace(p,q);return out;
}
export function prepareSourceRedraw(model,canvasFactory){
  if(model.kind!=='image'||model.sourceKind!=='formula'||model.renderMode!=='ink'||!model.image)return model;
  // shortcut: large unsplit regions stay in review; split them before tracing.
  if(model.width*model.height>1500000)return model;
  const canvas=canvasFactory(model.width,model.height),ctx=canvas.getContext('2d');ctx.drawImage(model.image,0,0);const image=ctx.getImageData(0,0,model.width,model.height),{parts}=inkComponents(image),ownedPixels=new Uint8Array(image.width*image.height),used=new Set(),glyphs=[];
  const zeroGlyphs=numericZeroGlyphs(image,parts,model,canvasFactory);
  const words=[];
  for(const g of [...(model.sourceCharacters||[])].sort((a,b)=>a.x-b.x)){
    if(g.score<.98)continue;const word=words.at(-1),last=word?.at(-1);
    if(last&&Math.abs(g.y-last.y)<3&&g.x-last.x-last.w>=-1&&g.x-last.x-last.w<=2)word.push(g);else words.push([g]);
  }
  const cjk=[...sourceCjkGlyphs(image,parts,model,canvasFactory).map(g=>[g]),...words];
  const overlapRatio=(part,g)=>part.points.reduce((n,q)=>n+(q%image.width>=g.x&&q%image.width<g.x+g.w&&Math.floor(q/image.width)>=g.y&&Math.floor(q/image.width)<g.y+g.h?1:0),0)/part.points.length;
  for(const members of cjk){
    const first=members[0],g={...first,x:Math.min(...members.map(g=>g.x)),y:Math.min(...members.map(g=>g.y))};g.w=Math.max(...members.map(g=>g.x+g.w))-g.x;g.h=Math.max(...members.map(g=>g.y+g.h))-g.y;
    const points=[];let left=image.width,right=-1,top=image.height,bottom=-1,overlap=false;
    // Own complete components; a character box must never leave clipped print strokes behind.
    for(const part of parts){if(overlapRatio(part,g)<.6)continue;
      for(const q of part.points){const x=q%image.width,y=Math.floor(q/image.width);if(ownedPixels[q])overlap=true;points.push(q);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    }
    if(overlap||points.length<6||right<left)continue;for(const q of points)ownedPixels[q]=1;
    for(const member of members)glyphs.push({...member,lineTop:g.y,lineBottom:g.y+g.h,x:members.length===1?left:member.x,y:top,w:members.length===1?right-left+1:member.w,h:bottom-top+1,baseline:bottom+1,sourcePixels:points.length/members.length});
  }
  for(const g of [...(model.sourceGlyphs||[]),...zeroGlyphs].sort((a,b)=>b.score-a.score)){
    if(/[\u3400-\u9fff]/u.test(g.ch))continue;
    const owned=[];let partial=false;
    for(let i=0;i<parts.length;i++){const p=parts[i],inside=p.points.reduce((n,q)=>n+(q%image.width>=g.x-1&&q%image.width<=g.x+g.w&&Math.floor(q/image.width)>=g.y-1&&Math.floor(q/image.width)<=g.y+g.h?1:0),0);if(inside&&inside/p.points.length<.96)partial=true;if(inside/p.points.length>=.96)owned.push(i);}
    if(partial||!owned.length||owned.some(i=>used.has(i)||parts[i].points.some(q=>ownedPixels[q])))continue;
    for(const i of owned){used.add(i);for(const q of parts[i].points)ownedPixels[q]=1;}glyphs.push({...g,components:owned});
  }
  const remaining={width:image.width,height:image.height,data:new Uint8ClampedArray(image.data)};let sourcePixels=0,glyphPixels=0;for(let q=0;q<ownedPixels.length;q++){if(image.data[q*4+3]>=65)sourcePixels++;if(ownedPixels[q]){glyphPixels++;remaining.data[q*4+3]=0;}}
  const rest=inkComponents(remaining).parts,strokes=[];let tracedPixels=0;
  for(let i=0;i<rest.length;i++){
    const p=rest[i];tracedPixels+=p.points.length;const padding=2,w=p.w+padding*2,h=p.h+padding*2,zoom=3,small=canvasFactory(w,h),sc=small.getContext('2d'),rgba=sc.createImageData(w,h);for(const q of p.points)rgba.data[((Math.floor(q/image.width)-p.top+padding)*w+q%image.width-p.left+padding)*4+3]=image.data[q*4+3];sc.putImageData(rgba,0,0);
    const large=canvasFactory(w*zoom,h*zoom),lc=large.getContext('2d');lc.imageSmoothingEnabled=true;lc.imageSmoothingQuality='high';lc.drawImage(small,0,0,large.width,large.height);const pixels=lc.getImageData(0,0,large.width,large.height),mask=Uint8Array.from({length:large.width*large.height},(_,q)=>pixels.data[q*4+3]>=65?1:0);
    thinInkMask(mask,large.width,large.height);let lines=paths(mask,large.width,large.height).map(line=>line.map(([x,y])=>[x/zoom,y/zoom]));if(!lines.length)lines=[[[padding+p.w/2,padding+p.h/2]]];small.width=small.height=large.width=large.height=1;
    const rule=p.w>Math.max(5,(model.bodyInkHeight||model.inkHeight)*.7)&&p.w/p.h>5;
    for(const points of lines)strokes.push({points:points.map(([x,y])=>[x+p.left-padding,y+p.top-padding]),rule,component:i,level:p.h<(model.bodyInkHeight||model.inkHeight)*.85?Math.max(.5,p.h/(model.bodyInkHeight||model.inkHeight)):1});
  }
  canvas.width=canvas.height=1;
  if(sourcePixels!==glyphPixels+tracedPixels||strokes.length>12000)throw Error('原形重绘未能完整保留笔画。');
  const hasChinese=glyphs.some(g=>/[\u3400-\u9fff]/u.test(g.ch))||/[\u3400-\u9fff]/u.test(model.sourceText||'');
  const rootHeights=glyphs.filter(g=>/^[acemnorsuvwxzgjpqy]$/u.test(g.ch)).map(g=>g.h/(/[gjpqy]/u.test(g.ch)?1.45:1)).sort((a,b)=>a-b);
  const bodyHeight=Math.max(1,rootHeights.length?rootHeights[Math.min(rootHeights.length-1,Math.floor(rootHeights.length*.65))]:model.bodyInkHeight||model.inkHeight,hasChinese?(model.inkHeight||0)*.56:0);
  model.bodyInkHeight=bodyHeight;
  for(const g of glyphs.filter(g=>/[\u3400-\u9fff]/u.test(g.ch))){const bottoms=glyphs.filter(p=>/[\u3400-\u9fff]/u.test(p.ch)&&Math.abs(p.lineTop-g.lineTop)<3&&p.h>bodyHeight).map(p=>p.y+p.h).sort((a,b)=>a-b);g.baseline=bottoms[Math.floor(bottoms.length/2)]||g.y+g.h;}
  model.sourceRedraw={version:1,glyphs,strokes,bodyHeight,coverage:{components:parts.length,sourcePixels,glyphPixels,tracedPixels,missing:0},method:'source-topology-and-current-font'};
  prepared.add(model);return model;
}
function penRatio(ctx,font){
  if(penWidths.has(font))return penWidths.get(font);const canvas=createPaperCanvas(ctx.canvas,220,150),c=canvas.getContext('2d');
  c.font=`100px ${fontStack(FONTS[font]||FONTS.like)}`;c.fillStyle='#000';c.fillText('一',20,100);const x=c.measureText('x'),xHeight=x.actualBoundingBoxAscent+x.actualBoundingBoxDescent||45,pixels=c.getImageData(0,0,220,150),widths=[];
  for(let px=40;px<100;px+=5){let run=0,max=0;for(let py=0;py<150;py++){if(pixels.data[(py*220+px)*4+3]>=100){run++;max=Math.max(max,run);}else run=0;}if(max)widths.push(max);}
  widths.sort((a,b)=>a-b);const ratio=Math.max(.04,Math.min(.16,(widths[Math.floor(widths.length/2)]||4)/xHeight));penWidths.set(font,ratio);return ratio;
}
function sourceGlyphGeometry(ctx,g,base,font,xh,cap){
  const ch=mathInkCharacter(font,g.ch),m=ctx.measureText(ch),mh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent,mw=m.actualBoundingBoxLeft+m.actualBoundingBoxRight;if(!mh||!mw)return null;
  const reference=/[\u3400-\u9fff]/u.test(ch)?1.8:/[θφψ]/u.test(ch)?1.7:/[A-Z0-9bdfhklt]/.test(ch)?1.48:/[gjpqyρ]/u.test(ch)?1.45:1;
  const observed=g.h/(base*reference),level=/[\u3400-\u9fff]/u.test(ch)?1:observed>=.8&&observed<=1.3?1:Math.max(.35,Math.min(1.3,observed)),factor=base/xh*level*mathGlyphOpticalScale(ch,mh,xh,cap);
  const descent=/[gjpqyρφψ]/u.test(ch)?g.h*.22:0,baseline=g.baseline??g.y+g.h-descent;
  return{ch,factor,level,baseline,x:g.x+g.w/2-mw*factor/2+m.actualBoundingBoxLeft*factor,left:g.x+g.w/2-mw*factor/2,right:g.x+g.w/2+mw*factor/2};
}
function sourceGeometry(ctx,data,font){
  ctx.font=`1000px ${fontStack(FONTS[font]||FONTS.like)}`;
  const xm=ctx.measureText('x'),hm=ctx.measureText('H'),xh=xm.actualBoundingBoxAscent+xm.actualBoundingBoxDescent||453,cap=hm.actualBoundingBoxAscent+hm.actualBoundingBoxDescent||xh*1.5,base=data.bodyHeight;
  const glyphs=data.glyphs.map(g=>({source:g,geometry:sourceGlyphGeometry(ctx,g,base,font,xh,cap)})).filter(g=>g.geometry),items=glyphs.map(g=>({left:g.source.x,right:g.source.x+g.source.w,targetLeft:g.geometry.left,targetRight:g.geometry.right,glyph:g}));
  const groups=new Map();for(const s of data.strokes){let g=groups.get(s.component);if(!g){g={left:Infinity,right:-Infinity,strokes:[]};groups.set(s.component,g);}for(const [x] of s.points){g.left=Math.min(g.left,x);g.right=Math.max(g.right,x);}g.strokes.push(s);}
  items.push(...[...groups.values()].map(g=>({...g,targetLeft:g.left-base*.05,targetRight:g.right+base*.05})));
  items.sort((a,b)=>a.left-b.left);const runs=[];
  for(const item of items){let run=runs.at(-1);if(!run||item.left>run.right+.25){run={left:item.left,right:item.right,items:[]};runs.push(run);}run.right=Math.max(run.right,item.right);run.items.push(item);}
  let cursor=0,previous=null;const strokes=[];
  for(const run of runs){const left=Math.min(...run.items.map(i=>i.targetLeft)),right=Math.max(...run.items.map(i=>i.targetRight)),gap=previous?Math.max(base*.10,Math.min(base*.38,run.left-previous.right)):0,offset=cursor+gap-left;
    for(const item of run.items){if(item.glyph){const g=item.glyph.geometry;g.x+=offset;g.left+=offset;g.right+=offset;}else for(const s of item.strokes)strokes.push({...s,points:s.points.map(([x,y])=>[x+offset,y])});}
    cursor+=gap+right-left;previous=run;
  }
  return{glyphs:glyphs.map(g=>g.geometry),strokes};
}
// Pack complete source components, never cropped windows of pen strokes.
export function wrapSourceRedraw(model,maxWidth,inkHeight,font){
  if(!hasSourceRedraw(model)||model.width*inkHeight/model.bodyInkHeight<=maxWidth)return[model];
  const data=model.sourceRedraw,base=data.bodyHeight,limit=maxWidth*base/inkHeight,canvas=createPaperCanvas(null,1,1),ctx=canvas.getContext('2d');ctx.font=`1000px ${fontStack(FONTS[font]||FONTS.like)}`;
  const groups=new Map();for(const s of data.strokes){let g=groups.get(s.component);if(!g){g={strokes:[],left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};groups.set(s.component,g);}g.strokes.push(s);for(const[x,y]of s.points){g.left=Math.min(g.left,x);g.right=Math.max(g.right,x);g.top=Math.min(g.top,y);g.bottom=Math.max(g.bottom,y);}}
  const graphics=[];
  for(const g of groups.values()){
    const width=g.right-g.left;if(width<base*35||width<model.width*.75||g.bottom-g.top>base*4)continue;
    const samples=[];for(const s of g.strokes){for(let i=0;i<s.points.length;i++){const p=s.points[i],q=s.points[i+1]||p,steps=Math.max(1,Math.ceil(Math.max(Math.abs(q[0]-p[0]),Math.abs(q[1]-p[1]))));for(let n=0;n<steps;n++)samples.push([p[0]+(q[0]-p[0])*n/steps,p[1]+(q[1]-p[1])*n/steps]);}}
    const rows=new Map();for(const[x,y]of samples){const key=Math.round(y);if(!rows.has(key))rows.set(key,new Set());rows.get(key).add(Math.round(x));}
    const y=[...rows].filter(([,xs])=>xs.size>width*.6).map(([y])=>y).sort((a,b)=>a-b)[0];if(y===undefined)continue;
    const outside=new Set();for(const[x,py]of samples)if(Math.abs(py-y)>2)outside.add(Math.round(x));if(outside.size>width*.2)continue;
    // A fraction/root has supporting content below its long bar; a divider
    // does not. Do not detach the bar from a mathematical structure.
    const below=data.glyphs.some(p=>p.y+p.h>y+base*.25)||[...groups.values()].some(p=>p!==g&&p.bottom>y+base*.25);if(!below)graphics.push(g);
  }
  const items=data.glyphs.map(g=>({left:g.x,right:g.x+g.w,glyphs:[g],strokes:[]}));
  items.push(...[...groups.values()].filter(g=>!graphics.includes(g)).map(g=>({...g,glyphs:[]})));items.sort((a,b)=>a.left-b.left);
  const atoms=[];for(const item of items){let atom=atoms.at(-1);if(!atom||item.left>atom.right+.25){atom={left:item.left,right:item.right,glyphs:[],strokes:[]};atoms.push(atom);}atom.right=Math.max(atom.right,item.right);atom.glyphs.push(...item.glyphs);atom.strokes.push(...item.strokes);}
  const subset=atoms=>({...data,glyphs:atoms.flatMap(a=>a.glyphs),strokes:atoms.flatMap(a=>a.strokes)});
  const widthOf=d=>{const geometry=sourceGeometry(ctx,d,font);let right=1;for(const g of geometry.glyphs)right=Math.max(right,g.right);for(const s of geometry.strokes)for(const p of s.points)right=Math.max(right,p[0]);return right+base*.16;};
  const pieces=[];let line=[];for(const atom of atoms){const candidate=[...line,atom];if(line.length&&widthOf(subset(candidate))>limit){pieces.push(subset(line));line=[atom];}else line=candidate;}if(line.length)pieces.push(subset(line));
  const fragments=pieces.map(d=>{const {sourceWindow,...original}=model;const m={...original,width:widthOf(d),sourceRedraw:d};prepared.add(m);return m;});
  for(const g of graphics){const {sourceWindow,...original}=model,pad=base*.1,strokes=g.strokes.map(s=>({...s,points:s.points.map(([x,y])=>[x-g.left+pad,y-g.top+pad])})),d={...data,glyphs:[],strokes};const m={...original,width:g.right-g.left+pad*2,height:g.bottom-g.top+pad*2,sourceRedraw:d,sourceFlowGraphic:true};prepared.add(m);fragments.push(m);}
  canvas.width=canvas.height=1;
  if(fragments.reduce((n,m)=>n+m.sourceRedraw.glyphs.length,0)!==data.glyphs.length||fragments.reduce((n,m)=>n+m.sourceRedraw.strokes.length,0)!==data.strokes.length)throw Error('换行未能完整保留原形笔画。');
  return fragments.map((m,i)=>({...m,flowFragment:{index:i,count:fragments.length}})).map(m=>{prepared.add(m);return m;});
}
export function drawSourceRedraw(ctx,model,ink,options={}){
  const data=model.sourceRedraw;if(!hasSourceRedraw(model))throw Error('原形笔迹尚未完成重绘。');
  const font=options.font||'like',natural=options.humanize!==false?Math.sqrt(Math.max(0,Math.min(1,(options.naturalness??50)/100))):0,base=data.bodyHeight,pressure=options.pressure||0;
  const transform=ctx.getTransform(),sourceScale=Math.sqrt(Math.abs(transform.a*transform.d-transform.b*transform.c)),baseScale=options.baseScale??sourceScale;
  ctx.save();ctx.fillStyle=ctx.strokeStyle=ink;ctx.lineCap=ctx.lineJoin='round';
  if(model.sourceWindow){ctx.beginPath();ctx.rect(0,0,model.width,model.height);ctx.clip();ctx.translate(-model.sourceWindow.left,0);}
  const width=base*penRatio(ctx,font)+pressure*baseScale/Math.max(.0001,sourceScale)*.45;
  const geometry=sourceGeometry(ctx,data,font);
  for(let n=0;n<geometry.strokes.length;n++){
    const stroke=geometry.strokes[n],points=stroke.points.map(([px,py],i)=>[px+(stroke.rule?0:base*.005*natural*Math.sin(i*.43+n)),py+(stroke.rule?0:base*.005*natural*Math.sin(i*.37+n*.6))]);ctx.lineWidth=width*(stroke.level||1);ctx.beginPath();
    ctx.moveTo(...points[0]);for(let i=1;i<points.length-1;i++){const p=points[i],q=points[i+1];ctx.quadraticCurveTo(p[0],p[1],(p[0]+q[0])/2,(p[1]+q[1])/2);}if(points.length>1)ctx.lineTo(...points.at(-1));
    if(points.length===1)ctx.lineTo(points[0][0]+.02,points[0][1]);ctx.stroke();
  }
  for(let i=0;i<geometry.glyphs.length;i++){
    const {ch,factor,level,baseline,x}=geometry.glyphs[i],gesture=natural*(randomAt(options.seed||1,i,7)-.5);
    ctx.save();ctx.translate(x,baseline);ctx.rotate(gesture*.025);ctx.scale(factor,factor);const matrix=ctx.getTransform(),scale=Math.sqrt(Math.abs(matrix.a*matrix.d-matrix.b*matrix.c));drawPenText(ctx,ch,pressure*level*baseScale/Math.max(.0001,scale));ctx.restore();
  }
  ctx.restore();
}
