// Deliberate, optional render-only pen slips. Never change the source text or
// cross out the intended correct glyph. The correct glyph follows the slip.
const SWAPS = Object.freeze({ 已:['以','同音笔误'], 在:['再','同音笔误'], 再:['在','同音笔误'], 候:['侯','形近笔误'], 晴:['睛','形近笔误'], 睛:['晴','形近笔误'], 未:['末','形近笔误'], 末:['未','形近笔误'], 渴:['喝','形近笔误'], 喝:['渴','形近笔误'], 辨:['辩','形近笔误'], 辩:['辨','形近笔误'], 暖:['暧','形近笔误'], 己:['已','形近笔误'], 拨:['拔','形近笔误'], 拔:['拨','形近笔误'], 厉:['励','同音笔误'], 练:['炼','同音笔误'], 旅:['族','形近笔误'], 概:['慨','形近笔误'], 做:['作','同音笔误'], 作:['做','同音笔误'], 的:['地','同音笔误'], 地:['的','同音笔误'] });

export function simulatedMistakeUnits(units, rate, seed) {
  const strength = Math.max(0, Math.min(3, Number(rate) || 0));
  if (!strength) return units;
  const eligible = units.filter(u => u.correctionId === undefined && !u.struck && !u.replacement && SWAPS[u.ch]);
  const score = unit => {
    let x = Math.imul((seed | 0) ^ Math.imul(unit.start + 1, 374761393), 1274126177);
    x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  };
  const target = Math.min(eligible.length, Math.round(units.filter(u => u.ch.trim()).length * strength / 100));
  const chosen = new Set(eligible.sort((a,b) => score(a) - score(b)).slice(0, target).map(u => u.start));
  const result = [];
  for (const unit of units) {
    if (!chosen.has(unit.start) || unit.correctionId !== undefined || unit.struck || unit.replacement) { result.push(unit); continue; }
    const [wrong, reason] = SWAPS[unit.ch], correctionId = `sim:${unit.start}`;
    result.push({ ...unit, ch:wrong, struck:true, simulated:true, correctionId, groupStart:true, groupChars:[wrong,unit.ch], reason }, { ...unit, replacement:true, simulated:true, correctionId, reason });
  }
  return result;
}
