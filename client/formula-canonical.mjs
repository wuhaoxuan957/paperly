// Unified formula normalization and mixed Chinese+math decomposition.
// Every formula from AI vision, local ONNX formula OCR, Markdown paste, or manual
// entry is normalized into one canonical TeX representation before rendering.

const UNICODE_MATH=new Map([
  ['α','\\alpha '],['β','\\beta '],['γ','\\gamma '],['δ','\\delta '],['ε','\\epsilon '],
  ['ζ','\\zeta '],['η','\\eta '],['θ','\\theta '],['ι','\\iota '],['κ','\\kappa '],
  ['λ','\\lambda '],['μ','\\mu '],['ν','\\nu '],['ξ','\\xi '],['π','\\pi '],
  ['ρ','\\rho '],['σ','\\sigma '],['τ','\\tau '],['υ','\\upsilon '],['φ','\\phi '],
  ['χ','\\chi '],['ψ','\\psi '],['ω','\\omega '],['ϕ','\\varphi '],['ϵ','\\varepsilon '],['ϑ','\\vartheta '],
  ['Γ','\\Gamma '],['Δ','\\Delta '],['Θ','\\Theta '],['Λ','\\Lambda '],['Ξ','\\Xi '],
  ['Π','\\Pi '],['Σ','\\Sigma '],['Φ','\\Phi '],['Ψ','\\Psi '],['Ω','\\Omega '],
  ['∞','\\infty '],['∑','\\sum '],['∏','\\prod '],['∫','\\int '],['∬','\\iint '],['∭','\\iiint '],['∮','\\oint '],
  ['∂','\\partial '],['∇','\\nabla '],['×','\\times '],['÷','\\div '],['·','\\cdot '],['⋅','\\cdot '],
  ['±','\\pm '],['∓','\\mp '],['≤','\\le '],['⩽','\\le '],['≥','\\ge '],['⩾','\\ge '],
  ['≠','\\ne '],['≈','\\approx '],['∼','\\sim '],['≃','\\simeq '],['≡','\\equiv '],['∝','\\propto '],
  ['∈','\\in '],['∉','\\notin '],['⊂','\\subset '],['⊆','\\subseteq '],['∪','\\cup '],['∩','\\cap '],['∅','\\emptyset '],
  ['∀','\\forall '],['∃','\\exists '],['¬','\\neg '],['∧','\\land '],['∨','\\lor '],['⊕','\\oplus '],['⊗','\\otimes '],
  ['→','\\to '],['←','\\leftarrow '],['↔','\\leftrightarrow '],['⇒','\\Rightarrow '],['⇔','\\Leftrightarrow '],
  ['ℝ','\\mathbb{R} '],['ℤ','\\mathbb{Z} '],['ℕ','\\mathbb{N} '],['ℂ','\\mathbb{C} '],['ℚ','\\mathbb{Q} '],
  ['∴','\\therefore '],['∵','\\because '],
]);

const SUPERSCRIPTS='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ';
const SUBSCRIPTS='₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎';
const SCRIPT_PLAIN='0123456789+-=()ni';

const MULTIROW_ENV=/\\begin\s*\{\s*(?:[pbBvV]?matrix|cases|array|aligned|align\*?|gather\*?|substack|smallmatrix)\s*\}/u;
const DISPLAY_MULTIROW_ENV=/\\begin\s*\{\s*(?:[pbBvV]?matrix|cases|array|aligned|align\*?|gather\*?)\s*\}/u;
const KNOWN_FUNCTIONS=/(?<![\\A-Za-z])(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|ln|log|lim|max|min|sup|inf|det|exp)(?=\s*(?:[\^_(\[\d\\]|[\p{L}]))/gu;

function repairControlCharEscapes(input){
  return String(input)
    .replace(/\x08(?=(?:inom|oxed|egin|eta|ar\b|ig|m\b|mod\b|ot\b|ullet|cap\b|cup\b|igg?\b))/g,'\\b')
    .replace(/\x0c(?=(?:rac|orall|lat|rown))/g,'\\f')
    .replace(/\x09(?=(?:imes|ext|frac|binom|an\b|anh\b|heta|o\b|au\b|ilde|riangle|op\b|herefore))/g,'\\t')
    .replace(/\x0d(?=(?:ight|ho\b|angle|ceil|floor|brack))/g,'\\r');
}

// Collapse doubled/quadrupled backslashes produced by LLM JSON serialization while
// preserving genuine `\\` row breaks inside matrix, cases and aligned environments.
export function unescapeLatexCommands(raw){
  let s=repairControlCharEscapes(raw).trim();
  if(!s)return '';
  const beginMatches=[...s.matchAll(/(\\+)begin\s*\{/g)];
  if(beginMatches.length){
    const minSlashes=Math.min(...beginMatches.map(m=>m[1].length));
    if(minSlashes>=2){
      // Entire formula was uniformly over-escaped by factor `minSlashes` (e.g. 2 or 4).
      s=s.replace(/\\+/g,run=>'\\'.repeat(Math.max(1,Math.round(run.length/minSlashes))));
    }
  }
  if(!MULTIROW_ENV.test(s)){
    // Outside multi-row environments, multiple backslashes before a command are always over-escaping.
    s=s.replace(/\\{2,}(?=[A-Za-z])/g,'\\');
  }else{
    // Inside multi-row environments, 4+ backslashes before non-letters is an over-escaped `\\`,
    // and 2+ backslashes before `begin`/`end`/`frac`/`binom`/`boxed`/`left`/`right` is a command.
    s=s.replace(/\\{4,}(?!\s*[A-Za-z])/g,'\\\\');
    s=s.replace(/\\{2,}(?=(?:begin|end|frac|dfrac|tfrac|binom|boxed|left|right|text|mathrm)\b)/g,'\\');
  }
  return s;
}

export function stripMathDelimiters(raw){
  let s=String(raw||'').trim();
  s=s.replace(/^```(?:latex|tex|math)?\s*/i,'').replace(/\s*```$/,'').trim();
  if(s.startsWith('$$')&&s.endsWith('$$')&&s.length>4)return{tex:s.slice(2,-2).trim(),displayHint:true};
  if(s.startsWith('\\[')&&s.endsWith('\\]')&&s.length>4)return{tex:s.slice(2,-2).trim(),displayHint:true};
  if(s.startsWith('\\(')&&s.endsWith('\\)')&&s.length>4)return{tex:s.slice(2,-2).trim(),displayHint:false};
  if(s.startsWith('$')&&s.endsWith('$')&&s.length>2&&!s.slice(1,-1).includes('$'))return{tex:s.slice(1,-1).trim(),displayHint:false};
  return{tex:s,displayHint:null};
}

// Protect `\text{...}` spans while transforming pure mathematical segments.
function mapOutsideTextCommands(tex,fn){
  let out='',i=0;
  while(i<tex.length){
    const m=tex.slice(i).match(/^\\(?:text|mathrm|operatorname)\s*\{/u);
    if(!m){
      const next=tex.slice(i).search(/\\(?:text|mathrm|operatorname)\s*\{/u);
      if(next<0){out+=fn(tex.slice(i));break;}
      out+=fn(tex.slice(i,i+next));
      i+=next;
      continue;
    }
    let depth=1,p=i+m[0].length;
    while(p<tex.length&&depth>0){
      if(tex[p]==='\\'){p+=2;continue;}
      if(tex[p]==='{')depth++;
      else if(tex[p]==='}')depth--;
      p++;
    }
    out+=tex.slice(i,p);
    i=p;
  }
  return out;
}

function replaceUnicodeMathSegment(segment){
  let s=segment
    .replace(/[−–—]/g,'-')
    .replace(/（/g,'(')
    .replace(/）/g,')')
    .replace(/，/g,', ')
    .replace(/；/g,'; ')
    .replace(/：/g,': ');
  let out='';
  for(let i=0;i<s.length;){
    const ch=s[i];
    if(SUPERSCRIPTS.includes(ch)||SUBSCRIPTS.includes(ch)){
      const table=SUPERSCRIPTS.includes(ch)?SUPERSCRIPTS:SUBSCRIPTS;
      const op=table===SUPERSCRIPTS?'^':'_';
      let run='';
      while(i<s.length&&table.includes(s[i]))run+=SCRIPT_PLAIN[table.indexOf(s[i++])];
      out+=`${op}{${run}}`;
      continue;
    }
    if(ch==='√'){
      const rest=s.slice(i+1),m=rest.match(/^\(([^()]+)\)|^\{([^{}]+)\}|^([A-Za-z0-9]+)/u);
      if(m){out+=`\\sqrt{${m[1]||m[2]||m[3]}}`;i+=1+m[0].length;continue;}
      out+='\\sqrt ';i++;continue;
    }
    if(ch==='°'){out+='^{\\circ}';i++;continue;}
    if(UNICODE_MATH.has(ch)){out+=UNICODE_MATH.get(ch);i++;continue;}
    out+=ch;i++;
  }
  return out.replace(KNOWN_FUNCTIONS,'\\$1');
}

function normalizeArrayEnvironments(tex){
  return tex
    .replace(/\\left\(\s*\\begin\{array\}\s*\{[clr\s|]*\}([\s\S]*?)\\end\{array\}\s*\\right\)/gu,'\\begin{pmatrix}$1\\end{pmatrix}')
    .replace(/\\left\[\s*\\begin\{array\}\s*\{[clr\s|]*\}([\s\S]*?)\\end\{array\}\s*\\right\]/gu,'\\begin{bmatrix}$1\\end{bmatrix}')
    .replace(/\\left(?:\||\\lvert|\\mid)\s*\\begin\{array\}\s*\{[clr\s|]*\}([\s\S]*?)\\end\{array\}\s*\\right(?:\||\\rvert|\\mid)/gu,'\\begin{vmatrix}$1\\end{vmatrix}')
    .replace(/\\left\\\{\s*\\begin\{array\}\s*\{[clr\s|]*\}([\s\S]*?)\\end\{array\}\s*\\right\./gu,'\\begin{cases}$1\\end{cases}');
}

function balanceFormulaDelimiters(tex){
  let s=tex;
  // Balance braces `{` and `}` ignoring `\{` and `\}`.
  let braces=0;
  for(let i=0;i<s.length;i++){
    if(s[i]==='\\'){i++;continue;}
    if(s[i]==='{')braces++;
    else if(s[i]==='}'){
      if(braces>0)braces--;
      else{s=s.slice(0,i)+s.slice(i+1);i--;}
    }
  }
  if(braces>0)s+='}'.repeat(braces);

  // Balance `\left` and `\right`.
  const tokens=[...s.matchAll(/\\(left|right)\b/g)];
  let depth=0,unmatchedRight=0;
  for(const t of tokens){
    if(t[1]==='left')depth++;
    else if(depth>0)depth--;
    else unmatchedRight++;
  }
  if(unmatchedRight>0)s='\\left. '.repeat(unmatchedRight)+s;
  if(depth>0)s+=' \\right.'.repeat(depth);
  return s;
}

// 3+ row environments (tall matrices, determinants, multi-equation cases) use display mode;
// 1-row and 2-row formulas (including 2x2 smallmatrix, fractions, radicals, integrals) use compact
// textstyle so they fit cleanly inside 1 single ruled band without crossing ruled lines!
export function shouldDisplayFormula(tex){
  return DISPLAY_MULTIROW_ENV.test(String(tex||''));
}

function splitMatrixRowsTopLevel(body){
  const rows=[];
  let cur='',depth=0,i=0;
  while(i<body.length){
    if(body[i]==='\\'&&body[i+1]==='\\'&&depth===0){
      rows.push(cur.trim());
      cur='';
      i+=2;
      const opt=body.slice(i).match(/^\s*\[[^\]]*\]/);
      if(opt)i+=opt[0].length;
      continue;
    }
    if(body[i]==='\\'){cur+=body.slice(i,i+2);i+=2;continue;}
    if(body[i]==='{')depth++;
    else if(body[i]==='}')depth=Math.max(0,depth-1);
    cur+=body[i++];
  }
  if(cur.trim())rows.push(cur.trim());
  return rows;
}

const SMALLMATRIX_DELIMS={
  matrix:['',''],
  pmatrix:['\\left(','\\right)'],
  bmatrix:['\\left[','\\right]'],
  vmatrix:['\\left|','\\right|'],
  Vmatrix:['\\left\\|','\\right\\|'],
  cases:['\\left\\{','\\right.'],
};

function unwrapBoxedCommands(tex){
  let s=String(tex||'');
  let m;
  while((m=/\\(?:boxed|fbox|framebox)\b/.exec(s))){
    const idx=m.index,cmdLen=m[0].length;
    let j=idx+cmdLen;
    while(j<s.length&&/\s/.test(s[j]))j++;
    if(s[j]!=='{'){s=s.slice(0,idx)+s.slice(idx+cmdLen);continue;}
    let depth=0,end=-1;
    for(let k=j;k<s.length;k++){
      if(s[k]==='\\'){k++;continue;}
      if(s[k]==='{')depth++;
      else if(s[k]==='}'&&--depth===0){end=k;break;}
    }
    if(end<0){s=s.slice(0,idx)+s.slice(j+1);break;}
    s=s.slice(0,idx)+s.slice(j+1,end)+s.slice(end+1);
  }
  return s;
}

export function canonicalizeFormulaTex(raw,{inline=false}={}){
  const {tex:stripped,displayHint}=stripMathDelimiters(raw);
  let tex=unwrapBoxedCommands(unescapeLatexCommands(stripped));
  if(!tex)return{tex:'',display:false};

  // Strip leading bullet markers accidentally included inside a formula block.
  tex=tex.replace(/^[•·▪◦]\s*/u,'').trim();

  // Unify fraction, binomial, arrow, relation and bold variants into MathJax base+ams commands.
  tex=tex
    .replace(/(?<!\\)\$/g,'')
    .replace(/\\(?:dfrac|cfrac)\b/g,'\\frac')
    .replace(/\\(?:dbinom|tbinom)\b/g,'\\binom')
    .replace(/\\implies\b/g,'\\Rightarrow')
    .replace(/\\impliedby\b/g,'\\Leftarrow')
    .replace(/\\iff\b/g,'\\Leftrightarrow')
    .replace(/\\leqslant\b/g,'\\le')
    .replace(/\\geqslant\b/g,'\\ge')
    .replace(/\\degree\b/g,'^\\circ')
    .replace(/\\(?:boldsymbol|bm)\s*\{([^{}]*)\}/g,'{$1}')
    .replace(/\\displaystyle\b\s*/g,'')
    .replace(/\\textstyle\b\s*/g,'');

  tex=normalizeArrayEnvironments(tex);
  // Convert 1-row and 2-row matrices/determinants/cases into LaTeX inline `smallmatrix` with
  // fitted `\left...\right` delimiters so `A = (1 2 / 3 4)` fits cleanly inside 1 single ruled band
  // while keeping surrounding symbols (`A =`, `-1/2`) at 100% normal body font size!
  // For 3+ row matrices/cases, tighten inter-row blank gap so they span exact integer bands cleanly.
  tex=tex.replace(/\\begin\{((?:p|b|v|V)?matrix|cases)\}([\s\S]*?)\\end\{\1\}/g,(full,env,body)=>{
    if(/\\begin\s*\{/.test(body))return full;
    const rows=splitMatrixRowsTopLevel(body);
    if(rows.length>=1&&rows.length<=2){
      const [openD,closeD]=SMALLMATRIX_DELIMS[env]||['',''];
      const normRows=rows.map(r=>r.replace(/(?:\\,\s*)?&(?:\s*\\,)?/g,'\\,&\\,'));
      return `${openD}\\begin{smallmatrix}${normRows.join('\\\\')}\\end{smallmatrix}${closeD}`;
    }
    const hasInnerFrac=/\\(?:frac|dfrac|tfrac)\b/.test(body);
    const neg=hasInnerFrac?'[-0.14em]':'[-0.28em]';
    const compactBody=body.replace(/\\\\(?!\s*\[)/g,`\\\\${neg}`);
    return `\\begin{${env}}${compactBody}\\end{${env}}`;
  });
  tex=mapOutsideTextCommands(tex,replaceUnicodeMathSegment);

  // Wrap bare CJK runs outside `\text{...}` so MathJax never drops or mangles Chinese characters.
  tex=mapOutsideTextCommands(tex,seg=>seg.replace(/[\u3400-\u9fff]+/gu,w=>`\\text{${w}}`));

  // Collapse nested `\text{\text{...}}` and trim redundant outer braces.
  tex=tex.replace(/\\text\{\s*\\text\{([^{}]*)\}\s*\}/gu,'\\text{$1}');
  tex=balanceFormulaDelimiters(tex).replace(/[ \t]{2,}/g,' ').trim();

  return{
    tex,
    display:shouldDisplayFormula(tex,{inline,displayHint}),
  };
}

// Check whether a TeX string is actually just plain Chinese/prose wrapped in `\text{...}`.
export function extractPureProseFromTex(raw){
  const s=unescapeLatexCommands(stripMathDelimiters(raw).tex).replace(/^[•·▪◦]\s*/u,'').trim();
  if(!s)return null;
  const unwrapped=s.replace(/\\(?:text|mathrm)\s*\{([^{}]*)\}/gu,'$1').replace(/\\[,;:!]\s*/g,' ').replace(/\\quad\b|\\qquad\b/g,' ');
  if(/[\\_^]|[\u2200-\u22ff]/u.test(unwrapped))return null;
  // Pure Chinese sentence or short heading/connector like "解：分部积分，令", "所以", "查表得", "答案"
  const hasCjk=/[\u3400-\u9fff]/u.test(unwrapped);
  const mathSignals=/[=<>+\-*/]|(?:\b(?:sin|cos|tan|lim|ln|log)\b)/i.test(unwrapped);
  if(hasCjk&&!mathSignals)return unwrapped.trim();
  return null;
}

// Split a `\text{前缀} + math` formula (e.g. `\text{题目：}\int x e^{2x} dx` or `(8) y = ...`) into a prose
// prefix + clean math formula so Chinese labels always use the real handwriting text engine.
export function splitLeadingTextPrefix(tex){
  let s=String(tex||'').trim();
  let prefix='';
  while(true){
    const m=s.match(/^(?:\\(?:text|mathrm)\s*\{([^{}]*)\}|((?:\(\d+\)|（\d+）|\d+[.)、])\s*)|([\u3400-\u9fff]+[：:，,、。]?\s*))\s*/u);
    if(!m)break;
    const chunk=(m[1]??m[2]??m[3]??'').trim();
    if(!chunk)break;
    prefix+=(prefix&&!/[：:(（]$/.test(prefix)?' ':'')+chunk;
    s=s.slice(m[0].length).replace(/^(?:\\[,;:!]|\\quad|\\qquad|\s)+/u,'').trim();
  }
  if(!prefix||!s)return null;
  return{prefix,mathTex:s};
}

// Parse explicit `$...$`, `$$...$$`, `\(...\)`, `\[...\]` AND implicit LaTeX spans inside a
// Chinese sentence (such as `题目：设 X \sim N(0,1)，求 P(|X|<1)。`) into ordered text/formula segments.
export function parseMixedTextSegments(raw){
  const cleaned=unescapeLatexCommands(String(raw||'')).replace(/^[•·▪◦]\s+/u,'');
  if(!cleaned.trim())return[];

  // Pass 1: Explicit math delimiters `$$...$$`, `\[...\]`, `\(...\)`, `$...$`.
  const explicitPattern=/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$([^\n$]+?)(?<!\\)\$/gu;
  if(explicitPattern.test(cleaned)){
    explicitPattern.lastIndex=0;
    const segments=[];
    let last=0;
    for(const m of cleaned.matchAll(explicitPattern)){
      if(m.index>last)segments.push({kind:'text',text:cleaned.slice(last,m.index)});
      const display=m[1]!==undefined||m[2]!==undefined;
      const body=(m[1]??m[2]??m[3]??m[4]??'').trim();
      if(body){
        const norm=canonicalizeFormulaTex(body,{inline:!display});
        segments.push({kind:'formula',tex:norm.tex,inline:!norm.display&&!display});
      }
      last=m.index+m[0].length;
    }
    if(last<cleaned.length)segments.push({kind:'text',text:cleaned.slice(last)});
    return segments.filter(s=>s.kind==='formula'?Boolean(s.tex):Boolean(s.text));
  }

  // Pass 2: Implicit inline math inside a predominantly Chinese line, e.g.
  // `题目：设 \sin\alpha = \frac{3}{5}，且 \alpha 在第二象限，求 \sin 2\alpha, \cos 2\alpha。`
  // or `题目：设 X \sim N(0,1)，求 P(|X| < 1)。`
  const hasCjk=/[\u3400-\u9fff]/u.test(cleaned);
  const hasInlineLatex=/\\[A-Za-z]+|[_^]\s*(?:\{|[\p{L}\p{N}])|[A-Za-z]\s*\(\s*\|?[A-Za-z]/u.test(cleaned);
  if(!hasCjk||!hasInlineLatex)return[{kind:'text',text:cleaned}];

  // Split by CJK characters and fullwidth Chinese punctuation while keeping ASCII/LaTeX math islands together.
  const cjkBoundary=/([\u3400-\u9fff，。！？；：、“”‘’【】《》]+(?:\s*[\u3400-\u9fff，。！？；：、“”‘’【】《》]+)*)/gu;
  const rawParts=[];
  let cursor=0;
  for(const m of cleaned.matchAll(cjkBoundary)){
    if(m.index>cursor)rawParts.push({isCjk:false,value:cleaned.slice(cursor,m.index)});
    rawParts.push({isCjk:true,value:m[0]});
    cursor=m.index+m[0].length;
  }
  if(cursor<cleaned.length)rawParts.push({isCjk:false,value:cleaned.slice(cursor)});

  const out=[];
  for(const part of rawParts){
    if(part.isCjk){
      out.push({kind:'text',text:part.value});
      continue;
    }
    const trimmed=part.value.trim();
    if(!trimmed){
      if(out.length&&out.at(-1).kind==='text')out.at(-1).text+=part.value;
      else out.push({kind:'text',text:part.value});
      continue;
    }
    // Simple standalone numbers or list indices like `1.` or `3` stay plain text!
    const isSimpleNumberOrWord=/^(?:\d+[.)、]?|[A-Za-z])$/u.test(trimmed)&&!/\\[A-Za-z]+/.test(trimmed);
    const looksMath=/\\[A-Za-z]+|[_^=<>≤≥≠≈∼±×÷∫√]|(?:\b(?:sin|cos|tan|lim|ln|log)\b)|[A-Za-z]\([^)]+\)|\[[^\]]+\)/u.test(trimmed);
    if(!isSimpleNumberOrWord&&looksMath){
      const norm=canonicalizeFormulaTex(trimmed,{inline:true});
      out.push({kind:'formula',tex:norm.tex,inline:!norm.display});
    }else{
      out.push({kind:'text',text:part.value});
    }
  }
  return out;
}

// Split top-level `\text{...}` (outside braces and `\begin...\end`) when they contain CJK text,
// so expressions like `\text{题目：}A=\begin{pmatrix}1&2\\3&4\end{pmatrix}\text{，求 }A^{-1}\text{。}`
// place all Chinese prose in the real handwriting text flow instead of inside MathJax `<mtext>`.
function splitTopLevelCjkTextRuns(tex){
  if(!/\\text\s*\{[^}]*[\u3400-\u9fff，。！？；：、]/u.test(tex))return null;
  const runs=[];
  let i=0,braceDepth=0,envDepth=0,mathStart=0;
  while(i<tex.length){
    if(tex.startsWith('\\begin{',i)){envDepth++;i+=7;braceDepth++;continue;}
    if(tex.startsWith('\\end{',i)){envDepth=Math.max(0,envDepth-1);i+=5;braceDepth++;continue;}
    if(braceDepth===0&&envDepth===0&&tex.startsWith('\\text',i)){
      const m=tex.slice(i).match(/^\\text\s*\{([^{}]*)\}/u);
      if(m&&/[\u3400-\u9fff，。！？；：、]/u.test(m[1])){
        const before=tex.slice(mathStart,i).trim();
        if(before)runs.push({kind:'formula',tex:before});
        if(m[1])runs.push({kind:'text',text:m[1]});
        i+=m[0].length;
        mathStart=i;
        continue;
      }
    }
    const ch=tex[i];
    if(ch==='\\'){i+=2;continue;}
    if(ch==='{')braceDepth++;
    else if(ch==='}')braceDepth=Math.max(0,braceDepth-1);
    i++;
  }
  const tail=tex.slice(mathStart).trim();
  if(tail)runs.push({kind:'formula',tex:tail});
  if(runs.filter(r=>r.kind==='text').length===0)return null;
  return runs.map(r=>{
    if(r.kind==='text')return r;
    const norm=canonicalizeFormulaTex(r.tex,{inline:true});
    const compactMatrix=/\\begin\s*\{(?:(?:p|b|v|V)?matrix|smallmatrix)\}/i.test(norm.tex)&&norm.tex.length<=160&&!/\\boxed\b/.test(norm.tex);
    const inlineFriendly=(!norm.display||compactMatrix)&&!/\\boxed\b/.test(norm.tex)&&norm.tex.length<=220;
    return{kind:'formula',tex:norm.tex,inline:inlineFriendly};
  });
}

// Split top-level `,\quad` / `\quad` separated equations (outside braces and `\begin...\end`)
// so wide multi-equation lines like `x = ... = 1,\quad y = ... = 2` flow as separate tokens
// and wrap naturally without ever shrinking horizontally to fit page width!
function splitTopLevelQuadEquations(tex){
  if(!/\\q?quad\b/.test(tex))return null;
  const parts=[];
  let i=0,braceDepth=0,envDepth=0,segStart=0;
  while(i<tex.length){
    if(tex.startsWith('\\begin{',i)){envDepth++;i+=7;braceDepth++;continue;}
    if(tex.startsWith('\\end{',i)){envDepth=Math.max(0,envDepth-1);i+=5;braceDepth++;continue;}
    if(braceDepth===0&&envDepth===0){
      const m=tex.slice(i).match(/^(?:,\s*)?\\q?quad\b\s*/);
      if(m){
        const before=tex.slice(segStart,i).trim();
        const hadComma=m[0].trimStart().startsWith(',');
        if(before)parts.push({kind:'formula',tex:before,inline:true});
        parts.push({kind:'text',text:hadComma?'， ':'   '});
        i+=m[0].length;
        segStart=i;
        continue;
      }
    }
    const ch=tex[i];
    if(ch==='\\'){i+=2;continue;}
    if(ch==='{')braceDepth++;
    else if(ch==='}')braceDepth=Math.max(0,braceDepth-1);
    i++;
  }
  const tail=tex.slice(segStart).trim();
  if(tail)parts.push({kind:'formula',tex:tail,inline:true});
  return parts.filter(p=>p.kind==='formula').length>=2?parts:null;
}

// High-level decomposition of a recognized block (`{ kind: 'text' | 'formula', text }`)
// into clean text runs and canonicalized inline/display formula items.
export function decomposeRecognizedBlock(block){
  const rawText=String(block?.text||'').trim();
  if(!rawText||block?.kind==='unreadable')return[];

  // Strip bullet dots from web/app screenshots (`• 题目：...`, `· 解：...`).
  const text=rawText.replace(/^[•·▪◦]\s*/u,'').trim();
  if(!text)return[];

  const pureProse=extractPureProseFromTex(text);
  if(pureProse)return[{kind:'text',text:pureProse}];

  if(block.kind==='text'){
    // Pure standalone math equations without Chinese characters (e.g. `|A| = 1 · 4 - 2 · 3 = -2` or `D = 1 · 4 - 2 · 3 = -2`)
    // should go through the unified formula renderer so their font size and operator spacing match surrounding formulas 100%!
    if(!/[\u3400-\u9fff]/u.test(text)&&/[=<>≈∼≤≥≠±×÷·⋅]/.test(text)&&!/^\(\d+\)/.test(text)&&text.length<=140){
      const eqNorm=canonicalizeFormulaTex(text,{inline:true});
      if(eqNorm.tex)return[{kind:'formula',tex:eqNorm.tex,inline:true}];
    }
    return parseMixedTextSegments(text);
  }

  // `block.kind === 'formula'`
  const normWhole=canonicalizeFormulaTex(text,{inline:false});
  const topLevelRuns=splitTopLevelCjkTextRuns(normWhole.tex);
  if(topLevelRuns)return topLevelRuns;
  const quadRuns=splitTopLevelQuadEquations(normWhole.tex);
  if(quadRuns)return quadRuns;
  // Check if the formula has a leading Chinese label such as `\text{题目：}` or `\text{解：}`
  // AND doesn't wrap the whole expression in `\begin{...}` before the prefix.
  const split=splitLeadingTextPrefix(normWhole.tex);
  if(split){
    // Check if `split.mathTex` also contains Chinese prose clauses separated by `，` or `。`!
    const unwrappedCheck=split.mathTex.replace(/\\text\{([^{}]*)\}/gu,'$1');
    if(/[\u3400-\u9fff]{2,}/u.test(unwrappedCheck)&&!/\\begin\s*\{/.test(split.mathTex)){
      return parseMixedTextSegments(`${split.prefix}${unwrappedCheck}`);
    }
    const mathNorm=canonicalizeFormulaTex(split.mathTex,{inline:true});
    const inlineFriendly=!mathNorm.display&&!/\\boxed\b/.test(mathNorm.tex)&&mathNorm.tex.length<=220;
    return[
      {kind:'text',text:/[：:]$/.test(split.prefix)?split.prefix+' ':split.prefix+' '},
      {kind:'formula',tex:mathNorm.tex,inline:inlineFriendly},
    ];
  }

  // Check if a `formula` block is actually a mixed Chinese sentence with `\text{...}` clauses.
  const unwrapped=normWhole.tex.replace(/\\text\{([^{}]*)\}/gu,'$1');
  if(/[\u3400-\u9fff]{3,}/u.test(unwrapped)&&!/\\begin\s*\{|\\boxed\b/.test(normWhole.tex)){
    return parseMixedTextSegments(unwrapped);
  }

  return[{kind:'formula',tex:normWhole.tex,inline:false}];
}

const KNOWN_MATHJAX_MACROS=new Set([
  'frac','sqrt','int','iint','iiint','oint','sum','prod','lim','limsup','liminf',
  'sin','cos','tan','cot','sec','csc','arcsin','arccos','arctan','sinh','cosh','tanh',
  'ln','log','lg','exp','min','max','sup','inf','det','dim','ker','deg','gcd',
  'pi','alpha','beta','gamma','delta','epsilon','varepsilon','zeta','eta','theta','vartheta',
  'iota','kappa','lambda','mu','nu','xi','rho','varrho','sigma','varsigma','tau','upsilon',
  'phi','varphi','chi','psi','omega','Gamma','Delta','Theta','Lambda','Xi','Pi','Sigma',
  'Upsilon','Phi','Psi','Omega','ell','hbar','infty','partial','nabla','forall','exists','emptyset',
  'pm','mp','times','div','cdot','ast','star','circ','bullet','oplus','otimes',
  'le','leq','ge','geq','ne','neq','approx','sim','simeq','cong','equiv','propto',
  'in','notin','ni','subset','subseteq','supset','supseteq','cup','cap','setminus',
  'to','rightarrow','leftarrow','leftrightarrow','Rightarrow','Leftarrow','Leftrightarrow','mapsto',
  'therefore','because','dots','cdots','ldots','vdots','ddots',
  'left','right','big','Big','bigg','Bigg','middle',
  'begin','end','boxed','binom','text','mathrm','mathbf','mathit','mathcal','mathbb',
  'quad','qquad','overline','underline','hat','widehat','tilde','widetilde','vec','bar','dot','ddot',
  'prime','not','mid','parallel','perp','angle','triangle',
]);

// Strip unsupported custom LaTeX commands if a first-pass MathJax compile fails, so no formula ever aborts a slice.
export function fallbackSafeFormulaTex(rawTex){
  let s=canonicalizeFormulaTex(rawTex).tex;
  s=s.replace(/\\([A-Za-z]+)/g,(full,cmd)=>KNOWN_MATHJAX_MACROS.has(cmd)?full:' ');
  if(!/\\begin\s*\{/.test(s))s=s.replace(/&/g,' ');
  return balanceFormulaDelimiters(s).replace(/\s{2,}/g,' ').trim();
}

// Last-resort readable math text if TeX is severely malformed.
export function texToReadableText(rawTex){
  return unescapeLatexCommands(String(rawTex||''))
    .replace(/\\text\s*\{([^{}]*)\}/gu,'$1')
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/gu,'($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)\}/gu,'√($1)')
    .replace(/\\boxed\s*\{([\s\S]*)\}/gu,'[$1]')
    .replace(/\\(?:quad|qquad|,|;|:|!)/g,' ')
    .replace(/\\([A-Za-z]+)/g,(_,c)=>({
      int:'∫',sum:'∑',prod:'∏',infty:'∞',pi:'π',alpha:'α',beta:'β',gamma:'γ',delta:'δ',theta:'θ',
      lambda:'λ',mu:'μ',rho:'ρ',sigma:'σ',phi:'φ',Phi:'Φ',omega:'ω',Omega:'Ω',Delta:'Δ',Sigma:'Σ',
      to:'→',rightarrow:'→',Rightarrow:'⇒',approx:'≈',sim:'∼',le:'≤',leq:'≤',ge:'≥',geq:'≥',ne:'≠',neq:'≠',
      times:'×',cdot:'·',pm:'±',in:'∈',therefore:'∴',because:'∵',
    }[c]||c))
    .replace(/[{}]/g,'')
    .replace(/\s{2,}/g,' ')
    .trim();
}

// Merge scattered connector lines (`题目：\n  〔式1〕`, `令\n  〔式2〕`, `则\n  〔式3〕`, `答案：\n  〔式5〕`)
// and remove redundant empty lines so math homework flows tightly and naturally like real handwriting.
export function compactMathLines(rawText){
  const rawLines=String(rawText||'')
    .replace(/\r\n?/g,'\n')
    .split('\n')
    .map(l=>l.replace(/[ \t]+$/g,'').replace(/^[ \t]+(?=〔[式图]\d+〕)/u,''))
    .filter(l=>l.trim().length>0);

  if(!rawLines.length)return'';

  const connectorTail=/(?:[：:，,=]|(?:^|[\s，,。；;：:])(?:题目|原式|求|解|证明|答|答案|令|设|则|故|即|所以|因此|于是|可得|从而|解得|由题意|同理|又因|因为|其中|当))\s*$/u;
  const listMarkerOnly=/^(?:\(\d+\)|（\d+）|\d+[.)、]|[①②③④⑤⑥⑦⑧⑨⑩])\s*$/u;
  const startsWithToken=/^〔式\d+〕/u;
  const onlyTokensAndShort=/^(?:〔式\d+〕|[，,、；;\s]|(?:且|或|则|即|及)){1,6}$/u;

  const merged=[];
  for(const line of rawLines){
    const trimmed=line.trim();
    if(merged.length>0){
      const prev=merged.at(-1);
      const prevClean=prev.trim();
      if(startsWithToken.test(trimmed)&&(connectorTail.test(prevClean)||listMarkerOnly.test(prevClean))){
        const sep=/[：:（(\s]$/.test(prevClean)?'':' ';
        merged[merged.length-1]=prevClean+sep+trimmed;
        continue;
      }
      // Also merge short `令 〔式A〕` + `则 〔式B〕` onto one compact line (`令 〔式A〕，则 〔式B〕`)
      if(
        /^(?:则|即)\s*〔式\d+〕$/u.test(trimmed)&&
        /(?:令|设)\s*〔式\d+〕$/u.test(prevClean)&&
        prevClean.length<=24
      ){
        merged[merged.length-1]=`${prevClean}，${trimmed}`;
        continue;
      }
      if(onlyTokensAndShort.test(trimmed)&&/[=，,]$/.test(prevClean)){
        merged[merged.length-1]=`${prevClean} ${trimmed}`;
        continue;
      }
    }
    merged.push(line);
  }
  // Second pass: combine short `令 〔式A〕` + `则 〔式B〕` pairs that formed in Pass 1!
  const finalLines=[];
  for(const line of merged){
    const cur=line.trim();
    if(
      finalLines.length>0&&
      /^(?:则|即)\s*〔式\d+〕$/u.test(cur)&&
      /(?:令|设)\s*〔式\d+〕$/u.test(finalLines.at(-1))&&
      finalLines.at(-1).length<=26
    ){
      finalLines[finalLines.length-1]=`${finalLines.at(-1).trim()}，${cur}`;
      continue;
    }
    finalLines.push(line);
  }
  return finalLines.join('\n');
}
