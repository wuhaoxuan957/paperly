import {groupedInkParts, glyphSignature, matchGlyph} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {sourceRasterTemplates} from './formula-source-raster.mjs?v=20261127-v32locked3-recognition4';

// Only whole-height empty columns may separate operands. Every source pixel remains owned.
export function splitFormulaOperators(image, alphabet) {
  const {width, height} = image;
  const ink = {width, height, data: new Uint8ClampedArray(image.data)};
  const {groups, em} = groupedInkParts(ink), occupancy = new Uint32Array(width);
  // A formula dominated by small scripts has a small median em. Its root-level
  // equals sign can therefore arrive as two independent thin components.
  for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
    const a=groups[i],b=groups[j],overlap=Math.min(a.right,b.right)-Math.max(a.left,b.left)+1,gap=Math.max(a.top,b.top)-Math.min(a.bottom,b.bottom)-1;
    if(a.w<em*.5||b.w<em*.5||a.h>Math.max(2,em*.3)||b.h>Math.max(2,em*.3)||overlap/Math.max(a.w,b.w)<.8||gap<0||gap>em*.7)continue;
    const left=Math.min(a.left,b.left),right=Math.max(a.right,b.right),top=Math.min(a.top,b.top),bottom=Math.max(a.bottom,b.bottom),pair={left,right,top,bottom,w:right-left+1,h:bottom-top+1,points:[...a.points,...b.points]};
    const match=matchGlyph(glyphSignature(ink,pair),pair.w/pair.h,alphabet);
    if(match?.ch==='='&&match.score>=.80){groups[i]=pair;groups.splice(j,1);break;}
  }
  for (let p = 0; p < width * height; p++) if (ink.data[p * 4 + 3]) occupancy[p % width]++;
  const candidates = [];
  const operatorAlphabet=alphabet.map(t=>t.ch==='−'?{...t,ch:'-'}:t);
  for (const group of groups) {
    const make=typeof document!=='undefined'?(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;}:null;
    let match = matchGlyph(glyphSignature(ink, group), group.w / group.h, [...operatorAlphabet,...sourceRasterTemplates('=+-',group.h,make)]);
    // A one-pixel solid horizontal stroke has no discriminative font shape.
    // Its role is proved below by the equation axis, blank boundary columns,
    // and absence of numerator/denominator ink, just like a fraction rule.
    if(!match&&group.h<=Math.max(1,em*.18)&&group.w>=em*.5&&group.w<=em*1.6&&group.points.length===group.w*group.h)match={ch:'-',score:1};
    if (!match || !['=', '+', '-'].includes(match.ch) || match.score < .80) continue;
    const overlapping = groups.filter(other => other !== group && other.left < group.right && other.right > group.left);
    const above = overlapping.some(other => other.bottom < group.top && group.top - other.bottom < em * 1.5);
    const below = overlapping.some(other => other.top > group.bottom && other.top - group.bottom < em * 1.5);
    if (above && below) continue;
    let left = group.left - 1, right = group.right + 1;
    while (left >= 0 && occupancy[left]) left--;
    while (right < width && occupancy[right]) right++;
    if (left < 0 || right >= width || group.left - left > em || right - group.right > em) continue;
    // A neighbour above or below the sign would make the isolated strip ambiguous.
    if (groups.some(other => other !== group && other.left > left && other.right < right)) continue;
    candidates.push({ch: match.ch, score: match.score, left, right, axis: group.top + (group.h - 1) / 2, source: {x: group.left, y: group.top, w: group.w, h: group.h}});
  }
  const equals = candidates.filter(candidate => candidate.ch === '=');
  const axis = equals.length ? equals.map(candidate => candidate.axis).sort((a, b) => a - b)[Math.floor(equals.length / 2)] : null;
  const operators = axis === null ? [] : candidates.filter(candidate => Math.abs(candidate.axis - axis) <= Math.max(2, em * .23)).sort((a, b) => a.left - b.left);
  const cuts = [...new Set([0, ...operators.flatMap(operator => [operator.left, operator.right]), width])].sort((a, b) => a - b);
  const segments = cuts.slice(1).map((right, index) => {
    const left = cuts[index], data = new Uint8ClampedArray((right - left) * height * 4);
    for (let y = 0; y < height; y++) data.set(image.data.subarray((y * width + left) * 4, (y * width + right) * 4), y * (right - left) * 4);
    const operator = operators.find(item => item.left === left && item.right === right);
    return {x: left, y: 0, w: right - left, h: height, operator: operator?.ch || null, imageData: {width: right - left, height, data}, inkPixels: occupancy.slice(left, right).reduce((a, b) => a + b, 0)};
  }).filter(segment => segment.inkPixels);
  const sourceInkPixels = occupancy.reduce((a, b) => a + b, 0), segmentedInkPixels = segments.reduce((sum, segment) => sum + segment.inkPixels, 0);
  if (sourceInkPixels !== segmentedInkPixels) throw new Error('Source ink lost while splitting operators');
  return {segments, operators, candidates, axis, em, coverage: {sourceInkPixels, segmentedInkPixels, missing: 0, duplicated: 0}};
}
