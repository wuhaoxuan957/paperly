// Keep normal English word gaps. Tighten only the expression following a
// mathematical left-hand side or an explicit integral/sum/root operator.
export function mathExpressionRanges(text){
  const ranges=[];let offset=0;
  for(const line of String(text).split('\n')){
    const cue=/([A-Za-zα-ωΑ-Ω][A-Za-z\dα-ωΑ-Ω′'²³₀-₉]*(?:\([^\n=]{1,24}\)|\[[^\n=]{1,24}\])?)\s*[=≤≥≈≠≡⇒⇔]|[∫∑∏√]|(?<![A-Za-z])(?:\d+\s*)?(?:arcsin|arccos|arctan|sin|cos|tan|sec|csc|cot|ln|log)\s*(?:\(|[xyzθφπραβω0-9])(?![A-Za-z])/gu;
    let previousEnd=0;
    for(const match of line.matchAll(cue)){
      if(match.index<previousEnd)continue;
      let end=line.length;const suffix=/[\u3400-\u9fff，。；；：:!?]|\.(?=\s|$)/u.exec(line.slice(match.index));if(suffix)end=match.index+suffix.index;
      if(end>match.index){ranges.push({start:offset+match.index,end:offset+end});previousEnd=end;}
    }
    offset+=line.length+1;
  }
  return ranges;
}
export function expressionAt(ranges,offset){let lo=0,hi=ranges.length;while(lo<hi){const mid=(lo+hi)>>1;if(ranges[mid].start<=offset)lo=mid+1;else hi=mid;}const r=ranges[lo-1];return r&&offset<r.end?r:undefined;}
export function expressionSpacing(text,unit,settings,ranges){
  if(!expressionAt(ranges,unit.start))return settings.charSpacing;
  if(/\s/u.test(unit.ch))return 0;
  const next=text.slice(unit.end).match(/^\s*(.)/u)?.[1]||'',operator=/[=+−\-≤≥≈≠≡∝⊕⊗∧∨→←↔⇒⇔]/u;
  return operator.test(unit.ch)||operator.test(next)?settings.fontSize*.07:0;
}
