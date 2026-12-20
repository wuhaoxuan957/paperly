import {paperToInk,inkGlyphHeight} from './ink-cutout.mjs';
import {inkComponents} from './formula-handwriting.mjs';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

// Preserve readable glyph width on tall screenshots instead of shrinking by max(w, h).
export function computeImportScale(width,height,{
  minWidth=920,
  maxWidth=2000,
  maxUpscale=4.5,
  maxHeight=30000,
  maxPixels=26000000,
}={}){
  if(!(width>0&&height>0))throw new Error('图片尺寸无效。');
  let scale=width<minWidth?Math.min(maxUpscale,minWidth/width):Math.min(1,maxWidth/width);
  scale=Math.min(scale,maxHeight/height,Math.sqrt(maxPixels/(width*height)));
  return Math.max(0.1,scale);
}

export function analyzeDocumentInk(canvas){
  const width=canvas.width,height=canvas.height;
  const image=canvas.getContext('2d').getImageData(0,0,width,height);
  let hasInk=true;
  try{paperToInk(image);}catch{hasInk=false;}
  if(!hasInk)return{width,height,em:20,parts:[],dividers:[],uiArtifacts:[],protectedSpans:[],occupied:new Uint8Array(height)};
  const em=clamp(inkGlyphHeight(image)||18,8,72);
  // Faint anti-aliased strokes remain connected when detecting whole math structures.
  const solid={width,height,data:new Uint8ClampedArray(image.data)};
  for(let p=0;p<width*height;p++)solid.data[p*4+3]=image.data[p*4+3]>=24?255:0;
  const {parts}=inkComponents(solid);

  // Full-width thin rules (<hr>) act as section dividers, not fraction bars, when
  // they span most of the page width and lack closely bound numerator+denominator ink.
  const dividers=[],fractionSpans=[];
  for(const bar of parts){
    const thinRule=bar.w>=Math.max(8,em*.45)&&bar.w/Math.max(1,bar.h)>=5.5&&bar.h<=Math.max(5,em*.32);
    if(!thinRule)continue;
    const withinX=p=>p!==bar&&p.h>=Math.max(3,em*.25)&&p.left>=bar.left-Math.max(4,em*.35)&&p.right<=bar.right+Math.max(4,em*.35);
    const above=parts.filter(p=>withinX(p)&&p.bottom<=bar.top&&bar.top-p.bottom<=em*1.35);
    const below=parts.filter(p=>withinX(p)&&p.top>=bar.bottom&&p.top-bar.bottom<=em*1.35);
    if(bar.w>=width*.55&&bar.w/Math.max(1,bar.h)>=28&&!(above.length&&below.length)){
      dividers.push(bar);
    }else if(above.length&&below.length){
      fractionSpans.push([Math.min(bar.top,...above.map(p=>p.top)),Math.max(bar.bottom,...below.map(p=>p.bottom))]);
    }
  }
  const dividerSet=new Set(dividers);

  // Detect isolated floating screenshot UI badges (e.g. bottom-right scroll chevron button).
  const contentParts=parts.filter(p=>!dividerSet.has(p)&&p.points.length>=4);
  const leftMargin=contentParts.length?Math.min(...contentParts.map(p=>p.left)):0;
  const typicalRight=contentParts.length
    ?[...contentParts].sort((a,b)=>a.right-b.right)[Math.floor(contentParts.length*.9)]?.right||width
    :width;
  const uiArtifacts=[];
  for(const p of parts){
    if(dividerSet.has(p))continue;
    const inBottomRightCorner=p.left>Math.max(width*.84,typicalRight+em*1.5)&&p.top>height-Math.min(height*.15,width*.35)&&p.w<=em*4.2&&p.h<=em*4.2;
    if(!inBottomRightCorner)continue;
    const neighbours=parts.filter(q=>q!==p&&!dividerSet.has(q)&&Math.hypot((q.left+q.right-(p.left+p.right))/2,(q.top+q.bottom-(p.top+p.bottom))/2)<=em*3.5);
    const group=[p,...neighbours];
    const gLeft=Math.min(...group.map(g=>g.left)),gTop=Math.min(...group.map(g=>g.top)),gRight=Math.max(...group.map(g=>g.right)),gBottom=Math.max(...group.map(g=>g.bottom));
    if(gLeft>Math.max(width*.82,leftMargin+width*.65)&&(gRight-gLeft)<=em*4.5&&(gBottom-gTop)<=em*4.5){
      for(const item of group)if(!uiArtifacts.includes(item))uiArtifacts.push(item);
    }
  }
  const ignored=new Set([...dividers,...uiArtifacts]);

  const occupied=new Uint8Array(height);
  for(const part of parts){
    if(ignored.has(part))continue;
    for(let y=part.top;y<=part.bottom;y++)occupied[y]=1;
  }

  // Protect fraction spans and tight underscript/overscript gaps (e.g. lim_{x->0}).
  const protectedSpans=[...fractionSpans];
  for(const [top,bottom] of protectedSpans){
    for(let y=clamp(top,0,height-1);y<=clamp(bottom,0,height-1);y++)occupied[y]=1;
  }

  // Merge tiny vertical gaps (< 0.42 em) when horizontally overlapping components
  // indicate subscripts, limits, or multi-row math stacks without touching strokes.
  const activeParts=parts.filter(p=>!ignored.has(p));
  for(let y=0;y<height;){
    if(occupied[y]){y++;continue;}
    const start=y;while(y<height&&!occupied[y])y++;
    const gap=y-start;
    if(start>0&&y<height&&gap<=Math.max(2,Math.round(em*.42))){
      const upper=activeParts.filter(p=>p.bottom>=start-3&&p.bottom<start);
      const lower=activeParts.filter(p=>p.top>=y&&p.top<=y+3);
      const linked=upper.some(a=>lower.some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>=-Math.round(em*.35)));
      if(linked)for(let r=start;r<y;r++)occupied[r]=1;
    }
  }

  return{width,height,em,parts,dividers,uiArtifacts,protectedSpans,occupied,image};
}

export function cleanDocumentCanvas(source,{removeDividers=true,removeCornerUi=true,canvasFactory=null}={}){
  const make=canvasFactory||((w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;});
  const analysis=analyzeDocumentInk(source);
  const toErase=[...(removeDividers?analysis.dividers:[]),...(removeCornerUi?analysis.uiArtifacts:[])];
  if(!toErase.length)return{canvas:source,owned:false,analysis};
  const out=make(source.width,source.height),ctx=out.getContext('2d');
  ctx.fillStyle='#ffffff';
  ctx.fillRect(0,0,out.width,out.height);
  ctx.drawImage(source,0,0);
  ctx.fillStyle='#ffffff';
  for(const part of toErase){
    ctx.fillRect(Math.max(0,part.left-2),Math.max(0,part.top-2),Math.min(out.width,part.w+4),Math.min(out.height,part.h+4));
  }
  return{canvas:out,owned:true,analysis};
}

// Slice tall images only along verified empty scanline bands so matrices, fractions,
// curly braces, integrals and boxed answers are never cut in half.
export function sliceCanvasByBlankBands(canvas,{
  targetAspect=1.28,
  minSliceHeight=560,
  maxSliceHeight=1600,
  analysis=null,
}={}){
  const width=canvas.width,height=canvas.height;
  if(!(width>0&&height>0))throw new Error('图片尺寸无效。');
  const info=analysis||analyzeDocumentInk(canvas);
  const targetHeight=clamp(Math.round(width*targetAspect),minSliceHeight,maxSliceHeight);
  if(height<=Math.round(targetHeight*1.25)){
    return{slices:[{index:0,x:0,y:0,w:width,h:height}],em:info.em,dividers:info.dividers,uiArtifacts:info.uiArtifacts};
  }

  const candidates=[];
  const minGap=Math.max(3,Math.round(info.em*.38));
  for(let y=0;y<height;){
    if(info.occupied[y]){y++;continue;}
    const start=y;while(y<height&&!info.occupied[y])y++;
    if(start===0||y===height)continue;
    const gap=y-start;
    if(gap>=minGap){
      candidates.push({top:start,bottom:y,cut:Math.floor((start+y)/2),gap});
    }
  }
  // Divider positions are also ideal natural section boundaries when surrounded by blank space.
  for(const d of info.dividers){
    const mid=Math.floor((d.top+d.bottom)/2);
    if(mid>40&&mid<height-40&&!candidates.some(c=>Math.abs(c.cut-mid)<=info.em)){
      candidates.push({top:d.top,bottom:d.bottom+1,cut:mid,gap:Math.round(info.em*1.5)});
    }
  }
  candidates.sort((a,b)=>a.cut-b.cut);

  const cuts=[];
  let cursor=0;
  while(height-cursor>Math.round(targetHeight*1.18)){
    const ideal=cursor+targetHeight;
    const minY=cursor+Math.max(Math.round(info.em*4),Math.round(targetHeight*.42));
    const maxY=Math.min(height-Math.round(info.em*3),cursor+Math.round(targetHeight*1.55));
    const windowCandidates=candidates.filter(c=>c.cut>=minY&&c.cut<=maxY);
    let chosen=null;
    if(windowCandidates.length){
      // Prefer wide paragraph/problem gaps close to the target slice height.
      chosen=windowCandidates.reduce((best,c)=>{
        const score=Math.min(c.gap,info.em*3.5)*2.2-Math.abs(c.cut-ideal)*.09;
        const bestScore=Math.min(best.gap,info.em*3.5)*2.2-Math.abs(best.cut-ideal)*.09;
        return score>bestScore?c:best;
      });
    }else{
      // Fallback: pick the earliest safe empty scanline after maxY rather than slicing ink!
      chosen=candidates.find(c=>c.cut>maxY);
      if(!chosen)break;
    }
    cuts.push(chosen.cut);
    cursor=chosen.cut;
  }

  const boundaries=[0,...cuts,height];
  const slices=boundaries.slice(1).map((bottom,index)=>({
    index,
    x:0,
    y:boundaries[index],
    w:width,
    h:bottom-boundaries[index],
  })).filter(s=>s.h>0);

  return{slices,em:info.em,dividers:info.dividers,uiArtifacts:info.uiArtifacts};
}
