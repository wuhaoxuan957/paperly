import {glyphPathBounds,mathGlyphCharacter,drawMathGlyph,compactFunctionSpacing} from './formula-font.mjs?v=20261206-noband3';
import {FONTS} from './font-catalog.mjs?v=20261214-real12';
import {fontStack} from './technical-fonts.mjs?v=20261214-real12';
import {drawPenText,randomAt,MAX_PEN_STROKE} from './writing-dynamics.mjs?v=20261214-real12';
import {canonicalizeFormulaTex,shouldDisplayFormula} from './formula-canonical.mjs?v=20261206-noband3';

let loading;
const identity=[1,0,0,1,0,0];
const product=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];

const DELIMITER_CODES=new Map([
  ['28','('],['239b','('],['239c','('],['239d','('],
  ['29',')'],['239e',')'],['239f',')'],['23a0',')'],
  ['5b','['],['23a1','['],['23a2','['],['23a3','['],
  ['5d',']'],['23a4',']'],['23a5',']'],['23a6',']'],
  ['7b','{'],['23a7','{'],['23a8','{'],['23a9','{'],
  ['7d','}'],['23ab','}'],['23ac','}'],['23ad','}'],
  ['7c','|'],['2223','|'],['23d0','|'],
  ['222b','∫'],['2211','∑'],['221a','√'],['23b7','√'],
]);

function delimiterKindFromCodes(codes){
  const kinds=new Set();
  for(const raw of codes){
    const code=String(raw||'').toLowerCase();
    if(code==='23aa')continue; // Curly brace vertical extender shared by `{` and `}`
    const k=DELIMITER_CODES.get(code);
    if(k)kinds.add(k);
  }
  return kinds.size===1?[...kinds][0]:null;
}

function worldBoxOfCommand(cmd){
  const local=cmd.type==='path'?(cmd.box||glyphPathBounds(cmd.d)):cmd.type==='rect'?[cmd.x,cmd.y,cmd.w,cmd.h]:null;
  const m=cmd.m;
  if(!local||!Array.isArray(m))return null;
  const [x,y,w,h]=local;
  const corners=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>[m[0]*px+m[2]*py+m[4],m[1]*px+m[3]*py+m[5]]);
  let left=Math.min(...corners.map(p=>p[0])),right=Math.max(...corners.map(p=>p[0]));
  let top=Math.min(...corners.map(p=>p[1])),bottom=Math.max(...corners.map(p=>p[1]));
  for(const clip of cmd.clips||[]){
    const cm=clip.m;
    const cc=[[clip.x,clip.y],[clip.x+clip.w,clip.y],[clip.x,clip.y+clip.h],[clip.x+clip.w,clip.y+clip.h]].map(([px,py])=>[cm[0]*px+cm[2]*py+cm[4],cm[1]*px+cm[3]*py+cm[5]]);
    left=Math.max(left,Math.min(...cc.map(p=>p[0])));
    right=Math.min(right,Math.max(...cc.map(p=>p[0])));
    top=Math.max(top,Math.min(...cc.map(p=>p[1])));
    bottom=Math.min(bottom,Math.max(...cc.map(p=>p[1])));
  }
  return right>left&&bottom>top?[left,top,right-left,bottom-top]:null;
}

export function svgTransform(value=''){
  let matrix=identity;
  for(const match of value.matchAll(/(matrix|translate|scale|rotate)\s*\(([^)]*)\)/g)){
    const n=match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);if(!n.every(Number.isFinite))throw new Error('公式坐标无效。');let next;
    if(match[1]==='matrix'&&n.length===6)next=n;
    if(match[1]==='translate')next=[1,0,0,1,n[0]||0,n[1]||0];
    if(match[1]==='scale')next=[n[0],0,0,n[1]??n[0],0,0];
    if(match[1]==='rotate'){const a=n[0]*Math.PI/180,c=Math.cos(a),s=Math.sin(a),x=n[1]||0,y=n[2]||0;next=[c,s,-s,c,x-c*x+s*y,y-s*x-c*y];}
    if(!next||!next.every(Number.isFinite))throw new Error('不支持此公式坐标。');matrix=product(matrix,next);
  }
  return matrix;
}

export function formulaDrawing(svg){
  if(svg.querySelector('[data-mml-node="merror"]'))throw new Error('公式语法未识别，请检查命令、括号或改用原图。');
  const box=(svg.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  if(box.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)throw new Error('公式没有有效尺寸。');
  const commands=[];let visited=0;
  const visit=(node,parent=identity,clips=[],codesCollector=null)=>{
    if(++visited>16000)throw new Error('公式过于复杂，请拆成多个公式。');
    const type=node.localName;let m=product(parent,svgTransform(node.getAttribute('transform')||''));
    if(['script','foreignObject','image','a'].includes(type))throw new Error('公式含不支持的外部内容。');
    if(['defs','title','desc','style','metadata'].includes(type))return;
    if(type==='svg'&&node!==svg){
      const view=(node.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number),x=parseFloat(node.getAttribute('x')||'0'),y=parseFloat(node.getAttribute('y')||'0'),w=parseFloat(node.getAttribute('width')),h=parseFloat(node.getAttribute('height'));
      if(view.length!==4||![...view,x,y,w,h].every(Number.isFinite)||view[2]<=0||view[3]<=0||w<=0||h<=0)throw new Error('公式局部视口无效。');
      clips=clips.concat({m:[...m],x,y,w,h});m=product(m,[w/view[2],0,0,h/view[3],x-view[0]*w/view[2],y-view[1]*h/view[3]]);
    }
    const mmlNode=node.getAttribute?.('data-mml-node')||'';
    const isOperatorGroup=type==='g'&&(mmlNode==='mo'||node.classList?.contains('mjx-surd'));
    const localCodes=isOperatorGroup?[]:codesCollector;
    const start=commands.length;
    const dataC=node.getAttribute?.('data-c');
    if(dataC&&localCodes)localCodes.push(dataC);

    if(type==='path'){
      const d=node.getAttribute('d')||'';
      if(d.length>200000||!/^[MmLlHhVvCcSsQqTtAaZz\d\s.,+eE-]*$/.test(d))throw new Error('公式路径无效。');
      const ch=mathGlyphCharacter(dataC),pbox=glyphPathBounds(d);
      commands.push({type:'path',d,m,...(ch&&pbox?{ch,box:pbox}:{})});
    }else if(type==='rect'){
      const number=(key,otherwise=0)=>Number(node.getAttribute(key)??otherwise);
      const rx=number('x'),ry=number('y'),rw=number('width'),rh=number('height');
      if(![rx,ry,rw,rh].every(Number.isFinite))throw new Error('公式矩形无效。');
      const isHollowFrame=node.getAttribute('fill')==='none'||node.getAttribute('data-frame')==='true';
      if(isHollowFrame){
        // Never draw rectangular answer boxes around formulas on handwritten paper.
      }else if(rw>0&&rh>0){
        commands.push({type:'rect',x:rx,y:ry,w:rw,h:rh,m});
      }
    }else if(type==='line'){
      const x1=Number(node.getAttribute('x1')??0),y1=Number(node.getAttribute('y1')??0),x2=Number(node.getAttribute('x2')??0),y2=Number(node.getAttribute('y2')??0);
      const sw=Math.max(24,Number(node.getAttribute('stroke-width'))||50);
      if([x1,y1,x2,y2].every(Number.isFinite)){
        commands.push({type:'path',d:`M ${x1} ${y1} L ${x2} ${y2}`,m,strokeWidth:sw});
      }
    }else if(type==='text'){
      commands.push({type:'text',text:(node.textContent||'').slice(0,1000),m,size:parseFloat(node.getAttribute('font-size')||node.style?.fontSize||'1000')||1000});
    }else if(type==='use'){
      const href=node.getAttribute('href')||node.getAttribute('xlink:href')||'';
      if(!href.startsWith('#'))throw new Error('公式不能引用外部文件。');
      const target=svg.querySelector(`[id="${href.slice(1).replace(/[^\w:.-]/g,'')}"]`);
      if(!target)throw new Error('公式缺少字形路径。');
      visit(target,m,clips,localCodes);
    }else{
      for(const child of node.children)visit(child,m,clips,localCodes);
    }
    if(clips.length&&['path','rect','text','line'].includes(type)){
      for(let n=start;n<commands.length;n++)commands[n].clips=clips;
    }

    // Tag tall stretchy delimiters, integrals, summations and radicals so drawFormula
    // can stroke them with a unified round handwriting pen instead of printed serifs.
    if(isOperatorGroup&&commands.length>start){
      const groupCmds=commands.slice(start);
      if(groupCmds.every(c=>c.type==='path')){
        const kind=delimiterKindFromCodes(localCodes);
        if(kind){
          const boxes=groupCmds.map(worldBoxOfCommand).filter(Boolean);
          if(boxes.length===groupCmds.length){
            const gx=Math.min(...boxes.map(b=>b[0])),gy=Math.min(...boxes.map(b=>b[1]));
            const gw=Math.max(...boxes.map(b=>b[0]+b[2]))-gx,gh=Math.max(...boxes.map(b=>b[1]+b[3]))-gy;
            const scaleMag=Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]))||1;
            const isTall=gh>1120*scaleMag||groupCmds.length>1||/^[∫∑√]$/u.test(kind);
            if(isTall&&gw>0&&gh>0){
              groupCmds[0].handSymbol={kind,box:[gx,gy,gw,gh],scale:scaleMag};
              for(let i=1;i<groupCmds.length;i++)groupCmds[i].handSkip=true;
            }
          }
        }
      }
    }
  };
  visit(svg);
  if(!commands.length)throw new Error('请输入有效的数学公式。');
  return{viewBox:box,commands,fontVersion:10};
}

async function engine(){
  const host=globalThis.window||globalThis;
  if(host.MathJax?.tex2svgPromise)return host.MathJax;
  if(!loading)loading=(async()=>{
    host.MathJax={startup:{typeset:false},loader:{load:[]},tex:{packages:['base','ams','newcommand'],maxBuffer:12000,maxMacros:500},svg:{fontCache:'none'},options:{enableMenu:false,enableAssistiveMml:false,enableExplorer:false}};
    await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=new URL('assets/technical/mathjax-tex-svg.js',import.meta.url).href;script.onload=resolve;script.onerror=()=>reject(new Error('本地公式组件加载失败，请重试。'));document.head.append(script);});
    await host.MathJax.startup.promise;return host.MathJax;
  })().catch(error=>{loading=null;throw error;});return loading;
}

export async function makeFormula(rawTex,{display=null,inline=false}={}){
  const input=String(rawTex||'').trim();
  if(!input||input.length>2500)throw new Error('公式需为 1～2500 个字符，长公式请分段。');
  if(/\\(?:require|href|url|includegraphics|html\w*|style|class|cssId|newcommand|renewcommand|def|let)\b/i.test(input)){
    throw new Error('请使用数学表达式，不包含外部链接、样式或宏定义。');
  }
  const norm=canonicalizeFormulaTex(input,{inline});
  const tex=norm.tex;
  if(!tex||tex.length>2500)throw new Error('公式需为 1～2500 个字符，长公式请分段。');
  const useDisplay=display!==null?Boolean(display):shouldDisplayFormula(tex,{inline});
  const mathjax=await engine();
  const node=await mathjax.tex2svgPromise(compactFunctionSpacing(tex),{display:useDisplay});
  return{
    tex,
    drawing:formulaDrawing(node.querySelector('svg')),
    displayStyle:useDisplay,
    ...(inline?{inline:true}:{}),
  };
}

// Draw tall delimiters, integrals, summations and radicals as organic round-pen strokes
// in SVG root viewBox space (X right, Y down).
function drawHandSymbol(ctx,sym,penWidth,seed,index,amount){
  const {kind,box:[gx,gy,gw,gh],scale=1}=sym;
  const lw=Math.max(24,penWidth*Math.min(1,Math.max(0.68,scale)));
  const r1=randomAt(seed,index,11)-.5,r2=randomAt(seed,index,12)-.5,r3=randomAt(seed,index,13)-.5;
  const lean=r1*Math.min(30,gh*.016)*amount;
  const asym=r2*Math.min(36,gh*.025)*amount;
  const topY=gy+lw*.42,botY=gy+gh-lw*.42,midY=(topY+botY)/2;

  ctx.save();
  ctx.lineCap='round';
  ctx.lineJoin='round';
  ctx.strokeStyle=ctx.fillStyle;
  ctx.lineWidth=lw;
  ctx.beginPath();

  if(kind==='('){
    const rx=gx+gw*.78,cx=gx+gw*.12;
    ctx.moveTo(rx+lean,topY);
    ctx.bezierCurveTo(cx,topY+gh*.22+asym,cx,botY-gh*.22+asym,rx-lean*.6,botY);
  }else if(kind===')'){
    const lx=gx+gw*.22,cx=gx+gw*.88;
    ctx.moveTo(lx+lean,topY);
    ctx.bezierCurveTo(cx,topY+gh*.22+asym,cx,botY-gh*.22+asym,lx-lean*.6,botY);
  }else if(kind==='['){
    const lx=gx+gw*.26,rx=gx+gw*.80;
    ctx.moveTo(rx,topY);
    ctx.lineTo(lx+lean*.5,topY+r3*8*amount);
    ctx.quadraticCurveTo(lx-r2*14*amount,midY,lx-lean*.5,botY-r3*8*amount);
    ctx.lineTo(rx,botY);
  }else if(kind===']'){
    const lx=gx+gw*.20,rx=gx+gw*.74;
    ctx.moveTo(lx,topY);
    ctx.lineTo(rx+lean*.5,topY+r3*8*amount);
    ctx.quadraticCurveTo(rx+r2*14*amount,midY,rx-lean*.5,botY-r3*8*amount);
    ctx.lineTo(lx,botY);
  }else if(kind==='{'){
    const rx=gx+gw*.80,sx=gx+gw*.48,tx=gx+gw*.14,hook=Math.min(gh*.14,190);
    ctx.moveTo(rx,topY);
    ctx.quadraticCurveTo(sx,topY,sx,topY+hook);
    ctx.lineTo(sx,midY-hook*.68);
    ctx.quadraticCurveTo(sx,midY,tx,midY+asym*.35);
    ctx.quadraticCurveTo(sx,midY,sx,midY+hook*.68);
    ctx.lineTo(sx,botY-hook);
    ctx.quadraticCurveTo(sx,botY,rx,botY);
  }else if(kind==='}'){
    const lx=gx+gw*.20,sx=gx+gw*.52,tx=gx+gw*.86,hook=Math.min(gh*.14,190);
    ctx.moveTo(lx,topY);
    ctx.quadraticCurveTo(sx,topY,sx,topY+hook);
    ctx.lineTo(sx,midY-hook*.68);
    ctx.quadraticCurveTo(sx,midY,tx,midY+asym*.35);
    ctx.quadraticCurveTo(sx,midY,sx,midY+hook*.68);
    ctx.lineTo(sx,botY-hook);
    ctx.quadraticCurveTo(sx,botY,lx,botY);
  }else if(kind==='|'){
    const cx=gx+gw*.5;
    ctx.moveTo(cx+lean*.45,topY);
    ctx.quadraticCurveTo(cx+r2*14*amount,midY,cx-lean*.45,botY);
  }else if(kind==='∫'){
    const trx=gx+gw*.88,blx=gx+gw*.12,mx=gx+gw*.50;
    ctx.moveTo(trx,gy+gh*.09);
    ctx.bezierCurveTo(gx+gw*.78,gy-lw*.1,gx+gw*.58,gy+gh*.04,gx+gw*.55+lean*.3,gy+gh*.26);
    ctx.bezierCurveTo(mx,midY,gx+gw*.47,gy+gh*.62,gx+gw*.44-lean*.3,gy+gh*.76);
    ctx.bezierCurveTo(gx+gw*.40,gy+gh*.96,gx+gw*.22,gy+gh+lw*.1,blx,gy+gh*.91);
  }else if(kind==='∑'){
    const lx=gx+gw*.14,rx=gx+gw*.86;
    ctx.moveTo(rx+lw*.15,topY+gh*.10);
    ctx.lineTo(rx,topY);
    ctx.lineTo(lx,topY+r3*10*amount);
    ctx.lineTo(gx+gw*.56,midY+asym*.3);
    ctx.lineTo(lx-lw*.1,botY-r3*10*amount);
    ctx.lineTo(rx+lw*.1,botY);
    ctx.lineTo(rx+lw*.22,botY-gh*.11);
  }else if(kind==='√'){
    // Meet MathJax's adjoining vinculum roof cleanly at the top-right corner.
    ctx.moveTo(gx+gw*.06,gy+gh*.55);
    ctx.lineTo(gx+gw*.21,gy+gh*.48);
    ctx.lineTo(gx+gw*.46+r1*12*amount,botY);
    ctx.lineTo(gx+gw+lw*.22,gy+lw*.52);
  }else{
    ctx.restore();
    return false;
  }
  ctx.stroke();
  ctx.restore();
  return true;
}

function drawHandRule(ctx,item,penWidth,seed,index,amount){
  const r1=randomAt(seed,index,21)-.5,r2=randomAt(seed,index,22)-.5;
  ctx.save();
  ctx.lineCap='round';
  ctx.lineJoin='round';
  ctx.strokeStyle=ctx.fillStyle;
  if(item.w>=item.h*2.2){
    const lw=Math.max(item.h*.76,Math.min(penWidth*.92,item.h*1.35));
    const cy=item.y+item.h/2;
    const bow=r1*Math.min(18,item.w*.009)*amount;
    const tilt=r2*Math.min(12,item.w*.005)*amount;
    ctx.lineWidth=lw;
    ctx.beginPath();
    ctx.moveTo(item.x+lw*.2,cy-tilt);
    ctx.quadraticCurveTo(item.x+item.w/2,cy+bow,item.x+item.w-lw*.2,cy+tilt);
    ctx.stroke();
    ctx.restore();
    return true;
  }
  if(item.h>=item.w*2.2){
    const lw=Math.max(item.w*.76,Math.min(penWidth*.92,item.w*1.35));
    const cx=item.x+item.w/2;
    const bow=r1*Math.min(16,item.h*.01)*amount;
    const tilt=r2*Math.min(10,item.h*.006)*amount;
    ctx.lineWidth=lw;
    ctx.beginPath();
    ctx.moveTo(cx-tilt,item.y+lw*.2);
    ctx.quadraticCurveTo(cx+bow,item.y+item.h/2,cx+tilt,item.y+item.h-lw*.2);
    ctx.stroke();
    ctx.restore();
    return true;
  }
  ctx.restore();
  return false;
}

export function drawFormula(ctx,drawing,x,y,w,h,ink='#29466c',{humanize=false,seed=1,font='like',pressure=0,naturalness=50,sourceOutlines=false,preserveFontShape=true}={}){
  const natural=humanize&&!sourceOutlines;
  const penPressure=natural?Math.max(0,Math.min(MAX_PEN_STROKE,pressure)):0;
  const amount=natural?Math.sqrt(Math.max(0,Math.min(1,naturalness/100))):0;
  const before=ctx.getTransform(),baseScale=Math.sqrt(Math.abs(before.a*before.d-before.b*before.c));
  const [vx,vy,vw,vh]=drawing.viewBox;
  // Calibrate stroke width in MathJax's 1000-unit em space to match the handwriting font.
  const penUnits=44+penPressure*24;

  ctx.save();
  ctx.translate(x,y);
  ctx.scale(w/vw,h/vh);
  ctx.translate(-vx,-vy);
  ctx.fillStyle=ink;
  if(natural)ctx.globalAlpha*=.94;

  for(const [index,item] of drawing.commands.entries()){
    if(item.boxEdge)continue;
    if(natural&&item.handSkip)continue;
    if(natural&&item.handSymbol&&drawHandSymbol(ctx,item.handSymbol,penUnits,seed,index,amount)){
      continue;
    }

    ctx.save();
    for(const clip of item.clips||[]){
      ctx.save();
      ctx.transform(...clip.m);
      ctx.beginPath();
      ctx.rect(clip.x,clip.y,clip.w,clip.h);
      ctx.restore();
      ctx.clip();
    }
    ctx.transform(...item.m);
    const [a,b,c,d]=item.m;
    const scriptSize=Math.min(1,Math.sqrt(Math.abs(a*d-b*c)));
    const glyphPressure=penPressure*scriptSize;

    if(item.type==='path'){
      if(item.strokeWidth){
        ctx.strokeStyle=ink;
        ctx.lineCap='round';
        ctx.lineWidth=natural?penUnits*scriptSize:item.strokeWidth;
        ctx.stroke(new Path2D(item.d));
      }else{
        const gesture=amount>0&&item.ch?{
          x:(randomAt(seed,index,1)-.5)*26*amount,
          y:(randomAt(seed,index,2)-.5)*42*amount,
          angle:(randomAt(seed,index,3)-.5)*.072*amount,
        }:null;
        if(sourceOutlines||!drawMathGlyph(ctx,item,{font,pressure:glyphPressure,baseScale,preserveFontShape,gesture})){
          ctx.fill(new Path2D(item.d));
        }
      }
    }else if(item.type==='rect'){
      if(!(natural&&drawHandRule(ctx,item,penUnits*scriptSize,seed,index,amount))){
        const thickness=natural&&item.w>item.h*4?item.h*.78:item.h;
        ctx.fillRect(item.x,item.y+(item.h-thickness)/2,item.w,thickness);
      }
    }else if(item.type==='text'){
      ctx.font=`1000px ${fontStack(FONTS[font]||FONTS.like)}`;
      const metrics=ctx.measureText('x'),factor=453/(metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent||453);
      ctx.scale(factor,factor);
      const matrix=ctx.getTransform(),scale=Math.sqrt(Math.abs(matrix.a*matrix.d-matrix.b*matrix.c));
      drawPenText(ctx,item.text,glyphPressure*baseScale/Math.max(.0001,scale));
    }
    ctx.restore();
  }
  ctx.restore();
}
