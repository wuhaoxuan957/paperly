import { inpaintPaperMask } from './paper-eraser.mjs?v=20261214-real12';

// Robust paper-tone field for arbitrary eraser strokes. Unlike a per-block estimate,
// blocks fully covered by ink/photos are discarded and filled from surrounding clean paper,
// so erasing a large solid area still blends into the real paper rather than its old color.
function estimateRobustPaperField(imageData, blockSize = 24) {
  const { width, height, data } = imageData;
  const gw = Math.max(2, Math.ceil(width / blockSize));
  const gh = Math.max(2, Math.ceil(height / blockSize));
  const n = gw * gh;
  const values = new Float32Array(n * 3);
  const scores = new Float32Array(n);
  const valid = new Uint8Array(n);
  let validCount = 0;

  for (let gy = 0; gy < gh; gy++) {
    const y0 = gy * blockSize;
    const y1 = Math.min(height, y0 + blockSize);
    for (let gx = 0; gx < gw; gx++) {
      const x0 = gx * blockSize;
      const x1 = Math.min(width, x0 + blockSize);
      const candidates = [];
      const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 196)));
      for (let y = y0; y < y1; y += step) {
        let off = (y * width + x0) * 4;
        for (let x = x0; x < x1; x += step, off += 4 * step) {
          const r = data[off], g = data[off + 1], b = data[off + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          candidates.push({ score: luma - chroma * 1.25, r, g, b, luma, chroma });
        }
      }
      candidates.sort((a, b) => b.score - a.score);
      const count = Math.max(1, Math.floor(candidates.length * 0.30));
      let sr = 0, sg = 0, sb = 0, sl = 0, sc = 0;
      for (let i = 0; i < count; i++) {
        const c = candidates[i];
        sr += c.r; sg += c.g; sb += c.b; sl += c.luma; sc += c.chroma;
      }
      const idx = gy * gw + gx;
      values[idx * 3] = sr / count;
      values[idx * 3 + 1] = sg / count;
      values[idx * 3 + 2] = sb / count;
      scores[idx] = (0.299 * sr + 0.587 * sg + 0.114 * sb - 1.25 * sc) / count;
    }
  }

  // Reference brightness of the clean paper blocks (paper is normally the dominant bright,
  // low-chroma surface of a document photo). Blocks much darker than this are content blocks.
  const sortedScores = Array.from(scores).sort((a, b) => a - b);
  const reference = sortedScores[Math.floor(sortedScores.length * 0.68)] ?? 180;
  const threshold = reference * 0.66;
  for (let i = 0; i < n; i++) {
    const r = values[i * 3], g = values[i * 3 + 1], b = values[i * 3 + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (scores[i] >= threshold && chroma < 95) {
      valid[i] = 1;
      validCount++;
    }
  }
  if (validCount < Math.max(4, n * 0.05)) {
    // Degenerate images (no obvious paper majority) fall back to the brightest block.
    let best = 0;
    for (let i = 1; i < n; i++) if (scores[i] > scores[best]) best = i;
    for (let i = 0; i < n; i++) {
      values[i * 3] = values[best * 3];
      values[i * 3 + 1] = values[best * 3 + 1];
      values[i * 3 + 2] = values[best * 3 + 2];
    }
    valid.fill(1);
  } else {
    // Multi-source BFS from clean blocks to give dark/ink blocks the tone of the nearest paper.
    const filled = new Uint8Array(valid);
    const queue = new Int32Array(n);
    let head = 0, tail = 0;
    for (let i = 0; i < n; i++) if (filled[i]) queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % gw, cy = (cur - cx) / gw;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
        const ni = ny * gw + nx;
        if (filled[ni]) continue;
        filled[ni] = 1;
        values[ni * 3] = values[cur * 3];
        values[ni * 3 + 1] = values[cur * 3 + 1];
        values[ni * 3 + 2] = values[cur * 3 + 2];
        queue[tail++] = ni;
      }
    }
    // A few relaxation passes spread tone smoothly across the filled content blocks.
    for (let pass = 0; pass < 3; pass++) {
      const next = new Float32Array(values);
      for (let gy = 0; gy < gh; gy++) {
        for (let gx = 0; gx < gw; gx++) {
          const idx = gy * gw + gx;
          if (valid[idx]) continue;
          let sr = values[idx * 3], sg = values[idx * 3 + 1], sb = values[idx * 3 + 2], cnt = 1;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = gy + dy;
            if (ny < 0 || ny >= gh) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = gx + dx;
              if (nx < 0 || nx >= gw || (dx === 0 && dy === 0)) continue;
              const ni = ny * gw + nx;
              sr += values[ni * 3]; sg += values[ni * 3 + 1]; sb += values[ni * 3 + 2]; cnt++;
            }
          }
          next[idx * 3] = sr / cnt;
          next[idx * 3 + 1] = sg / cnt;
          next[idx * 3 + 2] = sb / cnt;
        }
      }
      values.set(next);
    }
  }

  // Smooth grid with a 3x3 Gaussian so ink and stamp boundaries never dent the paper tone.
  const sR = new Float32Array(n), sG = new Float32Array(n), sB = new Float32Array(n);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let wr = 0, wg = 0, wb = 0, wt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(gh - 1, gy + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(gw - 1, gx + dx));
          const w = (dx === 0 && dy === 0) ? 4 : (dx === 0 || dy === 0) ? 2 : 1;
          const ni = ny * gw + nx;
          wr += values[ni * 3] * w; wg += values[ni * 3 + 1] * w; wb += values[ni * 3 + 2] * w; wt += w;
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

  // Estimate natural paper/camera grain from clean paper pixels.
  const diffs = [];
  const stride = Math.max(3, Math.floor(Math.min(width, height) / 80));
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

const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8192;
const HISTORY_BYTES = 64 * 1024 * 1024;
const TILE_SIZE = 128;
const MAX_UNDO_STEPS = 64;

export const PIXEL_ERASER_HTML = `
  <style>
    .pixel-eraser{display:grid;gap:12px}
    .pixel-eraser h2,.pixel-eraser p{margin:0}.pixel-eraser [hidden]{display:none!important}
    .pixel-eraser-toolbar,.pixel-eraser-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
    .pixel-eraser-toolbar label{display:flex;align-items:center;gap:6px;flex:1 1 195px}
    .pixel-eraser-toolbar input{flex:1;min-width:72px}
    .pixel-eraser-toolbar output{min-width:52px;font-variant-numeric:tabular-nums}
    .pixel-eraser-stage{display:flex;align-items:center;justify-content:center;min-height:100px;max-width:100%;padding:8px;overflow:auto;background:#f7f7f7;border:1px solid #ddd;border-radius:8px}
    .pixel-eraser-canvas-wrap{position:relative;display:inline-flex;max-width:100%;line-height:0}
    .pixel-eraser-canvas{display:block;max-width:100%;max-height:55vh;width:auto;height:auto;object-fit:contain;touch-action:none;user-select:none;cursor:crosshair;background-color:#fafafa}
    .pixel-eraser-overlay{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
    .pixel-eraser-status{min-height:1.4em;font-size:12px;color:#687064}
    .pixel-eraser-actions{justify-content:flex-end}
    @media(max-width:520px){.pixel-eraser-actions .button{flex:1 1 auto}.pixel-eraser-canvas{max-height:43vh}}
  </style>
  <section class="pixel-eraser">
    <h2 id="modalTitle">纸面橡皮擦</h2>
    <p class="payment-note">在自己的图片上按住鼠标或手指涂抹要擦掉的内容。松开后会自动用周围的纸张颜色和纹理修补，其他区域保持原样，不会留下透明棋盘格。</p>
    <div class="pixel-eraser-toolbar">
      <label>笔刷大小 <input id="pixelEraseRadius" type="range" min="4" max="160" value="32" aria-label="笔刷大小"><output id="pixelEraseSize" for="pixelEraseRadius">32 px</output></label>
      <button type="button" id="pixelEraseUndo" class="button secondary" disabled>撤销</button>
      <button type="button" id="pixelEraseRevert" class="button secondary" disabled>恢复原图</button>
    </div>
    <div class="pixel-eraser-stage"><div class="pixel-eraser-canvas-wrap"><canvas id="pixelEraseCanvas" class="pixel-eraser-canvas" aria-label="纸面纹理修补画布"></canvas><canvas id="pixelEraseOverlay" class="pixel-eraser-overlay" aria-hidden="true"></canvas></div></div>
    <p class="pixel-eraser-status" id="pixelEraseStatus" aria-live="polite">拖动鼠标或手指开始擦除；松开后自动修补纸面。</p>
    <div class="pixel-eraser-actions">
      <button type="button" class="button secondary" id="pixelEraseCancel">关闭</button>
      <button type="button" class="button secondary" id="pixelEraseDownload">保存 PNG</button>
      <button type="button" class="button primary" id="pixelEraseApply" hidden>使用为纸张背景</button>
    </div>
  </section>
`;

export function mountPixelEraser({ root, sourceImage, filename = 'image.png', onSave, onApply, onClose, notify }) {
  const $ = id => root.querySelector('#' + id);
  const canvas = $('pixelEraseCanvas');
  const overlay = $('pixelEraseOverlay');
  const size = $('pixelEraseRadius');
  const sizeValue = $('pixelEraseSize');
  const undo = $('pixelEraseUndo');
  const revert = $('pixelEraseRevert');
  const download = $('pixelEraseDownload');
  const apply = $('pixelEraseApply');
  const cancel = $('pixelEraseCancel');
  const status = $('pixelEraseStatus');
  const width = sourceImage.naturalWidth || sourceImage.videoWidth || sourceImage.width;
  const height = sourceImage.naturalHeight || sourceImage.videoHeight || sourceImage.height;
  if (width < 1 || height < 1 || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error('图片尺寸过大。请使用边长不超过 8192 像素且总像素不超过 1600 万的图片。');
  }

  canvas.width = width;
  canvas.height = height;
  overlay.width = width;
  overlay.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const overlayContext = overlay.getContext('2d');
  if (!context || !overlayContext) throw new Error('当前浏览器无法创建图片画布。');

  const original = document.createElement('canvas');
  original.width = width;
  original.height = height;
  const originalContext = original.getContext('2d', { willReadFrequently: true });
  originalContext.drawImage(sourceImage, 0, 0, width, height);
  context.drawImage(original, 0, 0);

  const events = new AbortController();
  const history = [];
  let historyBytes = 0;
  let stroke = null;
  let droppedHistory = false;
  let activePointer = null;
  let lastPoint = null;
  let saving = false;
  let closed = false;
  let paperField = null;

  function getPaperField() {
    if (!paperField) {
      paperField = estimateRobustPaperField(originalContext.getImageData(0, 0, width, height));
    }
    return paperField;
  }

  apply.hidden = typeof onApply !== 'function';
  download.hidden = typeof onSave !== 'function';
  function controls() {
    undo.disabled = saving || !history.length || !!stroke;
    revert.disabled = saving || (!history.length && !droppedHistory) || !!stroke;
    download.disabled = saving || !!stroke;
    apply.disabled = saving || !!stroke;
    size.disabled = saving || !!stroke;
  }

  function listen(element, name, handler) {
    element.addEventListener(name, handler, { signal: events.signal });
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * width;
    const y = (event.clientY - bounds.top) / bounds.height * height;
    return { x: Math.min(width, Math.max(0, x)), y: Math.min(height, Math.max(0, y)) };
  }

  function saveTiles(from, to, radius) {
    if (!stroke) return;
    const tileLeft = Math.max(0, Math.floor((Math.min(from.x, to.x) - radius - 1) / TILE_SIZE));
    const tileTop = Math.max(0, Math.floor((Math.min(from.y, to.y) - radius - 1) / TILE_SIZE));
    const tileRight = Math.min(Math.ceil(width / TILE_SIZE) - 1, Math.floor((Math.max(from.x, to.x) + radius + 1) / TILE_SIZE));
    const tileBottom = Math.min(Math.ceil(height / TILE_SIZE) - 1, Math.floor((Math.max(from.y, to.y) + radius + 1) / TILE_SIZE));
    for (let row = tileTop; row <= tileBottom; row++) {
      for (let col = tileLeft; col <= tileRight; col++) {
        const key = row * Math.ceil(width / TILE_SIZE) + col;
        if (stroke.tiles.has(key)) continue;

        const x = col * TILE_SIZE;
        const y = row * TILE_SIZE;
        const tileWidth = Math.min(TILE_SIZE, width - x);
        const tileHeight = Math.min(TILE_SIZE, height - y);
        const data = context.getImageData(x, y, tileWidth, tileHeight);
        while (history.length && historyBytes + stroke.bytes + data.data.byteLength > HISTORY_BYTES) {
          historyBytes -= history.shift().bytes;
          droppedHistory = true;
        }
        stroke.tiles.set(key, { x, y, data });
        stroke.bytes += data.data.byteLength;
      }
    }
  }

  function stampBrush(mask, from, to, radius) {
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, radius * 0.35)));
    const r2 = radius * radius;
    for (let s = 0; s <= steps; s++) {
      const t = steps ? s / steps : 0;
      const cx = from.x + (to.x - from.x) * t;
      const cy = from.y + (to.y - from.y) * t;
      const x0 = Math.max(0, Math.floor(cx - radius));
      const x1 = Math.min(width - 1, Math.ceil(cx + radius));
      const y0 = Math.max(0, Math.floor(cy - radius));
      const y1 = Math.min(height - 1, Math.ceil(cy + radius));
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        const rowOff = y * width;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy <= r2) mask[rowOff + x] = 1;
        }
      }
    }
  }

  function preview(from, to, radius) {
    overlayContext.save();
    overlayContext.fillStyle = 'rgba(216, 118, 88, 0.36)';
    overlayContext.strokeStyle = 'rgba(216, 118, 88, 0.36)';
    overlayContext.lineWidth = Math.max(1, radius * 2);
    overlayContext.lineCap = 'round';
    overlayContext.lineJoin = 'round';
    if (from.x === to.x && from.y === to.y) {
      overlayContext.beginPath();
      overlayContext.arc(from.x, from.y, Math.max(1, radius), 0, Math.PI * 2);
      overlayContext.fill();
    } else {
      overlayContext.beginPath();
      overlayContext.moveTo(from.x, from.y);
      overlayContext.lineTo(to.x, to.y);
      overlayContext.stroke();
    }
    overlayContext.restore();
  }

  function finishStroke(commit) {
    if (!stroke) return;
    const finished = stroke;
    const pointer = activePointer;
    stroke = null;
    activePointer = null;
    lastPoint = null;
    overlayContext.clearRect(0, 0, width, height);
    if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);

    if (!commit) {
      status.textContent = '已取消本次擦除。';
      controls();
      return;
    }

    if (finished.tiles.size) {
      try {
        status.textContent = '正在用周围纸张纹理修补…';
        const current = context.getImageData(0, 0, width, height);
        const result = inpaintPaperMask(current, finished.mask, {
          field: getPaperField(),
          preserveUnderlines: true,
        });
        context.putImageData(new ImageData(result.data, width, height), 0, 0);
        history.push({ tiles: finished.tiles, bytes: finished.bytes });
        historyBytes += finished.bytes;
        while (history.length > MAX_UNDO_STEPS) {
          historyBytes -= history.shift().bytes;
          droppedHistory = true;
        }
        status.textContent = '已擦除，并用周围的纸张纹理修补；其他区域保持原样。';
      } catch (error) {
        status.textContent = error.message || '修补纸面失败，请重试。';
        notify?.(status.textContent, true);
      }
    }
    controls();
  }

  listen(canvas, 'pointerdown', event => {
    if (saving || closed || activePointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    activePointer = event.pointerId;
    const radius = Math.max(2, Number(size.value) / 2);
    stroke = { tiles: new Map(), bytes: 0, mask: new Uint8Array(width * height), radius };
    canvas.setPointerCapture(activePointer);
    lastPoint = position(event);
    stampBrush(stroke.mask, lastPoint, lastPoint, radius);
    saveTiles(lastPoint, lastPoint, radius);
    overlayContext.clearRect(0, 0, width, height);
    preview(lastPoint, lastPoint, radius);
    status.textContent = '松开后会自动修补纸面纹理。';
    controls();
  });

  listen(canvas, 'pointermove', event => {
    if (!stroke || event.pointerId !== activePointer) return;
    event.preventDefault();
    const samples = event.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) {
      const next = position(sample);
      stampBrush(stroke.mask, lastPoint, next, stroke.radius);
      saveTiles(lastPoint, next, stroke.radius);
      preview(lastPoint, next, stroke.radius);
      lastPoint = next;
    }
  });

  listen(canvas, 'pointerup', event => {
    if (activePointer === event.pointerId) finishStroke(true);
  });
  listen(canvas, 'pointercancel', event => {
    if (activePointer === event.pointerId) finishStroke(false);
  });
  listen(canvas, 'lostpointercapture', event => {
    if (activePointer === event.pointerId) finishStroke(true);
  });

  listen(size, 'input', () => {
    sizeValue.value = size.value + ' px';
  });

  listen(undo, 'click', () => {
    const last = history.pop();
    if (!last) return;
    historyBytes -= last.bytes;
    for (const tile of last.tiles.values()) context.putImageData(tile.data, tile.x, tile.y);
    status.textContent = '已撤销上一步。';
    controls();
  });

  listen(revert, 'click', () => {
    context.clearRect(0, 0, width, height);
    context.drawImage(original, 0, 0);
    overlayContext.clearRect(0, 0, width, height);
    history.length = 0;
    historyBytes = 0;
    droppedHistory = false;
    status.textContent = '已恢复原图。';
    controls();
  });

  async function saveImage(callback) {
    if (saving || closed || stroke || typeof callback !== 'function') return;
    saving = true;
    controls();
    status.textContent = '正在生成 PNG…';
    try {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(value => value ? resolve(value) : reject(new Error('图片保存失败。')), 'image/png');
      });
      if (closed) return;
      const name = String(filename || 'image.png').replace(/\.[^.]+$/, '') + '-已擦除.png';
      const file = new File([blob], name, { type: 'image/png' });
      await callback({ file, filename: name });
      if (!closed) status.textContent = 'PNG 已生成。';
    } catch (error) {
      if (!closed) {
        status.textContent = error.message || '图片保存失败。';
        notify?.(status.textContent, true);
      }
    } finally {
      saving = false;
      if (!closed) controls();
    }
  }

  listen(download, 'click', () => saveImage(onSave));
  listen(apply, 'click', () => saveImage(onApply));
  listen(cancel, 'click', () => onClose?.());
  controls();

  return {
    close() {
      if (closed) return;
      closed = true;
      events.abort();
      if (activePointer !== null && canvas.hasPointerCapture(activePointer)) canvas.releasePointerCapture(activePointer);
      history.length = 0;
      historyBytes = 0;
      stroke = null;
      canvas.width = 0;
      canvas.height = 0;
      overlay.width = 0;
      overlay.height = 0;
      original.width = 0;
      original.height = 0;
    }
  };
}
