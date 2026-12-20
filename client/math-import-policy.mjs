// Subject and variable names do not establish correctness. Flat notation in
// any discipline still needs intact geometry and a source-glyph comparison.
export function readableMathLine(lines, { complexInk = false } = {}) {
  if (!lines.length || complexInk) return null;
  const heights = lines.map(l => l.bottom - l.top).sort((a,b) => a-b);
  const em = heights[Math.floor(heights.length/2)];
  if (!(em > 0) || Math.max(...lines.map(l=>l.bottom))-Math.min(...lines.map(l=>l.bottom)) > em*.32) return null;
  if (lines.some(l => !Number.isFinite(l.score) || l.score < .9 || l.review)) return null;
  if (lines.some(l => l.parts?.some(p => Math.abs(p.height-em)>em*.25 || Math.abs(p.bottom-l.bottom)>em*.2))) return null;
  const text = [...lines].sort((a,b)=>a.left-b.left).map(l=>l.text.trim()).join(' ').normalize('NFC');
  // Integral/limit structures, roots, matrices, missing glyphs and TeX fragments
  // go straight to a source cutout. Never flatten them into a plausible string.
  if (!text || text.length > 250 || /[∫∬∭∮∑∏√∞\\${}\uFFFD\uE000-\uF8FF]/u.test(text) || /\b(?:lim|frac|sqrt|int|begin)\b/i.test(text)) return null;
  if (!/^[\dA-Za-zα-ωΑ-Ωϕϵϑ\s()[\]|+\-−–=<>≤≥≠≈≡∝±×÷·*/^.,′'²³⁰¹⁴-⁹₀-₉⊕⊗∧∨¬→←↔⇒⇔]+$/u.test(text)) return null;
  const stack=[];
  for(const ch of text) { if('(['.includes(ch))stack.push(ch); else if(')]'.includes(ch)&&stack.pop()!==(ch===')'?'(': '['))return null; }
  if(stack.length || /[=+×÷*/^⊕⊗∧∨¬→←↔⇒⇔]\s*$|(?:[=<>]{2,})/u.test(text))return null;
  const tokens=text.match(/[a-z]+/gi)||[];
  if(!/[=+\-−×÷·*/^<>≤≥≠≈≡∝⊕⊗∧∨¬→←↔⇒⇔]/u.test(text)&&tokens.some(token=>token.length>1&&!/^(?:(?:arcsin|arccos|arctan|sin|cos|tan|sec|csc|cot|log|ln)|[abcefgkmnptuvwxyz])+$/i.test(token)))return null;
  return text;
}
