import { detectGridPixels } from './paper-grid.mjs?v=20261123-font22';
import { createPaperCanvas } from './paper-scene.mjs?v=20261214-real12';
import { HANDWRITING_TRAINING_MEMORY } from './handwriting-memory.mjs?v=20261207-real3';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const median = list => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function defaultCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function isIdentityQuad(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) return true;
  const ref = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  return corners.every((c, i) => Math.hypot(c.x - ref[i].x, c.y - ref[i].y) < 0.012);
}

function solveLinear8(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-11) return null;
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= 8; j++) M[col][j] /= div;
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= 8; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map(row => row[8]);
}

export function computeQuadHomography(corners, targetW = 1, targetH = 1) {
  const src = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const dst = corners.map(c => [c.x * targetW, c.y * targetH]);
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = src[i], [x, y] = dst[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  const h = solveLinear8(A, b);
  return h ? [...h, 1] : [targetW, 0, 0, 0, targetH, 0, 0, 0, 1];
}

export function projectQuadPoint(H, u, v) {
  const denom = H[6] * u + H[7] * v + H[8] || 1e-9;
  return {
    x: (H[0] * u + H[1] * v + H[2]) / denom,
    y: (H[3] * u + H[4] * v + H[5]) / denom,
  };
}

function fitQuadratic(pts) {
  if (!pts.length) return [0, 0, 0];
  if (pts.length === 1) return [pts[0].y, 0, 0];
  if (pts.length === 2) {
    const b = (pts[1].y - pts[0].y) / Math.max(1e-6, pts[1].u - pts[0].u);
    return [pts[0].y - b * pts[0].u, b, 0];
  }
  const uMin = Math.min(...pts.map(p => p.u)), uMax = Math.max(...pts.map(p => p.u));
  const uSpan = uMax - uMin;
  // Center around u = 0.5 with curvature regularization + 2-pass Huber IRLS
  // so partial strip chains or single-strip watermark outliers NEVER explode into right-edge banana hooks!
  const solveWeighted = weights => {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, sy = 0, suy = 0, su2y = 0;
    for (let i = 0; i < pts.length; i++) {
      const { u, y } = pts[i], w = weights[i];
      const du = u - 0.5, du2 = du * du;
      s0 += w; s1 += w * du; s2 += w * du2; s3 += w * du2 * du; s4 += w * du2 * du2;
      sy += w * y; suy += w * du * y; su2y += w * du2 * y;
    }
    s4 += (uSpan < 0.46 ? 0.0055 : 0.0006) * s0;
    const M = [
      [s0, s1, s2, sy],
      [s1, s2, s3, suy],
      [s2, s3, s4, su2y],
    ];
    for (let col = 0; col < 3; col++) {
      let piv = col;
      for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (Math.abs(M[piv][col]) < 1e-9) {
        const mU = pts.reduce((acc, p, idx) => acc + weights[idx] * p.u, 0) / Math.max(1e-6, s0);
        const mY = sy / Math.max(1e-6, s0);
        const b = pts.reduce((acc, p, idx) => acc + weights[idx] * (p.u - mU) * (p.y - mY), 0) /
          Math.max(1e-6, pts.reduce((acc, p, idx) => acc + weights[idx] * (p.u - mU) ** 2, 0));
        return [mY - b * mU, b, 0];
      }
      if (piv !== col) [M[col], M[piv]] = [M[piv], M[col]];
      const d = M[col][col];
      for (let j = col; j <= 3; j++) M[col][j] /= d;
      for (let r = 0; r < 3; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let j = col; j <= 3; j++) M[r][j] -= f * M[col][j];
      }
    }
    const a0 = M[0][3], b0 = M[1][3], c0 = M[2][3];
    return [a0 - 0.5 * b0 + 0.25 * c0, b0 - c0, c0];
  };

  let wCur = pts.map(p => Math.max(1e-4, p.w ?? 1));
  let coeffs = solveWeighted(wCur);
  for (let iter = 0; iter < 2; iter++) {
    wCur = pts.map(p => {
      const baseW = Math.max(1e-4, p.w ?? 1);
      const err = Math.abs(p.y - (coeffs[0] + coeffs[1] * p.u + coeffs[2] * p.u * p.u));
      return baseW / Math.max(1, err / 2.4);
    });
    coeffs = solveWeighted(wCur);
  }
  return coeffs;
}

const evalQuad = ([a, b, c], u) => a + b * u + c * u * u;

// Robust Theil-Sen median-slope line fit `v(t) = a + b * t` (immune to outliers/watermarks)
function fitRobustLine(points) {
  if (!points.length) return [0, 0];
  if (points.length === 1) return [points[0][1], 0];
  const slopes = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dt = points[j][0] - points[i][0];
      if (Math.abs(dt) > 1e-5) slopes.push((points[j][1] - points[i][1]) / dt);
    }
  }
  const b = slopes.length ? median(slopes) : 0;
  const a = median(points.map(([t, v]) => v - b * t));
  return [a, b];
}

/**
 * Pure-JS shadow-tolerant paper corner detector when all 4 paper edges are visible on a desk.
 * Safely returns `full-frame` when paper touches image borders (close-up shots).
 */
export function detectPaperQuadFallback({ width, height, data }) {
  const n = width * height;
  const luma = new Uint8Array(n);
  const mask = new Uint8Array(n);
  let borderSum = 0, borderCount = 0, centerSum = 0, centerCount = 0;
  let bR = 0, bG = 0, bB = 0, cR = 0, cG = 0, cB = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      luma[y * width + x] = v;
      const rgbSum = Math.max(1, r + g + b);
      if (x < width * 0.04 || x > width * 0.96 || y < height * 0.04 || y > height * 0.96) {
        borderSum += v; borderCount++;
        bR += r / rgbSum; bG += g / rgbSum; bB += b / rgbSum;
      } else if (x > width * 0.28 && x < width * 0.72 && y > height * 0.28 && y < height * 0.72) {
        centerSum += v; centerCount++;
        cR += r / rgbSum; cG += g / rgbSum; cB += b / rgbSum;
      }
    }
  }

  const borderMean = borderSum / Math.max(1, borderCount);
  const centerMean = centerSum / Math.max(1, centerCount);
  bR /= Math.max(1, borderCount); bG /= Math.max(1, borderCount); bB /= Math.max(1, borderCount);
  cR /= Math.max(1, centerCount); cG /= Math.max(1, centerCount); cB /= Math.max(1, centerCount);
  const deskChromaSep = Math.abs(cR - bR) + Math.abs(cG - bG) + Math.abs(cB - bB);

  if (centerMean - borderMean < 18 && deskChromaSep < 0.05) {
    return {
      corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      confidence: 0.9,
      status: 'full-frame',
    };
  }

  const thresh = borderMean + (centerMean - borderMean) * 0.44;
  const shadowFloor = Math.max(28, centerMean * 0.34);

  for (let i = 0; i < n; i++) {
    const v = luma[i];
    if (v >= thresh) {
      mask[i] = 1;
      continue;
    }
    if (deskChromaSep >= 0.045 && v >= shadowFloor) {
      const o = i * 4;
      const s = Math.max(1, data[o] + data[o + 1] + data[o + 2]);
      const nr = data[o] / s, ng = data[o + 1] / s, nb = data[o + 2] / s;
      const distCenter = Math.abs(nr - cR) + Math.abs(ng - cG) + Math.abs(nb - cB);
      const distBorder = Math.abs(nr - bR) + Math.abs(ng - bG) + Math.abs(nb - bB);
      if (distCenter < distBorder * 0.58 && distCenter < 0.075) mask[i] = 1;
    }
  }

  const scores = [-Infinity, -Infinity, -Infinity, -Infinity];
  const pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const step = Math.max(1, Math.floor(Math.min(width, height) / 240));
  for (let y = step; y < height - step; y += step) {
    for (let x = step; x < width - step; x += step) {
      if (!mask[y * width + x]) continue;
      if (!mask[(y - step) * width + x] || !mask[(y + step) * width + x]) continue;
      if (!mask[y * width + x - step] || !mask[y * width + x + step]) continue;
      const nx = x / width, ny = y / height;
      const s0 = -nx - ny, s1 = nx - ny, s2 = nx + ny, s3 = -nx + ny;
      if (s0 > scores[0]) { scores[0] = s0; pts[0] = { x: nx, y: ny }; }
      if (s1 > scores[1]) { scores[1] = s1; pts[1] = { x: nx, y: ny }; }
      if (s2 > scores[2]) { scores[2] = s2; pts[2] = { x: nx, y: ny }; }
      if (s3 > scores[3]) { scores[3] = s3; pts[3] = { x: nx, y: ny }; }
    }
  }

  const diagDx = (pts[0].x + pts[2].x) - (pts[1].x + pts[3].x);
  const diagDy = (pts[0].y + pts[2].y) - (pts[1].y + pts[3].y);
  if (Math.hypot(diagDx, diagDy) > 0.12) {
    const cornerDist = [
      pts[0].x + pts[0].y,
      (1 - pts[1].x) + pts[1].y,
      (1 - pts[2].x) + (1 - pts[2].y),
      pts[3].x + (1 - pts[3].y),
    ];
    let worst = 0;
    for (let k = 1; k < 4; k++) if (cornerDist[k] > cornerDist[worst]) worst = k;
    const prev = pts[(worst + 3) % 4], next = pts[(worst + 1) % 4], opp = pts[(worst + 2) % 4];
    pts[worst] = {
      x: clamp(prev.x + next.x - opp.x, 0.005, 0.995),
      y: clamp(prev.y + next.y - opp.y, 0.005, 0.995),
    };
  }

  const polyArea = Math.abs(
    pts.reduce((sum, p, i) => {
      const q = pts[(i + 1) % 4];
      return sum + p.x * q.y - q.x * p.y;
    }, 0) / 2,
  );
  if (polyArea < 0.22 || polyArea > 0.965) {
    return {
      corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      confidence: 0.85,
      status: 'full-frame',
    };
  }
  return { corners: pts, confidence: 0.86, status: 'detected' };
}

function ruleDropAt(data, width, height, x, y, radius) {
  const iy = clamp(Math.round(y), radius, height - 1 - radius);
  const ix = clamp(Math.round(x), 0, width - 1);
  const cOff = (iy * width + ix) * 4;
  const uOff = ((iy - radius) * width + ix) * 4;
  const dOff = ((iy + radius) * width + ix) * 4;
  const dr = (data[uOff] + data[dOff]) * 0.5 - data[cOff];
  const dg = (data[uOff + 1] + data[dOff + 1]) * 0.5 - data[cOff + 1];
  const db = (data[uOff + 2] + data[dOff + 2]) * 0.5 - data[cOff + 2];
  const redTint = Math.max(0, Math.max(dg, db) - dr);
  const blueTint = Math.max(0, dr - db);
  return Math.max(0, dr, dg, db) + 0.28 * Math.max(redTint, blueTint);
}

/**
 * 2D Curvilinear Ruled-Paper Detector with Solid-vs-Dashed Separation & Perspective Endpoint Tracking!
 * Accurately handles:
 *  - University stationery pads (`山东理工大学` etc.) with alternating SOLID + DASHED lines, top/bottom double rules, and `装订线`!
 *  - Close-up phone photos with keystone perspective fan (top lines tilting one way, bottom lines tilting the other) and spine curvature!
 *  - Standard student B5/A4 notebooks under shadows or uneven indoor lighting!
 */
export function detectRuledPaperPixels({ width, height, data }) {
  if (!width || !height || width < 80 || height < 80 || data?.length !== width * height * 4) return null;

  const radius = clamp(Math.round(height / 185), 2, 8);

  // Detect open-book vertical spine crease / facing-page gutter on left `[0.04..0.23]` or right `[0.77..0.96]`
  // (e.g. open diary spreads like `平安日记` where the adjacent facing page is visible on one side!)
  let pageMinU = 0.01, pageMaxU = 0.99;
  const gutterSpan = Math.max(10, Math.round(width * 0.028));
  let midPaperLumSum = 0, midPaperCnt = 0;
  for (let y = Math.round(height * 0.24); y < Math.round(height * 0.78); y += 12) {
    for (let x = Math.round(width * 0.35); x < Math.round(width * 0.65); x += 12) {
      const o = (y * width + x) * 4;
      midPaperLumSum += 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      midPaperCnt++;
    }
  }
  const refMidPaperLum = midPaperLumSum / Math.max(1, midPaperCnt);

  const findVerticalGutter = (xStart, xEnd) => {
    let bestX = -1, bestScore = 0;
    const y0 = Math.round(height * 0.18), y1 = Math.round(height * 0.86);
    for (let x = xStart; x <= xEnd; x++) {
      if (x - gutterSpan < 3 || x + gutterSpan >= width - 3) continue;
      let darkValley = 0, redLineHits = 0, lFlankSum = 0, rFlankSum = 0, cSum = 0, total = 0;
      for (let y = y0; y < y1; y += 5) {
        let minCLum = 255, maxRed = 0;
        for (let dx = -1; dx <= 1; dx++) {
          const cO = (y * width + (x + dx)) * 4;
          const lum = 0.299 * data[cO] + 0.587 * data[cO + 1] + 0.114 * data[cO + 2];
          if (lum < minCLum) minCLum = lum;
          const red = data[cO] - (data[cO + 1] + data[cO + 2]) * 0.5;
          if (red > maxRed) maxRed = red;
        }
        const lO1 = (y * width + (x - gutterSpan)) * 4;
        const lO2 = (y * width + (x - Math.max(4, gutterSpan >> 1))) * 4;
        const rO1 = (y * width + (x + gutterSpan)) * 4;
        const rO2 = (y * width + (x + Math.max(4, gutterSpan >> 1))) * 4;
        const lLum = Math.max(
          0.299 * data[lO1] + 0.587 * data[lO1 + 1] + 0.114 * data[lO1 + 2],
          0.299 * data[lO2] + 0.587 * data[lO2 + 1] + 0.114 * data[lO2 + 2],
        );
        const rLum = Math.max(
          0.299 * data[rO1] + 0.587 * data[rO1 + 1] + 0.114 * data[rO1 + 2],
          0.299 * data[rO2] + 0.587 * data[rO2 + 1] + 0.114 * data[rO2 + 2],
        );
        lFlankSum += lLum;
        rFlankSum += rLum;
        cSum += minCLum;
        if (maxRed > 16) redLineHits++;
        if (lLum - minCLum > 7.0 && rLum - minCLum > 7.0) darkValley++;
        total++;
      }
      if (!total) continue;
      const meanL = lFlankSum / total, meanR = rFlankSum / total, meanC = cSum / total;
      // Both flanks of an open-book spine must be bright paper (not dark wooden desk!), and crease must not be a red dashed `装订线`
      if (meanL < refMidPaperLum * 0.72 || meanR < refMidPaperLum * 0.72) continue;
      if (redLineHits / total > 0.25) continue;
      const valleyRatio = darkValley / total;
      const depth = Math.min(meanL - meanC, meanR - meanC);
      if (valleyRatio >= 0.52 && depth >= 6.5) {
        const score = valleyRatio * depth;
        if (score > bestScore) {
          bestScore = score;
          bestX = x;
        }
      }
    }
    return bestX;
  };
  const leftGutterPx = findVerticalGutter(Math.round(width * 0.04), Math.round(width * 0.23));
  if (leftGutterPx > 0) pageMinU = clamp((leftGutterPx + gutterSpan * 0.45) / width, 0.05, 0.26);
  const rightGutterPx = findVerticalGutter(Math.round(width * 0.77), Math.round(width * 0.96));
  if (rightGutterPx > 0) pageMaxU = clamp((rightGutterPx - gutterSpan * 0.45) / width, 0.74, 0.95);

  const stripCount = 8;
  const xMin = Math.round(width * Math.max(0.16, pageMinU + 0.04));
  const xMax = Math.round(width * Math.min(0.84, pageMaxU - 0.04));
  const stripW = Math.max(6, Math.floor((xMax - xMin) / stripCount));
  const stripCentersU = [];
  const stripPeaks = [];
  const maxRuleThickness = Math.max(9, Math.round(height * 0.022));
  const minPeakSep = Math.max(4, Math.round(height / 96));

  for (let s = 0; s < stripCount; s++) {
    const sx0 = xMin + s * stripW;
    const sx1 = s === stripCount - 1 ? xMax : sx0 + stripW;
    stripCentersU.push(((sx0 + sx1) * 0.5) / width);

    const rawSig = new Float64Array(height);
    for (let y = radius + 2; y < height - radius - 2; y++) {
      let sum = 0, cnt = 0, hitCnt = 0;
      for (let x = sx0; x < sx1; x += 2) {
        const d = Math.min(34, ruleDropAt(data, width, height, x, y, radius));
        sum += d;
        if (d >= 1.15) hitCnt++;
        cnt++;
      }
      const meanD = sum / Math.max(1, cnt);
      const unif = hitCnt / Math.max(1, cnt);
      rawSig[y] = meanD * (0.50 + 0.50 * unif);
    }
    const sm = new Float64Array(height);
    for (let y = 2; y < height - 2; y++) {
      sm[y] = (rawSig[y - 1] + rawSig[y] * 2 + rawSig[y + 1]) * 0.25;
    }
    // Estimate paper baseline & noise strictly inside the interior writing zone `[0.18*H .. 0.86*H]`
    // so dark header illustrations/seals or jet-black bottom border lines NEVER blind faint gray diary rules!
    const midStart = Math.round(height * 0.18), midEnd = Math.round(height * 0.86);
    const midVals = [];
    for (let y = midStart; y < midEnd; y++) midVals.push(sm[y]);
    midVals.sort((a, b) => a - b);
    const floor = midVals[Math.floor(midVals.length * 0.45)] || 0;
    const noise72 = midVals[Math.floor(midVals.length * 0.72)] || floor;
    const thresh = floor + clamp(Math.max(0.95, (noise72 - floor) * 2.25), 0.95, 5.2);

    const rawPks = [];
    const edgeGuardY = Math.max(6, Math.round(height * 0.016));
    let st = -1;
    for (let y = edgeGuardY; y <= height - edgeGuardY; y++) {
      if (y < height - edgeGuardY && sm[y] >= thresh) {
        if (st < 0) st = y;
        continue;
      }
      if (st < 0) continue;
      const thick = y - st;
      if (thick <= maxRuleThickness) {
        let wSum = 0, ySum = 0, maxW = 0;
        for (let k = st; k < y; k++) {
          const w = sm[k] - floor;
          wSum += w; ySum += k * w;
          if (w > maxW) maxW = w;
        }
        if (wSum > 0) rawPks.push({ y: ySum / wSum, weight: maxW, topY: st, botY: y - 1, used: false });
      }
      st = -1;
    }
    // Non-maximum suppression & cap to top 58 strongest thin peaks per strip so faint paper grain never floods chaining
    rawPks.sort((a, b) => b.weight - a.weight);
    const pks = [];
    for (const pk of rawPks) {
      if (pks.some(existing => Math.abs(existing.y - pk.y) < minPeakSep)) continue;
      pks.push(pk);
      if (pks.length >= 58) break;
    }
    pks.sort((a, b) => a.y - b.y);
    stripPeaks.push(pks);
  }

  // Chain peaks across the 8 vertical strips to trace curved / perspective-tilted lines!
  const maxStepY = Math.max(5, height * 0.019);
  const candidateCurves = [];
  for (const seedStrip of [3, 4, 2, 5]) {
    for (const seedPk of stripPeaks[seedStrip]) {
      if (seedPk.used) continue;
      const chain = [{ s: seedStrip, u: stripCentersU[seedStrip], pk: seedPk }];
      // Walk left
      let curY = seedPk.y, misses = 0;
      for (let s = seedStrip - 1; s >= 0; s--) {
        let best = null, bestDist = maxStepY * (1 + misses * 0.65);
        for (const pk of stripPeaks[s]) {
          if (pk.used) continue;
          const d = Math.abs(pk.y - curY);
          if (d <= bestDist) { bestDist = d; best = pk; }
        }
        if (best) {
          chain.push({ s, u: stripCentersU[s], pk: best });
          curY = best.y; misses = 0;
        } else if (++misses > 2) break;
      }
      // Walk right
      curY = seedPk.y; misses = 0;
      for (let s = seedStrip + 1; s < stripCount; s++) {
        let best = null, bestDist = maxStepY * (1 + misses * 0.65);
        for (const pk of stripPeaks[s]) {
          if (pk.used) continue;
          const d = Math.abs(pk.y - curY);
          if (d <= bestDist) { bestDist = d; best = pk; }
        }
        if (best) {
          chain.push({ s, u: stripCentersU[s], pk: best });
          curY = best.y; misses = 0;
        } else if (++misses > 2) break;
      }

      if (chain.length >= 5) {
        for (const item of chain) item.pk.used = true;
        const coeffs = fitQuadratic(chain.map(it => ({ u: it.u, y: it.pk.y, w: it.pk.weight })));
        const midY = evalQuad(coeffs, 0.5);
        const avgWeight = chain.reduce((a, it) => a + it.pk.weight, 0) / chain.length;
        const avgThick = chain.reduce((a, it) => a + (it.pk.botY - it.pk.topY + 1), 0) / chain.length;
        candidateCurves.push({ coeffs, midY, avgWeight, avgThick, support: chain.length });
      }
    }
  }

  candidateCurves.sort((a, b) => a.midY - b.midY);
  // Merge double-border rules (e.g., top/bottom double red lines `<= height * 0.011` apart) into 1 structural rule!
  const mergedCurves = [];
  const doubleGapPx = Math.max(4.5, height * 0.011);
  for (const c of candidateCurves) {
    const prev = mergedCurves.at(-1);
    if (prev && c.midY - prev.midY <= doubleGapPx) {
      // Keep track of upper & lower components so top border uses inner-bottom and bottom border uses inner-top!
      prev.lowerTwinCoeffs = c.coeffs;
      prev.isDouble = true;
      prev.avgWeight = Math.max(prev.avgWeight, c.avgWeight) * 1.15;
      prev.midY = (prev.midY + c.midY) * 0.5;
    } else {
      mergedCurves.push({ ...c, upperTwinCoeffs: c.coeffs, lowerTwinCoeffs: c.coeffs, isDouble: false });
    }
  }

  if (mergedCurves.length < 5) return null;

  // Measure Solid vs Dashed signature along each curve across active page interior
  const xProbe0 = Math.round(width * Math.max(0.18, pageMinU + 0.05));
  const xProbe1 = Math.round(width * Math.min(0.82, pageMaxU - 0.05));
  const probeLen = Math.max(20, xProbe1 - xProbe0);
  const medianCurveStrength = median(mergedCurves.map(c => c.avgWeight));
  const pixThresh = Math.max(1.05, medianCurveStrength * 0.34);

  for (const curve of mergedCurves) {
    const hits = new Uint8Array(probeLen);
    let dropSum = 0;
    for (let i = 0; i < probeLen; i++) {
      const x = xProbe0 + i;
      const yc = evalQuad(curve.coeffs, x / width);
      const d0 = ruleDropAt(data, width, height, x, yc, radius);
      const d1 = ruleDropAt(data, width, height, x, yc - 1, radius);
      const d2 = ruleDropAt(data, width, height, x, yc + 1, radius);
      const bestD = Math.max(d0, d1, d2);
      dropSum += bestD;
      if (bestD >= pixThresh) hits[i] = 1;
    }
    // Close 1-2px sensor noise gaps before counting true dash transitions
    const closed = new Uint8Array(probeLen);
    let onCount = 0;
    for (let i = 0; i < probeLen; i++) {
      const v = hits[i] || (i > 0 && i + 1 < probeLen && hits[i - 1] && hits[i + 1]) ? 1 : 0;
      closed[i] = v;
      onCount += v;
    }
    let transitions = 0;
    for (let i = 1; i < probeLen; i++) {
      if (closed[i] !== closed[i - 1]) transitions++;
    }
    curve.continuity = onCount / probeLen;
    curve.transitionsPer100 = (transitions / probeLen) * 100;
    curve.meanDrop = dropSum / probeLen;
    curve.solidScore = curve.continuity * curve.meanDrop / (1 + curve.transitionsPer100 * 0.28);
  }

  // Fit periodic lattice on `mergedCurves` using bidirectional adaptive step-chaining
  // Never synthesize fractional harmonic pitches (`4/3 P` or `3/2 P`), preventing Moiré row-count drift (`24` bands counted as `20`!)
  function fitPeriodicLattice(list, minCells = 5, maxCells = 68) {
    if (list.length < minCells + 1) return null;
    const minP = Math.max(9, height / 76), maxP = height / 5.5;
    const pitchBins = new Map();
    const addCandPitch = (p, weight) => {
      if (p < minP || p > maxP) return;
      const bin = Math.round(Math.log(p) * 44);
      const cur = pitchBins.get(bin) || { wSum: 0, pSum: 0 };
      cur.wSum += weight;
      cur.pSum += p * weight;
      pitchBins.set(bin, cur);
    };
    for (let i = 0; i < list.length - 1; i++) {
      const g1 = list[i + 1].midY - list[i].midY;
      addCandPitch(g1, (list[i].avgWeight + list[i + 1].avgWeight) * 0.5);
      if (i + 2 < list.length) {
        const g2 = list[i + 2].midY - list[i].midY;
        // Support bridging 1 missed line (`g2 / 2`) or jumping across alternating dashed+solid pairs (`g2`)
        addCandPitch(g2 * 0.5, (list[i].avgWeight + list[i + 2].avgWeight) * 0.22);
        addCandPitch(g2, (list[i].avgWeight + list[i + 2].avgWeight) * 0.26);
      }
    }
    const topP = [...pitchBins.values()]
      .sort((a, b) => b.wSum - a.wSum)
      .slice(0, 12)
      .map(b => b.pSum / Math.max(1e-6, b.wSum));

    let best = null;
    for (const pitch of topP) {
      for (let aIdx = 0; aIdx < list.length; aIdx++) {
        const anchor = list[aIdx];
        const hits = new Map([[0, anchor]]);

        // Walk downward from anchor (`dir = +1`) and upward from anchor (`dir = -1`)
        for (const dir of [1, -1]) {
          let curIdx = 0, curY = anchor.midY, localP = pitch;
          let i = aIdx + dir;
          while (i >= 0 && i < list.length) {
            // First look strictly for a direct 1-step neighbor (`step === 1`) within ±17.5% of localP;
            // only fall back to bridging a single missing line (`step === 2`) if NO 1-step neighbor exists!
            let bestCand = null, bestStep = 0, bestErr = Infinity, bestNextI = -1;
            const tol1 = Math.max(2.5, localP * 0.175);
            for (let j = i; j >= 0 && j < list.length; j += dir) {
              const dy = (list[j].midY - curY) * dir;
              if (dy < localP - tol1) continue;
              if (dy > localP + tol1) break;
              const err = Math.abs(dy - localP);
              const effErr = (err + 0.4) /
                (0.60 + 0.40 * Math.min(2.2, list[j].solidScore / Math.max(0.5, anchor.solidScore)));
              if (effErr < bestErr) {
                bestErr = effErr;
                bestCand = list[j];
                bestStep = 1;
                bestNextI = j;
              }
            }
            if (!bestCand) {
              const tol2 = Math.max(3.4, localP * 0.23);
              for (let j = i; j >= 0 && j < list.length; j += dir) {
                const dy = (list[j].midY - curY) * dir;
                if (dy < 2 * localP - tol2) continue;
                if (dy > 2 * localP + tol2) break;
                const err = Math.abs(dy - 2 * localP);
                const effErr = (err + 0.8) /
                  (0.60 + 0.40 * Math.min(2.2, list[j].solidScore / Math.max(0.5, anchor.solidScore)));
                if (effErr < bestErr) {
                  bestErr = effErr;
                  bestCand = list[j];
                  bestStep = 2;
                  bestNextI = j;
                }
              }
            }
            if (!bestCand) break;
            const nextIdx = curIdx + dir * bestStep;
            const stepPitch = ((bestCand.midY - curY) * dir) / bestStep;
            localP = clamp(localP * 0.50 + stepPitch * 0.50, pitch * 0.62, pitch * 1.52);
            hits.set(nextIdx, bestCand);
            curIdx = nextIdx;
            curY = bestCand.midY;
            i = bestNextI + dir;
          }
        }

        const indices = [...hits.keys()].sort((a, b) => a - b);
        if (indices.length < minCells + 1) continue;
        for (let sIdxRaw = 0; sIdxRaw <= Math.min(2, indices.length - 1); sIdxRaw++) {
          for (let eIdxRaw = indices.length - 1; eIdxRaw >= Math.max(sIdxRaw + 1, indices.length - 3); eIdxRaw--) {
            // Never bridge a `step === 2` missing-line gap at the outermost top/bottom margin boundary!
            let sIdx = sIdxRaw, eIdx = eIdxRaw;
            while (sIdx < eIdx && indices[sIdx + 1] - indices[sIdx] > 1) sIdx++;
            while (eIdx > sIdx && indices[eIdx] - indices[eIdx - 1] > 1) eIdx--;
            const cells = indices[eIdx] - indices[sIdx];
            const observed = eIdx - sIdx + 1;
            const minComp = cells >= 14 ? 0.62 : 0.76;
            if (cells < minCells || cells > maxCells || observed / (cells + 1) < minComp) continue;
            const pts = indices.slice(sIdx, eIdx + 1).map(idx => ({ idx, c: hits.get(idx) }));
            const mI = pts.reduce((s, p) => s + p.idx, 0) / pts.length;
            const mY = pts.reduce((s, p) => s + p.c.midY, 0) / pts.length;
            const fittedPitch = pts.reduce((s, p) => s + (p.idx - mI) * (p.c.midY - mY), 0) /
              Math.max(1e-6, pts.reduce((s, p) => s + (p.idx - mI) ** 2, 0));
            const origin = mY - mI * fittedPitch;
            const qFit = fitQuadratic(pts.map(p => ({ u: (p.idx - indices[sIdx]) / Math.max(1, cells), y: p.c.midY, w: 1 })));
            const rmse = Math.sqrt(
              pts.reduce((s, p) => {
                const t = (p.idx - indices[sIdx]) / Math.max(1, cells);
                return s + (p.c.midY - evalQuad(qFit, t)) ** 2;
              }, 0) / pts.length,
            );
            const regularity = Math.max(0, 1 - rmse / (fittedPitch * 0.34));
            const coverage = (cells * fittedPitch) / height;
            if (regularity < 0.65 || coverage < 0.28) continue;

            // Check if this pitch accidentally jumped over genuine solid lines inside `list`!
            const usedCurves = new Set(pts.map(p => p.c));
            const medUsedSolid = median(pts.map(p => p.c.solidScore));
            const medUsedTrans = median(pts.map(p => p.c.transitionsPer100));
            let bandsWithSkippedAny = 0, bandsWithMultiSkipped = 0, skippedStrongSolids = 0;
            const skippedCurves = [];
            for (let pIdx = 0; pIdx < pts.length - 1; pIdx++) {
              if (pts[pIdx + 1].idx - pts[pIdx].idx !== 1) continue;
              const yA = pts[pIdx].c.midY, yB = pts[pIdx + 1].c.midY, bandGap = yB - yA;
              const inside = list.filter(c => !usedCurves.has(c) && c.midY > yA + bandGap * 0.16 && c.midY < yB - bandGap * 0.16);
              if (inside.length) {
                bandsWithSkippedAny++;
                if (inside.length >= 2) bandsWithMultiSkipped++;
                skippedCurves.push(...inside);
                const strongInBand = inside.filter(
                  c => c.solidScore >= medUsedSolid * 0.58 && c.continuity >= 0.46 && c.transitionsPer100 <= 4.0,
                ).length;
                skippedStrongSolids += strongInBand;
              }
            }
            const medSkipSolid = skippedCurves.length ? median(skippedCurves.map(c => c.solidScore)) : 0;
            const medSkipTrans = skippedCurves.length ? median(skippedCurves.map(c => c.transitionsPer100)) : 0;
            // Genuine dashed-midline stationery skips at most 1 curve per band, and those midlines are weaker or more dashed!
            const isAlternatingMidlinePattern =
              (pts.length - 1) >= 6 &&
              (bandsWithSkippedAny / (pts.length - 1)) >= 0.55 &&
              bandsWithMultiSkipped <= Math.floor((pts.length - 1) * 0.18) &&
              (medSkipSolid < medUsedSolid * 0.80 || medSkipTrans > medUsedTrans + 1.3);
            const skipPenalty = !isAlternatingMidlinePattern && skippedStrongSolids > 0
              ? Math.pow(0.28, skippedStrongSolids)
              : 1;

            const endBonus = (pts[0].c.isDouble ? 0.04 : 0) + (pts.at(-1).c.isDouble ? 0.04 : 0);
            const score = observed * (regularity + endBonus) * skipPenalty *
              (0.5 + 0.5 * Math.min(1, median(pts.map(p => p.c.avgWeight)) / 4.5));
            if (!best || score > best.score) {
              const spanHits = new Map(pts.map(p => [p.idx, p.c]));
              best = {
                startIdx: indices[sIdx],
                endIdx: indices[eIdx],
                cells,
                pitch: fittedPitch,
                origin,
                qFit,
                hits: spanHits,
                pts,
                regularity,
                completeness: observed / (cells + 1),
                score,
              };
            }
          }
        }
      }
    }
    return best;
  }

  // Pre-separate Solid vs Dashed curve populations using illumination-invariant LOCAL valley detection!
  // Require systematic dashed signature (either >=28% of all curves are alternating valleys with clear drop contrast,
  // or higher dash transition density) so faint textured solid rules on diary paper (`平安日记`) are NEVER discarded!
  let hasDashedMidlines = false;
  let lattice = null;
  if (mergedCurves.length >= 11) {
    const dashedValleySet = new Set();
    const maxBandSpan = height * 0.16;
    for (let i = 1; i < mergedCurves.length - 1; i++) {
      const prev = mergedCurves[i - 1], cur = mergedCurves[i], next = mergedCurves[i + 1];
      if (next.midY - prev.midY > maxBandSpan) continue;
      if (prev.solidScore > cur.solidScore * 1.26 && next.solidScore > cur.solidScore * 1.26) {
        dashedValleySet.add(cur);
        i++; // adjacent curve cannot also be an alternating midline valley
      }
    }
    if (dashedValleySet.size >= Math.max(5, Math.floor(mergedCurves.length * 0.28))) {
      const rawSolids = mergedCurves.filter(c => !dashedValleySet.has(c));
      const valleys = [...dashedValleySet];
      const medSolid = median(rawSolids.map(c => c.solidScore));
      const medValley = median(valleys.map(c => c.solidScore));
      const medSolidTrans = median(rawSolids.map(c => c.transitionsPer100));
      const medValleyTrans = median(valleys.map(c => c.transitionsPer100));
      const genuineDashContrast = medSolid > medValley * 1.42 || medValleyTrans > medSolidTrans + 1.4;
      if (genuineDashContrast) {
        const dominantSolids = rawSolids.filter(c => c.solidScore >= medSolid * 0.25);
        const solidLattice = fitPeriodicLattice(dominantSolids, 5, 42);
        if (solidLattice) {
          let dashBands = 0, totalChecked = 0;
          for (let k = 0; k < solidLattice.cells; k++) {
            const cTop = solidLattice.hits.get(solidLattice.startIdx + k);
            const cBot = solidLattice.hits.get(solidLattice.startIdx + k + 1);
            if (!cTop || !cBot) continue;
            totalChecked++;
            const gap = cBot.midY - cTop.midY;
            const hasDash = valleys.some(
              c => c.midY > cTop.midY + gap * 0.15 && c.midY < cBot.midY - gap * 0.15,
            );
            if (hasDash) dashBands++;
          }
          if (totalChecked >= 5 && dashBands / totalChecked >= 0.52) {
            lattice = solidLattice;
            hasDashedMidlines = true;
          }
        }
      }
    }
  }

  if (!lattice) {
    lattice = fitPeriodicLattice(mergedCurves, 5, 68);
  }
  if (!lattice) return null;

  // Fallback parity check if `lattice` captured alternating SOLID + DASHED lines of similar drop strength
  if (!hasDashedMidlines && lattice.cells >= 14) {
    const evenCurves = [], oddCurves = [];
    for (let k = 0; k <= lattice.cells; k++) {
      const c = lattice.hits.get(lattice.startIdx + k);
      if (!c) continue;
      if (k % 2 === 0) evenCurves.push(c);
      else oddCurves.push(c);
    }
    if (evenCurves.length >= 5 && oddCurves.length >= 5) {
      const evenSolid = median(evenCurves.map(c => c.solidScore));
      const oddSolid = median(oddCurves.map(c => c.solidScore));
      const evenTrans = median(evenCurves.map(c => c.transitionsPer100));
      const oddTrans = median(oddCurves.map(c => c.transitionsPer100));
      const evenCont = median(evenCurves.map(c => c.continuity));
      const oddCont = median(oddCurves.map(c => c.continuity));

      // Parity 0 is solid & Parity 1 is dashed midline?
      const evenWins = evenSolid > oddSolid * 1.18 && (oddTrans > evenTrans + 1.8 || evenCont > oddCont + 0.08);
      const oddWins = oddSolid > evenSolid * 1.18 && (evenTrans > oddTrans + 1.8 || oddCont > evenCont + 0.08);
      if (evenWins || oddWins) {
        const parity = evenWins ? 0 : 1;
        const solidOnly = [];
        for (let k = parity; k <= lattice.cells; k += 2) {
          const c = lattice.hits.get(lattice.startIdx + k);
          if (c) solidOnly.push(c);
        }
        const refined = fitPeriodicLattice(solidOnly, 6, 36);
        if (refined) {
          lattice = refined;
          hasDashedMidlines = true;
        }
      }
    }
  }

  // Also detect asymmetric / 1/3-height dashed midlines (such as `山东理工大学` stationery where
  // `lattice` directly chains the solid main rules and skips the weaker interior dashed guide lines!)
  if (!hasDashedMidlines && lattice.cells >= 8) {
    const latticeCurves = new Set();
    const solidScores = [];
    for (let k = 0; k <= lattice.cells; k++) {
      const c = lattice.hits.get(lattice.startIdx + k);
      if (c) {
        latticeCurves.add(c);
        solidScores.push(c.solidScore);
      }
    }
    const medSolidScore = median(solidScores);
    let bandsWithInteriorDash = 0, checkedBands = 0;
    for (let k = 0; k < lattice.cells; k++) {
      const cTop = lattice.hits.get(lattice.startIdx + k);
      const cBot = lattice.hits.get(lattice.startIdx + k + 1);
      if (!cTop || !cBot) continue;
      checkedBands++;
      const gap = cBot.midY - cTop.midY;
      const interior = mergedCurves.find(
        c => !latticeCurves.has(c)
          && c.midY > cTop.midY + gap * 0.18
          && c.midY < cBot.midY - gap * 0.18
          && (c.solidScore < medSolidScore * 0.85 || c.transitionsPer100 > 2.2),
      );
      if (interior) bandsWithInteriorDash++;
    }
    if (checkedBands >= 6 && bandsWithInteriorDash / checkedBands >= 0.55) {
      hasDashedMidlines = true;
    }
  }

  // Reconstruct the complete ordered array of `cells + 1` solid rule curves `[0 .. cells]`,
  // interpolating any missing interior solid rule smoothly from neighboring quadratic coefficients!
  const finalRules = [];
  let totalRows = lattice.cells;
  const observedList = [];
  for (let k = 0; k <= totalRows; k++) {
    const hit = lattice.hits.get(lattice.startIdx + k) || null;
    if (hit) {
      // Topmost double-border uses its lower inner edge so Row 0 clears the top double red line;
      // Bottommost double-border uses its upper inner edge so the last Row clears the bottom double red line!
      let coeffs = k === 0 && hit.isDouble
        ? hit.lowerTwinCoeffs
        : k === totalRows && hit.isDouble
          ? hit.upperTwinCoeffs
          : [...hit.coeffs];
      if (!hit.isDouble && hit.avgThick >= 6.5) {
        if (k === 0) coeffs = [coeffs[0] + Math.min(4.2, hit.avgThick * 0.26), coeffs[1], coeffs[2]];
        else if (k === totalRows) coeffs = [coeffs[0] - Math.min(5.2, hit.avgThick * 0.36), coeffs[1], coeffs[2]];
      }
      observedList.push({ k, coeffs, hit });
    }
    finalRules.push(null);
  }
  for (let k = 0; k <= totalRows; k++) {
    const exact = observedList.find(o => o.k === k);
    if (exact) {
      finalRules[k] = exact.coeffs;
      continue;
    }
    // Interpolate between nearest observed before & after `k`
    let prev = null, next = null;
    for (const o of observedList) {
      if (o.k < k) prev = o;
      else if (o.k > k && !next) next = o;
    }
    if (prev && next) {
      const alpha = (k - prev.k) / (next.k - prev.k);
      finalRules[k] = [
        prev.coeffs[0] + (next.coeffs[0] - prev.coeffs[0]) * alpha,
        prev.coeffs[1] + (next.coeffs[1] - prev.coeffs[1]) * alpha,
        prev.coeffs[2] + (next.coeffs[2] - prev.coeffs[2]) * alpha,
      ];
    } else {
      const ref = prev || next;
      const dy = (k - ref.k) * lattice.pitch;
      finalRules[k] = [ref.coeffs[0] + dy, ref.coeffs[1], ref.coeffs[2]];
    }
  }

  // Measure interior paper chroma/luma reference inside active page span
  let pLumaSum = 0, pCnt = 0, pR = 0, pG = 0, pB = 0;
  const refX0 = Math.round(width * Math.max(0.26, pageMinU + 0.08));
  const refX1 = Math.round(width * Math.min(0.74, pageMaxU - 0.08));
  for (let y = Math.round(height * 0.28); y < Math.round(height * 0.76); y += 6) {
    for (let x = refX0; x < refX1; x += 6) {
      const o = (y * width + x) * 4;
      const s = Math.max(1, data[o] + data[o + 1] + data[o + 2]);
      pLumaSum += 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      pR += data[o] / s; pG += data[o + 1] / s; pB += data[o + 2] / s;
      pCnt++;
    }
  }
  const paperMeanLuma = pLumaSum / Math.max(1, pCnt);
  pR /= Math.max(1, pCnt); pG /= Math.max(1, pCnt); pB /= Math.max(1, pCnt);

  // Trim any false top/bottom band that sits over printed header illustrations/stamps/poems (e.g. `平安日记` top artwork, red seal & poem!)
  totalRows = finalRules.length - 1;
  const bandClutterRatio = (cTop, cBot) => {
    let edges = 0, total = 0;
    const ux0 = Math.max(0.13, pageMinU + 0.015), ux1 = Math.min(0.88, pageMaxU - 0.03);
    for (let s = 0; s <= 32; s++) {
      const u = ux0 + (ux1 - ux0) * (s / 32);
      const x = clamp(Math.round(u * width), 5, width - 6);
      const yA = Math.round(evalQuad(cTop, u)) + radius + 1;
      const yB = Math.round(evalQuad(cBot, u)) - radius - 1;
      for (let y = yA; y <= yB; y += 2) {
        if (y < 4 || y >= height - 4) continue;
        const o = (y * width + x) * 4;
        const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
        const oL = (y * width + x - 4) * 4;
        const lumL = 0.299 * data[oL] + 0.587 * data[oL + 1] + 0.114 * data[oL + 2];
        const oR = (y * width + x + 4) * 4;
        const lumR = 0.299 * data[oR] + 0.587 * data[oR + 1] + 0.114 * data[oR + 2];
        const localBg = Math.max(lumL, lumR);
        const redSeal = data[o] - (data[o + 1] + data[o + 2]) * 0.5;
        if (localBg - lum > 15 || Math.abs(lumR - lumL) > 16 || redSeal > 20) edges++;
        total++;
      }
    }
    return total > 12 ? edges / total : 0;
  };
  if (totalRows >= 8) {
    const interiorClutters = [];
    const interiorConts = [];
    const interiorTrans = [];
    for (let k = 3; k < totalRows - 2; k++) {
      interiorClutters.push(bandClutterRatio(finalRules[k], finalRules[k + 1]));
      const h = observedList.find(o => o.k === k)?.hit;
      if (h) {
        interiorConts.push(h.continuity);
        interiorTrans.push(h.transitionsPer100);
      }
    }
    const medInteriorClutter = median(interiorClutters);
    const medInteriorCont = interiorConts.length ? median(interiorConts) : 0.65;
    const medInteriorTrans = interiorTrans.length ? median(interiorTrans) : 1.5;
    // Compare header clutter RELATIVE to the page's own interior baseline (works even on watermarked/textured paper!)
    {
      const probeMidU = (pageMinU + pageMaxU) * 0.5;
      const maxHeaderCheck = Math.min(7, totalRows - 7);
      let cutAfter = 0;
      for (let k = 0; k < maxHeaderCheck; k++) {
        const yTopK = evalQuad(finalRules[k], probeMidU);
        if (yTopK > height * 0.22) break;
        const hitK = observedList.find(o => o.k === k)?.hit;
        if (k === 0 && hitK?.isDouble) break;
        const ck = bandClutterRatio(finalRules[k], finalRules[k + 1]);
        const weakOrBrokenRule =
          !hitK?.isDouble && (
            !hitK ||
            hitK.continuity < Math.min(0.50, medInteriorCont * 0.70) ||
            hitK.transitionsPer100 > medInteriorTrans + 2.4
          );
        const clutteredHeaderBand = ck > Math.max(0.024, medInteriorClutter * 1.85 + 0.018);
        if (clutteredHeaderBand || (weakOrBrokenRule && ck > medInteriorClutter + 0.008)) {
          cutAfter = k + 1;
        }
      }
      if (cutAfter > 0) {
        while (cutAfter < totalRows - 7 && evalQuad(finalRules[cutAfter], probeMidU) < height * 0.25) {
          const nextHit = observedList.find(o => o.k === cutAfter)?.hit;
          const nextBandClutter = bandClutterRatio(finalRules[cutAfter], finalRules[cutAfter + 1]);
          const isRealTopRule =
            nextHit &&
            (nextHit.isDouble || (
              nextHit.continuity >= Math.min(0.50, medInteriorCont * 0.70) &&
              nextHit.transitionsPer100 <= medInteriorTrans + 2.6
            ));
          if (!isRealTopRule || nextBandClutter > Math.max(0.024, medInteriorClutter * 1.85 + 0.018)) {
            cutAfter++;
          } else {
            break;
          }
        }
        if (finalRules.length - 1 - cutAfter >= 7) {
          finalRules.splice(0, cutAfter);
        }
      }
      totalRows = finalRules.length - 1;
    }

    // Enforce Cross-Row Physical Paper Surface Coherence across `finalRules[0 .. totalRows]`
    // so all rules vary smoothly in perspective tilt & open-book arch without single-row right-edge banana hooks!
    if (finalRules.length >= 6) {
      const slopePts = [], curvPts = [];
      for (let k = 0; k <= totalRows; k++) {
        const cf = finalRules[k];
        const t = k / Math.max(1, totalRows);
        slopePts.push([t, cf[1] + cf[2]]);
        curvPts.push([t, cf[2]]);
      }
      const [sA, sB] = fitRobustLine(slopePts);
      const [cA, cB] = fitRobustLine(curvPts);
      const maxSlopeDev = height * 0.010;
      const maxCurvDev = height * 0.016;
      for (let k = 0; k <= totalRows; k++) {
        const cf = finalRules[k];
        const t = k / Math.max(1, totalRows);
        const yMid = evalQuad(cf, 0.5);
        const predS = sA + sB * t;
        const predC = clamp(cA + cB * t, -height * 0.14, height * 0.14);
        const locS = clamp(cf[1] + cf[2], predS - maxSlopeDev, predS + maxSlopeDev);
        const locC = clamp(cf[2], predC - maxCurvDev, predC + maxCurvDev);
        const smS = predS * 0.72 + locS * 0.28;
        const smC = predC * 0.78 + locC * 0.22;
        finalRules[k] = [yMid - 0.5 * smS + 0.25 * smC, smS - smC, smC];
      }
    }
  }

  const isPaperPixel = (x, y) => {
    const ix = clamp(Math.round(x), 0, width - 1), iy = clamp(Math.round(y), 0, height - 1);
    const o = (iy * width + ix) * 4;
    const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    if (lum < paperMeanLuma * 0.38) return false;
    const s = Math.max(1, data[o] + data[o + 1] + data[o + 2]);
    const chromaDiff = Math.abs(data[o] / s - pR) + Math.abs(data[o + 1] / s - pG) + Math.abs(data[o + 2] / s - pB);
    return chromaDiff < 0.13 || lum > paperMeanLuma * 0.74;
  };
  // Sample the paper flanking ABOVE and BELOW the rule (`y ± radius`), never the colored rule ink pixel itself!
  const isOnPaperAt = (x, y) => isPaperPixel(x, y - radius) && isPaperPixel(x, y + radius);

  // Trace per-rule left & right horizontal endpoints along each solid rule curve `k = 0 .. totalRows`
  const leftSamples = [], rightSamples = [];
  const endThresh = Math.max(0.95, pixThresh * 0.68);
  const gapStop = Math.max(8, Math.round(width * 0.022));
  const scanLeftFrom = Math.round(width * Math.max(0.32, pageMinU + 0.14));
  const scanLeftLim = Math.round(width * pageMinU);
  const scanRightFrom = Math.round(width * Math.min(0.68, pageMaxU - 0.14));
  const scanRightLim = Math.round(width * pageMaxU);

  for (let k = 0; k <= totalRows; k++) {
    const coeffs = finalRules[k];
    const tNorm = k / Math.max(1, totalRows);

    let lastLeft = scanLeftFrom, miss = 0;
    for (let x = scanLeftFrom; x >= scanLeftLim; x--) {
      const y = evalQuad(coeffs, x / width);
      if (y < radius + 1 || y >= height - radius - 1 || !isOnPaperAt(x, y)) {
        if (++miss >= 4) break;
        continue;
      }
      const d = Math.max(
        ruleDropAt(data, width, height, x, y, radius),
        ruleDropAt(data, width, height, x, y - 1, radius),
        ruleDropAt(data, width, height, x, y + 1, radius),
      );
      if (d >= endThresh) { lastLeft = x; miss = 0; }
      else if (++miss >= gapStop) break;
    }
    if (lastLeft < scanLeftFrom - 6) leftSamples.push([tNorm, lastLeft / width]);

    let lastRight = scanRightFrom; miss = 0;
    for (let x = scanRightFrom; x <= scanRightLim; x++) {
      const y = evalQuad(coeffs, x / width);
      if (y < radius + 1 || y >= height - radius - 1 || !isOnPaperAt(x, y)) {
        if (++miss >= 4) break;
        continue;
      }
      const d = Math.max(
        ruleDropAt(data, width, height, x, y, radius),
        ruleDropAt(data, width, height, x, y - 1, radius),
        ruleDropAt(data, width, height, x, y + 1, radius),
      );
      if (d >= endThresh) { lastRight = x; miss = 0; }
      else if (++miss >= gapStop) break;
    }
    if (lastRight > scanRightFrom + 6) rightSamples.push([tNorm, lastRight / width]);
  }

  const [leftA, leftB] = leftSamples.length >= 3 ? fitRobustLine(leftSamples) : [Math.max(0.075, pageMinU + 0.03), 0];
  const [rightA, rightB] = rightSamples.length >= 3 ? fitRobustLine(rightSamples) : [Math.min(0.925, pageMaxU - 0.03), 0];

  // Also check if there is an interior vertical margin rule or dashed `装订线` inside `[xLeft, xLeft + 0.09]`
  let extraLeftMarginOffset = 0.018;
  const yTopM = Math.max(6, Math.round(evalQuad(finalRules[0], 0.15)));
  const yBotM = Math.min(height - 6, Math.round(evalQuad(finalRules[totalRows], 0.15)));
  if (yBotM - yTopM > 60) {
    let bestMarginOff = 0, bestMarginScore = 0;
    for (let offPx = Math.round(width * 0.012); offPx < Math.round(width * 0.088); offPx += 2) {
      let hits = 0, total = 0;
      for (let y = yTopM; y < yBotM; y += 3) {
        const t = (y - yTopM) / Math.max(1, yBotM - yTopM);
        const x = clamp(Math.round((leftA + leftB * t) * width + offPx), 4, width - 5);
        const cOff = (y * width + x) * 4;
        const lOff = (y * width + x - 3) * 4;
        const rOff = (y * width + x + 3) * 4;
        const vDrop = Math.max(
          (data[lOff + 1] + data[rOff + 1]) * 0.5 - data[cOff + 1],
          (data[lOff] + data[rOff]) * 0.5 - data[cOff],
        );
        if (vDrop > 3.5) hits++;
        total++;
      }
      // Dashed vertical `装订线` has ~25-45% duty cycle; solid vertical margin rule has >55%
      const ratio = hits / Math.max(1, total);
      if (ratio > 0.24 && ratio > bestMarginScore) {
        bestMarginScore = ratio;
        bestMarginOff = (offPx + 6) / width;
      }
    }
    if (bestMarginOff > extraLeftMarginOffset) extraLeftMarginOffset = Math.min(0.065, bestMarginOff);
  }

  // Build 9-station curvilinear `paperField` for exact per-row perspective & spine-curve ink mapping!
  const stations = 9;
  const rulesField = [];
  for (let k = 0; k <= totalRows; k++) {
    const t = k / Math.max(1, totalRows);
    const x0 = clamp(Math.max(pageMinU + 0.012, leftA + leftB * t + extraLeftMarginOffset), 0.015, 0.42);
    const x1 = clamp(Math.min(pageMaxU - 0.010, rightA + rightB * t - 0.008), x0 + 0.32, 0.985);
    const ys = [];
    for (let s = 0; s < stations; s++) {
      const u = x0 + (x1 - x0) * (s / (stations - 1));
      ys.push(clamp(evalQuad(finalRules[k], u) / height, 0.005, 0.995));
    }
    rulesField.push({ x0, x1, ys });
  }

  // Estimate active physical paper sheet bounds `[sheetLeft..sheetRight, sheetTop..sheetBottom]`
  // (crops out wooden desk & adjacent open-book facing page when rectifying onto built-in desk scenes!)
  const midU = (pageMinU + pageMaxU) * 0.5;
  let sheetTopPx = 0, sheetBotPx = height - 1;
  for (let y = Math.round(rulesField[0].ys[4] * height); y >= 0; y -= 2) {
    if (isPaperPixel(midU * width, y)) sheetTopPx = y;
    else if (Math.round(rulesField[0].ys[4] * height) - y > 10) break;
  }
  for (let y = Math.round(rulesField[totalRows].ys[4] * height); y < height; y += 2) {
    if (isPaperPixel(midU * width, y)) sheetBotPx = y;
    else if (y - Math.round(rulesField[totalRows].ys[4] * height) > 10) break;
  }
  let sheetLeftPx = Math.round(pageMinU * width), sheetRightPx = Math.round(pageMaxU * width);
  const midYProbe = Math.round(((rulesField[0].ys[4] + rulesField[totalRows].ys[4]) * 0.5) * height);
  for (let x = Math.round(rulesField[Math.floor(totalRows / 2)].x0 * width); x >= Math.round(pageMinU * width); x -= 2) {
    if (isPaperPixel(x, midYProbe)) sheetLeftPx = x;
    else break;
  }
  for (let x = Math.round(rulesField[Math.floor(totalRows / 2)].x1 * width); x <= Math.round(pageMaxU * width); x += 2) {
    if (isPaperPixel(x, midYProbe)) sheetRightPx = x;
    else break;
  }
  const sheetBounds = {
    left: clamp(sheetLeftPx / width, 0, Math.min(...rulesField.map(r => r.x0)) - 0.005),
    right: clamp(sheetRightPx / width, Math.max(...rulesField.map(r => r.x1)) + 0.005, 1),
    top: clamp(sheetTopPx / height, 0, Math.min(...rulesField[0].ys) - 0.005),
    bottom: clamp(sheetBotPx / height, Math.max(...rulesField[totalRows].ys) + 0.005, 1),
  };

  const midLeft = clamp(Math.max(pageMinU + 0.012, leftA + leftB * 0.5 + extraLeftMarginOffset), 0.02, 0.42);
  const midRight = clamp(Math.min(pageMaxU - 0.010, rightA + rightB * 0.5 - 0.008), midLeft + 0.32, 0.98);
  const topMidY = rulesField[0].ys[4];
  const botMidY = rulesField[totalRows].ys[4];

  const region = {
    x: midLeft,
    y: clamp(topMidY, 0.01, 0.45),
    w: clamp(midRight - midLeft, 0.32, 0.96),
    h: clamp(botMidY - topMidY, 0.25, 0.96),
  };
  region.w = Math.min(region.w, 1 - region.x);
  region.h = Math.min(region.h, 1 - region.y);

  return {
    kind: 'lines',
    archetype: hasDashedMidlines ? 'university_dashed_pad' : 'standard_ruled_notebook',
    hasDashedMidlines,
    rows: totalRows,
    pitch: (botMidY - topMidY) / Math.max(1, totalRows),
    region,
    sheetBounds,
    paperField: {
      kind: 'ruled-curves',
      rows: totalRows,
      stations,
      rules: rulesField,
      baseRegion: { ...region },
      sheetBounds,
    },
    confidence: Math.round(Math.min(lattice.regularity, lattice.completeness) * 100) / 100,
    source: hasDashedMidlines ? 'detected-solid-dashed-lines' : 'detected-lines',
  };
}

export function detectCustomPaperLayout(image, { canvasFactory = defaultCanvas } = {}) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 80 || height < 80) return null;
  const scale = Math.min(1, 1500 / Math.max(width, height));
  const cw = Math.max(80, Math.round(width * scale));
  const ch = Math.max(80, Math.round(height * scale));
  const canvas = canvasFactory(cw, ch);
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(image, 0, 0, cw, ch);
    const pixels = ctx.getImageData(0, 0, cw, ch);
    const grid = detectGridPixels(pixels);
    if (grid) return { kind: 'grid', archetype: 'square_grid_paper', ...grid };
    const ruled = detectRuledPaperPixels(pixels);
    if (ruled) return ruled;
    return null;
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export function customPaperSettings(detected) {
  const realCharcoal = '#232224';
  if (!detected) {
    return {
      useRegion: true,
      flow: 'free',
      autoFit: true,
      paper: 'blank',
      ink: realCharcoal,
      pressure: 46,
      inkGrain: 22,
      paperRelief: 18,
      regionX: 0.08,
      regionY: 0.075,
      regionW: 0.84,
      regionH: 0.85,
    };
  }
  if (detected.kind === 'grid') {
    return {
      useRegion: true,
      flow: 'grid',
      autoFit: true,
      paper: 'grid',
      ink: realCharcoal,
      pressure: 44,
      inkGrain: 20,
      paperRelief: 16,
      rows: detected.rows,
      cols: detected.cols,
      regionX: detected.region.x,
      regionY: detected.region.y,
      regionW: detected.region.w,
      regionH: detected.region.h,
    };
  }
  return {
    useRegion: true,
    flow: 'lines',
    autoFit: true,
    paper: 'ruled',
    ink: realCharcoal,
    pressure: 46,
    inkGrain: 22,
    paperRelief: 18,
    rows: detected.rows,
    regionX: detected.region.x,
    regionY: detected.region.y,
    regionW: detected.region.w,
    regionH: detected.region.h,
  };
}

function drawMeshTriangle(ctx, source, [a, b, c], [p, q, r]) {
  const det = a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y);
  if (Math.abs(det) < 1e-9) return;
  const ax = (p.x * (b.y - c.y) + q.x * (c.y - a.y) + r.x * (a.y - b.y)) / det;
  const bx = (p.x * (c.x - b.x) + q.x * (a.x - c.x) + r.x * (b.x - a.x)) / det;
  const cx = (p.x * (b.x * c.y - c.x * b.y) + q.x * (c.x * a.y - a.x * c.y) + r.x * (a.x * b.y - b.x * a.y)) / det;
  const ay = (p.y * (b.y - c.y) + q.y * (c.y - a.y) + r.y * (a.y - b.y)) / det;
  const by = (p.y * (c.x - b.x) + q.y * (a.x - c.x) + r.y * (b.x - a.x)) / det;
  const cy = (p.y * (b.x * c.y - c.x * b.y) + q.y * (c.x * a.y - a.x * c.y) + r.y * (a.x * b.y - b.x * a.y)) / det;
  const mid = { x: (p.x + q.x + r.x) / 3, y: (p.y + q.y + r.y) / 3 };
  const exp = [p, q, r].map(pt => {
    const dx = pt.x - mid.x, dy = pt.y - mid.y, len = Math.hypot(dx, dy) || 1;
    return { x: pt.x + (dx / len) * 0.45, y: pt.y + (dy / len) * 0.45 };
  });
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(exp[0].x, exp[0].y);
  ctx.lineTo(exp[1].x, exp[1].y);
  ctx.lineTo(exp[2].x, exp[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(ax, ay, bx, by, cx, cy);
  const sx = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)) - 2);
  const sy = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)) - 2);
  const sw = Math.min(source.width, Math.ceil(Math.max(a.x, b.x, c.x)) + 2) - sx;
  const sh = Math.min(source.height, Math.ceil(Math.max(a.y, b.y, c.y)) + 2) - sy;
  if (sw > 0 && sh > 0) ctx.drawImage(source, sx, sy, sw, sh, sx, sy, sw, sh);
  ctx.restore();
}

export function warpQuadToFlatCanvas(image, corners, outW, outH, canvasFactory = defaultCanvas) {
  const srcW = image.naturalWidth || image.width;
  const srcH = image.naturalHeight || image.height;
  const canvas = canvasFactory(outW, outH);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  if (isIdentityQuad(corners)) {
    ctx.drawImage(image, 0, 0, outW, outH);
    return canvas;
  }
  const H = computeQuadHomography(corners, srcW, srcH);
  const cols = 18, rows = 24;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (let r = 0; r < rows; r++) {
    const v0 = r / rows, v1 = (r + 1) / rows;
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols, u1 = (c + 1) / cols;
      const s0 = projectQuadPoint(H, u0, v0), s1 = projectQuadPoint(H, u1, v0);
      const s2 = projectQuadPoint(H, u1, v1), s3 = projectQuadPoint(H, u0, v1);
      const d0 = { x: u0 * outW, y: v0 * outH }, d1 = { x: u1 * outW, y: v0 * outH };
      const d2 = { x: u1 * outW, y: v1 * outH }, d3 = { x: u0 * outW, y: v1 * outH };
      drawMeshTriangle(ctx, image, [s0, s1, s2], [d0, d1, d2]);
      drawMeshTriangle(ctx, image, [s0, s2, s3], [d0, d2, d3]);
    }
  }
  return canvas;
}

/**
 * Mode 2 ("把纸摆正之后放到电脑桌 / 书桌那三个背景上"):
 * Crops away outer wooden desk & adjacent open-book facing pages, AND piecewise-unwarps
 * curved / perspective-foreshortened horizontal rules into exact straight, uniform-pitch horizontal lines!
 */
export function rectifyPaperSheetForScene(image, corners, paperLayout, outW, outH, canvasFactory = defaultCanvas) {
  const srcW = image.naturalWidth || image.width;
  const srcH = image.naturalHeight || image.height;
  const field = paperLayout?.paperField;
  if (field?.kind !== 'ruled-curves' || !field.rules?.length) {
    const flat = warpQuadToFlatCanvas(image, corners, outW, outH, canvasFactory);
    const detected = paperLayout || detectCustomPaperLayout(flat, { canvasFactory });
    flat.scenePaperLayout = detected ? { ...detected, paperField: null } : null;
    return flat;
  }

  const sb = field.sheetBounds || { left: 0, right: 1, top: 0, bottom: 1 };
  const sheetW = Math.max(0.25, sb.right - sb.left);
  const sheetH = Math.max(0.25, sb.bottom - sb.top);
  const S = field.stations;
  const R = field.rows;
  const midRule = field.rules[Math.floor(R / 2)];

  const dstX0 = clamp((midRule.x0 - sb.left) / sheetW, 0.035, 0.24);
  const dstX1 = clamp((midRule.x1 - sb.left) / sheetW, dstX0 + 0.45, 0.965);
  const dstY0 = clamp((field.rules[0].ys[4] - sb.top) / sheetH, 0.04, 0.34);
  const dstY1 = clamp((field.rules[R].ys[4] - sb.top) / sheetH, dstY0 + 0.40, 0.965);

  const sceneRegion = {
    x: dstX0,
    y: dstY0,
    w: dstX1 - dstX0,
    h: dstY1 - dstY0,
  };

  // Build `(R + 3) x (S + 2)` grid of source -> straightened-destination vertices
  const makeRowVertices = (rule, dstYNorm, yClampMode = 0) => {
    const srcRow = [], dstRow = [];
    // Left sheet edge
    const yLeft = yClampMode < 0 ? sb.top : yClampMode > 0 ? sb.bottom : rule.ys[0];
    srcRow.push({ x: sb.left * srcW, y: yLeft * srcH });
    dstRow.push({ x: 0, y: dstYNorm * outH });
    // 9 ruled stations
    for (let s = 0; s < S; s++) {
      const u = s / (S - 1);
      const sx = rule.x0 + (rule.x1 - rule.x0) * u;
      const sy = yClampMode < 0 ? sb.top : yClampMode > 0 ? sb.bottom : rule.ys[s];
      srcRow.push({ x: sx * srcW, y: sy * srcH });
      dstRow.push({ x: (dstX0 + (dstX1 - dstX0) * u) * outW, y: dstYNorm * outH });
    }
    // Right sheet edge
    const yRight = yClampMode < 0 ? sb.top : yClampMode > 0 ? sb.bottom : rule.ys[S - 1];
    srcRow.push({ x: sb.right * srcW, y: yRight * srcH });
    dstRow.push({ x: outW, y: dstYNorm * outH });
    return { srcRow, dstRow };
  };

  const gridRows = [];
  gridRows.push(makeRowVertices(field.rules[0], 0, -1));
  for (let k = 0; k <= R; k++) {
    const dstYNorm = dstY0 + (dstY1 - dstY0) * (k / R);
    gridRows.push(makeRowVertices(field.rules[k], dstYNorm, 0));
  }
  gridRows.push(makeRowVertices(field.rules[R], 1, 1));

  const canvas = canvasFactory(outW, outH);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#faf7ef';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const colCount = S + 1;
  for (let r = 0; r < gridRows.length - 1; r++) {
    const topG = gridRows[r], botG = gridRows[r + 1];
    for (let c = 0; c < colCount; c++) {
      const s0 = topG.srcRow[c], s1 = topG.srcRow[c + 1];
      const s2 = botG.srcRow[c + 1], s3 = botG.srcRow[c];
      const d0 = topG.dstRow[c], d1 = topG.dstRow[c + 1];
      const d2 = botG.dstRow[c + 1], d3 = botG.dstRow[c];
      if (Math.hypot(d2.x - d0.x, d2.y - d0.y) < 0.5) continue;
      drawMeshTriangle(ctx, image, [s0, s1, s2], [d0, d1, d2]);
      drawMeshTriangle(ctx, image, [s0, s2, s3], [d0, d2, d3]);
    }
  }

  canvas.scenePaperLayout = {
    ...paperLayout,
    region: sceneRegion,
    pitch: sceneRegion.h / Math.max(1, R),
    paperField: null,
    source: 'rectified-scene-lines',
  };
  return canvas;
}

// Fast pure-JS separable optical camera PSF softening on non-empty ink strips
// (works identically in Chromium, Safari, Firefox, AND headless Node @napi-rs/canvas!)
function softenInkStripOptical(data, w, h, strength = 0.65) {
  const mix = clamp(strength, 0.15, 1.0);
  const tmp = new Uint8ClampedArray(data.length);
  // Horizontal pass [mix*0.24, 1 - mix*0.48, mix*0.24] premultiplied by alpha
  const kSide = mix * 0.24, kMid = 1 - kSide * 2;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const o = rowOff + x * 4;
      const oL = rowOff + Math.max(0, x - 1) * 4;
      const oR = rowOff + Math.min(w - 1, x + 1) * 4;
      const aL = data[oL + 3], aC = data[o + 3], aR = data[oR + 3];
      if ((aL | aC | aR) === 0) continue;
      const aOut = aL * kSide + aC * kMid + aR * kSide;
      if (aOut < 0.5) continue;
      const invA = 1 / aOut;
      tmp[o] = (data[oL] * aL * kSide + data[o] * aC * kMid + data[oR] * aR * kSide) * invA;
      tmp[o + 1] = (data[oL + 1] * aL * kSide + data[o + 1] * aC * kMid + data[oR + 1] * aR * kSide) * invA;
      tmp[o + 2] = (data[oL + 2] * aL * kSide + data[o + 2] * aC * kMid + data[oR + 2] * aR * kSide) * invA;
      tmp[o + 3] = Math.round(aOut);
    }
  }
  // Vertical pass
  data.fill(0);
  for (let y = 0; y < h; y++) {
    const yU = Math.max(0, y - 1) * w * 4;
    const yC = y * w * 4;
    const yD = Math.min(h - 1, y + 1) * w * 4;
    for (let x = 0; x < w; x++) {
      const c4 = x * 4;
      const aU = tmp[yU + c4 + 3], aC = tmp[yC + c4 + 3], aD = tmp[yD + c4 + 3];
      if ((aU | aC | aD) === 0) continue;
      const aOut = aU * kSide + aC * kMid + aD * kSide;
      if (aOut < 0.5) continue;
      const invA = 1 / aOut;
      data[yC + c4] = (tmp[yU + c4] * aU * kSide + tmp[yC + c4] * aC * kMid + tmp[yD + c4] * aD * kSide) * invA;
      data[yC + c4 + 1] = (tmp[yU + c4 + 1] * aU * kSide + tmp[yC + c4 + 1] * aC * kMid + tmp[yD + c4 + 1] * aD * kSide) * invA;
      data[yC + c4 + 2] = (tmp[yU + c4 + 2] * aU * kSide + tmp[yC + c4 + 2] * aC * kMid + tmp[yD + c4 + 2] * aD * kSide) * invA;
      data[yC + c4 + 3] = Math.round(aOut);
    }
  }
}

/**
 * Photorealistically composite handwriting ink onto the user's REAL uploaded paper photo:
 * 1) Warps each line of handwriting directly along the photo's curved/perspective ruled bands (`paperField`)!
 * 2) Matches the photo's real optical lens PSF blur, dark-shadow sensor black floor, warm/cool lighting cast,
 *    paper-fiber micro-streaks, and translucent red-rule dye warmth so ink looks 100% written on the paper!
 */
export function compositeRealCustomPaper(ctx, {
  photoImage,
  inkCanvas,
  directInkCanvas = null,
  corners,
  paperLayout = null,
  layoutArea = null,
  outW,
  outH,
  settings = {},
  seed = 1,
}) {
  ctx.canvas.width = outW;
  ctx.canvas.height = outH;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const photoW = photoImage.naturalWidth || photoImage.width || outW;
  const photoH = photoImage.naturalHeight || photoImage.height || outH;
  const coverScale = Math.max(outW / photoW, outH / photoH);
  const drawW = photoW * coverScale, drawH = photoH * coverScale;
  const offX = (outW - drawW) / 2, offY = (outH - drawH) / 2;
  ctx.drawImage(photoImage, offX, offY, drawW, drawH);

  const mapNormPt = (nx, ny) => ({
    x: offX + nx * drawW,
    y: offY + ny * drawH,
  });

  const field = paperLayout?.paperField;
  const canUseRuledField = field?.kind === 'ruled-curves'
    && layoutArea
    && settings.flow === 'lines'
    && settings.rows === field.rows
    && Math.abs((settings.regionY ?? field.baseRegion.y) - field.baseRegion.y) < 0.025
    && Math.abs((settings.regionH ?? field.baseRegion.h) - field.baseRegion.h) < 0.035;

  const warpedInk = createPaperCanvas(ctx.canvas, outW, outH);
  try {
    const wCtx = warpedInk.getContext('2d');
    wCtx.imageSmoothingEnabled = true;
    wCtx.imageSmoothingQuality = 'high';

    if (canUseRuledField) {
      // Exact Per-Row Curvilinear Perspective Mapping (+ smooth margin continuation so dragged diagrams never clip)!
      const sxScale = inkCanvas.width / Math.max(1, layoutArea.pageW || outW);
      const syScale = inkCanvas.height / Math.max(1, layoutArea.pageH || outH);
      const ax = layoutArea.x * sxScale, ay = layoutArea.y * syScale;
      const aw = layoutArea.w * sxScale, ah = layoutArea.h * sxScale;
      const rowH = ah / field.rows;
      const S = field.stations;

      const buildRuleMeshRow = (rule, sy, dyNormShift = 0) => {
        const sPts = [{ x: 0, y: sy }];
        const dPts = [mapNormPt(0, clamp(rule.ys[0] + dyNormShift, 0, 1))];
        for (let s = 0; s < S; s++) {
          const u = s / (S - 1);
          sPts.push({ x: ax + u * aw, y: sy });
          dPts.push(mapNormPt(rule.x0 + (rule.x1 - rule.x0) * u, clamp(rule.ys[s] + dyNormShift, 0, 1)));
        }
        sPts.push({ x: inkCanvas.width, y: sy });
        dPts.push(mapNormPt(1, clamp(rule.ys[S - 1] + dyNormShift, 0, 1)));
        return { sPts, dPts };
      };

      const meshRows = [];
      if (ay > 1) meshRows.push(buildRuleMeshRow(field.rules[0], 0, -field.rules[0].ys[4]));
      for (let r = 0; r <= field.rows; r++) {
        meshRows.push(buildRuleMeshRow(field.rules[r], ay + r * rowH, 0));
      }
      if (ay + ah < inkCanvas.height - 1) {
        meshRows.push(buildRuleMeshRow(field.rules[field.rows], inkCanvas.height, 1 - field.rules[field.rows].ys[4]));
      }

      for (let r = 0; r < meshRows.length - 1; r++) {
        const topM = meshRows[r], botM = meshRows[r + 1];
        for (let c = 0; c < topM.sPts.length - 1; c++) {
          const sTL = topM.sPts[c], sTR = topM.sPts[c + 1];
          const sBR = botM.sPts[c + 1], sBL = botM.sPts[c];
          const dTL = topM.dPts[c], dTR = topM.dPts[c + 1];
          const dBR = botM.dPts[c + 1], dBL = botM.dPts[c];
          if (Math.abs(sBR.x - sTL.x) < 0.5 || Math.abs(sBR.y - sTL.y) < 0.5) continue;
          drawMeshTriangle(wCtx, inkCanvas, [sTL, sTR, sBR], [dTL, dTR, dBR]);
          drawMeshTriangle(wCtx, inkCanvas, [sTL, sBR, sBL], [dTL, dBR, dBL]);
        }
      }
    } else {
      const mappedCorners = (Array.isArray(corners) && corners.length === 4
        ? corners
        : [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
      ).map(c => ({
        x: (offX + c.x * drawW) / outW,
        y: (offY + c.y * drawH) / outH,
      }));

      if (isIdentityQuad(mappedCorners)) {
        wCtx.drawImage(inkCanvas, 0, 0, outW, outH);
      } else {
        const H = computeQuadHomography(mappedCorners, outW, outH);
        const cols = 16, rows = 22;
        for (let r = 0; r < rows; r++) {
          const v0 = r / rows, v1 = (r + 1) / rows;
          for (let c = 0; c < cols; c++) {
            const u0 = c / cols, u1 = (c + 1) / cols;
            const s0 = { x: u0 * inkCanvas.width, y: v0 * inkCanvas.height };
            const s1 = { x: u1 * inkCanvas.width, y: v0 * inkCanvas.height };
            const s2 = { x: u1 * inkCanvas.width, y: v1 * inkCanvas.height };
            const s3 = { x: u0 * inkCanvas.width, y: v1 * inkCanvas.height };
            const d0 = projectQuadPoint(H, u0, v0), d1 = projectQuadPoint(H, u1, v0);
            const d2 = projectQuadPoint(H, u1, v1), d3 = projectQuadPoint(H, u0, v1);
            drawMeshTriangle(wCtx, inkCanvas, [s0, s1, s2], [d0, d1, d2]);
            drawMeshTriangle(wCtx, inkCanvas, [s0, s2, s3], [d0, d2, d3]);
          }
        }
      }
    }
    if (directInkCanvas) {
      wCtx.drawImage(directInkCanvas, offX, offY, drawW, drawH);
    }

    // Measure the photo's real white-point RGB AND camera sensor black-floor RGB!
    const priors = HANDWRITING_TRAINING_MEMORY.inkRealismPriors;
    const probe = ctx.getImageData(
      Math.floor(outW * 0.12),
      Math.floor(outH * 0.10),
      Math.max(1, Math.floor(outW * 0.76)),
      Math.max(1, Math.floor(outH * 0.80)),
    );
    const lumSamples = [], rSamples = [], gSamples = [], bSamples = [];
    const stride = 4 * Math.max(2, Math.floor((probe.width * probe.height) / 2400));
    for (let i = 0; i < probe.data.length; i += stride) {
      const r = probe.data[i], g = probe.data[i + 1], b = probe.data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSamples.push(lum);
      if (lum > 110) { rSamples.push(r); gSamples.push(g); bSamples.push(b); }
    }
    lumSamples.sort((a, b) => a - b);
    rSamples.sort((a, b) => a - b);
    gSamples.sort((a, b) => a - b);
    bSamples.sort((a, b) => a - b);

    const whiteRef = lumSamples.length ? Math.max(155, lumSamples[Math.floor(lumSamples.length * 0.86)]) : 225;
    // Camera sensor dark floor (in real indoor photos, 0.5mm gel-pen black ink core sits around RGB 26..42!)
    const rawDark = lumSamples.length ? lumSamples[Math.floor(lumSamples.length * 0.015)] : 32;
    const sceneBlackLuma = clamp(rawDark < whiteRef * 0.42 ? rawDark * 0.85 : whiteRef * 0.145, 22, 42);
    const whiteR = rSamples.length ? rSamples[Math.floor(rSamples.length * 0.85)] : 225;
    const whiteG = rSamples.length ? gSamples[Math.floor(gSamples.length * 0.85)] : 220;
    const whiteB = bSamples.length ? bSamples[Math.floor(bSamples.length * 0.85)] : 212;
    const wMax = Math.max(120, whiteR, whiteG, whiteB);
    const tintR = whiteR / wMax, tintG = whiteG / wMax, tintB = whiteB / wMax;

    // Single gentle optical PSF feather matching the camera's own printed-rule edge sharpness (~0.35 px),
    // preceded by wet gel-ink core density boost so thin 1.3px strokes stay rich & solid instead of fading!
    const psfStrength = clamp((Math.min(outW, outH) / 1000) * 0.24 + 0.14, 0.22, 0.42);
    const stripH = 160;
    const halo = 2;

    for (let top = 0; top < outH; top += stripH) {
      const h = Math.min(stripH, outH - top);
      const readTop = Math.max(0, top - halo);
      const readBot = Math.min(outH, top + h + halo);
      const readH = readBot - readTop;
      const inkBuf = wCtx.getImageData(0, readTop, outW, readH);
      const inkD = inkBuf.data;

      let hasInk = false;
      for (let i = 3; i < inkD.length; i += 4) {
        const a = inkD[i];
        if (a > 0) {
          hasInk = true;
          // Boost wet 0.5mm gel-pen core coverage before optical lens feathering
          inkD[i] = Math.min(255, Math.round(255 * Math.pow(a / 255, 0.58)));
        }
      }
      if (!hasInk) continue;

      // Apply single camera optical lens PSF softening matching printed line MTF!
      softenInkStripOptical(inkD, outW, readH, psfStrength);

      const bgStrip = ctx.getImageData(0, top, outW, h);
      const bgD = bgStrip.data;
      const padRows = top - readTop;

      for (let row = 0; row < h; row++) {
        const y = top + row;
        const inkRowOff = (row + padRows) * outW * 4;
        const bgRowOff = row * outW * 4;
        for (let x = 0; x < outW; x++) {
          const io = inkRowOff + x * 4;
          const ia = inkD[io + 3];
          if (ia === 0) continue;

          const bo = bgRowOff + x * 4;
          const bgR = bgD[bo], bgG = bgD[bo + 1], bgB = bgD[bo + 2];
          const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

          // Anisotropic paper-fiber micro-variation + ISO sensor grain
          let h1 = Math.imul((x ^ Math.imul(y, 374761393)) ^ seed, 1274126177);
          h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177);
          const uRand = ((h1 ^ (h1 >>> 16)) >>> 0) / 4294967296;

          let h2 = Math.imul((Math.floor(x * 0.55) ^ Math.imul(Math.floor(y * 0.85), 668265263)) ^ (seed + 97), 1274126177);
          h2 = Math.imul(h2 ^ (h2 >>> 13), 1274126177);
          const fiberPatch = ((h2 ^ (h2 >>> 16)) >>> 0) / 4294967296;

          // Full-bodied wet gel-pen opacity in stroke core, delicate paper-fiber breathability on edges
          const rawAlpha = ia / 255;
          const fiberMod = 1 - 0.085 * (0.25 + 0.75 * fiberPatch) * (rawAlpha < 0.75 ? 1.0 : 0.45);
          const effAlpha = clamp(Math.pow(rawAlpha, 0.76) * 0.95 * fiberMod, 0, 0.96);

          // Match the camera's real ambient black floor & warm/cool lighting cast across bright & shadowed regions
          const lightRatio = clamp(bgLuma / whiteRef, 0.28, 1.08);
          const floorR = sceneBlackLuma * tintR * lightRatio;
          const floorG = sceneBlackLuma * tintG * lightRatio;
          const floorB = sceneBlackLuma * tintB * lightRatio;

          // Pigment transmittance relative to lit paper
          const trR = clamp(0.06 + (inkD[io] / 255) * 0.86, 0.05, 0.98);
          const trG = clamp(0.06 + (inkD[io + 1] / 255) * 0.86, 0.05, 0.98);
          const trB = clamp(0.06 + (inkD[io + 2] / 255) * 0.86, 0.05, 0.98);

          // When crossing a red printed line (`bgR - bgG > 14`), let 16% subsurface red dye warm through!
          const redRuleWarm = bgR - bgG > 14 ? (bgR - bgG) * priors.redRuleSubsurfaceWarmth * effAlpha : 0;
          const sheen = lightRatio > 0.84 ? (lightRatio - 0.84) * 16 * effAlpha : 0;
          const isoGrain = (uRand - 0.5) * 5.2 * effAlpha;

          const absorbedR = Math.max(floorR, bgR * trR) + redRuleWarm + sheen;
          const absorbedG = Math.max(floorG, bgG * trG) + sheen;
          const absorbedB = Math.max(floorB, bgB * trB) + sheen;

          bgD[bo] = clamp(Math.round(bgR * (1 - effAlpha) + absorbedR * effAlpha + isoGrain), 0, 255);
          bgD[bo + 1] = clamp(Math.round(bgG * (1 - effAlpha) + absorbedG * effAlpha + isoGrain), 0, 255);
          bgD[bo + 2] = clamp(Math.round(bgB * (1 - effAlpha) + absorbedB * effAlpha + isoGrain), 0, 255);
        }
      }
      ctx.putImageData(bgStrip, 0, top);
    }
  } finally {
    warpedInk.width = warpedInk.height = 1;
  }

  const exp = Number(settings.photoExposure) || 0;
  if (Math.abs(exp) > 0.5) {
    ctx.save();
    ctx.fillStyle = exp > 0
      ? `rgba(255,254,248,${clamp(exp / 30 * 0.28, 0, 0.32)})`
      : `rgba(18,20,22,${clamp(-exp / 30 * 0.28, 0, 0.32)})`;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }
  return ctx.canvas;
}
