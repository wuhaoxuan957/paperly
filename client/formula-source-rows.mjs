import {paperToInk,inkGlyphHeight} from './ink-cutout.mjs';
import {inkComponents} from './formula-handwriting.mjs';
import {glyphSignature,matchGlyph} from './formula-glyphs.mjs?v=20261127-v32locked3';

const intersects=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
function cropImageData(source,x,y,width,height){
  const data=new Uint8ClampedArray(width*height*4);
  for(let row=0;row<height;row++)data.set(source.data.subarray(((row+y)*source.width+x)*4,((row+y)*source.width+x+width)*4),row*width*4);
  return{data,width,height};
}
const sourcePixels=source=>source.getContext?source.getContext('2d').getImageData(0,0,source.width,source.height):source;

// Cuts require an entirely empty scanline and separate left-edge OCR anchors.
// Interleaving/touching rows remain intact rather than losing source marks.
export function segmentFormulaRegion(source,region,lines=[]){
  const input=sourcePixels(source),x=Math.max(0,Math.floor(region.x)),y=Math.max(0,Math.floor(region.y));
  const w=Math.min(input.width,Math.ceil(region.x+region.w))-x,h=Math.min(input.height,Math.ceil(region.y+region.h))-y;
  if(w<1||h<1)throw new Error('Empty source region');
  const image=cropImageData(input,x,y,w,h);paperToInk(image);
  const em=inkGlyphHeight(image),occupancy=new Uint32Array(h);
  // Include faint antialiasing in connectivity without changing output alpha.
  const solid={width:w,height:h,data:new Uint8ClampedArray(image.data)};
  for(let p=0;p<w*h;p++){const a=image.data[p*4+3];solid.data[p*4+3]=a?255:0;if(a)occupancy[Math.floor(p/w)]++;}
  const {parts}=inkComponents(solid),box={x,y,w,h},inkLeft=x+Math.min(w,...parts.map(p=>p.left));
  const anchors=lines.filter(l=>{
    const b={x:l.left,y:l.top,w:l.right-l.left,h:l.bottom-l.top};
    return b.w>=em*3&&l.left<=inkLeft+em*2&&intersects(b,box)>b.w*b.h*.3;
  }).map(l=>({text:l.text,center:(l.top+l.bottom)/2-y})).sort((a,b)=>a.center-b.center);
  const fractions=[];
  for(const bar of parts.filter(p=>p.w>=Math.max(5,em*.4)&&p.w/p.h>=5&&p.h<=Math.max(2,em*.25))){
    const sameColumn=p=>p!==bar&&p.h>=em*.3&&p.left>=bar.left-1&&p.right<=bar.right+1;
    const nearest=above=>{
      const candidates=parts.filter(p=>sameColumn(p)&&(above?p.bottom<bar.top&&bar.top-p.bottom<=em:p.top>bar.bottom&&p.top-bar.bottom<=em));
      if(!candidates.length)return[];
      const distance=p=>above?bar.top-p.bottom:p.top-bar.bottom,closest=Math.min(...candidates.map(distance));
      return candidates.filter(p=>distance(p)<=closest+em*.2);
    };
    const above=nearest(true),below=nearest(false);
    if(above.length&&below.length)fractions.push({top:Math.min(...above.map(p=>p.top)),bottom:Math.max(...below.map(p=>p.bottom)),bar:{x:x+bar.left,y:y+bar.top,w:bar.w,h:bar.h}});
  }
  const cuts=[],separators=[];
  for(let row=0;row<h;){
    if(occupancy[row]){row++;continue;}
    const start=row;while(row<h&&!occupancy[row])row++;
    if(!start||row===h)continue;
    const cut=Math.floor((start+row)/2),before=anchors.some(a=>a.center<start),after=anchors.some(a=>a.center>=row);
    if(before&&after&&!fractions.some(f=>cut>f.top&&cut<=f.bottom)){cuts.push(cut);separators.push({top:y+start,bottom:y+row-1,cut:y+cut});}
  }
  const boundaries=[0,...cuts,h],rows=boundaries.slice(1).map((bottom,i)=>{
    const top=boundaries[i],componentIds=parts.flatMap((p,index)=>p.top>=top&&p.bottom<bottom?[index]:[]);
    return{x,y:y+top,w,h:bottom-top,componentIds,anchors:anchors.filter(a=>a.center>=top&&a.center<bottom).map(a=>a.text)};
  });
  const owners=new Uint8Array(parts.length);for(const row of rows)for(const id of row.componentIds)owners[id]++;
  const missing=owners.filter(n=>n===0).length,duplicated=owners.filter(n=>n>1).length;
  if(missing||duplicated)throw new Error('Unsafe partition: split or repeated source component');
  const sourceInkPixels=occupancy.reduce((a,b)=>a+b,0),rowInkPixels=rows.map(r=>occupancy.slice(r.y-y,r.y-y+r.h).reduce((a,b)=>a+b,0));
  if(rowInkPixels.reduce((a,b)=>a+b,0)!==sourceInkPixels)throw new Error('Unsafe partition: source pixel coverage mismatch');
  return{bounds:box,em,rows,separators,fractions:fractions.map(f=>({...f,top:f.top+y,bottom:f.bottom+y})),coverage:{sourceInkPixels,rowInkPixels,components:parts.length,missing,duplicated,splitComponents:0},image};
}

export function sourceCoverage(groups,width,height){
  const ownership=new Uint8Array(width*height);let sourceInkPixels=0,emittedInkPixels=0,duplicated=0;
  for(const group of groups)for(let row=0;row<group.image.height;row++)for(let col=0;col<group.image.width;col++){
    if(!group.image.data[(row*group.image.width+col)*4+3])continue;
    emittedInkPixels++;const p=(group.bounds.y+row)*width+group.bounds.x+col;
    if(ownership[p])duplicated++;else{ownership[p]=1;sourceInkPixels++;}
  }
  if(duplicated)throw new Error('Supplied source regions share ink; normalize overlapping regions before segmentation');
  return{scope:'supplied source regions',sourceInkPixels,emittedInkPixels,components:groups.reduce((n,g)=>n+g.coverage.components,0),missing:0,duplicated,splitComponents:0};
}

export function segmentFormulaSource(source,{lines=[],regions=[{x:0,y:0,w:source.width,h:source.height}]}={}){
  const input=sourcePixels(source),groups=regions.map(r=>segmentFormulaRegion(input,r,lines)),rows=[];
  for(const[groupIndex,group]of groups.entries())for(const row of group.rows){
    rows.push({...row,groupIndex,sourceOrigin:{x:row.x,y:row.y,scale:1},imageData:cropImageData(group.image,row.x-group.bounds.x,row.y-group.bounds.y,row.w,row.h)});
  }
  return{rows,regions:groups.map(({image,...group})=>group),coverage:sourceCoverage(groups,input.width,input.height)};
}

// A label crop is only proposed when line OCR and word OCR agree on the whole
// Chinese prefix, and a truly empty column separates it from the math ink.
const labelKey=text=>String(text).normalize('NFKC').replace(/\s/gu,'');
function inkBounds(image){
  let left=image.width,top=image.height,right=-1,bottom=-1;
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(image.data[(y*image.width+x)*4+3]>=65){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  return right<left?null:{left,top,w:right-left+1,h:bottom-top+1};
}
export function formulaLabelReference(part){
  const box=inkBounds(part.imageData);if(!box)return null;
  return{ch:labelKey(part.text),ratio:box.w/box.h,rows:glyphSignature(part.imageData,box),components:inkComponents(part.imageData).parts.length};
}
function labelPartition(row,prefix,cut){
  const image=row.imageData,pieces=[{kind:'label',text:prefix,x:row.x,w:cut},{kind:'math',x:row.x+cut,w:row.w-cut}].map(p=>({...p,y:row.y,h:row.h,requiresReview:true,sourceOrigin:{x:p.x,y:row.y,scale:1},imageData:cropImageData(image,p.x-row.x,0,p.w,row.h)}));
  const inkPixels=piece=>piece.imageData.data.reduce((n,a,i)=>n+(i%4===3&&a>0?1:0),0),sourceInkPixels=inkPixels(row),emittedInkPixels=pieces.reduce((n,p)=>n+inkPixels(p),0);
  if(sourceInkPixels!==emittedInkPixels)throw new Error('Label partition lost source ink');
  return{segments:pieces,split:true,coverage:{sourceInkPixels,emittedInkPixels,missing:0,duplicated:0,splitComponents:0}};
}
function referencedLabel(row,prefix,references){
  if(!prefix||!references.some(r=>r.ch===labelKey(prefix)))return null;
  const image=row.imageData,occupied=new Uint8Array(image.width);
  for(let p=0;p<image.width*image.height;p++)if(image.data[p*4+3])occupied[p%image.width]=1;
  let foundInk=false;
  for(let col=0;col<image.width;col++){
    if(occupied[col]){foundInk=true;continue;}const start=col;while(col<image.width&&!occupied[col])col++;
    if(!foundInk||col===image.width)continue;
    const cut=Math.floor((start+col)/2),part=cropImageData(image,0,0,cut,image.height),box=inkBounds(part);
    if(!box)continue;
    const match=matchGlyph(glyphSignature(part,box),box.w/box.h,references,labelKey(prefix));
    if(match?.score>=.90&&references.some(r=>r.ch===match.ch&&r.components===inkComponents(part).parts.length))return labelPartition(row,prefix,cut);
  }
  return null;
}
export function splitFormulaLabelPrefix(row,{words=[],references=[],alternatives=[]}={}){
  for(const alternative of alternatives){const split=splitFormulaLabelPrefix(row,{words:alternative,references});if(split.split)return split;}
  let prefix;
  const whole=()=>referencedLabel(row,prefix,references)||({segments:[{...row,kind:'mixed',requiresReview:true}],split:false});
  const prefixes=(row.anchors||[]).map(text=>String(text).match(/^([^A-Za-z0-9α-ωΑ-Ω]*[\u3400-\u9fff][^A-Za-z0-9α-ωΑ-Ω]*)/u)?.[1]).filter(Boolean);
  if(prefixes.length!==1)return whole();
  prefix=prefixes[0];const chinese=prefix.replace(/[^\u3400-\u9fff]/gu,''),image=row.imageData;
  const inRow=words.filter(w=>{const b=w.bbox;if(!b||b.x0<row.x-2||b.x1>row.x+row.w+2)return false;const center=(b.y0+b.y1)/2,overlap=Math.min(b.y1,row.y+row.h)-Math.max(b.y0,row.y);return center>=row.y&&center<row.y+row.h&&overlap>=Math.max(1,b.y1-b.y0)*.5;}).sort((a,b)=>a.bbox.x0-b.bbox.x0);
  const labelText=w=>labelKey(w.text).replace(/[：:，,。.;；]/gu,'');
  const labels=inRow.filter(w=>/^[\u3400-\u9fff：:，,。.;；]+$/u.test(labelKey(w.text))&&labelText(w)&&chinese.includes(labelText(w)));
  if(labels.map(labelText).join('')!==chinese)return whole();
  let right=Math.max(...labels.map(w=>w.bbox.x1));
  const next=inRow.find(w=>w.bbox.x0>=right&&!labels.includes(w));
  if(next&&/^[：:，,。.;；]+$/u.test(next.text)&&prefix.includes(next.text)&&next.bbox.x0-right<=row.h*.5)right=next.bbox.x1;
  const occupied=new Uint8Array(image.width);
  for(let p=0;p<image.width*image.height;p++)if(image.data[p*4+3])occupied[p%image.width]=1;
  let cut=-1;
  for(let col=Math.max(0,Math.floor(right-row.x));col<Math.min(image.width,right-row.x+row.h*.6);col++){
    if(occupied[col])continue;const start=col;while(col<image.width&&!occupied[col])col++;
    if(start>right-row.x+2)break;
    if(start>0&&col<image.width)cut=Math.floor((start+col)/2);break;
  }
  if(cut<=0||cut>=image.width)return whole();
  return labelPartition(row,prefix,cut);
}
