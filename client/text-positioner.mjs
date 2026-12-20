import {paperPhotoPoint} from './paper-scene.mjs?v=20261214-real12';
import {photoGeometry} from './scene-catalog.mjs?v=20261214-real12';
import {glyphBounds,moveSelected,scaleSelected,isSelectable,sanitizeSpotNotes} from './text-edits.mjs?v=20261214-real12';
import {FONTS} from './font-catalog.mjs?v=20261214-real12';
import {fontStack} from './technical-fonts.mjs?v=20261214-real12';
const SPOT_PREFIX='spot:';
// Mirrors spot-writer.mjs measureSpotNoteFlatBox so spotted notes can also be selected and moved.
function measureSpotNoteFlatBox(note, layout, measureCtx) {
  const { width: w, height: h, settings: s } = layout;
  const scaleMul = Math.max(0.45, Math.min(3.0, Number(note.sizeScale) || 1));
  const baseSize = s.fontSize * scaleMul;
  const family = FONTS[s.font] || FONTS.wenkai;
  const lines = String(note.text || '点击输入').replace(/\r\n?/g, '\n').split('\n');
  const lineStep = Math.max(baseSize * 1.32, s.lineHeight * scaleMul * 0.92);
  if (measureCtx) measureCtx.font = `${baseSize}px ${fontStack(family)}`;

  let maxLineW = baseSize * 1.4;
  for (const line of lines) {
    const chars = Array.from(line);
    if (!chars.length) continue;
    let lw = 0;
    for (const ch of chars) {
      const cw = !ch.trim()
        ? baseSize * 0.45
        : measureCtx
          ? measureCtx.measureText(ch).width
          : (/[\u4e00-\u9fff\uff00-\uffef]/u.test(ch) ? baseSize : baseSize * 0.58);
      lw += cw + s.charSpacing * scaleMul;
    }
    if (lw > maxLineW) maxLineW = lw;
  }
  const totalH = (lines.length - 1) * lineStep + baseSize * 1.18;
  const ax = note.x * w;
  const ay = note.y * h;
  return {
    x: ax - 3,
    y: ay - baseSize * 0.62,
    w: maxLineW + 8,
    h: totalH + 4,
    anchorX: ax,
    anchorY: ay,
  };
}
export function pagePoint(layout, point) {
  return paperPhotoPoint(point.x/layout.width,point.y/layout.height,layout.width,layout.height,photoGeometry(layout));
}
export function flatPoint(layout, point, allowOutside=false) {
  const geometry=photoGeometry(layout);
  if(geometry==='original')return point;
  let u=(point.x/layout.width-.06)/.91,v=(point.y/layout.height-.035)/.94;
  for(let i=0;i<9;i++){
    const p=paperPhotoPoint(u,v,layout.width,layout.height,geometry),du=paperPhotoPoint(u+.0001,v,layout.width,layout.height,geometry),dv=paperPhotoPoint(u,v+.0001,layout.width,layout.height,geometry);
    const a=(du.x-p.x)/.0001,b=(dv.x-p.x)/.0001,c=(du.y-p.y)/.0001,d=(dv.y-p.y)/.0001,det=a*d-b*c;
    if(Math.abs(det)<1e-8)return null;
    const x=p.x-point.x,y=p.y-point.y;u-=(d*x-b*y)/det;v-=(-c*x+a*y)/det;
  }
  if(!allowOutside&&(u<0||v<0||u>1||v>1))return null;
  return {x:u*layout.width,y:v*layout.height};
}

export function createTextPositioner({overlay,holder,svg,button,exitButton=null,unit,getLayout,getPage,getEdits,onChange,onSelect,onHistory,onDelete,onToggle}) {
  let enabled=false,autoOpened=false,selected=new Set(),drag=null,frame=null;
  const ns='http://www.w3.org/2000/svg';
  const measureCtx=typeof document!=='undefined'?document.createElement('canvas').getContext('2d'):null;
  const spotKey=note=>`${SPOT_PREFIX}${note.id}`;
  const pageSpotNotes=()=>sanitizeSpotNotes(getEdits()?.spotNotes||[]).filter(note=>(note.page||0)===getPage()&&note.text&&note.text.trim());
  const point=(event,rectOverride=null)=>{
    const layout=getLayout(),rect=rectOverride||holder.getBoundingClientRect();
    if(!layout||!rect.width||!rect.height)return null;
    return flatPoint(layout,{x:(event.clientX-rect.left)/rect.width*layout.width,y:(event.clientY-rect.top)/rect.height*layout.height},Boolean(drag));
  };
  const glyphs=()=>getLayout()?.pages[getPage()]?.filter(isSelectable)||[];
  function polygon(box,layout) {
    return [{x:box.x,y:box.y},{x:box.x+box.w,y:box.y},{x:box.x+box.w,y:box.y+box.h},{x:box.x,y:box.y+box.h}].map(p=>{const v=pagePoint(layout,p);return `${v.x},${v.y}`;}).join(' ');
  }
  function selectedSingleFigure(layout){
    if(!layout||selected.size!==1)return null;
    const g=glyphs().find(item=>item.kind==='figure'&&selected.has(item.sourceStart));
    return g||null;
  }
  function findResizeHandleAt(p,layout){
    const fig=selectedSingleFigure(layout);
    if(!fig||!p)return null;
    const b=glyphBounds(fig,layout),tol=10;
    const corners=[
      {corner:'nw',x:b.x,y:b.y},
      {corner:'ne',x:b.x+b.w,y:b.y},
      {corner:'se',x:b.x+b.w,y:b.y+b.h},
      {corner:'sw',x:b.x,y:b.y+b.h},
    ];
    const hit=corners.find(c=>Math.hypot(p.x-c.x,p.y-c.y)<=tol);
    return hit?{fig,box:b,corner:hit.corner,cx:b.x+b.w/2,cy:b.y+b.h/2}:null;
  }
  function refresh(){
    const layout=getLayout();overlay.hidden=!enabled;
    button.setAttribute('aria-pressed',String(enabled));
    button.classList.toggle('selected',enabled);
    button.textContent=enabled?'正在调整位置（点右侧退出）':'调整文字、公式与图形';
    if(exitButton)exitButton.hidden=!enabled;
    if(enabled)holder.style.cursor='';
    onToggle?.(enabled);
    if(!layout)return;
    svg.setAttribute('viewBox',`0 0 ${layout.width} ${layout.height}`);svg.replaceChildren();
    for(const g of glyphs()){
      if(selected.has(g.sourceStart)){
        const b=glyphBounds(g,layout);
        const p=document.createElementNS(ns,'polygon');p.setAttribute('points',polygon(b,layout));svg.append(p);
        if(g.kind==='figure'&&selected.size===1){
          for(const pt of [{x:b.x,y:b.y},{x:b.x+b.w,y:b.y},{x:b.x+b.w,y:b.y+b.h},{x:b.x,y:b.y+b.h}]){
            const vp=pagePoint(layout,pt);
            const handle=document.createElementNS(ns,'circle');
            handle.setAttribute('cx',String(vp.x));
            handle.setAttribute('cy',String(vp.y));
            handle.setAttribute('r','5.5');
            handle.setAttribute('class','figure-resize-knob');
            svg.append(handle);
          }
        }
      }
    }
    for(const note of pageSpotNotes()){
      if(selected.has(spotKey(note))){
        const p=document.createElementNS(ns,'polygon');p.setAttribute('points',polygon(measureSpotNoteFlatBox(note,layout,measureCtx),layout));svg.append(p);
      }
    }
    if(drag?.box){const p=document.createElementNS(ns,'polygon');p.classList.add('text-marquee');p.setAttribute('points',polygon(drag.box,layout));svg.append(p);}
  }
  function findFigureAt(p,layout){
    if(!p||!layout)return null;
    return [...glyphs()].reverse().find(g=>{
      if(g.kind!=='figure')return false;
      const b=glyphBounds(g,layout),pad=4;
      return p.x>=b.x-pad&&p.x<=b.x+b.w+pad&&p.y>=b.y-pad&&p.y<=b.y+b.h+pad;
    })||null;
  }
  function findSpotAt(p,layout){
    if(!p||!layout)return null;
    return [...pageSpotNotes()].reverse().find(note=>{
      const b=measureSpotNoteFlatBox(note,layout,measureCtx);
      return p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h;
    })||null;
  }
  function moveSelection(edits,layout,page,ids,dx,dy){
    let next=moveSelected(edits,layout,page,ids,dx,dy);
    const notes=sanitizeSpotNotes(next.spotNotes||[]);
    if(notes.some(note=>ids.has(spotKey(note)))){
      const nx=dx/layout.width,ny=dy/layout.height;
      next={...next,spotNotes:notes.map(note=>ids.has(spotKey(note))&&(note.page||0)===page?{...note,x:Math.max(0.005,Math.min(0.985,note.x+nx)),y:Math.max(0.01,Math.min(0.99,note.y+ny))}:note)};
    }
    return next;
  }
  function select(ids){selected=new Set(ids);onSelect(selected);refresh();}
  function cancel(){if(drag?.before)onChange(drag.before,{preview:true,dragging:false});drag=null;refresh();}
  function setEnabled(value){if(!value){cancel();autoOpened=false;if(selected.size){selected=new Set();onSelect(selected);}}enabled=value;refresh();}
  button.addEventListener('click',()=>{autoOpened=false;setEnabled(!enabled);});
  exitButton?.addEventListener('click',()=>setEnabled(false));
  // Allow grabbing and dragging any formula/graphic directly on the preview paper without toggling a mode first!
  holder.addEventListener('pointermove',event=>{
    if(enabled)return;
    const regionBusy=holder.querySelector('#writingOverlay:not([hidden])');
    if(regionBusy){holder.style.cursor='';return;}
    const hit=findFigureAt(point(event),getLayout());
    holder.style.cursor=hit?'grab':'';
  });
  holder.addEventListener('pointerleave',()=>{if(!enabled)holder.style.cursor='';});
  holder.addEventListener('pointerdown',event=>{
    if(enabled||event.button!==0)return;
    if(holder.querySelector('#writingOverlay:not([hidden])'))return;
    const layout=getLayout(),rect=holder.getBoundingClientRect(),p=point(event,rect),hit=findFigureAt(p,layout);
    if(!hit)return;
    event.preventDefault();
    autoOpened=true;
    setEnabled(true);
    select([hit.sourceStart]);
    overlay.focus({preventScroll:true});
    overlay.setPointerCapture?.(event.pointerId);
    drag={type:'move',start:p,before:getEdits(),layout,rect,pointer:event.pointerId,moved:false};
  });
  overlay.addEventListener('pointerdown',event=>{
    if(!enabled||event.button!==0)return;
    const rect=holder.getBoundingClientRect(),p=point(event,rect),layout=getLayout();if(!p||!layout)return;
    event.preventDefault();overlay.focus({preventScroll:true});overlay.setPointerCapture?.(event.pointerId);
    const resizeHit=findResizeHandleAt(p,layout);
    if(resizeHit){
      const baseDist=Math.max(12,Math.hypot(p.x-resizeHit.cx,p.y-resizeHit.cy));
      drag={type:'resize',start:p,baseDist,cx:resizeHit.cx,cy:resizeHit.cy,before:getEdits(),layout,rect,pointer:event.pointerId,moved:false};
      return;
    }
    const glyphHit=[...glyphs()].reverse().find(g=>{const b=glyphBounds(g,layout);return p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h;});
    const spotHit=findSpotAt(p,layout);
    const hit=spotHit?{kind:'spot',note:spotHit,key:spotKey(spotHit)}:glyphHit?{kind:'glyph',glyph:glyphHit,key:glyphHit.sourceStart}:null;
    if((unit.value==='box'&&(!hit||!selected.has(hit.key)||event.shiftKey))||!hit){
      if(!hit&&autoOpened&&!event.shiftKey){setEnabled(false);return;}
      drag={type:'box',start:p,base:event.shiftKey?new Set(selected):new Set(),rect,pointer:event.pointerId};if(!event.shiftKey)select([]);return;
    }
    if(!selected.has(hit.key)) {
      if(hit.kind==='spot'){select([hit.key]);}
      else {
        const g=hit.glyph;
        let targets=unit.value==='all'?glyphs():unit.value==='char'||g.kind==='figure'?[g]:glyphs().filter(item=>item.kind!=='figure'&&Math.abs(item.y-g.y)<layout.pitch*.45);
        if(g.correctionId!==undefined)targets=[...targets,...glyphs().filter(item=>item.correctionId===g.correctionId)];
        select(targets.map(item=>item.sourceStart));
      }
    }
    drag={type:'move',start:p,before:getEdits(),layout,rect,pointer:event.pointerId,moved:false};
  });
  const move=event=>{
    if(!drag||drag.pointer!==event.pointerId)return;
    const p=point(event,drag.rect);if(!p)return;
    if(drag.type==='box'){
      drag.box={x:Math.min(p.x,drag.start.x),y:Math.min(p.y,drag.start.y),w:Math.abs(p.x-drag.start.x),h:Math.abs(p.y-drag.start.y)};
      const b=drag.box;selected=new Set(drag.base);
      for(const g of glyphs()){const r=glyphBounds(g,getLayout());if(r.x+r.w>b.x&&r.x<b.x+b.w&&r.y+r.h>b.y&&r.y<b.y+b.h)selected.add(g.sourceStart);}
      for(const note of pageSpotNotes()){const r=measureSpotNoteFlatBox(note,drag.layout||getLayout(),measureCtx);if(r.x+r.w>b.x&&r.x<b.x+b.w&&r.y+r.h>b.y&&r.y<b.y+b.h)selected.add(spotKey(note));}
      onSelect(selected);refresh();return;
    }
    if(drag.type==='resize'){
      const curDist=Math.max(8,Math.hypot(p.x-drag.cx,p.y-drag.cy));
      const factor=Math.max(0.25,Math.min(3.2,curDist/drag.baseDist));
      drag.moved ||= Math.abs(factor-1)>0.015;
      drag.next=scaleSelected(drag.before,drag.layout,getPage(),selected,factor);
      if(frame===null)frame=requestAnimationFrame(()=>{frame=null;if(drag?.next)onChange(drag.next,{preview:true,dragging:true});});
      return;
    }
    const dx=p.x-drag.start.x,dy=p.y-drag.start.y;drag.moved ||= Math.hypot(dx,dy)>1;
    drag.next=moveSelection(drag.before,drag.layout,getPage(),selected,dx,dy);
    if(frame===null)frame=requestAnimationFrame(()=>{frame=null;if(drag?.next)onChange(drag.next,{preview:true,dragging:true});});
  };
  overlay.addEventListener('pointermove',move);
  overlay.addEventListener('pointerup',event=>{
    if(!drag||drag.pointer!==event.pointerId)return;move(event);
    const done=drag;drag=null;if(frame!==null){cancelAnimationFrame(frame);frame=null;}
    if((done.type==='move'||done.type==='resize')&&done.moved&&done.next)onChange(done.next,{previous:done.before});
    else if(done.type==='move'||done.type==='resize')onChange(done.before,{preview:true,dragging:false});
    refresh();
  });
  overlay.addEventListener('pointercancel',cancel);
  overlay.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();if(selected.size)select([]);else setEnabled(false);return;}
    if((event.key==='Delete'||event.key==='Backspace')&&selected.size&&onDelete){event.preventDefault();onDelete();return;}
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();onHistory(event.shiftKey?'redo':'undo');return;}
    if((event.key==='='||event.key==='+'||event.key===']')&&selected.size){
      event.preventDefault();const before=getEdits();onChange(scaleSelected(before,getLayout(),getPage(),selected,1.08),{previous:before});return;
    }
    if((event.key==='-'||event.key==='_'||event.key==='[')&&selected.size){
      event.preventDefault();const before=getEdits();onChange(scaleSelected(before,getLayout(),getPage(),selected,1/1.08),{previous:before});return;
    }
    const step=event.shiftKey?10:1,dx={ArrowLeft:-step,ArrowRight:step}[event.key]||0,dy={ArrowUp:-step,ArrowDown:step}[event.key]||0;
    if((dx||dy)&&selected.size){event.preventDefault();const before=getEdits();onChange(moveSelection(before,getLayout(),getPage(),selected,dx,dy),{previous:before});}
  });
  return {refresh,setEnabled,isEnabled:()=>enabled,cancel,clear:()=>select([]),getSelection:()=>new Set(selected),setTextRange(start,end){select(getLayout()?.pages.flat().filter(g=>g.sourceStart>=start&&g.sourceEnd<=end&&isSelectable(g)).map(g=>g.sourceStart)||[]);setEnabled(true);}};
}
