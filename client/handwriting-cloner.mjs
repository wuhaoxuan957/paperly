import { BUILTIN_FONTS, FONTS, sanitizeStyleProfile } from './font-catalog.mjs?v=20261214-real12';
import { loadFont, saveClonedFont } from './font-manager.mjs?v=20261214-real12';
import { fontStack } from './technical-fonts.mjs?v=20261214-real12';
import { drawPenText } from './writing-dynamics.mjs?v=20261214-real12';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const median = arr => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const percentile = (arr, q) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * q)))];
};

// Calibrated biometric archetypes of Paperly's built-in CJK handwriting skeletons
export const HANDWRITING_ARCHETYPES = [
  { id: 'like', name: '清秀细笔', stroke: 0.068, aspect: 0.92, slant: 1.5, cursive: 0.25, neat: 0.78 },
  { id: 'xinye', name: '细笔信笺', stroke: 0.064, aspect: 0.88, slant: 2.2, cursive: 0.30, neat: 0.80 },
  { id: 'wenkai', name: '工整楷写', stroke: 0.084, aspect: 0.98, slant: 0.0, cursive: 0.12, neat: 0.94 },
  { id: 'iansui', name: '圆润楷写', stroke: 0.092, aspect: 1.02, slant: 0.5, cursive: 0.16, neat: 0.90 },
  { id: 'pingfang', name: '舒展随写', stroke: 0.080, aspect: 1.03, slant: 3.5, cursive: 0.52, neat: 0.62 },
  { id: 'xihuan', name: '轻松手记', stroke: 0.082, aspect: 0.96, slant: 2.0, cursive: 0.42, neat: 0.68 },
  { id: 'chill', name: '自然拙笔', stroke: 0.088, aspect: 0.97, slant: -1.2, cursive: 0.28, neat: 0.60 },
  { id: 'wang', name: '随性快写', stroke: 0.076, aspect: 0.95, slant: 5.5, cursive: 0.68, neat: 0.48 },
  { id: 'longcang', name: '流动行草', stroke: 0.086, aspect: 0.86, slant: 4.0, cursive: 0.78, neat: 0.50 },
  { id: 'zhimang', name: '舒朗行书', stroke: 0.095, aspect: 0.90, slant: 6.0, cursive: 0.84, neat: 0.46 },
  { id: 'mashan', name: '浓墨正楷', stroke: 0.128, aspect: 0.98, slant: 1.2, cursive: 0.34, neat: 0.76 },
  { id: 'liujian', name: '连笔草写', stroke: 0.090, aspect: 0.92, slant: 8.5, cursive: 0.92, neat: 0.35 },
];

const defaultCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

function rgbToHex(r, g, b) {
  const toHex = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Extract quantitative handwriting traits from an ImageData buffer of a handwritten sample photo.
 * Automatically removes uneven lighting and printed ruled/grid lines before measuring strokes.
 */
export function analyzeHandwritingPixels({ width, height, data }) {
  if (!width || !height || width < 48 || height < 48 || data?.length !== width * height * 4) {
    throw new Error('手写样本图片尺寸过小，请上传清晰的手写照片。');
  }
  const n = width * height;
  const luma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4, a = data[o + 3] / 255;
    const r = data[o] * a + 255 * (1 - a);
    const g = data[o + 1] * a + 255 * (1 - a);
    const b = data[o + 2] * a + 255 * (1 - a);
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Integral image for fast O(1) adaptive background illumination removal
  const stride = width + 1;
  const integral = new Float64Array((height + 1) * stride);
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = (y + 1) * stride, prevOff = y * stride, srcOff = y * width;
    for (let x = 0; x < width; x++) {
      rowSum += luma[srcOff + x];
      integral[rowOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const winR = clamp(Math.round(Math.min(width, height) * 0.032), 12, 36);
  const contrast = new Float32Array(n);
  const posContrast = [];
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - winR), y1 = Math.min(height, y + winR + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - winR), x1 = Math.min(width, x + winR + 1);
      const area = (y1 - y0) * (x1 - x0);
      const bg = (integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0]) / area;
      const diff = bg - luma[y * width + x];
      contrast[y * width + x] = diff;
      if (diff > 8 && (x + y) % 3 === 0) posContrast.push(diff);
    }
  }

  const thresh = clamp(percentile(posContrast, 0.72) * 0.62, 14, 46);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (contrast[i] >= thresh && luma[i] < 218) mask[i] = 1;
  }

  // Strip long horizontal / vertical printed notebook ruled lines so they don't bias slant or thickness
  const minLineRunX = Math.max(36, Math.round(width * 0.26));
  const minLineRunY = Math.max(36, Math.round(height * 0.26));
  for (let y = 0; y < height; y++) {
    let runStart = -1;
    for (let x = 0; x <= width; x++) {
      if (x < width && mask[y * width + x]) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        if (x - runStart >= minLineRunX) {
          for (let k = runStart; k < x; k++) {
            // Only erase thin printed rule pixels (check vertical thickness <= 5)
            let vSpan = 1;
            for (let dy = 1; dy <= 4; dy++) {
              if (y - dy >= 0 && mask[(y - dy) * width + k]) vSpan++;
              if (y + dy < height && mask[(y + dy) * width + k]) vSpan++;
            }
            if (vSpan <= 5) mask[y * width + k] = 0;
          }
        }
        runStart = -1;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let runStart = -1;
    for (let y = 0; y <= height; y++) {
      if (y < height && mask[y * width + x]) {
        if (runStart < 0) runStart = y;
      } else if (runStart >= 0) {
        if (y - runStart >= minLineRunY) {
          for (let k = runStart; k < y; k++) {
            let hSpan = 1;
            for (let dx = 1; dx <= 4; dx++) {
              if (x - dx >= 0 && mask[k * width + x - dx]) hSpan++;
              if (x + dx < width && mask[k * width + x + dx]) hSpan++;
            }
            if (hSpan <= 5) mask[k * width + x] = 0;
          }
        }
        runStart = -1;
      }
    }
  }

  // Extract 8-connected stroke components
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  const rawComps = [];
  for (let p = 0; p < n; p++) {
    if (!mask[p] || visited[p]) continue;
    let sp = 0;
    stack[sp++] = p;
    visited[p] = 1;
    let left = width, right = 0, top = height, bottom = 0, area = 0, perim = 0;
    while (sp > 0) {
      const cur = stack[--sp];
      const cx = cur % width, cy = (cur - cx) / width;
      area++;
      if (cx < left) left = cx;
      if (cx > right) right = cx;
      if (cy < top) top = cy;
      if (cy > bottom) bottom = cy;
      let isEdge = false;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= height) { isEdge = true; continue; }
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= width) { isEdge = true; continue; }
          const nq = ny * width + nx;
          if (!mask[nq]) {
            if (dx === 0 || dy === 0) isEdge = true;
          } else if (!visited[nq]) {
            visited[nq] = 1;
            stack[sp++] = nq;
          }
        }
      }
      if (isEdge) perim++;
    }
    const bw = right - left + 1, bh = bottom - top + 1;
    if (area < 5) continue;
    // Reject leftover page borders or giant diagrams
    if (bw > width * 0.55 || bh > height * 0.45) continue;
    if ((bw / bh > 10 && bh <= 6) || (bh / bw > 10 && bw <= 6)) continue;
    rawComps.push({ left, right, top, bottom, w: bw, h: bh, area, perim, cx: (left + right) / 2, cy: (top + bottom) / 2 });
  }

  if (rawComps.length < 4) {
    throw new Error('未在图片中检测到足够清晰的手写字迹，请上传包含至少几个手写字的照片。');
  }

  // Estimate nominal character size and merge close radicals into character cells
  const roughHeights = rawComps.filter(c => c.h >= 8 && c.w >= 4).map(c => Math.max(c.w, c.h));
  const estEm = clamp(percentile(roughHeights, 0.65), 14, Math.min(width, height) * 0.28);
  const sorted = [...rawComps].sort((a, b) => a.top - b.top || a.left - b.left);
  const cells = [];
  for (const c of sorted) {
    // Merge into an existing character box if overlapping or tightly adjacent within 1 character cell
    let bestCell = null;
    for (const cell of cells) {
      const overlapX = Math.min(cell.right, c.right) - Math.max(cell.left, c.left);
      const overlapY = Math.min(cell.bottom, c.bottom) - Math.max(cell.top, c.top);
      const nextW = Math.max(cell.right, c.right) - Math.min(cell.left, c.left) + 1;
      const nextH = Math.max(cell.bottom, c.bottom) - Math.min(cell.top, c.top) + 1;
      if (nextW <= estEm * 1.42 && nextH <= estEm * 1.48 && overlapX > -estEm * 0.24 && overlapY > -estEm * 0.24) {
        bestCell = cell;
        break;
      }
    }
    if (bestCell) {
      bestCell.left = Math.min(bestCell.left, c.left);
      bestCell.right = Math.max(bestCell.right, c.right);
      bestCell.top = Math.min(bestCell.top, c.top);
      bestCell.bottom = Math.max(bestCell.bottom, c.bottom);
      bestCell.w = bestCell.right - bestCell.left + 1;
      bestCell.h = bestCell.bottom - bestCell.top + 1;
      bestCell.area += c.area;
      bestCell.perim += c.perim;
      bestCell.parts++;
      bestCell.cx = (bestCell.left + bestCell.right) / 2;
      bestCell.cy = (bestCell.top + bestCell.bottom) / 2;
    } else {
      cells.push({ ...c, parts: 1 });
    }
  }

  const charCells = cells.filter(c => c.h >= estEm * 0.45 && c.h <= estEm * 2.1 && c.w >= estEm * 0.28 && c.w <= estEm * 2.4);
  const activeCells = charCells.length >= 3 ? charCells : cells;
  const medianH = Math.max(10, median(activeCells.map(c => c.h)));
  const medianW = Math.max(8, median(activeCells.map(c => c.w)));

  // 1. Stroke thickness ratio (2 * area / perimeter) / medianH
  const strokeWidths = activeCells
    .filter(c => c.perim > 6)
    .map(c => (2 * c.area) / c.perim);
  const medStrokePx = clamp(median(strokeWidths), 1.1, medianH * 0.24);
  const strokeRatio = clamp(medStrokePx / medianH, 0.042, 0.175);
  const strokeContrast = strokeWidths.length >= 4
    ? clamp((percentile(strokeWidths, 0.85) - percentile(strokeWidths, 0.20)) / Math.max(1, medStrokePx), 0.1, 1.4)
    : 0.42;

  // 2. Character aspect ratio (squareness vs tall/slender vs wide/flat)
  const squareCandidates = activeCells.filter(c => c.w / c.h >= 0.55 && c.w / c.h <= 1.55);
  const aspectRatio = clamp(
    median((squareCandidates.length >= 3 ? squareCandidates : activeCells).map(c => c.w / c.h)),
    0.72,
    1.28,
  );

  // 3. Slant angle via vertical-stroke sub-run centroid regression (-dx / dy)
  // Works accurately on both anti-aliased camera photos AND crisp 1-2px binary scans!
  const slantTans = [];
  const maxStrokeRunW = Math.max(4, medianH * 0.36);
  for (const c of activeCells.slice(0, 140)) {
    const x0 = Math.max(0, c.left), x1 = Math.min(width - 1, c.right);
    const y0 = Math.max(0, c.top), y1 = Math.min(height - 1, c.bottom);
    const activeChains = [];
    for (let y = y0; y <= y1; y++) {
      let rs = -1;
      const runs = [];
      for (let x = x0; x <= x1 + 1; x++) {
        if (x <= x1 && mask[y * width + x]) {
          if (rs < 0) rs = x;
        } else if (rs >= 0) {
          const rw = x - rs;
          if (rw <= maxStrokeRunW) runs.push({ cx: (rs + x - 1) * 0.5, y });
          rs = -1;
        }
      }
      for (const r of runs) {
        const chain = activeChains.find(ch => ch.lastY === y - 1 && Math.abs(ch.lastCx - r.cx) <= 2.4);
        if (chain) {
          chain.pts.push(r);
          chain.lastY = y;
          chain.lastCx = r.cx;
        } else {
          activeChains.push({ lastY: y, lastCx: r.cx, pts: [r] });
        }
      }
    }
    for (const ch of activeChains) {
      if (ch.pts.length < Math.max(5, Math.round(medianH * 0.28))) continue;
      const mY = ch.pts.reduce((s, p) => s + p.y, 0) / ch.pts.length;
      const mX = ch.pts.reduce((s, p) => s + p.cx, 0) / ch.pts.length;
      let num = 0, den = 0;
      for (const p of ch.pts) {
        num += (p.y - mY) * (p.cx - mX);
        den += (p.y - mY) ** 2;
      }
      if (den > 2) {
        // Right-leaning italic (/) has top further right than bottom -> dx/dy < 0 -> -dx/dy > 0
        const tanVal = -(num / den);
        if (Math.abs(tanVal) <= 0.45) slantTans.push(tanVal);
      }
    }
  }
  const rawTan = slantTans.length >= 2 ? clamp(median(slantTans), -0.30, 0.32) : 0;
  const slantDeg = clamp(Math.atan(rawTan) * 180 / Math.PI, -16, 17);

  // 4. Group into lines to measure baseline wave, size variation, and inter-character spacing
  const byY = [...activeCells].sort((a, b) => a.cy - b.cy);
  const lines = [];
  for (const c of byY) {
    const line = lines.find(l => Math.abs(c.cy - l.meanY) < medianH * 0.68);
    if (line) {
      line.items.push(c);
      line.meanY = line.items.reduce((s, it) => s + it.cy, 0) / line.items.length;
    } else {
      lines.push({ meanY: c.cy, items: [c] });
    }
  }
  const gaps = [], waveResiduals = [], heightRatios = [];
  for (const line of lines) {
    if (line.items.length < 2) continue;
    line.items.sort((a, b) => a.left - b.left);
    // Fit linear line tilt so tilted camera angle is NOT mistaken for erratic baseline bounce!
    const mX = line.items.reduce((s, it) => s + it.cx, 0) / line.items.length;
    const mY = line.items.reduce((s, it) => s + it.bottom, 0) / line.items.length;
    let num = 0, den = 0;
    for (const it of line.items) {
      num += (it.cx - mX) * (it.bottom - mY);
      den += (it.cx - mX) ** 2;
    }
    const slope = den > 1 ? clamp(num / den, -0.25, 0.25) : 0;
    for (let i = 0; i < line.items.length; i++) {
      const it = line.items[i];
      const expectedBottom = mY + slope * (it.cx - mX);
      waveResiduals.push(Math.abs(it.bottom - expectedBottom) / medianH);
      heightRatios.push(it.h / medianH);
      if (i > 0) {
        const gap = it.left - line.items[i - 1].right;
        if (gap > -medianW * 0.25 && gap < medianW * 1.2) {
          gaps.push(gap / medianW);
        }
      }
    }
  }

  const baselineWave = clamp(waveResiduals.length >= 3 ? median(waveResiduals) * 1.35 : 0.045, 0.015, 0.16);
  const sizeVariation = clamp(
    heightRatios.length >= 4 ? (percentile(heightRatios, 0.80) - percentile(heightRatios, 0.20)) * 0.65 : 0.06,
    0.02,
    0.18,
  );
  const relGap = gaps.length >= 2 ? median(gaps) : 0.11;
  const charSpacingHint = Math.round(clamp(0.4 + relGap * 11, 0, 5.5) * 2) / 2;

  // Cursiveness: connected strokes have fewer separate sub-parts per cell & wider connected spans
  const avgParts = activeCells.reduce((s, c) => s + c.parts, 0) / activeCells.length;
  const cursiveness = clamp(1.15 - (avgParts - 1) * 0.32 + Math.abs(slantDeg) * 0.022, 0.1, 0.95);
  const neatness = clamp(1 - baselineWave * 3.4 - sizeVariation * 2.2, 0.2, 0.96);

  // 5. Sample core ink color from darkest interior stroke pixels
  const darkCutoff = percentile(
    activeCells.flatMap(c => {
      const px = Math.round(c.cx), py = Math.round(c.cy);
      return [luma[py * width + px]];
    }),
    0.45,
  ) + 18;
  const inkR = [], inkG = [], inkB = [];
  for (let i = 0; i < n && inkR.length < 2500; i += 2) {
    if (!mask[i] || luma[i] > Math.max(135, darkCutoff)) continue;
    const o = i * 4;
    inkR.push(data[o]);
    inkG.push(data[o + 1]);
    inkB.push(data[o + 2]);
  }
  let rMed = inkR.length ? median(inkR) : 41;
  let gMed = inkG.length ? median(inkG) : 70;
  let bMed = inkB.length ? median(inkB) : 108;
  // Remove paper haze lift from photographed ink so it stays crisp on white/cream stationery
  const minCh = Math.min(rMed, gMed, bMed);
  if (minCh > 52) {
    const pull = (minCh - 36) * 0.72;
    rMed = Math.max(16, rMed - pull);
    gMed = Math.max(16, gMed - pull);
    bMed = Math.max(16, bMed - pull);
  }
  const inkHex = rgbToHex(rMed, gMed, bMed);

  // 6. Score against all handwriting archetypes to pick closest base skeleton + compute exact morph deltas
  const ranked = HANDWRITING_ARCHETYPES.map(arch => {
    const dStroke = (strokeRatio - arch.stroke) / 0.032;
    const dAspect = (aspectRatio - arch.aspect) / 0.11;
    const dSlant = (slantDeg - arch.slant) / 6.5;
    const dCursive = (cursiveness - arch.cursive) / 0.30;
    const dNeat = (neatness - arch.neat) / 0.28;
    const dist = Math.sqrt(dStroke ** 2 * 1.25 + dAspect ** 2 * 1.1 + dSlant ** 2 * 0.9 + dCursive ** 2 * 1.35 + dNeat ** 2 * 1.15);
    const similarity = Math.round(clamp(99 - dist * 14, 62, 99));
    return { ...arch, dist, similarity };
  }).sort((a, b) => a.dist - b.dist);

  const best = ranked[0];
  const stretchX = Math.round(clamp(aspectRatio / best.aspect, 0.78, 1.25) * 100) / 100;
  const residualSlantDeg = clamp(slantDeg - best.slant * 0.35, -16, 16);
  const slantSkew = Math.round(clamp(-Math.tan(residualSlantDeg * Math.PI / 180), -0.28, 0.28) * 1000) / 1000;
  const strokeDelta = Math.round(clamp((strokeRatio - best.stroke) * 9.5, -0.42, 0.95) * 100) / 100;
  const pressureHint = Math.round(clamp(28 + (strokeRatio - 0.072) * 520 + strokeContrast * 16, 12, 88));
  const naturalnessHint = Math.round(clamp(22 + baselineWave * 360 + sizeVariation * 190, 18, 86));

  // Best crop box for clean sample preview strip
  const bestLine = [...lines].sort((a, b) => b.items.length - a.items.length)[0] || { items: activeCells.slice(0, 8) };
  const sampleItems = bestLine.items.slice(0, 12);
  const cropBox = {
    x: Math.max(0, Math.min(...sampleItems.map(c => c.left)) - Math.round(medianH * 0.4)),
    y: Math.max(0, Math.min(...sampleItems.map(c => c.top)) - Math.round(medianH * 0.4)),
  };
  cropBox.w = Math.min(width - cropBox.x, Math.max(...sampleItems.map(c => c.right)) - cropBox.x + Math.round(medianH * 0.8));
  cropBox.h = Math.min(height - cropBox.y, Math.max(...sampleItems.map(c => c.bottom)) - cropBox.y + Math.round(medianH * 0.8));

  const traitsSummary = [
    strokeRatio < 0.072 ? '纤细针管笔触' : strokeRatio > 0.102 ? '饱满浓墨笔触' : '匀称中性笔触',
    slantDeg > 3.5 ? `右倾 ${slantDeg.toFixed(1)}°` : slantDeg < -2.5 ? `左倾 ${Math.abs(slantDeg).toFixed(1)}°` : '字势端正',
    aspectRatio < 0.90 ? '字形修长' : aspectRatio > 1.06 ? '字形扁阔' : '方正舒展',
    neatness > 0.72 ? '行线工整' : '随性灵动',
  ].join(' · ');

  return {
    charCount: activeCells.length,
    lineCount: lines.length,
    baseFontId: best.id,
    baseFontName: best.name,
    similarity: best.similarity,
    alternatives: ranked.slice(0, 4),
    traitsSummary,
    cropBox,
    mask,
    styleProfile: sanitizeStyleProfile({
      stretchX,
      slantSkew,
      slantDeg: Math.round(slantDeg * 10) / 10,
      strokeDelta,
      sizeVariation: Math.round(sizeVariation * 1000) / 1000,
      baselineWave: Math.round(baselineWave * 1000) / 1000,
      charSpacingHint,
      pressureHint,
      naturalnessHint,
      inkHex,
      strokeRatio: Math.round(strokeRatio * 1000) / 1000,
      aspectRatio: Math.round(aspectRatio * 100) / 100,
    }),
  };
}

export async function analyzeHandwritingPhoto(fileOrBitmap, { canvasFactory = defaultCanvas } = {}) {
  const isBitmap = typeof fileOrBitmap?.width === 'number' && typeof fileOrBitmap?.height === 'number';
  const bmp = isBitmap ? fileOrBitmap : await createImageBitmap(fileOrBitmap, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const w = Math.max(48, Math.round(bmp.width * scale));
  const h = Math.max(48, Math.round(bmp.height * scale));
  const canvas = canvasFactory(w, h);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    const analysis = analyzeHandwritingPixels(pixels);

    // Build clean extracted-stroke preview strip (warm cream background + isolated user strokes)
    const { x, y, w: cw, h: ch } = analysis.cropBox;
    const tw = Math.min(520, Math.max(120, cw));
    const th = Math.max(44, Math.round(ch * (tw / Math.max(1, cw))));
    const thumbCanvas = canvasFactory(tw, th);
    let sampleThumb = null;
    try {
      const rawCrop = canvasFactory(Math.max(1, cw), Math.max(1, ch));
      const rCtx = rawCrop.getContext('2d');
      const cropImg = rCtx.createImageData(Math.max(1, cw), Math.max(1, ch));
      for (let row = 0; row < cropImg.height; row++) {
        for (let col = 0; col < cropImg.width; col++) {
          const sx = x + col, sy = y + row;
          const si = (sy * w + sx) * 4, di = (row * cropImg.width + col) * 4;
          if (analysis.mask[sy * w + sx]) {
            cropImg.data[di] = pixels.data[si];
            cropImg.data[di + 1] = pixels.data[si + 1];
            cropImg.data[di + 2] = pixels.data[si + 2];
            cropImg.data[di + 3] = 245;
          } else {
            cropImg.data[di] = 252;
            cropImg.data[di + 1] = 250;
            cropImg.data[di + 2] = 244;
            cropImg.data[di + 3] = 255;
          }
        }
      }
      rCtx.putImageData(cropImg, 0, 0);
      const tCtx = thumbCanvas.getContext('2d');
      tCtx.fillStyle = '#fcfaf4';
      tCtx.fillRect(0, 0, tw, th);
      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = 'high';
      tCtx.drawImage(rawCrop, 0, 0, tw, th);
      rawCrop.width = rawCrop.height = 1;
      if (typeof thumbCanvas.toDataURL === 'function') {
        sampleThumb = thumbCanvas.toDataURL('image/png');
      }
    } finally {
      thumbCanvas.width = thumbCanvas.height = 1;
    }

    const { mask, ...cleanAnalysis } = analysis;
    return { ...cleanAnalysis, sampleThumb };
  } finally {
    canvas.width = canvas.height = 1;
    if (!isBitmap) bmp.close?.();
  }
}

export const HANDWRITING_CLONER_HTML = `
<div class="cloner-studio">
  <span class="eyebrow">AI &amp; BIOMETRIC HANDWRITING CLONER</span>
  <h2 id="modalTitle">上传手写照片 · 转化为你的专属字体</h2>
  <p class="cloner-lead">拍下几行你的真实手写字迹，自动分离纸底与横线，提取笔画粗细、字形方扁、倾斜角度、行线起伏与真实墨色，生成可用于全文及数学公式的网站字体。</p>
  <button type="button" id="clonerDropzone" class="cloner-dropzone">
    <strong>点击选择手写照片，或直接拖入此处</strong>
    <small>支持 JPG · PNG · WebP（建议包含 1～4 行清晰手写字迹）</small>
  </button>
  <input type="file" id="clonerFileInput" accept="image/png,image/jpeg,image/webp" hidden>
  <p id="clonerStatus" class="cloner-status" role="status" hidden></p>
  <div id="clonerResult" class="cloner-result" hidden>
    <div class="cloner-compare">
      <div class="cloner-box">
        <small>① 原稿笔迹特征切片（已滤除背景与格线）</small>
        <img id="clonerSampleImg" alt="提取的原稿手写切片">
        <span id="clonerSummaryBadge" class="cloner-badge"></span>
      </div>
      <div class="cloner-box">
        <small>② 转化后的网站专属手写字体实时试写</small>
        <canvas id="clonerPreviewCanvas" width="520" height="150" aria-label="转化后专属字体实时预览"></canvas>
      </div>
    </div>
    <div class="cloner-controls">
      <div class="cloner-row">
        <label>专属字体名称<input type="text" id="clonerFontName" maxlength="40" value="我的手写体"></label>
        <label>匹配基础骨架<select id="clonerBaseFont"></select></label>
      </div>
      <div class="cloner-sliders">
        <label><span>字形宽窄 <output id="clonerStretchOut">1.00×</output></span><input type="range" id="clonerStretch" min="0.76" max="1.26" step="0.02" value="1"></label>
        <label><span>倾斜角度 <output id="clonerSlantOut">0°</output></span><input type="range" id="clonerSlant" min="-16" max="16" step="0.5" value="0"></label>
        <label><span>笔画粗细 <output id="clonerStrokeOut">标准</output></span><input type="range" id="clonerStroke" min="-0.40" max="0.90" step="0.05" value="0"></label>
      </div>
      <label class="checkbox-row"><input type="checkbox" id="clonerApplyInk" checked>同时应用从原稿提取的真实墨水颜色（<span id="clonerInkHexText">#29466c</span> <i id="clonerInkDot" class="cloner-ink-dot"></i>）与字距节奏</label>
    </div>
    <div class="cloner-actions">
      <button type="button" id="clonerSaveBtn" class="button primary full-width">生成并使用这款专属手写字体 →</button>
    </div>
  </div>
</div>`;

export function mountHandwritingCloner(root, { initialFile = null, sampleText = '', onComplete, onError }) {
  const $ = id => root.querySelector(`#${id}`);
  let active = true, currentAnalysis = null;

  const baseSelect = $('clonerBaseFont');
  for (const arch of HANDWRITING_ARCHETYPES) {
    const f = BUILTIN_FONTS.find(item => item.id === arch.id);
    if (!f) continue;
    const opt = document.createElement('option');
    opt.value = f.id;
    opt.textContent = `${f.name}（${f.originalName}）`;
    baseSelect.append(opt);
  }

  const renderLivePreview = async () => {
    if (!active || !currentAnalysis) return;
    const baseId = baseSelect.value || currentAnalysis.baseFontId;
    const stretchX = Number($('clonerStretch').value) || 1;
    const slantDeg = Number($('clonerSlant').value) || 0;
    const strokeDelta = Number($('clonerStroke').value) || 0;
    const slantSkew = -Math.tan(slantDeg * Math.PI / 180);
    $('clonerStretchOut').textContent = `${stretchX.toFixed(2)}×`;
    $('clonerSlantOut').textContent = `${slantDeg > 0 ? '+' : ''}${slantDeg.toFixed(1)}°`;
    $('clonerStrokeOut').textContent = strokeDelta > 0.08 ? `加粗 +${strokeDelta.toFixed(2)}` : strokeDelta < -0.08 ? `纤细 ${strokeDelta.toFixed(2)}` : '贴合原稿';

    const previewLines = [
      (sampleText || '').trim().split(/\r?\n/).find(Boolean)?.slice(0, 18) || '见字如面，这是从照片提取的你的字迹。',
      '函数导数：f\'(x) = 2x + cos x，x = 1, 2, 3',
    ];
    try {
      await loadFont(baseId, previewLines.join(''));
    } catch { /* fallback renders safely */ }
    if (!active) return;

    const canvas = $('clonerPreviewCanvas');
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fcfaf4';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(165, 82, 75, 0.28)';
    ctx.lineWidth = 1;
    for (const ry of [58, 108]) {
      ctx.beginPath(); ctx.moveTo(16, ry); ctx.lineTo(w - 16, ry); ctx.stroke();
    }
    const ink = $('clonerApplyInk').checked ? currentAnalysis.styleProfile.inkHex : '#29466c';
    const family = FONTS[baseId] || FONTS.like;
    const wave = currentAnalysis.styleProfile.baselineWave || 0.04;
    const sizeVar = currentAnalysis.styleProfile.sizeVariation || 0.05;

    previewLines.forEach((line, rowIdx) => {
      let x = 22;
      const baseY = rowIdx === 0 ? 48 : 98;
      Array.from(line).forEach((ch, idx) => {
        const sRand = Math.sin(idx * 17.3 + rowIdx * 5.1);
        const yRand = Math.cos(idx * 23.7 + rowIdx * 9.3);
        const fSize = 24 * (1 + sRand * sizeVar * 0.55);
        ctx.save();
        ctx.font = `${fSize}px ${fontStack(family)}`;
        const adv = ctx.measureText(ch).width * stretchX + (currentAnalysis.styleProfile.charSpacingHint ?? 1.5);
        if (x + adv > w - 18) { ctx.restore(); return; }
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.92;
        ctx.translate(x, baseY + yRand * wave * 22);
        ctx.transform(stretchX, 0, slantSkew, 1, 0, 0);
        const penP = Math.max(0, 0.22 + strokeDelta * 0.65);
        drawPenText(ctx, ch, penP, idx * 131 + rowIdx * 977 + 17);
        ctx.restore();
        x += adv;
      });
    });
  };

  const refineWithDeepSeekMemory = async (sampleDataUrl, targetAnalysis) => {
    if (!sampleDataUrl || !sampleDataUrl.startsWith('data:image/png;base64,')) return;
    const r = await fetch('/api/ai/calibrate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'handwriting', image: sampleDataUrl }),
    });
    if (!r.ok || !active || currentAnalysis !== targetAnalysis) return;
    const cal = await r.json();
    if (!cal || !active || currentAnalysis !== targetAnalysis) return;
    const blendedStretch = Math.round(clamp(targetAnalysis.styleProfile.stretchX * 0.65 + cal.stretchX * 0.35, 0.78, 1.24) * 100) / 100;
    const blendedSlant = Math.round(clamp(targetAnalysis.styleProfile.slantDeg * 0.65 + cal.slantDeg * 0.35, -16, 16) * 2) / 2;
    const blendedStroke = Math.round(clamp(targetAnalysis.styleProfile.strokeDelta * 0.70 + cal.strokeDelta * 0.30, -0.40, 0.90) * 20) / 20;
    targetAnalysis.styleProfile = sanitizeStyleProfile({
      ...targetAnalysis.styleProfile,
      stretchX: blendedStretch,
      slantDeg: blendedSlant,
      slantSkew: Math.round(clamp(-Math.tan(blendedSlant * Math.PI / 180), -0.30, 0.30) * 1000) / 1000,
      strokeDelta: blendedStroke,
      inkHex: cal.inkHex || targetAnalysis.styleProfile.inkHex,
    });
    $('clonerStretch').value = String(blendedStretch);
    $('clonerSlant').value = String(blendedSlant);
    $('clonerStroke').value = String(blendedStroke);
    $('clonerInkHexText').textContent = targetAnalysis.styleProfile.inkHex;
    $('clonerInkDot').style.background = targetAnalysis.styleProfile.inkHex;
    if (cal.summary) {
      $('clonerSummaryBadge').textContent = `DeepSeek 记忆库润色完成 · ${cal.summary}`;
    }
    await renderLivePreview();
  };

  const handleFile = async file => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      onError('请上传 JPG、PNG 或 WebP 格式的手写照片。');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onError('手写照片最大支持 15 MB。');
      return;
    }
    const status = $('clonerStatus');
    status.hidden = false;
    status.textContent = '正在分离纸面背景、滤除横线并分析笔画粗细、倾角与字形比例…';
    try {
      const analysis = await analyzeHandwritingPhoto(file);
      if (!active) return;
      currentAnalysis = analysis;
      const cleanBaseName = file.name.replace(/\.[^.]+$/, '').slice(0, 18) || '我的手写体';
      $('clonerFontName').value = `我的字迹 · ${cleanBaseName}`;
      baseSelect.value = analysis.baseFontId;
      $('clonerStretch').value = String(analysis.styleProfile.stretchX);
      $('clonerSlant').value = String(analysis.styleProfile.slantDeg);
      $('clonerStroke').value = String(analysis.styleProfile.strokeDelta);
      $('clonerInkHexText').textContent = analysis.styleProfile.inkHex;
      $('clonerInkDot').style.background = analysis.styleProfile.inkHex;
      if (analysis.sampleThumb) {
        $('clonerSampleImg').src = analysis.sampleThumb;
        $('clonerSampleImg').hidden = false;
      } else {
        $('clonerSampleImg').hidden = true;
      }
      $('clonerSummaryBadge').textContent = `已识别 ${analysis.charCount} 处字迹样本 · 骨架匹配度 ${analysis.similarity}% · ${analysis.traitsSummary}`;
      status.hidden = true;
      $('clonerResult').hidden = false;
      await renderLivePreview();
      refineWithDeepSeekMemory(analysis.sampleThumb, analysis).catch(() => {});
    } catch (err) {
      status.textContent = err.message || '字迹分析未完成，请换一张更清晰的手写照片。';
      onError(err.message || '字迹分析失败');
    }
  };

  $('clonerDropzone').addEventListener('click', () => $('clonerFileInput').click());
  $('clonerFileInput').addEventListener('change', e => handleFile(e.target.files?.[0]));
  for (const ev of ['dragenter', 'dragover']) {
    $('clonerDropzone').addEventListener(ev, e => { e.preventDefault(); $('clonerDropzone').classList.add('dragover'); });
  }
  for (const ev of ['dragleave', 'drop']) {
    $('clonerDropzone').addEventListener(ev, e => { e.preventDefault(); $('clonerDropzone').classList.remove('dragover'); });
  }
  $('clonerDropzone').addEventListener('drop', e => handleFile(e.dataTransfer?.files?.[0]));

  for (const id of ['clonerBaseFont', 'clonerStretch', 'clonerSlant', 'clonerStroke', 'clonerApplyInk']) {
    $(id).addEventListener('input', renderLivePreview);
    $(id).addEventListener('change', renderLivePreview);
  }

  $('clonerSaveBtn').addEventListener('click', async () => {
    if (!currentAnalysis) return;
    const btn = $('clonerSaveBtn');
    btn.disabled = true;
    btn.textContent = '正在生成并保存专属字体…';
    try {
      const baseFontId = baseSelect.value || currentAnalysis.baseFontId;
      const stretchX = Number($('clonerStretch').value) || 1;
      const slantDeg = Number($('clonerSlant').value) || 0;
      const strokeDelta = Number($('clonerStroke').value) || 0;
      const slantSkew = Math.round(clamp(-Math.tan(slantDeg * Math.PI / 180), -0.32, 0.32) * 1000) / 1000;
      const profile = sanitizeStyleProfile({
        ...currentAnalysis.styleProfile,
        stretchX,
        slantDeg,
        slantSkew,
        strokeDelta,
      });
      const rawSeed = `${Date.now()}:${baseFontId}:${JSON.stringify(profile)}`;
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawSeed)));
      const id = 'clone_' + [...digest.slice(0, 10)].map(b => b.toString(16).padStart(2, '0')).join('');
      const name = $('clonerFontName').value.trim() || '我的专属字迹';
      const savedFont = await saveClonedFont({
        id,
        name,
        baseFontId,
        styleProfile: profile,
        sampleThumb: currentAnalysis.sampleThumb,
        description: `手写照片提取 · ${currentAnalysis.traitsSummary}`,
      });
      onComplete({
        font: savedFont,
        applyCompanionSettings: $('clonerApplyInk').checked,
        companionPatch: $('clonerApplyInk').checked
          ? {
              ink: profile.inkHex,
              charSpacing: profile.charSpacingHint,
              pressure: profile.pressureHint,
              naturalness: profile.naturalnessHint,
              humanize: true,
            }
          : {},
      });
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '生成并使用这款专属手写字体 →';
      onError(err.message || '保存专属字体失败');
    }
  });

  if (initialFile) handleFile(initialFile);
  return { close() { active = false; } };
}
