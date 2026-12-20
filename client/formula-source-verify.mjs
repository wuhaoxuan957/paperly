import {groupedInkParts,glyphSignature,matchGlyph,plausibleGlyphBox} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {inkComponents} from './formula-handwriting.mjs?v=20261123-font22';
import {sourceRasterTemplates} from './formula-source-raster.mjs?v=20261127-v32locked3-recognition4';
import {sourceFractionBars} from './formula-source-fractions.mjs?v=20261127-v32locked3-recognition4';

const normalize=ch=>({'−':'-','⋅':'·','∣':'|'}[ch]||ch);
const center=p=>[p.left+p.w/2,p.top+p.h/2];
const bounds=parts=>{
  const left=Math.min(...parts.map(p=>p.left)),top=Math.min(...parts.map(p=>p.top));
  return {left,top,w:Math.max(...parts.map(p=>p.left+p.w))-left,h:Math.max(...parts.map(p=>p.top+p.h))-top};
};
const median=n=>[...n].sort((a,b)=>a-b)[Math.floor(n.length/2)];

function candidateParts(drawing,canvasFactory,textFace){
  if(!Array.isArray(drawing?.commands)||!drawing.commands.length||drawing.commands.length>160)return null;
  const parts=[];
  const commands=drawing.commands.flatMap(item=>{
    if(item.type!=='text')return[item];
    if(!canvasFactory||!item.text||!/^[\u3400-\u9fff\s]+$/u.test(item.text))return[item];
    const ctx=canvasFactory(1,1).getContext('2d'),size=item.size||1000,font=`${textFace.weight||'normal'} ${textFace.style||'normal'} ${size}px "${textFace.family}"`;ctx.font=font;let x=0;
    return Array.from(item.text).flatMap(ch=>{const metrics=ctx.measureText(ch),advance=metrics.width,box=[x-(metrics.actualBoundingBoxLeft||0),-metrics.actualBoundingBoxAscent,(metrics.actualBoundingBoxLeft||0)+metrics.actualBoundingBoxRight,metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent],part={...item,text:ch,ch,box,textX:x,sourceFont:textFace.family,sourceTextFont:font};x+=advance;return ch.trim()?[part]:[];});
  });
  for(const item of commands){
    if(item.type==='path'&&typeof item.d==='string'&&!item.d.trim())continue;
    const m=item.m;
    if(!Array.isArray(m)||m.length!==6||!m.every(Number.isFinite)||m[0]<=0||m[3]===0||m[1]!==0||m[2]!==0)return null;
    const line=item.type==='rect',box=line?[item.x,item.y,item.w,item.h]:['path','text'].includes(item.type)&&item.ch&&item.box;
    if(!box||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)return null;
    const [x,y,w,h]=box,x1=x*m[0]+m[4],x2=(x+w)*m[0]+m[4],y1=y*m[3]+m[5],y2=(y+h)*m[3]+m[5];
    let left=Math.min(x1,x2),right=Math.max(x1,x2),top=Math.min(y1,y2),bottom=Math.max(y1,y2);
    const clips=[];
    for(const clip of item.clips||[]){
      const a=clip.m;if(!Array.isArray(a)||a.length!==6||!a.every(Number.isFinite)||a[1]!==0||a[2]!==0||!a[0]||!a[3]||![clip.x,clip.y,clip.w,clip.h].every(Number.isFinite)||clip.w<=0||clip.h<=0)return null;
      const ax=clip.x*a[0]+a[4],bx=(clip.x+clip.w)*a[0]+a[4],ay=clip.y*a[3]+a[5],by=(clip.y+clip.h)*a[3]+a[5],rect={left:Math.min(ax,bx),top:Math.min(ay,by),w:Math.abs(bx-ax),h:Math.abs(by-ay)};
      clips.push(rect);left=Math.max(left,rect.left);right=Math.min(right,rect.left+rect.w);top=Math.max(top,rect.top);bottom=Math.min(bottom,rect.top+rect.h);
    }
    if(right<=left||bottom<=top)continue;
    const p={left,top,w:right-left,h:bottom-top,ch:line?null:normalize(item.ch),line,item,clips};
    if(line&&p.w/p.h<5)return null;
    parts.push(p);
  }
  return parts.length?parts:null;
}

function drawPrintPart(ctx,p){
  for(const c of p.clips||[]){ctx.beginPath();ctx.rect(c.left,c.top,c.w,c.h);ctx.clip();}
  ctx.transform(...p.item.m);ctx.fillStyle='#000';
  if(p.item.type==='rect')ctx.fillRect(p.item.x,p.item.y,p.item.w,p.item.h);
  else if(p.item.type==='text'){ctx.font=p.item.sourceTextFont;ctx.fillText(p.item.text,p.item.textX||0,0);}
  else ctx.fill(new globalThis.Path2D(p.item.d));
}

function printReferences(parts,height,alphabet,canvasFactory,sourceFonts){
  if(!canvasFactory||typeof globalThis.Path2D!=='function')return [];
  const box=bounds(parts),scale=height/box.h,w=Math.ceil(box.w*scale)+8,h=Math.ceil(box.h*scale)+8;
  if(w>2000||h>1000)return [];
  const canvas=canvasFactory(w,h),ctx=canvas.getContext('2d'),outlines=[];
  for(const p of parts){
    ctx.clearRect(0,0,w,h);ctx.save();ctx.translate(4,4);ctx.scale(scale,scale);ctx.translate(-box.left,-box.top);drawPrintPart(ctx,p);ctx.restore();
    outlines.push(ctx.getImageData(0,0,w,h));
  }
  const sets=[outlines],references=[];
  if(parts.every(p=>sourceFonts.includes(p.item.sourceFont))){
    const printed=parts.map(p=>{
      ctx.clearRect(0,0,w,h);ctx.save();ctx.translate(4,4);ctx.scale(scale,scale);ctx.translate(-box.left,-box.top);ctx.transform(...p.item.m);ctx.scale(1,-1);ctx.font=`1000px "${p.item.sourceFont}"`;ctx.fillStyle='#000';ctx.fillText(p.ch,0,0);ctx.restore();return ctx.getImageData(0,0,w,h);
    });sets.push(printed);
  }
  for(const images of sets){
  const whole={width:w,height:h,data:new Uint8ClampedArray(w*h*4)};
  for(const image of images)for(let q=0;q<w*h;q++)whole.data[q*4+3]=Math.max(whole.data[q*4+3],image.data[q*4+3]);
  let left=w,right=-1,top=h,bottom=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(whole.data[(y*w+x)*4+3]>=65){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  if(right<left)continue;
  const ink={left,top,w:right-left+1,h:bottom-top+1},label=parts.map(p=>p.ch).join(''),ratio=ink.w/ink.h;references.push({ch:label,ratio,rows:glyphSignature(whole,ink)});
  if(parts.length===1)continue;
  const memberRows=images.map(image=>glyphSignature(image,ink));
  // Competing whole groups replace one symbol with an atlas symbol. A candidate
  // cannot earn approval just because its other, correctly read letters dominate.
  for(let n=0;n<parts.length;n++){
    const p=parts[n],ph=p.h*scale,cx=(p.left+p.w/2-box.left)*scale+4,py=(p.top-box.top)*scale+4;
    const rest=Array.from({length:32},(_,y)=>memberRows.reduce((row,r,i)=>i===n?row:row|r[y],0));
    for(const t of /[\u3400-\u9fff]/u.test(p.ch)?alphabet.filter(t=>/[\u3400-\u9fff]/u.test(t.ch)):alphabet){
      if(normalize(t.ch)===p.ch)continue;
      const rows=[...rest],pw=ph*t.ratio,px=cx-pw/2;
      for(let y=0;y<32;y++)for(let x=0;x<24;x++){
        const ax=ink.left+(x+.5)*ink.w/24,ay=ink.top+(y+.5)*ink.h/32,tx=Math.floor((ax-px)*24/pw),ty=Math.floor((ay-py)*32/ph);
        if(tx>=0&&tx<24&&ty>=0&&ty<32&&(t.rows[ty]&(1<<tx)))rows[y]|=1<<x;
      }
      references.push({ch:parts.map((p,i)=>i===n?normalize(t.ch):p.ch).join(''),ratio,rows});
    }
  }
  }
  return references;
}

// The input is the transparent source ink mask, before any handwriting filter.
// Candidate outlines supply geometry only; source shapes use the existing print atlas.
export function verifyFormulaSource(image,drawing,alphabet,options={}){
  const original=verifySourceGeometry(image,drawing,alphabet,options);if(original.verified||original.reason==='invalid-source')return original;
  return verifySourceGeometry(image,drawing,alphabet,{...options,separateRules:true});
}
function verifySourceGeometry(image,drawing,alphabet,{canvasFactory,sourceFonts=[],textFace={family:'SimSun'},sourceCharacters=[],separateRules=false}={}){
  const fail=(reason,details={})=>({verified:false,coverage:0,reason,...details});
  if(!Number.isInteger(image?.width)||!Number.isInteger(image?.height)||image.width<=0||image.height<=0||image.width*image.height>8e6||image.data?.length!==image.width*image.height*4||!Array.isArray(alphabet)||!alphabet.length)return fail('invalid-source');
  const expected=candidateParts(drawing,canvasFactory,textFace);
  if(!expected)return fail('unsupported-candidate-geometry');
  const bars=separateRules?sourceFractionBars(image):[],mask=bars.length?{width:image.width,height:image.height,data:new Uint8ClampedArray(image.data)}:image;
  const ruleGroups=[];
  for(const bar of bars){const points=[];for(let y=bar.y;y<bar.y+bar.h;y++)for(let x=bar.x;x<bar.x+bar.w;x++){const q=y*image.width+x;if(mask.data[q*4+3]>=65)points.push(q);mask.data[q*4+3]=0;}if(points.length)ruleGroups.push({left:bar.x,top:bar.y,right:bar.x+bar.w-1,bottom:bar.y+bar.h-1,w:bar.w,h:bar.h,points});}
  const {groups,em}=groupedInkParts(mask),source=[...groups,...ruleGroups];
  // Tiny source marks still need an owner. They may be multiplication dots or
  // punctuation; candidate matching must prove them instead of dropping them.
  const accounted=new Set(source.flatMap(p=>p.points));
  for(const p of inkComponents(mask).parts)if(!p.points.some(q=>accounted.has(q)))source.push(p);
  // Disconnected ink wholly inside a glyph box remains part of that same shape.
  for(let i=source.length-1;i>=0;i--){
    const p=source[i],owner=source.findIndex((q,j)=>j!==i&&q.points.length>p.points.length&&q.left<=p.left&&q.top<=p.top&&q.right>=p.right&&q.bottom>=p.bottom);
    if(owner>=0){source[owner]={...source[owner],points:[...source[owner].points,...p.points]};source.splice(i,1);}
  }
  const initialSource=bounds(source),initialExpected=bounds(expected),dotLetters=expected.filter(p=>p.ch==='i'||p.ch==='j').map(p=>initialSource.left+(center(p)[0]-initialExpected.left)*initialSource.w/initialExpected.w);
  // At small print sizes an i stem may touch its neighbour while its dot stays
  // separate. Keep both only where the candidate actually contains i or j.
  for(let i=source.length-1;i>=0;i--){
    const dot=source[i];if(dot.h>em*.45||dot.w>em*.4)continue;
    const owners=source.map((p,index)=>({p,index})).filter(({p,index})=>index!==i&&p.h>em*.3&&p.top>dot.bottom&&p.top-dot.bottom<=em*.45&&dot.left+dot.w/2>=p.left&&dot.left+dot.w/2<=p.right&&dotLetters.some(x=>x>=p.left-em*.2&&x<=p.right+em*.2));
    owners.sort((a,b)=>a.p.top-b.p.top);if(!owners.length||(owners[1]&&owners[1].p.top===owners[0].p.top))continue;
    const owner=owners[0],b=bounds([dot,owner.p]);source[owner.index]={...b,right:b.left+b.w-1,bottom:b.top+b.h-1,points:[...owner.p.points,...dot.points],joinedDot:true};source.splice(i,1);
  }
  let ink=0;for(let p=0;p<image.width*image.height;p++)if(image.data[p*4+3]>=65)ink++;
  const owned=source.reduce((n,p)=>n+p.points.length,0);
  if(owned!==ink)return fail('unclaimed-source-ink',{ink,owned});
  if(!source.length||source.length>expected.length*2||expected.length>source.length*6||source.length>160)return fail('source-boundary-count',{sourceParts:source.length,candidateParts:expected.length});
  const observed=source.map((p,j)=>({...p,sourceIndices:[j]}));
  for(let j=0;j<source.length;j++)for(let k=j+1;k<source.length;k++){
    const a=source[j],b=source[k],overlapX=Math.min(a.right,b.right)-Math.max(a.left,b.left)+1,gapY=Math.max(a.top,b.top)-Math.min(a.bottom,b.bottom)-1;
    if(overlapX<=0||gapY<0||gapY>em*.45||Math.min(a.h,b.h)>em*.55)continue;
    const box=bounds([a,b]);
    if(source.some((p,i)=>i!==j&&i!==k&&p.left<box.left+box.w&&p.right>=box.left&&p.top<box.top+box.h&&p.bottom>=box.top))continue;
    observed.push({...box,points:[...a.points,...b.points],sourceIndices:[j,k]});
  }
  const sb=bounds(source),eb=bounds(expected),sx=sb.w/eb.w,sy=sb.h/eb.h;
  const heights=expected.filter(p=>p.ch&&/[\p{L}\p{N}]/u.test(p.ch)).map(p=>p.h),unit=median(heights)||eb.h;
  const chinese=expected.filter(p=>/^[\u3400-\u9fff]$/u.test(p.ch)).sort((a,b)=>a.left-b.left),ocr=sourceCharacters.filter(s=>s.confidence>=96&&/^[\u3400-\u9fff]$/u.test(s.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0);
  let anchors=[];
  if(chinese.length&&chinese.map(p=>p.ch).join('')===ocr.map(s=>s.text).join('')){
    anchors=chinese.flatMap((p,i)=>{const b=ocr[i].bbox,w=b.x1-b.x0,h=b.y1-b.y0;return w>0&&h>0&&w/h<1.6?[{x:center(p)[0],y:(b.x0+b.x1)/2}]:[];});
    anchors=[{x:eb.left,y:sb.left},...anchors,{x:eb.left+eb.w,y:sb.left+sb.w}];
    if(anchors.some((p,i)=>i&&(p.x<=anchors[i-1].x||p.y<=anchors[i-1].y||(p.y-anchors[i-1].y)/(p.x-anchors[i-1].x)<sx*.3||(p.y-anchors[i-1].y)/(p.x-anchors[i-1].x)>sx*3)))anchors=[];
  }
  const sourceX=x=>{if(!anchors.length)return sb.left+(x-eb.left)*sx;const i=Math.max(1,anchors.findIndex(p=>p.x>=x)),a=anchors[i-1],b=anchors[i];return a.y+(x-a.x)/(b.x-a.x)*(b.y-a.y);};
  for(const e of expected.filter(p=>/^[\u3400-\u9fff∴∵⋮⋯…:;]$/u.test(p.ch))){
    const left=sourceX(e.left),top=sb.top+(e.top-eb.top)*sy,w=sourceX(e.left+e.w)-left,h=e.h*sy;
    const members=source.map((p,index)=>({p,index})).filter(({p})=>p.left>=left-em*.16&&p.left+p.w<=left+w+em*.16&&p.top>=top-em*.16&&p.top+p.h<=top+h+em*.16);
    if(members.length>1){const parts=members.map(m=>m.p);observed.push({...bounds(parts),points:parts.flatMap(p=>p.points),sourceIndices:members.map(m=>m.index)});}
  }
  const signatures=observed.map(p=>glyphSignature(image,p)),cache=new Map(),clusters=expected.map((p,i)=>({...p,indices:[i],members:[p]}));
  const addCluster=indices=>{indices=[...new Set(indices)].sort((a,b)=>a-b);if(indices.length<2||indices.length>8||clusters.some(c=>c.indices.join(',')===indices.join(',')))return;const members=indices.map(i=>expected[i]);clusters.push({...bounds(members),ch:members.filter(p=>p.ch).map(p=>p.ch).join(''),line:false,indices,members});};
  // MathJax draws a radical and its adjoining roof as separate commands. The
  // source normally joins them in one ink component; prove their combined
  // outline instead of discarding the roof or treating it as a fraction rule.
  for(let i=0;i<expected.length;i++)if(expected[i].ch==='√')for(let j=0;j<expected.length;j++){
    const a=expected[i],b=expected[j];if(!b.line||Math.abs(b.left-a.left-a.w)>unit*.18||Math.abs(b.top-a.top)>unit*.18||b.w<unit*.15)continue;
    addCluster([i,j]);
    const contents=expected.flatMap((p,k)=>k!==i&&k!==j&&!p.line&&p.left>=a.left+a.w*.7&&p.left+p.w<=b.left+b.w+unit*.1&&p.top>=b.top+b.h&&p.top+p.h<=a.top+a.h+unit*.1?[k]:[]);addCluster([i,j,...contents]);
  }
  const ordered=expected.map((p,i)=>({...p,index:i})).sort((a,b)=>a.left-b.left);
  for(let i=0;i<ordered.length;i++)for(let length=2;length<=6&&i+length<=ordered.length;length++){
    const members=ordered.slice(i,i+length);
    const scripts=members.some(p=>Math.abs(center(p)[1]-center(members[0])[1])>unit*.7);
    if(members.some(p=>p.line||!/[\p{L}\p{N}′']/u.test(p.ch))||members.some(p=>Math.abs(center(p)[1]-center(members[0])[1])>unit*1.5)||members.some((p,k)=>k&&p.left-members[k-1].left-members[k-1].w>unit*(scripts?.08:.3)))continue;
    clusters.push({...bounds(members),ch:members.map(p=>p.ch).join(''),line:false,indices:members.map(p=>p.index),members,scripts});
  }
  const observedChoices=new Map();
  const choicesFor=j=>{if(observedChoices.has(j))return observedChoices.get(j);const s=observed[j],result=clusters.flatMap((e,i)=>{
    const ec=center(e),sc=center(s),dx=(sc[0]-sourceX(ec[0]))/em,dy=(sc[1]-sb.top-(ec[1]-eb.top)*sy)/em;
    if(Math.abs(dx)>.65||Math.abs(dy)>.55)return [];
    const expectedHeight=e.h*sy;
    if(s.h>expectedHeight*Math.exp(.65)+1||s.h<expectedHeight*Math.exp(-.65)-1)return [];
    let score=1;
    if(e.line){
      if(s.sourceIndices.length>1)return [];
      if(s.w/s.h<5||s.h>em*.3)return [];
      // A fraction rule must actually separate candidate ink above and below.
      const around=expected.filter((p,n)=>!e.indices.includes(n)&&p.left>=e.left-unit*.1&&p.left+p.w<=e.left+e.w+unit*.1);
      if(!around.some(p=>p.top+p.h<e.top)||!around.some(p=>p.top>e.top+e.h))return [];
    }else{
      const key=j+'\0'+i;
      if(!cache.has(key)){
        const ordinary=e.indices.length===1?matchGlyph(signatures[j],s.w/s.h,alphabet,e.ch):null;
        if(ordinary?.score>=.76)cache.set(key,ordinary);
        else{
          const references=printReferences(e.members,s.h,alphabet,canvasFactory,sourceFonts);
          if(e.indices.length===1)references.push(...sourceRasterTemplates(e.ch,s.h,canvasFactory,e.item.sourceFont?[e.item.sourceFont]:undefined));
          cache.set(key,matchGlyph(signatures[j],s.w/s.h,e.indices.length===1?[...alphabet,...references]:references,e.ch));
        }
      }
      const match=cache.get(key);
      const threshold=s.sourceIndices.length>1||e.scripts||/[\u3400-\u9fff]/u.test(e.ch)?.90:s.joinedDot?.86:.76;
      if(!match||match.score<threshold||(e.indices.length===1&&!plausibleGlyphBox(e.ch,s.w,s.h,1)))return [];
      score=match.score;
    }
    return [{i,j,score,cost:dx*dx+dy*dy}];
  }).sort((a,b)=>a.cost-b.cost);observedChoices.set(j,result);return result;};
  const choices=[];
  // Failed source shapes stop this candidate immediately. Computing choices
  // lazily changes no acceptance rule, and avoids checking an entire paragraph
  // after its first character already proved that this print face is wrong.
  for(let j=0;j<source.length;j++){
    const options=observed.flatMap((s,n)=>s.sourceIndices.includes(j)?choicesFor(n):[]);
    if(!options.length)return fail('source-shape-or-position-mismatch',{unmatched:[{sourceIndex:j,box:{x:source[j].left,y:source[j].top,w:source[j].w,h:source[j].h}}]});
    choices.push(options);
  }

  const usedSource=new Set(),selected=[],used=new Set(),solutions=[];
  let visited=0;
  const compatible=(i,j)=>{
    const e=clusters[i],s=observed[j],ec=center(e),sc=center(s);
    for(const previous of selected){
      const f=clusters[previous.i],t=observed[previous.j],fc=center(f),tc=center(t),ex=ec[0]-fc[0],ey=ec[1]-fc[1],ax=sc[0]-tc[0],ay=sc[1]-tc[1];
      if(Math.abs(ex)>unit*.25&&ex*ax<=0)return false;
      if(Math.abs(ey)>unit*.4&&(ey*ay<=0||Math.abs(ay)<em*.12))return false;
      if(Math.abs(ey)<unit*.1&&Math.abs(ay)>em*.35)return false;
      if((e.line||f.line)&&Math.abs(ey)>unit*.15&&ey*ay<=0)return false;
    }
    return true;
  };
  const available=c=>clusters[c.i].indices.every(k=>!used.has(k))&&observed[c.j].sourceIndices.every(k=>!usedSource.has(k));
  const search=()=>{
    if(++visited>12000||solutions.length>1)return;
    if(usedSource.size===source.length){if(used.size===expected.length)solutions.push([...selected]);return;}
    const next=choices.map((c,j)=>({j,choices:usedSource.has(j)?null:c.filter(available)})).filter(c=>c.choices).sort((a,b)=>a.choices.length-b.choices.length)[0];
    for(const option of next.choices)if(compatible(option.i,option.j)){
      selected.push(option);for(const k of clusters[option.i].indices)used.add(k);for(const k of observed[option.j].sourceIndices)usedSource.add(k);
      search();
      for(const k of clusters[option.i].indices)used.delete(k);for(const k of observed[option.j].sourceIndices)usedSource.delete(k);selected.pop();
    }
  };
  search();
  if(visited>12000)return fail('source-alignment-limit');
  if(solutions.length!==1)return fail(solutions.length?'ambiguous-source-alignment':'source-structure-mismatch');
  const result=solutions[0].map(({i,j,score})=>({ch:clusters[i].ch||'fraction-rule',candidateIndices:clusters[i].indices,sourceIndices:observed[j].sourceIndices,source:{x:observed[j].left,y:observed[j].top,w:observed[j].w,h:observed[j].h},score}));
  return {verified:true,coverage:1,reason:'all-source-shapes-and-relations-agree',ink,owned,glyphs:result,sourceAnchors:Math.max(0,anchors.length-2)};
}
