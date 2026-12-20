import {FONTS,getFont,missingCharacters} from './font-catalog.mjs?v=20261214-real12';
import {fontStack} from './technical-fonts.mjs?v=20261214-real12';
import {drawPenText,MAX_PEN_STROKE} from './writing-dynamics.mjs?v=20261214-real12';

// Use compact fractions for trig arguments in display equations, while
// keeping fractions already inside scripts or other fractions at their inherited size.
export function compactFunctionSpacing(tex){
  const inserts=[],fractions=[],smallRanges=[];
  const atom=(i)=>{if(tex[i]==='{'){let level=1;for(let p=i+1;p<tex.length;p++){if(tex[p]==='\\'){p++;continue;}if(tex[p]==='{')level++;if(tex[p]==='}'&&!--level)return p+1;}return tex.length;}if(tex[i]==='\\')return i+(tex.slice(i).match(/^\\(?:[a-zA-Z]+|.)/)?.[0].length||1);return i+1;};
  const skipSpace=i=>{while(i<tex.length&&/\s/.test(tex[i]))i++;return i;};
  for(const token of tex.matchAll(/\\(?:[a-zA-Z]+|.)|[\^_]/g)){
    let p=skipSpace(token.index+token[0].length);
    if(['^','_'].includes(token[0]))smallRanges.push([p,atom(p)]);
    if(['\\frac','\\tfrac','\\dfrac'].includes(token[0])){
      for(let i=0;i<2;i++){
        const end=atom(p);
        smallRanges.push([p,end]);
        p=skipSpace(end);
      }
    }
  }
  for(const m of tex.matchAll(/\\(?:arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc)\b/g)){
    let p=m.index+m[0].length;for(let n=0;n<2;n++){while(/\s/.test(tex[p]||'')&&p<tex.length)p++;if(!['^','_'].includes(tex[p]))break;p++;while(/\s/.test(tex[p]||'')&&p<tex.length)p++;p=atom(p);}
    while(p<tex.length&&/\s/.test(tex[p]))p++;
    let argument=p;
    const spacing=tex.slice(argument).match(/^(?:\\(?:[,!;:]|quad\b|qquad\b)\s*)+/);
    if(spacing)argument+=spacing[0].length;
    while(['{','('].includes(tex[argument]))argument=skipSpace(argument+1);
    if(/^\\frac(?![a-zA-Z])/.test(tex.slice(argument))&&!smallRanges.some(([a,b])=>m.index>=a&&m.index<b))fractions.push(argument);
    if(p>=tex.length||/[+\-=,;:}\]]/.test(tex[p])||/^\\(?:[!,;: >]|quad\b|qquad\b|space\b|right\b)/.test(tex.slice(p)))continue;
    inserts.push(p);
  }
  const edits=[
    ...inserts.map(p=>({p,remove:0,text:'\\!'})),
    ...fractions.map(p=>({p,remove:5,text:'\\tfrac'})),
  ].sort((a,b)=>b.p-a.p||b.remove-a.remove);
  for(const {p,remove,text} of edits)tex=tex.slice(0,p)+text+tex.slice(p+remove);
  return tex;
}

// Bounds of the bundled SVG glyph. Control points give conservative bounds.
export function glyphPathBounds(d){
  const tokens=d.match(/[A-DF-Za-df-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/g)||[];let i=0,command='',x=0,y=0,startX=0,startY=0,left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const sizes={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7},point=(a,b)=>{left=Math.min(left,a);right=Math.max(right,a);top=Math.min(top,b);bottom=Math.max(bottom,b);};
  while(i<tokens.length){if(/^[a-z]$/i.test(tokens[i]))command=tokens[i++];const type=command.toUpperCase(),relative=command!==type;
    if(type==='Z'){x=startX;y=startY;command='';continue;}const count=sizes[type];if(!count||i+count>tokens.length)return null;
    const n=tokens.slice(i,i+count).map(Number);if(!n.every(Number.isFinite))return null;i+=count;
    if(type==='H'){x=(relative?x:0)+n[0];point(x,y);}else if(type==='V'){y=(relative?y:0)+n[0];point(x,y);}else if(type==='A'){return null;}else{
      const ox=relative?x:0,oy=relative?y:0;for(let p=0;p<count;p+=2)point(ox+n[p],oy+n[p+1]);x=ox+n[count-2];y=oy+n[count-1];
      if(type==='M'){startX=x;startY=y;command=relative?'l':'L';}
    }
  }
  return right>left&&bottom>top?[left,top,right-left,bottom-top]:null;
}

// Map MathJax Unicode codepoints to unified handwriting characters.
// Blackboard-bold (\mathbb) keeps its double-struck vector outline; stretchy
// multi-line delimiters/integrals/radicals are handled by the pen-stroke renderer.
const HAND_GLYPH_RE=/^[\p{L}\p{N}+−\-=<>≤⩽≥⩾≠≈∼≃≡∝±∓×÷·⋅∗/|!%?°′″:;,.()[\]{}∈∉⊂⊆⊃⊇∪∩∅∀∃¬∧∨⊕⊗→←↔⇒⇔∞∂∇∴∵]$/u;

export function mathGlyphCharacter(value){
  if(!/^[a-f\d]{2,6}$/i.test(value||''))return null;
  const code=parseInt(value,16);
  if(code>0x10ffff||(code>=0xe000&&code<=0xf8ff))return null;
  // Preserve blackboard-bold (\mathbb{R}, \mathbb{Z}, etc.) double-struck geometry.
  if(code>=0x1d538&&code<=0x1d56b)return null;
  const raw=String.fromCodePoint(code);
  const ch=code>=0x1d400&&code<=0x1d7ff?raw.normalize('NFKD'):raw;
  const normalized={'−':'-','⋅':'·','∣':'|','∼':'~'}[ch]||ch;
  return Array.from(normalized).length===1&&HAND_GLYPH_RE.test(ch)?ch:null;
}

const equivalentMarks=new Map([
  ['−','-'],
  ['⋅','·'],
  ['∗','*'],
  ['⩽','≤'],
  ['⩾','≥'],
  ['∣','|'],
]);

export function mathInkCharacter(font,ch){
  const mark=equivalentMarks.get(ch);
  return mark&&missingCharacters(font,ch).length&&!missingCharacters(font,mark).length?mark:ch;
}

export function mathGlyphOpticalScale(ch,inkHeight,xHeight,capHeight=xHeight*1.5){
  if(/^\p{Script=Greek}$/u.test(ch)){
    const limit=ch!==ch.toLowerCase()?capHeight*1.04:xHeight*1.08;
    return Math.min(1,limit/Math.max(1,inkHeight));
  }
  // Keep operators/relations optically balanced with handwritten letters.
  if(/^[+−\-=<>≤⩽≥⩾≠≈∼≃≡±∓×÷∈∉→←↔⇒⇔∞]$/u.test(ch)){
    return Math.min(1.05,capHeight*.82/Math.max(1,inkHeight));
  }
  return 1;
}

// Draw mathematical operators and relations with a round handwriting pen when missing
// from the user's selected handwriting font, preventing NotoSansMath print-font clashes.
function drawHandOperator(ctx,ch,[x,y,w,h],penUnits){
  const lw=Math.max(26,Math.min(58,penUnits*.92));
  const cx=x+w/2,cy=y+h/2;
  ctx.save();
  ctx.strokeStyle=ctx.fillStyle;
  ctx.lineCap='round';
  ctx.lineJoin='round';
  ctx.lineWidth=lw;
  if(ch==='≈'){
    const gap=Math.max(82,h*.26),amp=Math.max(68,h*.24);
    for(const dy of [gap,-gap]){
      ctx.beginPath();
      ctx.moveTo(x+w*.06,cy+dy-amp*.25);
      ctx.bezierCurveTo(x+w*.34,cy+dy+amp,x+w*.66,cy+dy-amp,x+w*.94,cy+dy+amp*.25);
      ctx.stroke();
    }
  }else if(ch==='∼'||ch==='~'){
    const amp=Math.max(96,h*.58);
    ctx.beginPath();
    ctx.moveTo(x+w*.06,cy-amp*.24);
    ctx.bezierCurveTo(x+w*.34,cy+amp,x+w*.66,cy-amp,x+w*.94,cy+amp*.24);
    ctx.stroke();
  }else if(ch==='−'||ch==='-'){
    ctx.beginPath();
    ctx.moveTo(x+w*.08,cy);
    ctx.quadraticCurveTo(cx,cy+lw*.08,x+w*.92,cy+lw*.03);
    ctx.stroke();
  }else if(ch==='+'){
    ctx.beginPath();
    ctx.moveTo(x+w*.08,cy);ctx.lineTo(x+w*.92,cy);
    ctx.moveTo(cx+lw*.06,y+h*.92);ctx.lineTo(cx-lw*.06,y+h*.08);
    ctx.stroke();
  }else if(ch==='='){
    const gap=Math.max(88,h*.34);
    ctx.beginPath();
    ctx.moveTo(x+w*.07,cy+gap);ctx.lineTo(x+w*.93,cy+gap+lw*.04);
    ctx.moveTo(x+w*.07,cy-gap);ctx.lineTo(x+w*.93,cy-gap+lw*.04);
    ctx.stroke();
  }else if(ch==='Φ'){
    ctx.beginPath();
    ctx.moveTo(cx+w*.05,y+h*.96);ctx.lineTo(cx-w*.05,y+h*.04);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx,cy,Math.max(lw,w*.38),Math.max(lw,h*.28),0,0,Math.PI*2);
    ctx.stroke();
  }else if(ch==='≠'){
    ctx.beginPath();
    ctx.moveTo(x+w*.06,cy+h*.22);ctx.lineTo(x+w*.94,cy+h*.24);
    ctx.moveTo(x+w*.06,cy-h*.20);ctx.lineTo(x+w*.94,cy-h*.18);
    ctx.moveTo(x+w*.28,y-h*.12);ctx.lineTo(x+w*.72,y+h*1.12);
    ctx.stroke();
  }else if(ch==='≤'||ch==='⩽'){
    ctx.beginPath();
    ctx.moveTo(x+w*.88,y+h*.92);ctx.lineTo(x+w*.12,y+h*.56);ctx.lineTo(x+w*.88,y+h*.26);
    ctx.moveTo(x+w*.12,y+h*.10);ctx.lineTo(x+w*.88,y+h*.02);
    ctx.stroke();
  }else if(ch==='≥'||ch==='⩾'){
    ctx.beginPath();
    ctx.moveTo(x+w*.12,y+h*.92);ctx.lineTo(x+w*.88,y+h*.56);ctx.lineTo(x+w*.12,y+h*.26);
    ctx.moveTo(x+w*.12,y+h*.02);ctx.lineTo(x+w*.88,y+h*.10);
    ctx.stroke();
  }else if(ch==='×'){
    ctx.beginPath();
    ctx.moveTo(x+w*.14,y+h*.14);ctx.lineTo(x+w*.86,y+h*.86);
    ctx.moveTo(x+w*.14,y+h*.86);ctx.lineTo(x+w*.86,y+h*.14);
    ctx.stroke();
  }else if(ch==='·'||ch==='⋅'){
    ctx.beginPath();
    ctx.arc(cx,cy,Math.max(lw*.62,Math.min(w,h)*.32),0,Math.PI*2);
    ctx.fill();
  }else if(ch==='±'||ch==='∓'){
    const topPlus=ch==='±';
    const py=topPlus?y+h*.62:y+h*.38,my=topPlus?y+h*.12:y+h*.88;
    ctx.beginPath();
    ctx.moveTo(x+w*.10,py);ctx.lineTo(x+w*.90,py);
    ctx.moveTo(cx,py-h*.34);ctx.lineTo(cx,py+h*.34);
    ctx.moveTo(x+w*.12,my);ctx.lineTo(x+w*.88,my);
    ctx.stroke();
  }else if(ch==='→'){
    ctx.beginPath();
    ctx.moveTo(x+w*.06,cy);ctx.lineTo(x+w*.92,cy);
    ctx.moveTo(x+w*.64,cy+h*.34);ctx.lineTo(x+w*.94,cy);ctx.lineTo(x+w*.64,cy-h*.34);
    ctx.stroke();
  }else if(ch==='⇒'){
    ctx.beginPath();
    ctx.moveTo(x+w*.05,cy+h*.18);ctx.lineTo(x+w*.78,cy+h*.18);
    ctx.moveTo(x+w*.05,cy-h*.18);ctx.lineTo(x+w*.78,cy-h*.18);
    ctx.moveTo(x+w*.58,cy+h*.42);ctx.lineTo(x+w*.95,cy);ctx.lineTo(x+w*.58,cy-h*.42);
    ctx.stroke();
  }else if(ch==='∴'||ch==='∵'){
    const r=Math.max(lw*.56,Math.min(w,h)*.10);
    const pts=ch==='∴'?[[cx,y+h*.84],[x+w*.18,y+h*.16],[x+w*.82,y+h*.16]]:[[x+w*.18,y+h*.84],[x+w*.82,y+h*.84],[cx,y+h*.16]];
    for(const [ dx, dy ] of pts){ctx.beginPath();ctx.arc(dx,dy,r,0,Math.PI*2);ctx.fill();}
  }else{
    ctx.restore();
    return false;
  }
  ctx.restore();
  return true;
}

export function drawMathGlyph(ctx,item,{font='like',pressure=0,baseScale=1,preserveFontShape=true,gesture=null}={}){
  if(!item.ch||!item.box)return false;
  const [x,y,w,h]=item.box;
  if((/^[()[\]{}|‖∫∬∭∮∑∏√]$/u.test(item.ch)&&h>1120)||/^[∫∬∭∮∑∏√]$/u.test(item.ch)){
    return false;
  }
  const ch=mathInkCharacter(font,item.ch);
  const isFallback=missingCharacters(font,ch).length>0;
  const rawOp=item.ch;
  if(gesture&&(/^[·⋅∴∵≈≠≤⩽≥⩾×±∓→⇒∼~−\-+=Φ]$/u.test(rawOp)||/^[·⋅∴∵≈≠≤⩽≥⩾×±∓→⇒∼~−\-+=Φ]$/u.test(ch))){
    ctx.save();
    ctx.translate(gesture.x*.45,gesture.y*.45);
    const ok=drawHandOperator(ctx,/^[∼~Φ]$/u.test(rawOp)?rawOp:ch,[x,y,w,h],44+Math.min(MAX_PEN_STROKE,pressure)*24);
    ctx.restore();
    if(ok)return true;
  }
  ctx.font=`1000px ${fontStack(FONTS[font]||FONTS.like)}`;
  ctx.textBaseline='alphabetic';
  const m=ctx.measureText(ch),mw=m.actualBoundingBoxLeft+m.actualBoundingBoxRight,mh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
  if(!(mw>0&&mh>0))return false;
  const xm=ctx.measureText('x'),xHeight=xm.actualBoundingBoxAscent+xm.actualBoundingBoxDescent||453;
  const hm=ctx.measureText('H'),capHeight=hm.actualBoundingBoxAscent+hm.actualBoundingBoxDescent||xHeight*1.5;
  const scriptScale=Array.isArray(item.m)?Math.hypot(item.m[0],item.m[1]):1;
  // Boost MathJax 0.707 scriptstyle and 0.50 scriptscriptstyle digits/letters to natural human handwriting proportions!
  const scriptBoost=scriptScale<=0.58?1.34:scriptScale<0.82?1.18:1;
  let factor=453/xHeight*mathGlyphOpticalScale(ch,mh,xHeight,capHeight)*scriptBoost;
  if(/^[,.;:]$/u.test(ch)&&mw*factor>w*1.8)factor=w*1.5/mw;
  const profile=getFont(font)?.styleProfile||null;
  const sx=factor*(profile?.stretchX||1),sy=!preserveFontShape&&/[()[\]]/.test(ch)?h/mh:factor;
  const px=x+(w-mw*sx)/2+m.actualBoundingBoxLeft*sx;
  const py=/^[\p{L}\p{N},.;:′″]$/u.test(item.ch)?0:y+(h-mh*sy)/2+m.actualBoundingBoxDescent*sy;
  ctx.save();
  if(isFallback)ctx.globalAlpha*=.93;
  ctx.translate(px+(gesture?.x||0),py+(gesture?.y||0));
  if(gesture)ctx.rotate(gesture.angle);
  ctx.scale(sx,-sy);
  if(profile?.slantSkew)ctx.transform(1,0,profile.slantSkew,1,0,0);
  // Give fallback Greek variables a subtle natural handwriting slant so they blend seamlessly
  // with handwritten Latin letters instead of looking upright and printed.
  if(isFallback&&/^[α-ωϕϵϑ]$/u.test(ch))ctx.transform(1,0,-0.13,1,0,0);
  const matrix=ctx.getTransform(),scale=Math.sqrt(Math.abs(matrix.a*matrix.d-matrix.b*matrix.c));
  const boostedPressure=Math.max(0,pressure+(profile?.strokeDelta||0)*.55);
  drawPenText(ctx,ch,boostedPressure*baseScale/Math.max(.0001,scale));
  ctx.restore();
  return true;
}
