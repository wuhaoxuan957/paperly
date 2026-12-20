export const VIVID_RED = '#e60012';
import {approvedCorrections,withCorrections} from './typo-corrections.mjs?v=20261123-font22';
const hex = value => /^#[\da-f]{6}$/i.test(value || '');
export const emptyTextEdits = () => ({ colors: [], moves: {}, scales: {} });
export const isSelectable = g => g.kind==='figure'||Boolean(g.ch?.trim());

// Keep textarea UTF-16 offsets while normalizing CRLF and expanding tabs.
export function textUnits(text) {
  const units=[];
  for(let start=0;start<text.length;) {
    const ch=String.fromCodePoint(text.codePointAt(start));
    const end=start+(ch==='\r' && text[start+1]==='\n' ? 2 : ch.length);
    if(ch==='\t')for(let i=0;i<4;i++)units.push({ch:' ',start,end});
    else units.push({ch:ch==='\r'?'\n':ch,start,end});
    start=end;
  }
  return units;
}

export function sanitizeSpotNotes(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, 300)) {
    if (!raw || typeof raw !== 'object') continue;
    const text = typeof raw.text === 'string' ? raw.text.replace(/\r\n?/g, '\n').slice(0, 2000) : '';
    const x = Number(raw.x), y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const page = Number.isInteger(raw.page) && raw.page >= 0 && raw.page < 200 ? raw.page : 0;
    const sizeScale = Number.isFinite(Number(raw.sizeScale)) ? Math.max(0.45, Math.min(3.0, Number(raw.sizeScale))) : 1;
    const angleDeg = Number.isFinite(Number(raw.angleDeg)) ? Math.max(-30, Math.min(30, Number(raw.angleDeg))) : 0;
    const color = hex(raw.color) ? raw.color.toLowerCase() : null;
    const id = typeof raw.id === 'string' && raw.id.length <= 64 ? raw.id : `spot-${out.length + 1}`;
    out.push({
      id,
      page,
      x: Math.max(0.005, Math.min(0.985, x)),
      y: Math.max(0.01, Math.min(0.99, y)),
      text,
      sizeScale: Math.round(sizeScale * 100) / 100,
      angleDeg: Math.round(angleDeg * 10) / 10,
      ...(color ? { color } : {}),
    });
  }
  return out;
}

export function sanitizeTextEdits(value, textOrLength) {
  const length=typeof textOrLength==='string'?textOrLength.length:textOrLength;
  const clean=emptyTextEdits();
  if(!value || typeof value!=='object')return clean;
  for(const range of Array.isArray(value.colors)?value.colors.slice(0,50000):[]) {
    const start=Math.max(0,Math.floor(Number(range?.start))),end=Math.min(length,Math.floor(Number(range?.end)));
    if(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&hex(range.color))clean.colors.push({start,end,color:range.color.toLowerCase()});
  }
  clean.colors.sort((a,b)=>a.start-b.start);
  for(const [key,move] of Object.entries(value.moves||{}).slice(0,50000)) {
    if(!/^\d+$/.test(key)||Number(key)>=length)continue;
    if(Number.isFinite(move?.dx)&&Number.isFinite(move?.dy))clean.moves[key]={dx:Math.max(-2400,Math.min(2400,move.dx)),dy:Math.max(-2400,Math.min(2400,move.dy)),...(Number.isInteger(move.page)&&move.page>=0&&move.page<10000?{page:move.page}:{})};
  }
  for(const [key,sc] of Object.entries(value.scales||{}).slice(0,5000)) {
    if(!/^\d+$/.test(key)||Number(key)>=length)continue;
    if(Number.isFinite(Number(sc)))clean.scales[key]=Math.max(0.45,Math.min(2.4,Number(sc)));
  }
  const spotNotes=sanitizeSpotNotes(value.spotNotes);
  if(spotNotes.length)clean.spotNotes=spotNotes;
  return withCorrections(clean,typeof textOrLength==='string'?approvedCorrections(textOrLength,value.corrections):[]);
}

export function paintRanges(edits, ranges, color) {
  if(color!==null&&!hex(color))return edits;
  let colors=edits.colors;
  for(const {start,end} of ranges) {
    if(!(end>start))continue;
    colors=colors.flatMap(range=>range.end<=start||range.start>=end?[range]:[
      ...(range.start<start?[{...range,end:start}]:[]),...(range.end>end?[{...range,start:end}]:[])
    ]);
    if(color)colors.push({start,end,color:color.toLowerCase()});
  }
  colors.sort((a,b)=>a.start-b.start);
  const merged=[];
  for(const range of colors){const last=merged.at(-1);if(last&&last.end===range.start&&last.color===range.color)last.end=range.end;else merged.push({...range});}
  return {...edits,colors:merged};
}

export function selectedRanges(layout, ids) {
  const ranges=layout.pages.flat().filter(g=>ids.has(g.sourceStart)&&isSelectable(g)).map(g=>({start:g.sourceStart,end:g.sourceEnd})).sort((a,b)=>a.start-b.start);
  const merged=[];
  for(const range of ranges){const last=merged.at(-1);if(last&&last.end>=range.start)last.end=Math.max(last.end,range.end);else merged.push({...range});}
  return merged;
}

export function applyTextEdits(layout, edits) {
  const scales=edits.scales||{};
  const pages=layout.pages.map(()=>[]);
  layout.pages.forEach((page,sourcePage)=>page.forEach(g=>{
    let low=0,high=edits.colors.length;
    while(low<high){const mid=(low+high)>>1;if(edits.colors[mid].start<=g.sourceStart)low=mid+1;else high=mid;}
    const rangeIndex=low-1;
    const range=edits.colors[rangeIndex],move=edits.moves[g.sourceStart];
    const figScale=g.kind==='figure'&&Number.isFinite(scales[g.sourceStart])?scales[g.sourceStart]:1;
    const nextW=g.kind==='figure'?g.width*figScale:g.width;
    const nextH=g.kind==='figure'?g.height*figScale:g.height;
    const scaleDy=g.kind==='figure'?(g.height-nextH)/2:0;
    const color=range&&range.start<=g.sourceStart&&range.end>g.sourceStart?range.color:null;
    const targetPage=Number.isInteger(move?.page)&&move.page>=0&&move.page<pages.length?move.page:sourcePage;
    const result={...g,originPage:sourcePage,originX:g.x,originY:g.y+scaleDy,width:nextW,height:nextH,x:g.x+(move?.dx||0),y:g.y+scaleDy+(move?.dy||0),color,moved:Boolean(move?.dx||move?.dy||figScale!==1||targetPage!==sourcePage)};
    if(result.moved){
      const box=glyphBounds(result,layout);
      result.x+=Math.max(-box.x,Math.min(0,layout.width-box.x-box.w));
      result.y+=Math.max(-box.y,Math.min(0,layout.height-box.y-box.h));
    }
    pages[targetPage].push(result);
  }));
  const spotNotes=sanitizeSpotNotes(edits.spotNotes);
  for(const n of spotNotes){
    while(pages.length<=n.page&&pages.length<200)pages.push([]);
  }
  return {...layout,pages,...(spotNotes.length?{spotNotes}:{})};
}

export function glyphBounds(glyph, layout) {
  if(glyph.kind==='figure')return{x:glyph.x,y:glyph.y,w:glyph.width,h:glyph.height};
  const size=layout.settings.fontSize*glyph.scale,padding=Math.max(2,size*.12);
  return {x:glyph.x-padding,y:glyph.y-size*1.05,w:Math.max(glyph.width,size*.35)*(glyph.stretch||1)+padding*2,h:size*1.35};
}

export function moveSelected(edits, layout, pageIndex, ids, dx, dy) {
  const glyphs=layout.pages[pageIndex].filter(g=>ids.has(g.sourceStart)&&isSelectable(g));
  if(!glyphs.length)return edits;
  const boxes=glyphs.map(g=>glyphBounds(g,layout));
  const left=Math.min(...boxes.map(b=>b.x)),top=Math.min(...boxes.map(b=>b.y));
  const right=Math.max(...boxes.map(b=>b.x+b.w)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
  dx=Math.max(-left,Math.min(layout.width-right,dx));dy=Math.max(-top,Math.min(layout.height-bottom,dy));
  const moves={...edits.moves};
  for(const g of glyphs){const previous=moves[g.sourceStart];moves[g.sourceStart]={dx:(g.originX===undefined?(previous?.dx||0):g.x-g.originX)+dx,dy:(g.originY===undefined?(previous?.dy||0):g.y-g.originY)+dy,...(Number.isInteger(previous?.page)?{page:previous.page}:{})};}
  return {...edits,moves};
}

export function moveSelectedToPage(edits,layout,pageIndex,ids,targetPage){
  if(!Number.isInteger(targetPage)||targetPage<0||targetPage>=layout.pages.length||targetPage===pageIndex)return edits;
  const glyphs=(layout.pages[pageIndex]||[]).filter(g=>ids.has(g.sourceStart)&&isSelectable(g));
  if(!glyphs.length)return edits;
  const boxes=glyphs.map(g=>glyphBounds(g,layout));
  const left=Math.min(...boxes.map(b=>b.x)),right=Math.max(...boxes.map(b=>b.x+b.w));
  const top=Math.min(...boxes.map(b=>b.y)),bottom=Math.max(...boxes.map(b=>b.y+b.h)),height=bottom-top;
  const area=layout.area||{x:0,y:0,w:layout.width,h:layout.height};
  const padding=2,areaTop=Math.max(0,area.y),areaBottom=Math.min(layout.height,area.y+area.h);
  const occupied=layout.pages[targetPage].filter(g=>isSelectable(g)&&!ids.has(g.sourceStart)).map(g=>glyphBounds(g,layout)).map(b=>({top:b.y-padding,bottom:b.y+b.h+padding})).sort((a,b)=>a.top-b.top);
  const freeGaps=(start,end)=>{
    const gaps=[];let cursor=start;
    for(const block of occupied){if(block.bottom<=start||block.top>=end)continue;const top=Math.max(start,block.top),bottom=Math.min(end,block.bottom);if(top>cursor)gaps.push({top:cursor,bottom:top});cursor=Math.max(cursor,bottom);}
    if(cursor<end)gaps.push({top:cursor,bottom:end});
    return gaps.filter(g=>g.bottom-g.top>=height);
  };
  let candidates=freeGaps(areaTop,areaBottom);
  // A full writing area can still have room in the paper margin. Keep the
  // existing content fixed and use that free space before allowing overlap.
  if(!candidates.length)candidates=freeGaps(padding,layout.height-padding);
  const upward=targetPage<pageIndex,gap=upward?candidates.at(-1):candidates[0];
  const desiredTop=gap?(upward?gap.bottom-height:gap.top):(upward?areaBottom-height:areaTop);
  const dx=Math.max(-left,Math.min(0,layout.width-right));
  const dy=Math.max(0,Math.min(layout.height-height,desiredTop))-top;
  const moves={...edits.moves};
  for(const g of glyphs){const previous=moves[g.sourceStart];moves[g.sourceStart]={dx:(g.originX===undefined?(previous?.dx||0):g.x-g.originX)+dx,dy:(g.originY===undefined?(previous?.dy||0):g.y-g.originY)+dy,page:targetPage};}
  return {...edits,moves};
}

export function scaleSelected(edits, layout, pageIndex, ids, factor) {
  const figs=(layout?.pages[pageIndex]||[]).filter(g=>g.kind==='figure'&&ids.has(g.sourceStart));
  if(!figs.length)return edits;
  const scales={...(edits.scales||{})};
  for(const g of figs){
    const cur=Number.isFinite(scales[g.sourceStart])?scales[g.sourceStart]:1;
    scales[g.sourceStart]=Math.round(Math.max(0.45,Math.min(2.4,cur*factor))*100)/100;
  }
  return {...edits,scales};
}

export function resetSelected(edits, layout, ids) {
  const next=paintRanges(edits,selectedRanges(layout,ids),null),moves={...next.moves},scales={...(next.scales||{})};
  for(const id of ids){delete moves[id];delete scales[id];}
  return withCorrections({...next,moves,scales},(next.corrections||[]).filter(record=>![...ids].some(id=>id>=record.start&&id<record.end)));
}

// Keep unchanged text anchored; replaced characters receive the global ink.
export function rebaseTextEdits(edits, before, after) {
  if(before===after)return edits;
  let start=0,oldEnd=before.length,newEnd=after.length;
  while(start<oldEnd&&start<newEnd&&before[start]===after[start])start++;
  while(oldEnd>start&&newEnd>start&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}
  if(start>0&&(/[\uDC00-\uDFFF]/.test(before[start]||'')||/[\uDC00-\uDFFF]/.test(after[start]||'')))start--;
  const delta=newEnd-oldEnd,colors=[];
  for(const range of edits.colors){if(range.start<start)colors.push({...range,end:Math.min(range.end,start)});if(range.end>oldEnd)colors.push({...range,start:Math.max(range.start,oldEnd)+delta,end:range.end+delta});}
  const moves={};for(const [key,move] of Object.entries(edits.moves)){const at=Number(key);if(at<start)moves[at]=move;else if(at>=oldEnd)moves[at+delta]=move;}
  const scales={};for(const [key,sc] of Object.entries(edits.scales||{})){const at=Number(key);if(at<start)scales[at]=sc;else if(at>=oldEnd)scales[at+delta]=sc;}
  const corrections=(edits.corrections||[]).flatMap(record=>record.end<=start?[record]:record.start>=oldEnd?[{...record,start:record.start+delta,end:record.end+delta}]:[]);
  const spotNotes=sanitizeSpotNotes(edits.spotNotes);
  return withCorrections({colors,moves,scales,...(spotNotes.length?{spotNotes}:{})},approvedCorrections(after,corrections));
}
