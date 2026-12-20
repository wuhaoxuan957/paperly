// Smart paper handwriting removal & paper-tone harmonic inpainting engine + interactive brush/box UI.
// Preserves printed black typography, printed horizontal underlines, red official seals (unless opted in),
// and natural camera illumination gradients & paper micro-grain.

const clampByte = v => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

export function estimatePaperField(imageData, blockSize = 20) {
  const { width, height, data } = imageData;
  const gw = Math.max(2, Math.ceil(width / blockSize));
  const gh = Math.max(2, Math.ceil(height / blockSize));
  const gridR = new Float32Array(gw * gh);
  const gridG = new Float32Array(gw * gh);
  const gridB = new Float32Array(gw * gh);

  const candidates = [];
  for (let gy = 0; gy < gh; gy++) {
    const y0 = gy * blockSize, y1 = Math.min(height, y0 + blockSize);
    for (let gx = 0; gx < gw; gx++) {
      const x0 = gx * blockSize, x1 = Math.min(width, x0 + blockSize);
      candidates.length = 0;
      const step = (x1 - x0) * (y1 - y0) > 220 ? 2 : 1;
      for (let y = y0; y < y1; y += step) {
        let off = (y * width + x0) * 4;
        for (let x = x0; x < x1; x += step, off += 4 * step) {
          const r = data[off], g = data[off + 1], b = data[off + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          candidates.push({ score: luma - chroma * 1.15, r, g, b });
        }
      }
      candidates.sort((a, b) => a.score - b.score);
      const lo = Math.floor(candidates.length * 0.68);
      const hi = Math.max(lo + 1, Math.ceil(candidates.length * 0.90));
      let sr = 0, sg = 0, sb = 0, cnt = 0;
      for (let i = lo; i < hi && i < candidates.length; i++) {
        sr += candidates[i].r; sg += candidates[i].g; sb += candidates[i].b; cnt++;
      }
      const idx = gy * gw + gx;
      if (cnt > 0) {
        gridR[idx] = sr / cnt; gridG[idx] = sg / cnt; gridB[idx] = sb / cnt;
      } else {
        gridR[idx] = 236; gridG[idx] = 234; gridB[idx] = 228;
      }
    }
  }

  // Smooth coarse illumination field with 3x3 Gaussian kernel so ink clusters never dent local paper tone
  const sR = new Float32Array(gw * gh);
  const sG = new Float32Array(gw * gh);
  const sB = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let wr = 0, wg = 0, wb = 0, wt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(gh - 1, gy + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(gw - 1, gx + dx));
          const w = (dx === 0 && dy === 0) ? 4 : (dx === 0 || dy === 0) ? 2 : 1;
          const nIdx = ny * gw + nx;
          wr += gridR[nIdx] * w; wg += gridG[nIdx] * w; wb += gridB[nIdx] * w; wt += w;
        }
      }
      const idx = gy * gw + gx;
      sR[idx] = wr / wt; sG[idx] = wg / wt; sB[idx] = wb / wt;
    }
  }

  const sampleAt = (x, y) => {
    const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / blockSize - 0.5));
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / blockSize - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const i00 = y0 * gw + x0, i10 = y0 * gw + x1, i01 = y1 * gw + x0, i11 = y1 * gw + x1;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    return [
      sR[i00] * w00 + sR[i10] * w10 + sR[i01] * w01 + sR[i11] * w11,
      sG[i00] * w00 + sG[i10] * w10 + sG[i01] * w01 + sG[i11] * w11,
      sB[i00] * w00 + sB[i10] * w10 + sB[i01] * w01 + sB[i11] * w11,
    ];
  };

  // Estimate natural camera + paper fiber micro-grain amplitude
  const diffs = [];
  const stride = Math.max(3, Math.floor(Math.min(width, height) / 90));
  for (let y = stride; y < height - stride; y += stride) {
    for (let x = stride; x < width - stride; x += stride) {
      const off = (y * width + x) * 4;
      const [br, bg, bb] = sampleAt(x, y);
      const drop = Math.abs(br - data[off]) + Math.abs(bg - data[off + 1]) + Math.abs(bb - data[off + 2]);
      if (drop < 24) diffs.push(drop / 3);
    }
  }
  diffs.sort((a, b) => a - b);
  const medMad = diffs.length ? diffs[Math.floor(diffs.length * 0.55)] * 1.35 : 2.2;
  const grainStd = Math.max(1.1, Math.min(5.0, medMad));

  return { width, height, blockSize, gw, gh, sR, sG, sB, grainStd, sampleAt };
}

// Detect whether an unmasked pixel is a thin printed horizontal underline pixel (achromatic & vertically thin)
function isCleanHorizontalRulePixel(data, field, width, height, x, y) {
  if (x < 0 || x >= width || y < 2 || y >= height - 2) return false;
  const off = (y * width + x) * 4;
  const r = data[off], g = data[off + 1], b = data[off + 2];
  const [br, bg, bb] = field.sampleAt(x, y);
  const dR = br - r, dG = bg - g, dB = bb - b;
  const drop = 0.299 * dR + 0.587 * dG + 0.114 * dB;
  if (drop < 22) return false;
  // Printed underline is neutral gray/black (not blue pen or red seal)
  const chroma = Math.max(Math.abs(dR - dG), Math.abs(dG - dB), Math.abs(dR - dB));
  if (chroma > Math.max(18, drop * 0.28)) return false;
  // Vertically thin (clear paper within ±2..3 px above and below)
  const checkClear = ny => {
    if (ny < 0 || ny >= height) return false;
    const o2 = (ny * width + x) * 4;
    const [r2, g2, b2] = field.sampleAt(x, ny);
    const dr2 = 0.299 * (r2 - data[o2]) + 0.587 * (g2 - data[o2 + 1]) + 0.114 * (b2 - data[o2 + 2]);
    return dr2 < Math.max(15, drop * 0.42);
  };
  const upClear = checkClear(y - 2) || checkClear(y - 3);
  const dnClear = checkClear(y + 2) || checkClear(y + 3);
  return upClear && dnClear;
}

export function buildAutoHandwritingMask(imageData, {
  field = null,
  sensitivity = 'standard', // 'gentle' | 'standard' | 'strong'
  eraseRed = false,
} = {}) {
  const { width, height, data } = imageData;
  const n = width * height;
  const paperField = field || estimatePaperField(imageData);
  const mask = new Uint8Array(n);
  const cand = new Uint8Array(n); // 1 = mild colored ink, 2 = dark neutral ink core, 3 = strong printed black (protected from halo dilation!)

  // Compute main paper sheet luminance so outer wooden/dark desk borders are never misclassified as blue ink
  const gridLumas = [];
  for (let i = 0; i < paperField.sR.length; i++) {
    gridLumas.push(0.299 * paperField.sR[i] + 0.587 * paperField.sG[i] + 0.114 * paperField.sB[i]);
  }
  gridLumas.sort((a, b) => a - b);
  const sheetRefLuma = gridLumas.length ? gridLumas[Math.floor(gridLumas.length * 0.72)] : 210;
  const minPaperBgLuma = sheetRefLuma * 0.76;

  const seedChroma = sensitivity === 'strong' ? 11.5 : sensitivity === 'gentle' ? 18.5 : 14.2;
  const seedRatio = sensitivity === 'strong' ? 0.16 : sensitivity === 'gentle' ? 0.25 : 0.195;
  const lowChroma = sensitivity === 'strong' ? 6.5 : sensitivity === 'gentle' ? 10.5 : 8.0;
  const lowRatio = sensitivity === 'strong' ? 0.10 : sensitivity === 'gentle' ? 0.15 : 0.12;

  const seedQueue = [];

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const p = rowOff + x;
      const off = p * 4;
      const r = data[off], g = data[off + 1], b = data[off + 2];
      const [br, bg, bb] = paperField.sampleAt(x, y);
      const bgLuma = 0.299 * br + 0.587 * bg + 0.114 * bb;
      if (bgLuma < minPaperBgLuma) continue;
      const dR = br - r, dG = bg - g, dB = bb - b;
      const drop = 0.299 * dR + 0.587 * dG + 0.114 * dB;
      const maxAbsorb = Math.max(dR, dG, dB);
      if (maxAbsorb < 10 && drop < 7) continue;

      // Red ink / red seal score (absorbs G and B while reflecting R)
      const redExcess = 0.5 * (dG + dB) - dR;
      if (!eraseRed && redExcess > 11 && redExcess > (0.55 * dR + 0.45 * dG - dB)) {
        continue; // Protect red official stamp/seal!
      }

      // Blue / blue-black / purple pen score (absorbs R and G more than B)
      const blueExcess = 0.56 * dR + 0.44 * dG - dB;
      // Green / cyan pen score (absorbs R and B more than G)
      const greenExcess = 0.55 * dR + 0.45 * dB - dG;
      const colorExcess = Math.max(blueExcess, greenExcess * 0.92, eraseRed ? redExcess : -999);
      const denom = Math.max(22, drop);
      const colorRatio = colorExcess / denom;

      if (colorExcess >= seedChroma && colorRatio >= seedRatio) {
        mask[p] = 1;
        seedQueue.push(p);
      } else if (colorExcess >= lowChroma && colorRatio >= lowRatio) {
        cand[p] = 1;
      } else if (drop >= 46 && colorExcess < 4.5) {
        // Strong achromatic printed black typography — protect from adjacent blue-pen dilation!
        cand[p] = 3;
      } else if (drop >= 24 && colorExcess >= 4.5) {
        // Dark ink core that belongs to a saturated blue-black gel pen stroke
        cand[p] = 2;
      }
    }
  }

  // Stage 1: Hysteresis flood-fill into connected mild-colored ink (`cand === 1`)
  let head = 0;
  while (head < seedQueue.length) {
    const p = seedQueue[head++];
    const x = p % width, y = (p - x) / width;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const np = ny * width + nx;
        if (!mask[np] && cand[np] === 1) {
          mask[np] = 1;
          seedQueue.push(np);
        }
      }
    }
  }

  // Stage 2: Absorb dark blue-black stroke cores (`cand === 2`) strictly within 2px of confirmed colored pen ink
  // (without bleeding along horizontal printed underlines or into adjacent printed black characters!)
  const coreHits = [];
  for (let r = 0; r < 2; r++) {
    coreHits.length = 0;
    for (let y = 1; y < height - 1; y++) {
      const rowOff = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = rowOff + x;
        if (mask[p] || cand[p] !== 2) continue;
        if (isCleanHorizontalRulePixel(data, paperField, width, height, x, y)) continue;
        let coloredNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (mask[(y + dy) * width + (x + dx)]) coloredNeighbors++;
          }
        }
        if (coloredNeighbors >= 2) coreHits.push(p);
      }
    }
    for (const p of coreHits) mask[p] = 1;
  }

  // Stage 3: 2px morphological dilation to swallow faint anti-aliased pen halos cleanly (never eating protected printed black `cand === 3`)
  let current = mask;
  const dilateTo = (arr, idx) => { if (cand[idx] !== 3) arr[idx] = 1; };
  for (let pass = 0; pass < 2; pass++) {
    const dilated = new Uint8Array(current);
    for (let y = 1; y < height - 1; y++) {
      const rowOff = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = rowOff + x;
        if (current[p]) {
          dilateTo(dilated, p - 1);
          dilateTo(dilated, p + 1);
          dilateTo(dilated, p - width);
          dilateTo(dilated, p + width);
          if (pass === 0) {
            dilateTo(dilated, p - width - 1);
            dilateTo(dilated, p - width + 1);
            dilateTo(dilated, p + width - 1);
            dilateTo(dilated, p + width + 1);
          }
        }
      }
    }
    current = dilated;
  }

  return { mask: current, field: paperField };
}

export function inpaintPaperMask(imageData, mask, {
  field = null,
  preserveUnderlines = true,
  seed = 20261214,
} = {}) {
  const { width, height, data } = imageData;
  const paperField = field || estimatePaperField(imageData);
  const out = new Uint8ClampedArray(data);
  const workMask = new Uint8Array(mask);

  // Step 1: Reconstruct continuous horizontal printed underlines where erased pen strokes crossed them!
  if (preserveUnderlines) {
    const maxGap = Math.max(24, Math.min(54, Math.round(width * 0.045)));
    for (let y = 2; y < height - 2; y++) {
      const rowOff = y * width;
      let x = 1;
      while (x < width - 1) {
        if (!workMask[rowOff + x]) { x++; continue; }
        const startX = x;
        while (x < width - 1 && workMask[rowOff + x]) x++;
        const endX = x - 1; // inclusive
        const gapLen = endX - startX + 1;
        if (gapLen <= maxGap) {
          // Check 1..4 px outside left and right of the masked span for a clean printed underline!
          let leftAnchor = -1, rightAnchor = -1;
          for (let lx = startX - 1; lx >= Math.max(1, startX - 5); lx--) {
            if (!workMask[rowOff + lx] && isCleanHorizontalRulePixel(data, paperField, width, height, lx, y)) {
              leftAnchor = lx; break;
            }
          }
          for (let rx = endX + 1; rx <= Math.min(width - 2, endX + 5); rx++) {
            if (!workMask[rowOff + rx] && isCleanHorizontalRulePixel(data, paperField, width, height, rx, y)) {
              rightAnchor = rx; break;
            }
          }
          if (leftAnchor >= 0 && rightAnchor >= 0) {
            const lOff = (rowOff + leftAnchor) * 4, rOff = (rowOff + rightAnchor) * 4;
            const span = Math.max(1, rightAnchor - leftAnchor);
            for (let gx = startX; gx <= endX; gx++) {
              const t = (gx - leftAnchor) / span;
              const p = rowOff + gx, o = p * 4;
              out[o] = Math.round(data[lOff] * (1 - t) + data[rOff] * t);
              out[o + 1] = Math.round(data[lOff + 1] * (1 - t) + data[rOff + 1] * t);
              out[o + 2] = Math.round(data[lOff + 2] * (1 - t) + data[rOff + 2] * t);
              workMask[p] = 0; // Keep reconstructed underline anchored during paper diffusion!
            }
          }
        }
      }
    }
  }

  // Collect remaining masked pixels & initialize them to local smooth paper illumination `(bgR, bgG, bgB)`
  const maskedIndices = [];
  const fR = new Float32Array(width * height);
  const fG = new Float32Array(width * height);
  const fB = new Float32Array(width * height);
  const usableBoundary = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const p = rowOff + x, o = p * 4;
      const [br, bg, bb] = paperField.sampleAt(x, y);
      if (workMask[p]) {
        maskedIndices.push(p);
        fR[p] = br; fG[p] = bg; fB[p] = bb;
      } else {
        const r = out[o], g = out[o + 1], b = out[o + 2];
        const drop = 0.299 * (br - r) + 0.587 * (bg - g) + 0.114 * (bb - b);
        // Only allow clean paper pixels (not dark adjacent printed characters!) to serve as Dirichlet boundary values
        if (drop < 16) {
          usableBoundary[p] = 1;
          fR[p] = r; fG[p] = g; fB[p] = b;
        } else {
          fR[p] = br; fG[p] = bg; fB[p] = bb;
        }
      }
    }
  }

  // Step 2: 10-pass harmonic Gauss-Seidel relaxation so paper lighting & tint match surrounding pixels seamlessly
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < maskedIndices.length; i++) {
      const p = maskedIndices[i];
      const x = p % width, y = (p - x) / width;
      let sr = 0, sg = 0, sb = 0, cnt = 0;
      if (x > 0) { const q = p - 1; if (workMask[q] || usableBoundary[q]) { sr += fR[q]; sg += fG[q]; sb += fB[q]; cnt++; } }
      if (x + 1 < width) { const q = p + 1; if (workMask[q] || usableBoundary[q]) { sr += fR[q]; sg += fG[q]; sb += fB[q]; cnt++; } }
      if (y > 0) { const q = p - width; if (workMask[q] || usableBoundary[q]) { sr += fR[q]; sg += fG[q]; sb += fB[q]; cnt++; } }
      if (y + 1 < height) { const q = p + width; if (workMask[q] || usableBoundary[q]) { sr += fR[q]; sg += fG[q]; sb += fB[q]; cnt++; } }
      if (cnt > 0) {
        fR[p] = sr / cnt; fG[p] = sg / cnt; fB[p] = sb / cnt;
      }
    }
  }

  // Step 3: Write back with subtle natural camera/paper micro-grain so erased spots never look plastic
  const grain = paperField.grainStd;
  for (let i = 0; i < maskedIndices.length; i++) {
    const p = maskedIndices[i];
    const x = p % width, y = (p - x) / width;
    let h = Math.imul((x ^ Math.imul(y, 374761393)) ^ seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const n1 = (((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5) * 2 * grain;
    const o = p * 4;
    out[o] = clampByte(Math.round(fR[p] + n1));
    out[o + 1] = clampByte(Math.round(fG[p] + n1 * 0.96));
    out[o + 2] = clampByte(Math.round(fB[p] + n1 * 0.92));
    out[o + 3] = 255;
  }

  return { data: out, width, height, erasedPixels: maskedIndices.length, field: paperField };
}

export function erasePaperHandwriting(imageData, {
  sensitivity = 'standard',
  eraseRed = false,
  preserveUnderlines = true,
} = {}) {
  const { mask, field } = buildAutoHandwritingMask(imageData, { sensitivity, eraseRed });
  const result = inpaintPaperMask(imageData, mask, { field, preserveUnderlines });
  return { ...result, mask };
}

export function erasePaperRect(currentImageData, baseField, rect, { preserveUnderlines = true } = {}) {
  const { width, height } = currentImageData;
  const x0 = Math.max(0, Math.floor(Math.min(rect.x0, rect.x1)));
  const y0 = Math.max(0, Math.floor(Math.min(rect.y0, rect.y1)));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(rect.x0, rect.x1)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(rect.y0, rect.y1)));
  const mask = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width;
    for (let x = x0; x <= x1; x++) mask[rowOff + x] = 1;
  }
  return inpaintPaperMask(currentImageData, mask, { field: baseField, preserveUnderlines });
}

export const PAPER_ERASER_HTML = `
<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-right:28px">
  <div>
    <h2 id="modalTitle" style="margin:0">擦除纸面原有字迹 · 还原干净底纸</h2>
    <p class="payment-note" style="margin:4px 0 0">支持一键自动擦除蓝/彩笔手写字迹（保留印刷黑字、下划线与红色印章），或用涂抹笔 / 框选擦除任意黑笔字迹与签名。</p>
  </div>
</div>
<div class="eraser-toolbar">
  <div class="eraser-tool-group">
    <button type="button" id="eraserAutoBlueBtn" class="button primary admin-mini-btn">⚡ 一键自动擦除蓝/彩笔字迹</button>
    <label style="font-size:11.5px;color:#5b6b53;display:inline-flex;align-items:center;gap:4px">
      力度
      <select id="eraserSensitivity" style="padding:4px 18px 4px 7px;font-size:11.5px">
        <option value="standard" selected>标准（推荐）</option>
        <option value="strong">强力去笔迹</option>
        <option value="gentle">轻柔保细节</option>
      </select>
    </label>
    <label style="font-size:11.5px;color:#5b6b53;display:inline-flex;align-items:center;gap:4px;cursor:pointer">
      <input type="checkbox" id="eraserKeepLines" checked>保留印刷下划线
    </label>
    <label style="font-size:11.5px;color:#5b6b53;display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="默认保护红色公章与红字，勾选后一并擦除">
      <input type="checkbox" id="eraserIncludeRed">同时擦红笔
    </label>
  </div>
  <div class="eraser-tool-group">
    <button type="button" class="eraser-tool-btn selected" data-eraser-mode="brush">🖌️ 涂抹擦除</button>
    <button type="button" class="eraser-tool-btn" data-eraser-mode="box">▭ 框选擦除</button>
    <button type="button" class="eraser-tool-btn" data-eraser-mode="restore">↩ 涂抹恢复原迹</button>
    <label id="eraserBrushSizeWrap" style="font-size:11.5px;color:#5b6b53;display:inline-flex;align-items:center;gap:5px">
      笔刷 <input type="range" id="eraserBrushSize" min="8" max="90" value="28" style="width:76px;margin:0">
    </label>
    <button type="button" id="eraserUndoBtn" class="button secondary admin-mini-btn" disabled>撤销</button>
    <button type="button" id="eraserResetBtn" class="button secondary admin-mini-btn">还原原图</button>
  </div>
</div>
<div class="eraser-stage" id="eraserStage">
  <div class="eraser-canvas-wrap" id="eraserCanvasWrap">
    <canvas id="eraserMainCanvas" aria-label="纸面字迹擦除画布"></canvas>
    <canvas id="eraserOverlayCanvas" class="eraser-overlay-canvas" aria-hidden="true"></canvas>
  </div>
</div>
<div class="eraser-footer">
  <span id="eraserStatusNote" class="payment-note" style="margin:0">提示：点「一键自动擦除」可瞬间清除蓝/彩笔字迹；黑笔字迹或签名可直接用鼠标左键涂抹或框选擦除，自动融合真实纸纹。</span>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    <button type="button" id="eraserCancelBtn" class="button secondary">取消</button>
    <button type="button" id="eraserApplyOnlyBtn" class="button secondary">仅应用为干净底纸</button>
    <button type="button" id="eraserApplyAndWriteBtn" class="button primary">✓ 完成擦除，开始点击纸面书写</button>
  </div>
</div>
`;

export function mountPaperEraser({ root, sourceImage, filename = 'cleaned-paper.png', onApply, onCancel, notify = () => {} }) {
  const $ = id => root.querySelector('#' + id);
  const mainCanvas = $('eraserMainCanvas');
  const overlayCanvas = $('eraserOverlayCanvas');
  const ctx = mainCanvas.getContext('2d', { willReadFrequently: true });
  const oCtx = overlayCanvas.getContext('2d');

  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  const scale = Math.min(1, 1800 / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));
  mainCanvas.width = overlayCanvas.width = w;
  mainCanvas.height = overlayCanvas.height = h;

  ctx.drawImage(sourceImage, 0, 0, w, h);
  const originalSnap = ctx.getImageData(0, 0, w, h);
  const baseField = estimatePaperField(originalSnap);
  const history = [];

  let toolMode = 'brush'; // 'brush' | 'box' | 'restore'
  let drawing = false;
  let strokeMask = null;
  let lastPt = null;
  let boxStart = null;
  let disposed = false;

  const pushHistory = () => {
    history.push(new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data));
    if (history.length > 15) history.shift();
    $('eraserUndoBtn').disabled = history.length === 0;
  };

  const canvasPoint = event => {
    const rect = mainCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(w - 1, (event.clientX - rect.left) / rect.width * w)),
      y: Math.max(0, Math.min(h - 1, (event.clientY - rect.top) / rect.height * h)),
    };
  };

  const stampBrush = (mask, a, b, radius) => {
    const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const steps = Math.ceil(dist / Math.max(1.5, radius * 0.3));
    const r2 = radius * radius;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = a.x + (b.x - a.x) * t, cy = a.y + (b.y - a.y) * t;
      const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(w - 1, Math.ceil(cx + radius));
      const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(h - 1, Math.ceil(cy + radius));
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy, rowOff = y * w;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy <= r2) mask[rowOff + x] = 1;
        }
      }
    }
  };

  root.querySelectorAll('[data-eraser-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      toolMode = btn.dataset.eraserMode;
      root.querySelectorAll('[data-eraser-mode]').forEach(b => b.classList.toggle('selected', b === btn));
      $('eraserBrushSizeWrap').hidden = toolMode === 'box';
      mainCanvas.style.cursor = 'crosshair';
    });
  });
  mainCanvas.style.cursor = 'crosshair';

  $('eraserAutoBlueBtn').addEventListener('click', () => {
    pushHistory();
    const cur = ctx.getImageData(0, 0, w, h);
    const res = erasePaperHandwriting(cur, {
      sensitivity: $('eraserSensitivity').value,
      eraseRed: $('eraserIncludeRed').checked,
      preserveUnderlines: $('eraserKeepLines').checked,
    });
    ctx.putImageData(new ImageData(res.data, w, h), 0, 0);
    const pct = ((res.erasedPixels / (w * h)) * 100).toFixed(1);
    $('eraserStatusNote').textContent = res.erasedPixels > 40
      ? `已自动擦除纸面原有彩/蓝笔手写字迹（修补 ${pct}% 像素并保留纸纹与印刷字）；如有残余或黑笔字可继续涂抹/框选擦除。`
      : '未检测到明显蓝/彩笔字迹；若是黑笔手写字或签名，请直接用「涂抹擦除」或「框选擦除」在字迹上拖动即可清除。';
  });

  $('eraserUndoBtn').addEventListener('click', () => {
    if (!history.length) return;
    const prev = history.pop();
    ctx.putImageData(new ImageData(prev, w, h), 0, 0);
    $('eraserUndoBtn').disabled = history.length === 0;
  });

  $('eraserResetBtn').addEventListener('click', () => {
    pushHistory();
    ctx.putImageData(new ImageData(new Uint8ClampedArray(originalSnap.data), w, h), 0, 0);
    $('eraserStatusNote').textContent = '已恢复为上传时的原始纸张图像。';
  });

  mainCanvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const p = canvasPoint(event);
    if (!p) return;
    event.preventDefault();
    mainCanvas.setPointerCapture?.(event.pointerId);
    drawing = true;
    lastPt = p;
    if (toolMode === 'box') {
      boxStart = p;
    } else {
      strokeMask = new Uint8Array(w * h);
      const rad = Number($('eraserBrushSize').value) * (w / 900);
      stampBrush(strokeMask, p, p, Math.max(4, rad));
      oCtx.clearRect(0, 0, w, h);
      oCtx.fillStyle = toolMode === 'restore' ? 'rgba(69, 135, 92, 0.34)' : 'rgba(216, 118, 88, 0.36)';
      oCtx.beginPath();
      oCtx.arc(p.x, p.y, Math.max(4, rad), 0, Math.PI * 2);
      oCtx.fill();
    }
  });

  mainCanvas.addEventListener('pointermove', event => {
    const p = canvasPoint(event);
    if (!p) return;
    if (!drawing) return;
    const rad = Math.max(4, Number($('eraserBrushSize').value) * (w / 900));
    if (toolMode === 'box' && boxStart) {
      oCtx.clearRect(0, 0, w, h);
      const x = Math.min(boxStart.x, p.x), y = Math.min(boxStart.y, p.y);
      const bw = Math.abs(p.x - boxStart.x), bh = Math.abs(p.y - boxStart.y);
      oCtx.fillStyle = 'rgba(216, 118, 88, 0.20)';
      oCtx.strokeStyle = '#d87658';
      oCtx.lineWidth = Math.max(1.5, w / 500);
      oCtx.fillRect(x, y, bw, bh);
      oCtx.strokeRect(x, y, bw, bh);
    } else if (strokeMask && lastPt) {
      stampBrush(strokeMask, lastPt, p, rad);
      oCtx.strokeStyle = toolMode === 'restore' ? 'rgba(69, 135, 92, 0.36)' : 'rgba(216, 118, 88, 0.38)';
      oCtx.lineWidth = rad * 2;
      oCtx.lineCap = 'round';
      oCtx.beginPath();
      oCtx.moveTo(lastPt.x, lastPt.y);
      oCtx.lineTo(p.x, p.y);
      oCtx.stroke();
      lastPt = p;
    }
  });

  const finishPointer = event => {
    if (!drawing) return;
    drawing = false;
    const p = canvasPoint(event) || lastPt;
    oCtx.clearRect(0, 0, w, h);
    if (toolMode === 'box' && boxStart && p) {
      if (Math.abs(p.x - boxStart.x) >= 3 && Math.abs(p.y - boxStart.y) >= 3) {
        pushHistory();
        const cur = ctx.getImageData(0, 0, w, h);
        const res = erasePaperRect(cur, baseField, { x0: boxStart.x, y0: boxStart.y, x1: p.x, y1: p.y }, {
          preserveUnderlines: $('eraserKeepLines').checked,
        });
        ctx.putImageData(new ImageData(res.data, w, h), 0, 0);
        $('eraserStatusNote').textContent = '已框选擦除该区域字迹并融合周围纸张底色与纹理。';
      }
      boxStart = null;
      return;
    }
    if (strokeMask) {
      pushHistory();
      const cur = ctx.getImageData(0, 0, w, h);
      if (toolMode === 'restore') {
        const out = new Uint8ClampedArray(cur.data);
        for (let i = 0; i < strokeMask.length; i++) {
          if (!strokeMask[i]) continue;
          const o = i * 4;
          out[o] = originalSnap.data[o];
          out[o + 1] = originalSnap.data[o + 1];
          out[o + 2] = originalSnap.data[o + 2];
          out[o + 3] = 255;
        }
        ctx.putImageData(new ImageData(out, w, h), 0, 0);
        $('eraserStatusNote').textContent = '已恢复涂抹处的原始图像细节。';
      } else {
        const res = inpaintPaperMask(cur, strokeMask, {
          field: baseField,
          preserveUnderlines: $('eraserKeepLines').checked,
        });
        ctx.putImageData(new ImageData(res.data, w, h), 0, 0);
        $('eraserStatusNote').textContent = '已擦除涂抹处字迹并自然修补纸面纹理。';
      }
      strokeMask = null;
    }
  };

  mainCanvas.addEventListener('pointerup', finishPointer);
  mainCanvas.addEventListener('pointercancel', () => { drawing = false; strokeMask = null; boxStart = null; oCtx.clearRect(0, 0, w, h); });

  const commitCleanedPaper = async startSpotWriting => {
    $('eraserApplyAndWriteBtn').disabled = true;
    $('eraserApplyOnlyBtn').disabled = true;
    try {
      const blob = await new Promise((resolve, reject) =>
        mainCanvas.toBlob(b => (b ? resolve(b) : reject(new Error('生成干净底纸失败，请重试。'))), 'image/png'),
      );
      const cleanName = filename.replace(/\.[^.]+$/, '') + '-已擦除底纸.png';
      const file = new File([blob], cleanName, { type: 'image/png' });
      await onApply({ file, startSpotWriting });
    } catch (e) {
      notify(e.message || '应用底纸失败', true);
      if (!disposed) {
        $('eraserApplyAndWriteBtn').disabled = false;
        $('eraserApplyOnlyBtn').disabled = false;
      }
    }
  };

  $('eraserApplyOnlyBtn').addEventListener('click', () => commitCleanedPaper(false));
  $('eraserApplyAndWriteBtn').addEventListener('click', () => commitCleanedPaper(true));
  $('eraserCancelBtn').addEventListener('click', () => onCancel?.());

  return {
    close() {
      disposed = true;
      history.length = 0;
      mainCanvas.width = mainCanvas.height = 1;
      overlayCanvas.width = overlayCanvas.height = 1;
    },
  };
}
