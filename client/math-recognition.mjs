// Conservative text/geometry conversion; OCR confidence is never treated as
// mathematical correctness. The caller always presents source + editable TeX.
import {readableMathLine} from './math-import-policy.mjs?v=20261124-sheet32';
const symbols={'α':'alpha','β':'beta','γ':'gamma','δ':'delta','ε':'epsilon','ζ':'zeta','η':'eta','θ':'theta','ι':'iota','κ':'kappa','λ':'lambda','μ':'mu','ν':'nu','ξ':'xi','π':'pi','ρ':'rho','σ':'sigma','τ':'tau','υ':'upsilon','φ':'phi','χ':'chi','ψ':'psi','ω':'omega','Γ':'Gamma','Δ':'Delta','Θ':'Theta','Λ':'Lambda','Ξ':'Xi','Π':'Pi','Σ':'Sigma','Φ':'Phi','Ψ':'Psi','Ω':'Omega','ϕ':'varphi','ϵ':'varepsilon','ϑ':'vartheta','∞':'infty','∑':'sum','∏':'prod','∫':'int','∬':'iint','∭':'iiint','∂':'partial','∇':'nabla','√':'sqrt','×':'times','÷':'div','·':'cdot','±':'pm','∓':'mp','≤':'le','≥':'ge','≠':'ne','≈':'approx','≡':'equiv','∝':'propto','∈':'in','∉':'notin','⊂':'subset','⊆':'subseteq','∪':'cup','∩':'cap','∅':'emptyset','∀':'forall','∃':'exists','¬':'neg','∧':'land','∨':'lor','⊕':'oplus','⊗':'otimes','→':'to','←':'leftarrow','↔':'leftrightarrow','⇒':'Rightarrow','⇔':'Leftrightarrow','°':'circ','ℝ':'mathbb{R}','ℤ':'mathbb{Z}','ℕ':'mathbb{N}','ℂ':'mathbb{C}','ℚ':'mathbb{Q}'};
const supers='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ',subscripts='₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎',ordinary='0123456789+-=()ni';
export function mathTextToTex(value){
  let s=String(value).normalize('NFC').trim();if(!s||s.length>2000)throw new Error('请框选一个公式，内容需为 1～2000 字符。');
  // Preserve explicit TeX for manual editing; makeFormula validates it later.
  if(/\\[a-zA-Z]+/.test(s))return s;
  s=s.replace(/[−–]/g,'-').replace(/[（]/g,'(').replace(/[）]/g,')');
  let out='';
  for(let i=0;i<s.length;){let ch=s[i];
    if(supers.includes(ch)||subscripts.includes(ch)){
      const chars=supers.includes(ch)?supers:subscripts,type=chars===supers?'^':'_';let run='';
      while(i<s.length&&chars.includes(s[i]))run+=ordinary[chars.indexOf(s[i++])];out+=`${type}{${run}}`;continue;
    }
    if(ch==='√'){
      const rest=s.slice(i+1),match=rest.match(/^\(([^()]*)\)|^([\p{L}\p{N}]+)/u);
      if(match){out+='\\sqrt{'+mathTextToTex(match[1]||match[2])+'}';i+=1+match[0].length;continue;}
    }
    if(ch==='°'){out+='^{\\circ}';i++;continue;}
    out+=symbols[ch]?'\\'+symbols[ch]+' ':ch==='%'?'\\%':ch==='#'?'\\#':ch==='&'?'\\&':ch==='$'?'\\$':ch;i++;
  }
  return out.trim();
}
export function pdfMathCandidate(items,viewport,crop=null){
  const box=crop||{x:0,y:0,w:1,h:1},glyphs=[];
  for(const item of items){if(!item.str?.trim()||!item.transform)continue;
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    const size=Math.hypot(item.transform[2],item.transform[3])*viewport.scale||item.height*viewport.scale;
    const midY=y-size*.38,midX=x+item.width*viewport.scale/2;
    if(midX<box.x*viewport.width||midX>(box.x+box.w)*viewport.width||midY<box.y*viewport.height||midY>(box.y+box.h)*viewport.height)continue;
    glyphs.push({text:item.str,x,y,size,width:item.width*viewport.scale});
  }
  return positionedMath(glyphs);
}
export function ocrMathCandidate(blocks=[]){
  const glyphs=[];
  for(const block of blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[])for(const word of line.words||[])for(const symbol of word.symbols||[]){
    const b=symbol.bbox;if(!b||!symbol.text?.trim())continue;
    glyphs.push({text:symbol.text,x:b.x0,y:b.y1,size:b.y1-b.y0,width:b.x1-b.x0});
  }
  return positionedMath(glyphs,true);
}
export function safeOcrMathCandidate(option,{complexInk=false}={}){
  const text=String(option.text||'').trim(),height=option.imageHeight||20;
  const readable=readableMathLine([{text,score:Number(option.confidence)/100,left:0,right:option.imageWidth||200,top:0,bottom:height}],{complexInk});
  return readable?mathTextToTex(readable):null;
}
function positionedMath(glyphs,inkBounds=false){
  if(!glyphs.length)return null;
  const dominant=[...glyphs].sort((a,b)=>b.size-a.size)[0],em=dominant.size;
  const base=glyphs.filter(g=>g.size>=em*.85),baseline=[...base].sort((a,b)=>a.y-b.y)[Math.floor(base.length/2)].y;
  // Multiple full-size baselines may be fractions, matrices or adjacent lines.
  // Returning null forces image review instead of flattening that structure.
  if(base.some(g=>Math.abs(g.y-baseline)>em*.45))return null;
  glyphs.sort((a,b)=>a.x-b.x||a.y-b.y);let tex='',group='',kind='';
  const flush=()=>{if(group){tex+=kind?`${kind}{${group.trim()}}`:group;group='';}};
  for(const g of glyphs){const eligible=(inkBounds?/^[\p{L}\p{N}]+$/u:/^[\p{L}\p{N}()+-]+$/u).test(g.text),next=eligible&&g.size<em*.85&&g.y<baseline-em*.26?'^':eligible&&g.size<em*.85&&g.y>baseline+em*.12?'_':'';
    if(next!==kind){flush();kind=next;}group+=mathTextToTex(g.text)+' ';
  }flush();return {tex:tex.trim(),text:glyphs.map(g=>g.text).join(''),'warning':'已按 PDF 字形位置读取，请核对上下标、分式、根号和字母。'};
}
// Locate a single fraction bar, requiring a long, thin connected dark run.
// Used only when the user explicitly chooses a single stacked fraction.
export function fractionSplit(image){
  const {width:w,height:h,data}=image;let best=null;
  for(let y=Math.ceil(h*.18);y<h*.82;y++){
    let run=0,longest=0;
    for(let x=0;x<w;x++){const i=(y*w+x)*4,dark=data[i]*.299+data[i+1]*.587+data[i+2]*.114<150&&data[i+3]>100;run=dark?run+1:0;longest=Math.max(longest,run);}
    if(longest>w*.38&&(!best||longest>best.length))best={y,length:longest};
  }
  if(!best)throw new Error('没有找到明确的分数横线。请重新框选一个分式，或手动填写 LaTeX。');
  return best.y;
}
