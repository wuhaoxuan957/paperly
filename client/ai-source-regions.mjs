import {paperToInk,inkGlyphHeight} from './ink-cutout.mjs';
import {inkComponents} from './formula-handwriting.mjs';
import {segmentFormulaSource} from './formula-source-rows.mjs?v=20261127-v32locked3-recognition4';
import {cleanDocumentCanvas} from './long-image-slicer.mjs';
export function measureAiSource(rawCanvas){
  const cleaned=cleanDocumentCanvas(rawCanvas,{removeDividers:true,removeCornerUi:true});
  const canvas=cleaned.canvas;
  try{
    const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);paperToInk(image);
    const solid={width:image.width,height:image.height,data:new Uint8ClampedArray(image.data)};for(let i=3;i<solid.data.length;i+=4)solid.data[i]=solid.data[i]?255:0;
    const {parts}=inkComponents(solid);if(!parts.length)throw new Error('原图没有清晰笔迹，请重新框选。');
    const occupied=new Uint8Array(canvas.height);for(const part of parts)for(const p of part.points)occupied[Math.floor(p/canvas.width)]=1;
    const anchors=[],em=inkGlyphHeight(image);for(let y=0;y<occupied.length;){if(!occupied[y]){y++;continue;}const top=y;while(y<occupied.length&&occupied[y])y++;const previous=anchors.at(-1);if(previous&&top-previous.bottom<em*.45)previous.bottom=y;else anchors.push({left:0,right:canvas.width,top,bottom:y,text:''});}
    const partition=segmentFormulaSource(canvas,{lines:anchors}),rows=[];
    for(const row of partition.rows){const previous=rows.at(-1);if(previous&&anchors.some(a=>a.top<row.y&&a.bottom>row.y))previous.h=row.y+row.h-previous.y;else rows.push({...row});}
    const regions=rows.map((row,index)=>{
      const owned=parts.filter(p=>p.top>=row.y&&p.bottom<row.y+row.h);
      if(!owned.length)return null;
      const left=Math.min(...owned.map(p=>p.left)),right=Math.max(...owned.map(p=>p.right)),top=Math.min(...owned.map(p=>p.top)),bottom=Math.max(...owned.map(p=>p.bottom));
      const y=Math.max(row.y,top-3);return{id:index+1,x:Math.max(0,left-3),y,w:Math.min(canvas.width,right+4)-Math.max(0,left-3),h:Math.min(row.y+row.h,bottom+4)-y};
    }).filter(Boolean).map((r,i)=>({...r,id:i+1}));
    if(!regions.length||regions.some(r=>![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.w<1||r.h<1)||regions.length>300)throw new Error('原图区域过多或无法安全分区，请先框选一个完整章节。');
    return{regions,method:'indexed-source-scanlines',...partition.coverage};
  }finally{if(cleaned.owned)canvas.width=canvas.height=1;}
}
export function planAiBatches(regions,width){
  const targetHeight=Math.min(1650,Math.max(950,Math.round(width*1.4))),batches=[];let batch=[],height=0;
  for(const r of regions){const rowHeight=Math.max(26,r.h)+16;if(batch.length&&(height+rowHeight>targetHeight||batch.length>=28)){batches.push(batch);batch=[];height=0;}batch.push(r);height+=rowHeight;}
  if(batch.length)batches.push(batch);if(batches.length>18)throw new Error('这张图需要识别的内容较多，请分段框选识别，避免一次产生过多调用。');return batches;
}
export function alignAiSource(canvas,blocks){
  const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);paperToInk(image);
  const {parts}=inkComponents(image);if(!parts.length)throw new Error('原图没有清晰笔迹，请重新框选。');
  const proposed=blocks.map(b=>{const[l,t,r,d]=b.bbox,x=Math.max(0,Math.floor(l*canvas.width/1000)-3),y=Math.max(0,Math.floor(t*canvas.height/1000)-3);return{x,y,w:Math.min(canvas.width,Math.ceil(r*canvas.width/1000)+3)-x,h:Math.min(canvas.height,Math.ceil(d*canvas.height/1000)+3)-y};});
  const owners=proposed.map(()=>0);let safe=true;
  for(const part of parts){const containing=[];for(const[i,r]of proposed.entries())if(part.left>=r.x&&part.right<r.x+r.w&&part.top>=r.y&&part.bottom<r.y+r.h)containing.push(i);if(containing.length!==1){safe=false;break;}owners[containing[0]]++;}
  if(safe&&owners.every(n=>n>0))return{regions:proposed,method:'source-component-coverage',missing:0,duplicated:0};
  const occupied=new Uint8Array(canvas.height);for(const part of parts)for(const p of part.points)occupied[Math.floor(p/canvas.width)]=1;
  const anchors=[],em=inkGlyphHeight(image);for(let y=0;y<occupied.length;){if(!occupied[y]){y++;continue;}const top=y;while(y<occupied.length&&occupied[y])y++;const previous=anchors.at(-1);if(previous&&top-previous.bottom<em*.4)previous.bottom=y;else anchors.push({left:0,right:canvas.width,top,bottom:y,text:''});}
  // These are measured empty-scanline anchors, not OCR text or AI coordinates.
  const partition=segmentFormulaSource(canvas,{lines:anchors});
  const rows=[];for(const row of partition.rows){const previous=rows.at(-1);if(previous&&anchors.some(a=>a.top<row.y&&a.bottom>row.y))previous.h=row.y+row.h-previous.y;else rows.push({...row});}
  if(rows.length!==blocks.length||partition.coverage.missing||partition.coverage.duplicated)throw new Error('AI 已返回内容，但区域定位未通过原图核对。请框选单栏或一个完整公式后重试，当前手稿保留。');
  return{regions:rows.map(({x,y,w,h})=>({x,y,w,h})),method:'source-scanlines-with-whole-fractions',...partition.coverage};
}
