// These cues route to the original ink, never to discarded text or guessed TeX.
export function brokenMathText(value){
  const text=String(value);
  return /\\(?:[A-Za-z]+|[{}])/.test(text)||(/\$/.test(text)&&!/^\s*\$\s*\d+(?:[.,]\d+)?\s*$/.test(text))||/[\uFFFD\uE000-\uF8FF]/u.test(text);
}
export function mathPanel(lines,{complexInk=false}={}){
  if(!lines.length)return false;
  const body=lines.map(l=>String(l.text).replace(/[\u3400-\u9fff]/gu,'')).join(' '),cjk=lines.map(l=>(String(l.text).match(/[\u3400-\u9fff]/gu)||[]).join('')).join('');
  const cues=(body.match(/[α-ωΑ-Ω=∫∑∏√∂∇+−⊕⊗∧∨→⇒\\$]/gu)||[]).length;
  const fragments=lines.filter(l=>l.text.trim().length<8&&!/[=<>]/u.test(l.text)).length;
  const damaged=lines.some(l=>brokenMathText(l.text))||(complexInk&&fragments>=3&&/[α-ωΑ-Ω∫∑∏√∂∇⊕⊗]/u.test(body));
  // Short labels may name any discipline; prose stays outside the formula panel.
  return damaged&&cues>=4&&Array.from(cjk).length<=8;
}
