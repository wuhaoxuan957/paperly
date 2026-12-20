import {mathExpressionRanges,expressionAt,expressionSpacing} from './math-spacing.mjs?v=20261124-sheet32';
import {FORMULA_LAYOUT_DEFAULTS,FORMULA_LAYOUT_BOUNDS} from './formula-layout.mjs?v=20261214-real12';
export const PAGE_SIZES = { a4: { w: 794, h: 1123, mm: [210, 297], label: 'A4' }, a5: { w: 559, h: 794, mm: [148, 210], label: 'A5' }, letter: { w: 816, h: 1056, mm: [215.9, 279.4], label: 'Letter' }, custom: { w: 794, h: 1123, mm: [210, 297], label: '原纸比例' } };
export const PAPER_LABELS = { ruled: '横线纸', grid: '方格纸', blank: '空白纸', letter: '信笺纸' };
import { FONTS, getFont } from './font-catalog.mjs?v=20261214-real12';
import { createPaperCanvas, drawPaperMaterial, drawPaperPhotograph } from './paper-scene.mjs?v=20261214-real12';
import { compositeRealCustomPaper } from './custom-paper-engine.mjs?v=20261214-real12';
import { PHOTO_SCENES, getPhotoScene, photoGeometry } from './scene-catalog.mjs?v=20261214-real12';
import { applyPhotoLighting } from './photo-lighting.mjs?v=20261206-controls1';
import { textUnits, VIVID_RED } from './text-edits.mjs?v=20261214-real12';
import { PHOTO_LIGHT_DEFAULTS, PHOTO_LIGHT_BOUNDS } from './photo-lighting.mjs?v=20261206-controls1';
import {correctionUnits} from './typo-corrections.mjs?v=20261123-font22';
import { simulatedMistakeUnits } from './simulated-mistakes.mjs?v=20261206-controls1';
import { WRITING_DEFAULTS, WRITING_BOUNDS, writingDynamics, writingPen, drawPenText, randomAt } from './writing-dynamics.mjs?v=20261214-real12';
import {INK_DEFAULTS,INK_BOUNDS,finishInk} from './ink-material.mjs?v=20261206-controls1';
import {fontStack} from './technical-fonts.mjs?v=20261214-real12';
import {figureUnits,figureSize,drawFigure,hasSourceRedraw} from './figures.mjs?v=20261214-real12';
import {wrapFormulaModel} from './formula-wrap.mjs?v=20261206-controls1';
import {wrapSourceRedraw} from './source-redraw.mjs?v=20261206-controls1';
export { FONTS } from './font-catalog.mjs?v=20261214-real12';
export const DEFAULTS = Object.freeze({ ...FORMULA_LAYOUT_DEFAULTS, ...INK_DEFAULTS, ...PHOTO_LIGHT_DEFAULTS, ...WRITING_DEFAULTS, font: 'like', fontSize: 23, lineHeight: 40, charSpacing: 1.5, ink: '#29466c', humanize: true, naturalness: 50, pressure: 30, correctionRate: 0, paper: 'ruled', paperLook: 'photo', photoScene:'notebook', uploadedPaperMode:'original', tone: '#fffef9', paperSize: 'a4', marginX: 68, marginTop: 88, pageNumbers: true, centerTitle: true, seed: 2718, customWidth: 794, customHeight: 1123, customMmWidth: 210, customMmHeight: 297, useRegion: false, regionX: 0.0856, regionY: 0.0579, regionW: 0.8288, regionH: 0.882, flow: 'free', rows: 22, cols: 24, autoFit: true });
const BOUNDS = { ...FORMULA_LAYOUT_BOUNDS, ...INK_BOUNDS, ...PHOTO_LIGHT_BOUNDS, ...WRITING_BOUNDS, fontSize: [16, 36], lineHeight: [28, 60], charSpacing: [0, 8], naturalness: [0, 100], pressure: [0, 100], correctionRate: [0, 3], marginX: [30, 120], marginTop: [40, 180], seed: [1, 2147483646], customWidth: [280, 1600], customHeight: [280, 2400], customMmWidth: [10, 6000], customMmHeight: [10, 6000], regionX: [0, 0.94], regionY: [0, 0.94], regionW: [0.06, 1], regionH: [0.06, 1], rows: [1, 100], cols: [1, 100] };

export function getPageSize(settings) {
  if (settings.paperSize === 'custom') return { w: settings.customWidth, h: settings.customHeight, mm: [settings.customMmWidth, settings.customMmHeight], label: '原纸比例' };
  return PAGE_SIZES[settings.paperSize] || PAGE_SIZES.a4;
}

export function sanitizeSettings(value = {}) {
  const clean = { ...DEFAULTS };
  for (const [key, [min, max]] of Object.entries(BOUNDS)) {
    const n = Number(value[key]);
    if (Number.isFinite(n)) clean[key] = Math.max(min, Math.min(max, n));
  }
  for (const key of ['humanize', 'pageNumbers', 'centerTitle', 'useRegion', 'autoFit','preserveFontShape']) if (typeof value[key] === 'boolean') clean[key] = value[key];
  for (const [key, choices] of Object.entries({ font: FONTS, paper: PAPER_LABELS, paperSize: PAGE_SIZES })) if (Object.hasOwn(choices, value[key])) clean[key] = value[key];
  for (const key of ['ink', 'tone']) if (/^#[\da-f]{6}$/i.test(value[key] ?? '')) clean[key] = value[key];
  if (['free', 'lines', 'grid'].includes(value.flow)) clean.flow = value.flow;
  if (['left','center'].includes(value.formulaAlign)) clean.formulaAlign=value.formulaAlign;
  if (['photo', 'print'].includes(value.paperLook)) clean.paperLook = value.paperLook;
  clean.photoScene=PHOTO_SCENES.some(scene=>scene.id===value.photoScene)?value.photoScene:'notebook';
  clean.uploadedPaperMode=value.uploadedPaperMode==='scene'?'scene':'original';
  clean.regionW = Math.min(clean.regionW, 1 - clean.regionX);
  clean.regionH = Math.min(clean.regionH, 1 - clean.regionY);
  clean.rows = Math.round(clean.rows); clean.cols = Math.round(clean.cols);
  return clean;
}

export function writingArea(settings) {
  const s = sanitizeSettings(settings), { w, h } = getPageSize(s);
  if (s.useRegion) return { x: s.regionX * w, y: s.regionY * h, w: s.regionW * w, h: s.regionH * h };
  const guideEdge = s.paperSize !== 'custom' && (s.paper === 'ruled' || s.paper === 'letter')
    ? (s.paper === 'letter' ? 43 : Math.max(32, w * 0.056)) + 2
    : 0;
  const x = Math.max(guideEdge, Math.min(s.marginX, w * 0.22)), y = Math.max(10, s.marginTop - s.fontSize);
  return { x, y, w: w - 2 * x, h: h - 66 - y };
}

export function builtinGridSettings(settings = {}, columns = 28) {
  const s = sanitizeSettings({ ...settings, paper: 'grid', flow: 'grid', useRegion: false, autoFit: true });
  const area = writingArea(s);
  const cols = Math.max(16, Math.min(40, Math.round(Number(columns) || 28)));
  // Keep the rules close to square for each paper size and margin setting.
  const rows = Math.max(1, Math.min(100, Math.round(area.h / (area.w / cols))));
  return { ...s, rows, cols };
}

export function exportDimensions(layout, dpi = 300) {
  const [w, h] = getPageSize(layout.settings).mm;
  return [Math.round(w / 25.4 * dpi), Math.round(h / 25.4 * dpi)];
}

export { randomAt };

export function createLayout(text, settings, measure, corrections = [], figures = [], uniform = null) {
  const s = sanitizeSettings(settings);
  const { w, h } = getPageSize(s);
  const area = uniform?.area||writingArea(s);
  const left = area.x, right = area.x + area.w;
  const fontObj = getFont(s.font);
  const styleProfile = fontObj?.styleProfile || null;
  const allowShape = !s.preserveFontShape || Boolean(fontObj?.cloned);
  const stretchFactor = allowShape ? (styleProfile?.stretchX || 1) : 1;
  const reserve=s.humanize?1+s.sizeGrowth/100*.25+s.sessionSize/100+s.fatigue/100*.05:1;
  const pitch = uniform?.pitch||(s.flow === 'free' ? Math.max(s.lineHeight, s.fontSize*reserve + 10) : area.h / s.rows);
  const cellW = area.w / s.cols;
  const ruled=s.paper==='ruled'||s.paper==='letter'||s.flow==='lines';
  const ascentRatio = Math.min(0.86, Math.max(0.70, (measure.ascent || s.fontSize * 0.78) / s.fontSize));
  const descentRatio = Math.min(0.26, Math.max(0.15, (measure.descent || s.fontSize * 0.20) / s.fontSize));
  const bandFitCap = ruled ? Math.max(10, (pitch - 3.6) / Math.max(0.9, (ascentRatio + descentRatio) * reserve)) : Infinity;
  // On custom ruled notebooks (`flow === 'lines'`), real human student handwriting occupies ~63% of the ruled band height,
  // leaving natural breathing space above & below so character size contrast and wrist-arc wave never flatten against the lines!
  const autoFitBandRatio = s.flow === 'lines' ? 0.635 : 0.72;
  const fontSize = uniform?.fontSize||(s.flow !== 'free' && s.autoFit ? Math.min(s.fontSize, bandFitCap, pitch * autoFitBandRatio / reserve, s.flow === 'grid' ? cellW * 0.82 / (reserve * stretchFactor) : Infinity) : Math.min(s.fontSize, bandFitCap));
  const sizeRatio = fontSize / s.fontSize;
  const ruleTop=uniform?.ruleTop??(ruled?area.y:(area.y + fontSize + Math.min(8,pitch*.20)-pitch));
  const ruledBaseOffset=(p,fs)=>{
    // Center nominal characters naturally in the lower-middle of the ruled band (~19% above the bottom rule),
    // giving symmetric vertical headroom so wrist-arc waves undulate smoothly UP and DOWN without clipping!
    const bottomRest=s.flow==='lines'?Math.max(3.6,Math.min(7.8,p*.185)):Math.max(6.6,Math.min(8.4,p*.182));
    const grounded=p-bottomRest-descentRatio*fs;
    const minSafe=1.6+ascentRatio*fs;
    const centered=p*.5+(ascentRatio-descentRatio)*fs*.5;
    return grounded>=minSafe?grounded:centered;
  };
  const top = uniform?.top??(ruled ? ruleTop + ruledBaseOffset(pitch, fontSize) : area.y + (s.flow === 'free' ? fontSize : pitch * 0.74));
  const bottom = area.y + area.h;
  const ruleRows=Math.max(1,Math.floor((bottom-ruleTop)/pitch+1e-8));
  const sourceSizing=uniform?.sourceSizing===true;
  const dynamicsAt=offset=>writingDynamics(s,offset,String(text).length,sourceSizing&&s.preserveFontShape);
  if(!uniform&&s.flow==='free'&&!s.useRegion&&figures.some(m=>((m.importLayoutVersion===1&&(m.kind==='formula'||m.sourceKind==='formula'))||hasSourceRedraw(m)||m.inline)&&String(text).includes(m.token))){
    const ink=(measure.inkHeight||s.fontSize*.63)*s.formulaScale/100;
    const ascent=(measure.ascent||s.fontSize*.9)/(measure.inkHeight||s.fontSize*.63);
    const descent=(measure.descent||s.fontSize*.2)/(measure.inkHeight||s.fontSize*.63);
    // Keep normal readable line pitch! Tall display formulas (matrices, determinants,
    // stacked fractions) naturally span multiple ruled lines instead of inflating every row.
    const nextPitch=pitch,nextFontSize=Math.min(bandFitCap,s.fontSize*s.formulaScale/100);
    const nextRule=area.y,baseline=ruled?nextRule+ruledBaseOffset(nextPitch,nextFontSize):top;
    return createLayout(text,settings,measure,corrections,figures,{fontSize:nextFontSize,area,pitch:nextPitch,ruleTop:nextRule,top:baseline,sourceSizing:true});
  }
  const pages = [[]];
  let page = pages[0], x = left, y = top, index = 0;
  const mathRanges=mathExpressionRanges(String(text));
  const figureStyle=unit=>({...dynamicsAt(unit.start),fontInkRatio:(measure.inkHeight||s.fontSize*.63)/s.fontSize,charSpacing:s.charSpacing,formulaScale:sourceSizing?100:s.formulaScale});
  const units = figureUnits(String(text),simulatedMistakeUnits(correctionUnits(String(text),textUnits(String(text)),corrections),s.correctionRate,s.seed),figures).flatMap(unit=>{if(!sourceSizing||!unit.figure)return[unit];const ink=fontSize*(measure.inkHeight||s.fontSize*.63)/s.fontSize*figureStyle(unit).size;return(unit.figure.kind==='formula'?wrapFormulaModel(unit.figure,area.w,ink):unit.figure.inline?[unit.figure]:wrapSourceRedraw(unit.figure,area.w,ink,s.font)).map(figure=>({...unit,figure}));}), input = units.map(unit=>unit.ch).join('');
  // Group Latin/English words (+ attached closing punctuation) so English essays never chop words in half (`ordina|ry`, `l|ove`)!
  const isLatinWordChar = ch => /^[A-Za-z0-9'’-]$/u.test(ch || '');
  const isAttachedPunct = ch => /^[,.;:!?)\]]$/u.test(ch || '');
  for (let wi = 0; wi < units.length; wi++) {
    const u = units[wi];
    if (u.figure || u.groupStart || !isLatinWordChar(u.ch) || expressionAt(mathRanges, u.start)) continue;
    if (wi > 0 && !units[wi - 1].figure && isLatinWordChar(units[wi - 1].ch)) continue;
    const wordChars = [u.ch];
    let wj = wi + 1;
    while (wj < units.length && !units[wj].figure && !units[wj].groupStart && isLatinWordChar(units[wj].ch) && wordChars.length < 32) {
      wordChars.push(units[wj].ch);
      wj++;
    }
    while (wj < units.length && !units[wj].figure && isAttachedPunct(units[wj].ch) && wordChars.length < 34) {
      wordChars.push(units[wj].ch);
      wj++;
    }
    if (wordChars.length >= 2) u.wordGroupChars = wordChars;
  }
  const bandPad=ruled?Math.min(2.2,Math.max(1.4,pitch*.05)):1.6;
  const singleBandMaxH=(ruled||s.flow==='grid')?Math.max(10,pitch-bandPad*2-0.6):Math.max(14,pitch*.90);
  const formulaMultiRows=(model,rawH)=>{
    if(model.kind==='formula'&&typeof model.tex==='string'){
      let maxRows=1;
      const envRe=/\\begin\s*\{\s*(?:[pbBvV]?matrix|cases|array|aligned|align\*?|gather\*?)\s*\}([\s\S]*?)\\end\s*\{\s*(?:[pbBvV]?matrix|cases|array|aligned|align\*?|gather\*?)\s*\}/gu;
      for(const m of model.tex.matchAll(envRe)){
        const parts=m[1].trim().split(/\\\\(?:\s*\[[^\]]*\])?/u).map(x=>x.trim()).filter(Boolean);
        if(parts.length>maxRows)maxRows=parts.length;
      }
      return maxRows<=2?1:maxRows;
    }
    if(model.sourceKind==='formula'){
      return rawH<=singleBandMaxH*1.65?1:Math.max(2,Math.round(rawH/(pitch*.85)));
    }
    return 1;
  };
  const clampFormulaToBand=({w,h},model)=>{
    if(model.kind==='formula'||model.sourceKind==='formula'){
      const mRows=formulaMultiRows(model,h);
      const maxBands=mRows<=2?1:Math.min(ruled?ruleRows:(s.rows||20),Math.max(2,mRows-1));
      const maxH=maxBands===1?singleBandMaxH:((ruled||s.flow==='grid')?maxBands*pitch-bandPad*2-0.6:maxBands*singleBandMaxH);
      if(h>maxH){const fit=maxH/h;w*=fit;h*=fit;}
      if(w>area.w){const wfit=area.w/w;w*=wfit;h*=wfit;}
    }
    return{w,h};
  };
  const isFormula=model=>model.kind==='formula'||model.sourceKind==='formula';
  const formulaPadding=Math.min(s.formulaGap/2,Math.max(0,(area.h-12)/2-bandPad));
  const figureGap=unit=>unit.figure.inline?0:isFormula(unit.figure)?2*formulaPadding:8;
  const sizedFigure=unit=>{
    if(unit.figure.sourceFlowGraphic){const m=unit.figure,w=Math.min(area.w,m.width);return clampFormulaToBand({w,h:m.height*w/m.width},m);}
    if(unit.figure.inline&&unit.figure.kind==='formula'){
      const m=unit.figure,style=figureStyle(unit),scale=fontSize*style.fontInkRatio*style.size*style.formulaScale/100/453;
      let w=m.drawing.viewBox[2]*scale,h=m.drawing.viewBox[3]*scale;
      if(w>area.w){h*=area.w/w;w=area.w;}
      if(h>area.h){w*=area.h/h;h=area.h;}
      return clampFormulaToBand({w,h},m);
    }
    if(uniform&&(unit.figure.kind==='formula'||unit.figure.sourceKind==='formula')){
      const m=unit.figure,vector=m.kind==='formula',ref=vector?453:m.bodyInkHeight||m.inkHeight;
      if(ref){
        const style=figureStyle(unit),scale=fontSize*style.fontInkRatio*style.size*style.formulaScale/100/ref;
        let w=(vector?m.drawing.viewBox[2]:m.width)*scale,h=(vector?m.drawing.viewBox[3]:m.height)*scale;
        if(sourceSizing&&w>area.w+.01){h*=area.w/w;w=area.w;}
        const maxPageH=(ruled?Math.min(bottom,ruleTop+ruleRows*pitch)-Math.max(area.y,ruleTop):area.h)-figureGap(unit);
        if(h>Math.max(12,maxPageH)){const fit=Math.max(12,maxPageH)/h;w*=fit;h*=fit;}
        return clampFormulaToBand({w,h},m);
      }
    }
    const gap=figureGap(unit),maxHeight=ruled?Math.min(bottom,ruleTop+ruleRows*pitch)-area.y-gap:area.h-gap;
    const size=figureSize(unit.figure,area.w,Math.max(1,maxHeight),fontSize,figureStyle(unit));
    return clampFormulaToBand(size,unit.figure);
  };
  let isFirstLine = false, prevLineBottom = area.y, lineBottom = y + fontSize * 0.26, lineHasInk = false, lineTextY = null, lineStartIdx = 0, lineEndRow = 0, consecutiveBlankLines = 0;
  const addFigure=(unit,gy,size)=>page.push({kind:'figure',ch:'',model:unit.figure,x:(unit.figure.sourceKind==='formula'||unit.figure.kind==='formula')&&s.formulaAlign==='left'?left:left+(area.w-size.w)/2,y:gy,width:size.w,height:size.h,sourceStart:unit.start,sourceEnd:unit.end,penState:dynamicsAt(unit.start)});
  const COMPACT_PARTICLES = /^[的了在是和与着过之乎者也个们ぁ-ん]$/u;
  const addGlyph = (ch, gx, gy, fontScale = 1, source, cellBounds = null) => {
    const expression=expressionAt(mathRanges,source.start),precise=Boolean(expression);
    const amount = s.humanize ? s.naturalness / 100 : 0;
    const gesture=Math.pow(amount,1.25),positionAmount=precise?0:gesture;
    const dynamics=dynamicsAt(expression?.start??source.start),rough=precise?0:dynamics.roughness;
    const pen=writingPen(s,dynamics);
    const rand = salt => randomAt(s.seed, index, salt);
    const profAngle = styleProfile?.angleJitter ?? 0.11;
    const profWave = styleProfile?.baselineWave ?? 0.08;
    const profSize = styleProfile?.sizeVariation ?? 0.09;
    const cursiveFlow = styleProfile?.cursiveFlow ?? 1;
    const tiltBias = !precise ? (styleProfile?.tiltBias ?? -0.016) * gesture : 0;
    const profSpacingJit = styleProfile?.spacingJitter ?? 0.20;
    const rawAngle=(precise?(s.preserveFontShape?.043:.020):(0.11+profAngle*1.25))*gesture+.25*rough;
    const fixedCells=s.flow==='grid'||s.useRegion;
    const inBox=ruled||s.flow==='grid';
    const spreadX=Math.min(inBox?4.2:6,fontSize*.22, fixedCells?cellW*.16:Infinity)*(positionAmount+rough*.8);
    const spreadY=Math.min(6.4,pitch*.16,fontSize*.28)*(positionAmount+rough*.92);
    // Multi-character correlated wrist arc + forearm line inclination (scales strictly with `gesture` and stays inside band!)
    const wristArc = !precise
      ? (Math.sin(index * 0.61 + (s.seed % 97) * 0.17) * 0.60 + Math.sin(index * 0.24 + (s.seed % 53) * 0.31) * 0.40) * Math.min(2.1, profWave * fontSize * 0.76) * gesture
      : 0;
    const rowSalt = Math.max(0, Math.round((gy - area.y) / Math.max(12, pitch)));
    const uLine = Math.max(0, Math.min(1, (gx - left) / Math.max(1, area.w)));
    const forearmSlope = !precise && !fixedCells
      ? (randomAt(s.seed, rowSalt + 509, 19) - 0.54) * (inBox ? 1.5 : 3.2) * (uLine - 0.38) * gesture
      : 0;
    const cloneWave = styleProfile && !precise ? (rand(7) - 0.5) * Math.min(1.5, profWave * fontSize * 0.48) * gesture : 0;
    // Correlated horizontal pen rhythm & subtle line-start hand drift (applied in `finalX` so row line-breaks never jump!)
    const rhythmShiftX = !precise && !fixedCells
      ? (Math.sin(index * 1.07 + (s.seed % 37)) * 0.48 + (rand(9) - 0.5) * 0.52) * Math.min(3.8, fontSize * profSpacingJit * 0.55) * positionAmount
      : 0;
    // Expressive human character size contrast: smooth 3-char breathing + compact rapid grammatical particles/hiragana
    // Note: when `s.preserveFontShape` is explicitly true, keep `finalScale` within safe band headroom so vertical wave never clips!
    const shapeFactor = s.preserveFontShape ? 0.35 : 1;
    const particleShrink = !precise && COMPACT_PARTICLES.test(ch) ? -Math.min(0.13, profSize * 0.65) * shapeFactor * gesture : 0;
    const phraseSizeWave = !precise ? Math.sin(index * 0.83 + (s.seed % 41) * 0.23) * profSize * 0.56 * shapeFactor * gesture : 0;
    const cloneSizeJitter = !precise ? (rand(8) - 0.5) * profSize * 1.05 * shapeFactor * gesture : 0;
    // Always apply `sizeRatio` (`fontSize / s.fontSize`) so `autoFit` on uploaded 28px-pitch notebooks leaves full room
    // for big/small character contrast and wrist-arc wave without hitting `maxBoxScale` or flattening against `bBot`!
    let finalScale=fontScale*sizeRatio*dynamics.size*(1+((rand(3)-.5)*(precise?.035:.10*shapeFactor)*gesture)+phraseSizeWave+cloneSizeJitter+particleShrink);
    if(inBox){
      const maxBoxScale=Math.max(0.35,(pitch-3.2)/Math.max(1,s.fontSize*(ascentRatio+descentRatio)));
      finalScale=Math.min(finalScale,maxBoxScale);
    }
    const baseStretch = !s.preserveFontShape
      ? 1 + (rand(5) - 0.5) * ((precise ? 0.026 : 0.115 * cursiveFlow) * amount + 0.22 * rough)
      : 1;
    const finalStretch = baseStretch * stretchFactor;
    const wristSkewDrift = !s.preserveFontShape && !precise ? Math.sin(index * 0.43 + (s.seed % 67) * 0.19) * 0.028 * cursiveFlow * amount : 0;
    const baseSkew = !s.preserveFontShape
      ? (rand(6) - 0.5) * ((precise ? 0.06 : 0.085 * cursiveFlow) * amount + 0.14 * rough) + wristSkewDrift
      : 0;
    const profSlant = allowShape
      ? (fontObj?.cloned ? (styleProfile?.slantSkew || 0) : (styleProfile?.slantSkew || 0) * (0.45 + 0.65 * amount))
      : 0;
    const finalSkew = baseSkew + profSlant;
    const rawRot = (rand(2) - 0.5) * (fixedCells ? rawAngle * 0.65 : inBox ? rawAngle * 0.85 : rawAngle) + tiltBias;
    const finalAngle = inBox
      ? Math.max(-0.22, Math.min(0.22, rawRot))
      : rawRot;
    const rawGlyphW=measure(ch,finalScale)*finalStretch;
    let finalX=gx+(rand(0)-.5)*spreadX+rhythmShiftX;
    let finalY=gy+(rand(1)-.5)*(fixedCells?Math.min(spreadY,pitch*.20):spreadY)+wristArc+forearmSlope+cloneWave;
    // Strictly contain every character inside its ruled band or grid cell box!
    if(cellBounds){
      const padX=Math.min(1.0,cellBounds.w*.06),padY=Math.min(1.3,cellBounds.h*.06);
      const gAsc=s.fontSize*finalScale*ascentRatio,gDesc=s.fontSize*finalScale*descentRatio;
      const minY=cellBounds.y+padY+gAsc,maxY=cellBounds.y+cellBounds.h-padY-gDesc;
      finalY=minY<=maxY?Math.max(minY,Math.min(maxY,finalY)):cellBounds.y+cellBounds.h*.5+(gAsc-gDesc)*.5;
      const minX=cellBounds.x+padX,maxX=Math.max(minX,cellBounds.x+cellBounds.w-padX-Math.min(rawGlyphW,cellBounds.w-padX*2));
      finalX=Math.max(minX,Math.min(maxX,finalX));
    }else if(ruled){
      const rIdx=Math.max(0,Math.round(((lineTextY??gy)-top)/pitch));
      const bTop=Math.max(area.y,ruleTop+rIdx*pitch+1.4);
      const bBot=Math.min(bottom,ruleTop+(rIdx+1)*pitch-1.4);
      const gAsc=s.fontSize*finalScale*ascentRatio,gDesc=s.fontSize*finalScale*descentRatio;
      finalY=bTop+gAsc<=bBot-gDesc?Math.max(bTop+gAsc,Math.min(bBot-gDesc,finalY)):(bTop+bBot)*.5+(gAsc-gDesc)*.5;
      const minX=left+0.5,maxX=Math.max(minX,right-0.5-Math.min(rawGlyphW,area.w-1));
      finalX=Math.max(minX,Math.min(maxX,finalX));
      if(/\S/u.test(ch))lineEndRow=Math.max(lineEndRow,rIdx+1);
    }
    const finalPressure=Math.max(0,pen.pressure+(styleProfile?.strokeDelta||0)*.65);
    page.push({
      ch,
      x:finalX,
      y:finalY,
      angle:finalAngle,
      scale:finalScale,
      alpha:pen.opacity,
      stretch:finalStretch,
      skew:finalSkew,
      pressure:finalPressure,
      corrected:false,
      width:measure(ch,fontScale*sizeRatio*dynamics.size)*stretchFactor,
      writingSession:dynamics.session,
      fatigue:dynamics.fatigue,
    });
    Object.assign(page.at(-1), {sourceStart:source.start,sourceEnd:source.end,struck:Boolean(source.struck),replacement:Boolean(source.replacement),correctionId:source.correctionId,simulated:Boolean(source.simulated),reason:source.reason});
    index++;
  };
  const isPastPageEnd = () => ruled ? (Math.round((y - top) / pitch) >= ruleRows || y > bottom) : y > bottom;
  const nextPage = () => {
    if (pages.length >= 200) throw new Error('内容超过 200 页，请扩大书写区域或拆分文档。');
    page = []; pages.push(page);
    x = left; y = top;
    prevLineBottom = area.y;
    lineBottom = y + fontSize * 0.26;
    lineHasInk = false;
    isFirstLine = false;
    lineTextY = null;
    lineStartIdx = 0;
    lineEndRow = 0;
    consecutiveBlankLines = 0;
  };
  const finish=()=>{
    {
      const nonEmpty=pages.filter(p=>p.length>0);
      if(nonEmpty.length)pages.splice(0,pages.length,...nonEmpty);
      else pages.splice(1);
    }
    if(!uniform?.orphanCompacted&&s.flow==='free'&&!s.useRegion&&pages.length>=2){
      const lastPage=pages.at(-1);
      const lastMaxY=Math.max(...lastPage.map(g=>g.kind==='figure'?g.y+g.height:g.y+fontSize*.26));
      const orphanRows=Math.max(1,Math.ceil((lastMaxY-(ruled?ruleTop:area.y))/pitch-1e-4));
      if(orphanRows<=2){
        const prevCount=pages.length-1,baseRows=ruled?ruleRows:Math.max(1,Math.floor(area.h/pitch));
        const spanH=ruled?bottom-area.y:area.h;
        for(const extra of [Math.ceil(orphanRows/prevCount),Math.ceil(orphanRows/prevCount)+1]){
          const targetRows=baseRows+extra,candPitch=spanH/(targetRows+.16);
          if(candPitch<pitch*.85)continue;
          const candScale=Math.min(1,Math.max(.92,candPitch/pitch)),candFontSize=fontSize*candScale;
          const candInk=(measure.inkHeight||s.fontSize*.63)*(candFontSize/s.fontSize);
          const ascent=(measure.ascent||s.fontSize*.9)/(measure.inkHeight||s.fontSize*.63);
          const descent=(measure.descent||s.fontSize*.2)/(measure.inkHeight||s.fontSize*.63);
          const candRuleTop=ruled?area.y:ruleTop;
          const candTop=ruled?candRuleTop+ruledBaseOffset(candPitch,candFontSize):area.y+candFontSize;
          const compacted=createLayout(text,settings,measure,corrections,figures,{fontSize:candFontSize,area,pitch:candPitch,ruleTop:candRuleTop,top:candTop,sourceSizing,orphanCompacted:true});
          if(compacted.pages.length<pages.length)return compacted;
        }
      }
    }
    {
      const formulas=pages.flat().filter(g=>g.kind==='figure'&&!g.inline&&(g.model.kind==='formula'||g.model.sourceKind==='formula'));
      const reference=g=>g.model.kind==='formula'?g.height/g.model.drawing.viewBox[3]*453:g.height/g.model.height*(g.model.bodyInkHeight||g.model.inkHeight||0);
      const inkRatio=(measure.inkHeight||s.fontSize*.63)/s.fontSize,common=fontSize*inkRatio;
      if(!sourceSizing&&common>0&&Number.isFinite(common))for(const g of formulas){
        const ref=reference(g);if(!(ref>0))continue;
        const growth=g.penState?.size||1,factor=common*growth*s.formulaScale/100/ref,oldWidth=g.width,oldHeight=g.height;
        if(oldWidth*factor<=area.w+.01&&oldHeight*factor<=singleBandMaxH+.01){
          g.width*=factor;g.height*=factor;if(s.formulaAlign!=='left')g.x+=(oldWidth-g.width)/2;
          g.y+=(oldHeight-g.height)/2;
        }
      }
    }
    return {pages,width:w,height:h,pitch,area,baseline:top,ruleTop,settings:{...s,fontSize:uniform?s.fontSize:fontSize},...(sourceSizing?{sourceSizing:true}:{})};
  };
  let afterFigure=false;
  if (s.flow === 'grid') {
    let row = 0, column = 0,mathCursor=null;
    for (const unit of units) {
      const ch=unit.ch;
      if(ch==='\n'&&afterFigure){afterFigure=false;continue;}afterFigure=false;
      if(unit.figure){
        mathCursor=null;
        if(column){row++;column=0;}
        const isForm=isFormula(unit.figure),gap=figureGap(unit),size=sizedFigure(unit);
        const rows=Math.max(1,Math.min(s.rows,Math.ceil((size.h+gap)/pitch-1e-8)));
        if(row+rows>s.rows){nextPage();row=0;}
        addFigure(unit,area.y+row*pitch+(isForm?(rows*pitch-size.h)/2:gap/2),size);row+=rows;afterFigure=true;continue;
      }
      if (ch === '\n') { row++; column = 0; index++; mathCursor=null;continue; }
      const expression=expressionAt(mathRanges,unit.start);
      if(expression){
        if(!mathCursor||mathCursor.start!==expression.start){mathCursor={start:expression.start,x:left+column*cellW};}
        const dynamics=dynamicsAt(expression.start),advance=(/\s/u.test(ch)?0:measure(ch,sizeRatio*dynamics.size)*stretchFactor)+expressionSpacing(String(text),unit,s,mathRanges);
        if(mathCursor.x+advance>right&&mathCursor.x>left){row++;column=0;mathCursor.x=left;}
        while(row>=s.rows){nextPage();row-=s.rows;}
        addGlyph(ch,mathCursor.x,top+row*pitch,1,unit,{x:left,y:area.y+row*pitch,w:area.w,h:pitch});mathCursor.x+=advance;column=Math.ceil((mathCursor.x-left)/cellW);continue;
      }
      mathCursor=null;
      if(unit.groupStart&&unit.groupChars.length<=s.cols&&column+unit.groupChars.length>s.cols){row++;column=0;}
      if (column >= s.cols) { column = 0; row++; }
      while (row >= s.rows) { nextPage(); row -= s.rows; }
      const width = measure(ch, sizeRatio*dynamicsAt(unit.start).size)*stretchFactor;
      const cellBox = { x: left + column * cellW, y: area.y + row * pitch, w: cellW, h: pitch };
      addGlyph(ch, cellBox.x + (cellW - width) / 2, top + row * pitch, 1, unit, cellBox);
      column++;
    }
    return finish();
  }
  const firstLine = input.split('\n', 1)[0];
  const title = !units[0]?.figure && s.flow === 'free' && s.centerTitle && firstLine.trim().length > 0 && Array.from(String(text).split(/\r?\n/,1)[0]).length <= 20;
  const titleSize = uniform?1:1.18;
  const titleWidth = title ? Array.from(firstLine).reduce((sum, ch) => sum + measure(ch, titleSize * sizeRatio) + s.charSpacing, -s.charSpacing) : 0;
  const centerFirst = title && titleWidth < right - left;
  if (centerFirst) x = left + (area.w - titleWidth) / 2;
  isFirstLine = centerFirst;
  prevLineBottom = area.y;
  lineBottom = y + fontSize * 0.26;
  lineHasInk = false;
  let softWrapped = false;
  const moveDown = (fromWrap = false) => {
    x = left;
    softWrapped = Boolean(fromWrap);
    prevLineBottom = lineBottom;
    if (ruled) {
      const curRow = Math.max(0, Math.round((y - top) / pitch));
      const minNextRow = Math.max(
        curRow + 1,
        lineEndRow,
        lineHasInk ? Math.ceil((lineBottom - ruleTop - 1.2) / pitch) : 0,
      );
      y = top + minNextRow * pitch;
      lineEndRow = minNextRow;
    } else {
      y += pitch;
      if (y - fontSize * 0.72 < lineBottom - fontSize * 0.12) {
        y = lineBottom + fontSize * 0.76;
      }
    }
    isFirstLine = false;
    lineHasInk = false;
    lineTextY = null;
    lineStartIdx = page.length;
    if (isPastPageEnd()) {
      nextPage();
    } else {
      lineBottom = y + fontSize * 0.26;
    }
  };
  const closing = /[，。！？；：、）》」』】…,.!?;:%)\]]/u;
  const pausePunct = /[，。！？；、,.!?;:]/u;
  const humanAmount = s.humanize ? s.naturalness / 100 : 0;
  const humanGesture = Math.pow(humanAmount, 1.25);
  const latinTrackMul = styleProfile?.latinTracking ?? 0.16;
  const wordSpaceJit = styleProfile?.wordSpaceJitter ?? 0.28;
  const profSpacingJit = styleProfile?.spacingJitter ?? 0.20;
  const profTrackOff = styleProfile?.trackingOffset ?? 0;
  const latinCharWidth = (c, fScale, uStart) =>
    measure(c, fScale * sizeRatio * dynamicsAt(uStart).size) * stretchFactor;
  const latinLetterSpacing = () => s.charSpacing * latinTrackMul;

  for (let ui = 0; ui < units.length; ui++) {
    const unit = units[ui];
    const ch=unit.ch;
    if(ch==='\n'&&afterFigure){afterFigure=false;continue;}afterFigure=false;
    if(ch==='\f'||ch==='\v'){index++;continue;}
    // Eat leading ordinary space right after an automatic soft line-wrap so English lines don't start indented!
    if (softWrapped && !lineHasInk && ch === ' ' && !unit.figure) {
      softWrapped = false;
      index++;
      continue;
    }
    if(unit.figure){
      // All `formula` figures flow inline with `x` whenever:
      // 1) marked `inline`, OR 2) preceded by text on the same line (`题目：〔式1〕`) and fit, OR 3) indented by leading spaces (`  〔式1〕`)!
      if(unit.figure.kind==='formula'){
        const size=sizedFigure(unit),[ ,vy, ,vh]=unit.figure.drawing.viewBox;
        const canFlowHere=unit.figure.inline||(lineHasInk&&x+size.w*.92<=right)||(!lineHasInk&&x>left);
        if(canFlowHere){
          if(x+size.w>right&&lineHasInk)moveDown();
          else if(!lineHasInk&&x>left&&x+size.w>right)x=Math.max(left,right-size.w);
          if(isPastPageEnd()){nextPage();}
          consecutiveBlankLines=0;
          let gy=(lineTextY??y)+vy/vh*size.h;
          if(ruled){
            let curRow=Math.max(0,Math.round((y-top)/pitch));
            let spanBands=size.h<=singleBandMaxH+.5?1:Math.min(ruleRows,Math.ceil((size.h+bandPad*2)/pitch-1e-8));
            if(spanBands>1&&lineHasInk){
              const eTop=Math.max(area.y,ruleTop+curRow*pitch+bandPad),eBot=Math.min(bottom,ruleTop+(curRow+spanBands)*pitch-bandPad);
              const eGy=Math.max(eTop,Math.min(eBot-size.h,(lineTextY??y)+vy/vh*size.h)),eBase=eGy-vy/vh*size.h;
              const lineHasFigure=page.slice(lineStartIdx).some(it=>it.kind==='figure');
              if(eBase-y>pitch*.36&&(lineHasFigure||x-left>area.w*.32)){
                moveDown();curRow=Math.max(0,Math.round((y-top)/pitch));
              }
            }
            if(curRow+spanBands>ruleRows){
              if(curRow>0&&spanBands>=6&&ruleRows-curRow>=8){
                spanBands=ruleRows-curRow;
              }else{
                const carry=page.splice(lineStartIdx);
                nextPage();curRow=0;
                if(carry.length){
                  const dx=left-carry[0].x,dy=y-carry[0].y;
                  for(const g of carry){g.x+=dx;g.y+=dy;page.push(g);}
                  const last=carry.at(-1);
                  x=last.x+last.width+s.charSpacing;lineHasInk=true;
                  if(x+size.w>right&&x>left){moveDown();curRow=Math.max(0,Math.round((y-top)/pitch));}
                }
              }
            }
            let bTop=Math.max(area.y,ruleTop+curRow*pitch+bandPad);
            let bBot=Math.min(bottom,ruleTop+(curRow+spanBands)*pitch-bandPad);
            const availBandH=Math.max(8,bBot-bTop);
            if(size.h>availBandH){const fit=availBandH/size.h;size.w*=fit;size.h*=fit;}
            const baseRef=lineTextY??y;
            gy=Math.max(bTop,Math.min(bBot-size.h,baseRef+vy/vh*size.h));
            if(spanBands>1){
              const textBand=curRow+Math.floor((spanBands-1)/2);
              const fBase=top+textBand*pitch;
              const shift=fBase-baseRef;
              if(Math.abs(shift)>.5){
                for(let k=lineStartIdx;k<page.length;k++){
                  const it=page[k];
                  it.y=it.kind==='figure'?Math.max(bTop,Math.min(bBot-it.height,it.y+shift)):it.y+shift;
                }
              }
              lineTextY=fBase;
            }
            lineEndRow=Math.max(lineEndRow,curRow+spanBands);
          }else{
            if(gy<prevLineBottom+3&&y>top)gy=prevLineBottom+3;
            if(gy<area.y)gy=area.y;
            if(gy+size.h>bottom&&y>top){nextPage();prevLineBottom=area.y;lineHasInk=false;lineBottom=y+fontSize*.26;gy=Math.max(area.y,y+vy/vh*size.h);}
            gy=Math.max(area.y,Math.min(bottom-size.h,gy));
          }
          const singleRowFit=size.h<=singleBandMaxH+.5;
          lineBottom=Math.max(lineBottom,ruled&&singleRowFit?Math.min(y+fontSize*.26,gy+size.h):gy+size.h);
          page.push({kind:'figure',inline:true,ch:'',model:unit.figure,x,y:gy,width:size.w,height:size.h,sourceStart:unit.start,sourceEnd:unit.end,penState:dynamicsAt(unit.start)});
          x+=size.w+Math.max(2,s.charSpacing*1.1);
          isFirstLine=false;
          lineHasInk=true;
          continue;
        }
      }
      // Also let narrow `〔图N〕` diagrams / circuit & physics patches flow inline with text (whether before or after text on a line)
      // or indent horizontally via leading spaces, while strictly respecting ruled bands!
      const manualIndentX=!lineHasInk&&x>left?x:null;
      if(unit.figure.kind==='image'||(unit.figure.kind==='drawing'&&unit.figure.inline)){
        const size=sizedFigure(unit);
        if((lineHasInk||unit.figure.inline)&&x+size.w<=right&&size.h<=pitch*2.8){
          let gy=Math.max(area.y,Math.min(bottom-size.h,y-size.h*.68));
          if(ruled){
            let curRow=Math.max(0,Math.round(((lineTextY??y)-top)/pitch));
            const imgBands=size.h<=singleBandMaxH+.5?1:Math.min(Math.max(1,ruleRows),Math.ceil((size.h+bandPad*2)/pitch-1e-8));
            if(curRow+imgBands>ruleRows){
              if(lineHasInk){moveDown();curRow=Math.max(0,Math.round(((lineTextY??y)-top)/pitch));}
              if(curRow+imgBands>ruleRows){nextPage();curRow=0;}
            }
            const bTop=Math.max(area.y,ruleTop+curRow*pitch+bandPad);
            const bBot=Math.min(bottom,ruleTop+(curRow+imgBands)*pitch-bandPad);
            if(size.h>bBot-bTop){const fit=Math.max(8,bBot-bTop)/size.h;size.w*=fit;size.h*=fit;}
            gy=Math.max(bTop,Math.min(bBot-size.h,bTop+(bBot-bTop-size.h)*.5));
            if(imgBands>1&&!lineHasInk){
              lineTextY=top+(curRow+Math.floor((imgBands-1)/2))*pitch;
            }
            lineEndRow=Math.max(lineEndRow,curRow+imgBands);
          }else if(gy<prevLineBottom+3&&y>top){
            gy=Math.min(bottom-size.h,prevLineBottom+3);
          }
          lineBottom=Math.max(lineBottom,gy+size.h);
          const safeX=Math.max(left,Math.min(right-size.w,x));
          page.push({kind:'figure',inline:true,ch:'',model:unit.figure,x:safeX,y:gy,width:size.w,height:size.h,sourceStart:unit.start,sourceEnd:unit.end,penState:dynamicsAt(unit.start)});
          x=safeX+size.w+Math.max(3,s.charSpacing*1.2);
          isFirstLine=false;
          lineHasInk=true;
          continue;
        }
      }
      if(lineHasInk)moveDown();
      else x=left;
      const isFormulaLike=isFormula(unit.figure),gap=isFormulaLike?figureGap(unit):Math.min(figureGap(unit),4),size=sizedFigure(unit);
      const placeBlockFigure=(gy)=>{
        const rawFx=manualIndentX!==null
          ?Math.min(manualIndentX,Math.max(left,right-size.w))
          :(unit.figure.sourceKind==='formula'||unit.figure.kind==='formula')&&s.formulaAlign==='left'?left:left+(area.w-size.w)/2;
        const fx=Math.max(left,Math.min(Math.max(left,right-size.w),rawFx));
        page.push({kind:'figure',ch:'',model:unit.figure,x:fx,y:gy,width:size.w,height:size.h,sourceStart:unit.start,sourceEnd:unit.end,penState:dynamicsAt(unit.start)});
        prevLineBottom=gy+size.h;
      };
      consecutiveBlankLines=0;
      if(ruled){
        if(isPastPageEnd())nextPage();
        const isTrueFormula=unit.figure.kind==='formula';
        const pad=Math.max(bandPad,gap/2);
        let neededRows;
        if(size.h<=singleBandMaxH+.5){
          const extraEachSide=isFormulaLike&&gap>=pitch*.45?Math.max(1,Math.round(gap/pitch)):0;
          neededRows=Math.min(ruleRows,1+extraEachSide*2);
        }else{
          neededRows=Math.max(1,Math.min(ruleRows,Math.ceil((size.h+2*pad)/pitch-1e-8)));
        }
        let row=Math.max(0,Math.round((y-top)/pitch)),upper=Math.max(area.y,ruleTop+row*pitch);
        let rows=neededRows;
        if(row+rows>ruleRows){
          const freeRows=ruleRows-row;
          if(row>0&&freeRows*pitch>2*pad+12&&((!isTrueFormula&&freeRows>=Math.max(5,Math.min(9,Math.ceil(rows*.4))))||(isTrueFormula&&rows>=6&&freeRows>=8))){
            rows=freeRows;
          }else{
            nextPage();row=0;upper=Math.max(area.y,ruleTop);
            rows=neededRows;
          }
        }
        const lower=Math.min(bottom,ruleTop+(row+rows)*pitch);
        if(isFormulaLike&&size.h<=singleBandMaxH+.5&&rows>=1){
          const midBand=row+Math.floor(rows/2);
          const bandUpper=Math.max(area.y,ruleTop+midBand*pitch+bandPad);
          const bandLower=Math.min(bottom,ruleTop+(midBand+1)*pitch-bandPad);
          const avail=Math.max(1,bandLower-bandUpper);
          if(size.h>avail){const fit=avail/size.h;size.w*=fit;size.h*=fit;}
          placeBlockFigure(bandUpper+(avail-size.h)/2);
        }else{
          const edgePad=Math.min(pad,Math.max(0,(lower-upper-10)/2));
          const avail=Math.max(1,lower-upper-edgePad*2);
          if(size.h>avail){const fit=avail/size.h;size.w*=fit;size.h*=fit;}
          placeBlockFigure(Math.max(upper+edgePad,Math.min(lower-edgePad-size.h,upper+(lower-upper-size.h)/2)));
        }
        x=left;y=top+(row+rows)*pitch;lineEndRow=row+rows;lineBottom=y+fontSize*.26;isFirstLine=false;lineHasInk=false;lineTextY=null;lineStartIdx=page.length;afterFigure=true;continue;
      }
      if(y>bottom)nextPage();
      if(y-fontSize+gap+size.h>bottom){
        const freeH=bottom-(y-fontSize)-gap;
        if(y>top&&unit.figure.kind!=='formula'&&freeH>=Math.max(pitch*5,Math.min(area.h*.38,size.h*.4))){
          if(size.h>freeH){const fit=freeH/size.h;size.w*=fit;size.h*=fit;}
        }else{
          nextPage();
        }
      }
      const gy=Math.max(area.y,Math.min(bottom-size.h,Math.max(area.y,y-fontSize)+gap/2));
      placeBlockFigure(gy);
      x=left;y=gy+size.h+fontSize+gap/2+1;lineBottom=y+fontSize*.26;isFirstLine=false;lineHasInk=false;lineTextY=null;lineStartIdx=page.length;afterFigure=true;continue;
    }
    if (ch === '\n') {
      if (!page.length && pages.length > 1 && !lineHasInk) { index++; continue; }
      if (!lineHasInk) {
        consecutiveBlankLines++;
        if (consecutiveBlankLines > (sourceSizing ? 1 : 2)) { index++; continue; }
      } else {
        consecutiveBlankLines = 0;
      }
      moveDown(); index++; continue;
    }
    if(isPastPageEnd()){nextPage();softWrapped=false;}
    if(/\S/u.test(ch)){consecutiveBlankLines=0;softWrapped=false;}
    let fontScale = isFirstLine ? titleSize : 1;
    if(unit.groupStart&&x>left){const groupWidth=unit.groupChars.reduce((sum,c)=>sum+measure(c,fontScale*sizeRatio*dynamicsAt(unit.start).size)*stretchFactor+s.charSpacing,0);if(groupWidth<=area.w&&x+groupWidth>right)moveDown(true);}
    else if(unit.wordGroupChars&&x>left){
      const wLen=unit.wordGroupChars.length;
      const wordWidth=unit.wordGroupChars.reduce((sum,c,idx)=>sum+latinCharWidth(c,fontScale,unit.start)+(idx<wLen-1?latinLetterSpacing():0),0);
      if(wordWidth<=area.w*.88&&x+wordWidth>right+0.4)moveDown(true);
    }
    fontScale=isFirstLine?titleSize:1;
    const expression=expressionAt(mathRanges,unit.start);
    if(expression&&!isFirstLine&&/^[A-Za-z0-9|()[\]+\-=<>·×÷~∼]$/u.test(ch))fontScale*=0.92;
    // Subtle natural left-margin hand alignment drift at the start of prose lines (when natural shape deformation is active)
    if(!s.preserveFontShape&&!lineHasInk&&x===left&&!isFirstLine&&!expression&&humanGesture>0&&/\S/u.test(ch)){
      x+=randomAt(s.seed,page.length+pages.length*97+ui,61)*Math.min(4.2,fontSize*.18)*humanGesture;
    }
    let charW = expression&&/\s/u.test(ch)?0:measure(ch, fontScale * sizeRatio*dynamicsAt(expression?.start??unit.start).size)*stretchFactor;
    if (!s.preserveFontShape && !expression && ch === ' ' && humanAmount > 0) {
      charW *= Math.max(0.62, 1 + (randomAt(s.seed, index, 51) - 0.46) * wordSpaceJit * humanAmount);
    }
    let charGap = expressionSpacing(String(text),unit,s,mathRanges);
    if (!expression) {
      const nextCh = units[ui + 1]?.figure ? '' : (units[ui + 1]?.ch || '');
      if (isLatinWordChar(ch) && (isLatinWordChar(nextCh) || isAttachedPunct(nextCh))) {
        charGap = latinLetterSpacing();
      }
      if (!s.preserveFontShape && humanAmount > 0 && /\S/u.test(ch)) {
        const rhythm = (Math.sin(index * 1.13 + (s.seed % 37)) * 0.38 + (randomAt(s.seed, index, 52) - 0.5) * 0.92) * fontSize * profSpacingJit * 0.30 * humanAmount;
        const punctPause = pausePunct.test(ch) ? (0.8 + randomAt(s.seed, index, 53) * 1.8) * humanAmount : 0;
        charGap = Math.max(-fontSize * 0.16, charGap + profTrackOff * sizeRatio * humanAmount + rhythm + punctPause);
      }
    }
    const advance = charW + charGap;
    // Standard CJK `避头点` (kinsoku shori) strictly inside [left, right]:
    // If the IMMEDIATELY FOLLOWING character is closing punctuation (`，。！？；：、）》,.!?;:)`) and wouldn't fit after `ch` on this line,
    // carry `ch` + its punctuation together onto the next line so zero rows start with `，` AND zero glyphs exceed `right`!
    const nextUnit = units[ui + 1];
    const nextChForWrap = nextUnit && !nextUnit.figure ? (nextUnit.ch || '') : '';
    let carryBeforeClosing = false;
    if (!expression && !closing.test(ch) && /\S/u.test(ch) && closing.test(nextChForWrap) && x > left + fontSize * 1.6) {
      const nextPunctW = measure(nextChForWrap, fontScale * sizeRatio * dynamicsAt(nextUnit.start).size) * stretchFactor;
      if (x + advance + nextPunctW > right + 0.4) carryBeforeClosing = true;
    }
    const exceedsLine = carryBeforeClosing || x + charW > right + 0.4 || (x + advance > right && !(closing.test(ch) && x + charW <= right));
    if (exceedsLine && x > left) {
      moveDown(true);
      if(!s.preserveFontShape&&!isFirstLine&&!expression&&humanGesture>0&&/\S/u.test(ch)){
        x+=randomAt(s.seed,page.length+pages.length*97+ui+7,61)*Math.min(4.2,fontSize*.18)*humanGesture;
      }
    }
    const glyphY = lineTextY ?? y;
    addGlyph(ch, x, glyphY, fontScale, unit);
    if(lineTextY!==null)lineBottom=Math.max(lineBottom,glyphY+fontSize*.26);
    if(/\S/u.test(ch))lineHasInk=true;
    x += advance;
  }
  // A final newline must not create a downloadable empty page.
  while (pages.length > 1 && !pages.at(-1).length) pages.pop();
  return finish();
}

function drawBuiltinGuides(ctx, layout) {
  const { width: w, height: h, settings: s, pitch, area } = layout;
  ctx.save();
  ctx.lineWidth = 0.72;
  // Notebook ink is a muted red, not a saturated screen-pink overlay.
  ctx.strokeStyle = 'rgba(165, 82, 75, 0.32)';
  if (s.paper === 'ruled' || s.paper === 'letter') {
    const edge = s.paper === 'letter' ? 43 : Math.max(32, w * 0.056);
    const baseline = area.y + (s.flow === 'free' ? s.fontSize : pitch * 0.74);
    const descent = Math.min(8, pitch * 0.20);
    // Every rule belongs to the same geometry as the corresponding text row.
    for (let y = layout.ruleTop??(baseline + descent - pitch); y < h - 61; y += pitch) {
      if (y < 30) continue;
      ctx.beginPath(); ctx.moveTo(edge, y); ctx.lineTo(w - edge, y); ctx.stroke();
    }
  } else if (s.paper === 'grid') {
    const rows = s.rows, columns = s.cols;
    const cellW = area.w / columns, cellH = area.h / rows;
    ctx.lineWidth = 0.58; ctx.strokeStyle = 'rgba(165, 72, 67, 0.38)';
    ctx.beginPath();
    for (let column = 0; column <= columns; column++) { const x = area.x + column * cellW; ctx.moveTo(x, area.y); ctx.lineTo(x, area.y + area.h); }
    for (let row = 0; row <= rows; row++) { const y = area.y + row * cellH; ctx.moveTo(area.x, y); ctx.lineTo(area.x + area.w, y); }
    ctx.stroke();
    ctx.lineWidth = 1.15; ctx.strokeStyle = 'rgba(154, 62, 58, 0.48)';
    ctx.strokeRect(area.x, area.y, area.w, area.h);
    // Narrow second rule is characteristic of printed manuscript stationery.
    ctx.lineWidth = 0.55; ctx.strokeRect(area.x - 3.4, area.y - 3.4, area.w + 6.8, area.h + 6.8);
  }
  if (s.paper === 'letter') {
    ctx.strokeStyle = 'rgba(154, 72, 62, 0.38)'; ctx.lineWidth = 0.9;
    ctx.strokeRect(28, 25, w - 56, h - 50); ctx.lineWidth = 0.5; ctx.strokeRect(32, 29, w - 64, h - 58);
    ctx.fillStyle = 'rgba(152, 72, 60, 0.64)'; ctx.font = '15px WenKai, serif'; ctx.textAlign = 'center';
    ctx.fillText('纸 短 情 长', w / 2, 50);
  }
  ctx.restore();
}

function drawSpotNotesOnFlat(ctx, layout, pageIndex) {
  const notes = (layout.spotNotes || []).filter(n => (n.page || 0) === pageIndex && n.text && n.text.trim());
  if (!notes.length) return;
  const { width: w, height: h, settings: s } = layout;
  const family = FONTS[s.font] || FONTS.wenkai;
  const fontObj = getFont(s.font);
  const styleProfile = fontObj?.styleProfile || null;
  const allowShape = !s.preserveFontShape || Boolean(fontObj?.cloned);
  const stretchFactor = allowShape ? (styleProfile?.stretchX || 1) : 1;
  const amount = s.humanize ? s.naturalness / 100 : 0;

  notes.forEach((note, noteIdx) => {
    const scaleMul = Math.max(0.45, Math.min(3.0, Number(note.sizeScale) || 1));
    const baseSize = s.fontSize * scaleMul;
    const ink = note.color || s.ink;
    const anchorX = note.x * w;
    const anchorY = note.y * h;
    const lines = String(note.text).replace(/\r\n?/g, '\n').split('\n');
    const lineStep = Math.max(baseSize * 1.32, s.lineHeight * scaleMul * 0.92);
    const totalChars = Math.max(1, Array.from(note.text).length);
    let charIdx = 0;

    ctx.save();
    ctx.translate(anchorX, anchorY);
    if (note.angleDeg) ctx.rotate((note.angleDeg * Math.PI) / 180);

    for (let li = 0; li < lines.length; li++) {
      const lineChars = Array.from(lines[li]);
      // Center first row vertically right on the clicked cursor tip (`anchorY`)
      const rowBaseY = li * lineStep + baseSize * 0.34;
      let cursorX = 0;
      for (const ch of lineChars) {
        if (!ch.trim()) {
          cursorX += baseSize * (ch === '\t' ? 1.35 : 0.45) + s.charSpacing * scaleMul;
          charIdx++;
          continue;
        }
        const dynamics = writingDynamics(s, charIdx, totalChars, false);
        const pen = writingPen(s, dynamics);
        const rand = salt => randomAt(s.seed + (noteIdx + 1) * 613, charIdx, salt);
        const cScale = scaleMul * dynamics.size * (1 + (rand(3) - 0.5) * 0.09 * amount);
        const jx = (rand(0) - 0.5) * Math.min(2.6, baseSize * 0.10) * amount;
        const jy = (rand(1) - 0.5) * Math.min(3.6, baseSize * 0.15) * amount;
        const cAngle = (rand(2) - 0.5) * 0.14 * amount;
        const cStretch = (s.preserveFontShape ? 1 : 1 + (rand(5) - 0.5) * 0.09 * amount) * stretchFactor;
        const cSkew = (s.preserveFontShape ? 0 : (rand(6) - 0.5) * 0.06 * amount) + (styleProfile?.slantSkew || 0);
        const finalPressure = Math.max(0, pen.pressure + (styleProfile?.strokeDelta || 0) * 0.65);

        ctx.save();
        ctx.fillStyle = ink;
        ctx.globalAlpha = ink.toLowerCase() === VIVID_RED ? Math.max(0.97, pen.opacity) : pen.opacity;
        ctx.translate(cursorX + jx, rowBaseY + jy);
        ctx.rotate(cAngle);
        ctx.transform(cStretch, 0, cSkew, 1, 0, 0);
        ctx.font = `${s.fontSize * cScale}px ${fontStack(family)}`;
        const penSeed = s.humanize && s.paperLook === 'photo'
          ? (s.seed + (noteIdx + 1) * 1999 + charIdx * 131 + pageIndex * 977 + 23)
          : 0;
        drawPenText(ctx, ch, finalPressure, penSeed, styleProfile?.deformBoost || 1);
        const measuredW = ctx.measureText(ch).width;
        ctx.restore();

        cursorX += measuredW * cStretch + s.charSpacing * scaleMul;
        charIdx++;
      }
      charIdx++;
    }
    ctx.restore();
  });
}

function drawFlatPage(ctx, layout, pageIndex, { pixels, background, paperTexture, paperMode, sceneInk = false, includeSpotNotes = true, onlySpotNotes = false }) {
  const { width: w, height: h, settings: s, pitch } = layout;
  ctx.canvas.width = pixels[0]; ctx.canvas.height = pixels[1];
  ctx.setTransform(pixels[0] / w, 0, 0, pixels[1] / h, 0, 0);
  if (paperMode !== 'transparent' && !sceneInk) { ctx.fillStyle = paperMode === 'white' ? '#ffffff' : s.tone; ctx.fillRect(0, 0, w, h); }
  if (paperMode === 'paper' && background) ctx.drawImage(background, 0, 0, w, h);
  else if (paperMode === 'paper') {
    if (!sceneInk) drawPaperMaterial(ctx, w, h, { tone: s.tone, texture: paperTexture, photo: s.paperLook !== 'print' });
    drawBuiltinGuides(ctx, layout);
  }
  const relief=paperMode==='paper'&&s.paperLook==='photo';
  const hasSpotNotes=includeSpotNotes&&(layout.spotNotes||[]).some(n=>(n.page||0)===pageIndex&&n.text?.trim());
  const hasFlowInk=!onlySpotNotes&&(layout.pages[pageIndex]||[]).some(g=>g.kind!=='figure'||(g.model.kind!=='image'||g.model.renderMode==='ink'));
  const target=ctx, material=(s.inkGrain>0||(relief&&s.paperRelief>0))&&(hasFlowInk||hasSpotNotes);
  let inkCanvas=null;
  if(material){inkCanvas=createPaperCanvas(ctx.canvas,pixels[0],pixels[1]);ctx=inkCanvas.getContext('2d');ctx.setTransform(pixels[0]/w,0,0,pixels[1]/h,0,0);}
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = s.ink;
  const family = FONTS[s.font] || FONTS.wenkai;
  const pageDeformBoost = getFont(s.font)?.styleProfile?.deformBoost || 1;
  ctx.save();
  for (const glyph of onlySpotNotes ? [] : (layout.pages[pageIndex] || [])) {
    if(glyph.kind==='figure'){
      const photo=glyph.model.kind==='image'&&glyph.model.renderMode!=='ink';
      const dest=material&&photo?target:ctx;
      const dynamics=glyph.penState;
      const pen=writingPen(s,dynamics);
      const ink=glyph.color||s.ink;
      dest.save();
      dest.globalAlpha=photo?1:ink.toLowerCase()===VIVID_RED?Math.max(.97,pen.opacity):pen.opacity;
      drawFigure(dest,glyph.model,glyph.x,glyph.y,glyph.width,glyph.height,ink,{
        font:s.font,fontSize:s.fontSize,preserveFontShape:s.preserveFontShape,
        seed:s.seed+glyph.sourceStart,humanize:s.humanize,
        naturalness:Math.min(100,s.naturalness+(dynamics?.fatigue||0)*25),
        pressure:pen.pressure,
      });
      dest.restore();
      continue;
    }
    if (!glyph.ch.trim()) continue;
    ctx.save();
    if(s.useRegion && !glyph.moved) { ctx.beginPath();ctx.rect(layout.area.x,layout.area.y,layout.area.w,layout.area.h);ctx.clip(); }
    const ink=glyph.color || s.ink;
    ctx.fillStyle=ink;
    ctx.translate(glyph.x, glyph.y);
    ctx.rotate(glyph.angle);
    ctx.transform(glyph.stretch ?? 1, 0, glyph.skew ?? 0, 1, 0, 0);
    const inkAlpha=ink.toLowerCase()===VIVID_RED ? Math.max(.97,glyph.alpha) : glyph.alpha;
    ctx.globalAlpha=inkAlpha;
    ctx.font = `${s.fontSize * glyph.scale}px ${fontStack(family)}`;
    const penSeed = s.humanize && s.paperLook === 'photo' ? (s.seed + (glyph.sourceStart ?? 0) * 131 + pageIndex * 977 + 17) : 0;
    drawPenText(ctx, glyph.ch, glyph.pressure, penSeed, pageDeformBoost);
    if(glyph.struck){ctx.strokeStyle=ink;ctx.lineWidth=Math.max(1,s.fontSize*.045);ctx.beginPath();ctx.moveTo(-1,-s.fontSize*.43);ctx.lineTo(glyph.width+1,-s.fontSize*.29);ctx.stroke();}
    ctx.restore();
  }
  if (hasSpotNotes) drawSpotNotesOnFlat(ctx, layout, pageIndex);
  ctx.restore();
  if(inkCanvas){try{ctx.setTransform(1,0,0,1,0,0);finishInk(inkCanvas,{width:w,height:h,seed:s.seed+pageIndex*7919,inkGrain:s.inkGrain,paperRelief:s.paperRelief,relief});target.drawImage(inkCanvas,0,0,w,h);}finally{inkCanvas.width=1;inkCanvas.height=1;}ctx=target;}
  if (!onlySpotNotes && s.pageNumbers) {
    ctx.font = '11px "Segoe UI", sans-serif'; ctx.fillStyle = '#88977d88'; ctx.textAlign = 'center';
    ctx.fillText(`—  ${pageIndex + 1}  —`, w / 2, h - 28);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  return ctx.canvas;
}

export function drawPage(ctx, layout, pageIndex, { scale = 1, background = null, paperTexture = null, paperScene = null, dpi = null, paperMode = 'paper' } = {}) {
  const { width: w, height: h, settings: s } = layout;
  const pixels = dpi ? exportDimensions(layout, dpi) : [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  const options = { pixels, background, paperTexture, paperMode };
  // These exports are used over real paper: their original print coordinates
  // and alpha must never inherit a photographic perspective or table backdrop.
  if (paperMode !== 'paper' || s.paperLook === 'print') return drawFlatPage(ctx, layout, pageIndex, options);
  if(background&&s.uploadedPaperMode!=='scene') {
    if (background.originalPhoto) {
      const hasPageSpots = (layout.spotNotes || []).some(n => (n.page || 0) === pageIndex && n.text?.trim());
      const inkLayer = createPaperCanvas(ctx.canvas, pixels[0], pixels[1]);
      const spotLayer = hasPageSpots ? createPaperCanvas(ctx.canvas, pixels[0], pixels[1]) : null;
      try {
        drawFlatPage(inkLayer.getContext('2d'), layout, pageIndex, {
          pixels,
          background: null,
          paperTexture: null,
          paperMode: 'transparent',
          includeSpotNotes: false,
        });
        if (spotLayer) {
          drawFlatPage(spotLayer.getContext('2d'), layout, pageIndex, {
            pixels,
            background: null,
            paperTexture: null,
            paperMode: 'transparent',
            includeSpotNotes: true,
            onlySpotNotes: true,
          });
        }
        return compositeRealCustomPaper(ctx, {
          photoImage: background.originalPhoto,
          inkCanvas: inkLayer,
          directInkCanvas: spotLayer,
          corners: background.paperCorners,
          paperLayout: background.paperLayout || null,
          layoutArea: layout.area ? { ...layout.area, pageW: w, pageH: h } : null,
          outW: pixels[0],
          outH: pixels[1],
          settings: s,
          seed: s.seed + pageIndex * 7919,
        });
      } finally {
        inkLayer.width = inkLayer.height = 1;
        if (spotLayer) spotLayer.width = spotLayer.height = 1;
      }
    }
    drawFlatPage(ctx,layout,pageIndex,options);
    ctx.setTransform(pixels[0]/w,0,0,pixels[1]/h,0,0);
    applyPhotoLighting(ctx,w,h,s,{binding:null});
    ctx.setTransform(1,0,0,1,0,0);return ctx.canvas;
  }
  const flat = createPaperCanvas(ctx.canvas, pixels[0], pixels[1]);
  try {
    const geometry=photoGeometry({settings:s,uploadedPaper:Boolean(background||layout.uploadedPaper)});
    const sceneInk = Boolean(paperScene && !background);
    drawFlatPage(flat.getContext('2d'), layout, pageIndex, {...options,sceneInk});
    ctx.canvas.width = pixels[0]; ctx.canvas.height = pixels[1];
    ctx.setTransform(pixels[0] / w, 0, 0, pixels[1] / h, 0, 0);
    drawPaperPhotograph(ctx, flat, w, h, { pitch: layout.pitch, scene:paperScene, inkOnly:sceneInk, tone:s.tone, lighting:s, geometry });
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    return ctx.canvas;
  } finally {
    // A 600-DPI A4 backing store is 139 MB; release it between exported pages.
    flat.width = 1; flat.height = 1;
  }
}
