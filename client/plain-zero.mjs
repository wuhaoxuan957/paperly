import {createPaperCanvas} from './paper-scene.mjs?v=20261206-controls1';
const faces=new Map();
function counters(reference,font,ch){
  const canvas=createPaperCanvas(reference,1,1),ctx=canvas.getContext('2d');ctx.font=font;
  const m=ctx.measureText(ch),w=Math.ceil(m.actualBoundingBoxLeft+m.actualBoundingBoxRight)+12,h=Math.ceil(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)+12;
  canvas.width=Math.max(16,w);canvas.height=Math.max(16,h);ctx.font=font;ctx.fillText(ch,6+m.actualBoundingBoxLeft,6+m.actualBoundingBoxAscent);
  const {data,width,height}=ctx.getImageData(0,0,canvas.width,canvas.height),seen=new Uint8Array(width*height);let holes=0;
  for(let p=0;p<seen.length;p++){
    if(seen[p]||data[p*4+3]>=96)continue;
    const queue=[p];seen[p]=1;let edge=false;
    for(let i=0;i<queue.length;i++){const q=queue[i],x=q%width,y=Math.floor(q/width);if(!x||!y||x===width-1||y===height-1)edge=true;
      for(const n of [x?q-1:-1,x<width-1?q+1:-1,y?q-width:-1,y<height-1?q+width:-1])if(n>=0&&!seen[n]&&data[n*4+3]<96){seen[n]=1;queue.push(n);}
    }
    if(!edge&&queue.length>=width*height*.01)holes++;
  }
  canvas.width=canvas.height=1;return holes;
}
export function plainZeroGlyph(ctx){
  const face=ctx.font.replace(/[\d.]+px/,'96px');
  if(!faces.has(face)){
    let glyph=null;
    if(counters(ctx.canvas,face,'0')>=2)glyph=counters(ctx.canvas,face,'O')===1?'O':counters(ctx.canvas,face,'o')===1?'o':'ellipse';
    if(faces.size>=128)faces.delete(faces.keys().next().value);faces.set(face,glyph);
  }
  const ch=faces.get(face);if(!ch)return null;
  const a=ctx.measureText('0'),w=a.actualBoundingBoxLeft+a.actualBoundingBoxRight,h=a.actualBoundingBoxAscent+a.actualBoundingBoxDescent;
  if(ch==='ellipse')return{ch,x:-a.actualBoundingBoxLeft,y:-a.actualBoundingBoxAscent,w,h};
  const b=ctx.measureText(ch),sx=w/(b.actualBoundingBoxLeft+b.actualBoundingBoxRight),sy=h/(b.actualBoundingBoxAscent+b.actualBoundingBoxDescent);
  return{ch,sx,sy,x:-a.actualBoundingBoxLeft+b.actualBoundingBoxLeft*sx,y:-a.actualBoundingBoxAscent+b.actualBoundingBoxAscent*sy};
}
