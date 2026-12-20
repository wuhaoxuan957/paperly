// Local paper geometry only. Uploaded pixels never leave the browser.
// Corners use normalized coordinates, ordered top-left, top-right, bottom-right,
// bottom-left. Automatic detection deliberately abstains on ambiguous edges.
let visionPromise;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a, b, c) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
const areaOf = points => Math.abs(points.reduce((sum, point, i) => { const next = points[(i + 1) % points.length]; return sum + point.x * next.y - next.x * point.y; }, 0)) / 2;
const median = values => { if (!values.length) return 0; const ordered = [...values].sort((a, b) => a - b); return ordered[Math.floor(ordered.length / 2)]; };
const defaultCanvas = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas; };

function dimensions(image) {
  const width = Number(image.naturalWidth || image.width), height = Number(image.naturalHeight || image.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 8 || height < 8) throw new Error('纸张图片尺寸无效。');
  if (width * height > 60000000) throw new Error('纸张图片过大，请使用小于 6000 万像素的图片。');
  return { width, height };
}

export function orderPaperCorners(points) {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))) throw new Error('请提供四个有效的纸张角点。');
  const center = points.reduce((p, q) => ({ x: p.x + q.x / 4, y: p.y + q.y / 4 }), { x: 0, y: 0 });
  const ordered = points.map(p => ({ x: p.x, y: p.y })).sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
  const first = ordered.reduce((best, p, i) => p.x + p.y < ordered[best].x + ordered[best].y ? i : best, 0);
  const result = [...ordered.slice(first), ...ordered.slice(0, first)];
  if (cross(result[0], result[1], result[2]) < 0) result.splice(1, 3, result[3], result[2], result[1]);
  const signs = result.map((p, i) => cross(p, result[(i + 1) % 4], result[(i + 2) % 4]));
  if (signs.some(value => value <= 1e-8) || areaOf(result) < 1e-6) throw new Error('纸张四角不能重合或交叉，请重新调整。');
  return result;
}

export function validatePaperCorners(points) {
  const corners = orderPaperCorners(points);
  if (corners.some(p => p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1)) throw new Error('纸张角点需位于图片内。');
  if (areaOf(corners) < 0.08 || corners.some((p, i) => distance(p, corners[(i + 1) % 4]) < 0.06)) throw new Error('框选的纸张范围过小，请调整四角。');
  return corners;
}

export function loadPaperVision({ url = new URL('assets/paper/opencv.js', import.meta.url).href, timeoutMs = 45000 } = {}) {
  if (visionPromise) return visionPromise;
  visionPromise = new Promise((resolve, reject) => {
    let settled = false, script;
    const finish = (error, cv) => {
      if (settled) return; settled = true; clearTimeout(timer);
      if (error) { script?.remove(); reject(error); } else {
        // Older Emscripten exposes a self-resolving .then() even after ready.
        // Remove that obsolete initialization hook before Promise assimilation.
        if (typeof cv?.then === 'function') delete cv.then;
        resolve(cv);
      }
    };
    const timer = setTimeout(() => finish(new Error('纸面校正组件加载超时，请检查网络后重试。')), timeoutMs);
    const use = candidate => {
      if (candidate?.Mat && candidate?.warpPerspective) { finish(null, candidate); return; }
      if (candidate && typeof candidate.then === 'function') { candidate.then(value => { if (value?.Mat) finish(null, value); else finish(new Error('纸面校正组件未能初始化。')); }, () => finish(new Error('纸面校正组件未能初始化。'))); return; }
      if (candidate) {
        const previous = candidate.onRuntimeInitialized;
        candidate.onRuntimeInitialized = () => { previous?.(); candidate.Mat ? finish(null, candidate) : finish(new Error('纸面校正组件未能初始化。')); };
        candidate.onAbort = () => finish(new Error('纸面校正组件未能初始化。'));
      } else finish(new Error('纸面校正组件未能加载。'));
    };
    if (globalThis.cv) { use(globalThis.cv); return; }
    script = document.createElement('script'); script.src = url; script.async = true;
    script.onload = () => use(globalThis.cv || globalThis.window?.cv);
    script.onerror = () => finish(new Error('纸面校正组件下载失败，请检查网络后重试。'));
    document.head.append(script);
  }).catch(error => { visionPromise = null; throw error; });
  return visionPromise;
}

function imageData(image, width, height, canvasFactory, { white = false } = {}) {
  const canvas = canvasFactory(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (white) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); }
  ctx.drawImage(image, 0, 0, width, height);
  return { canvas, pixels: ctx.getImageData(0, 0, width, height) };
}

function sampleGray(pixels, width, height, point) {
  const x = Math.round(point.x), y = Math.round(point.y);
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  const index = (y * width + x) * 4;
  // An alpha boundary is useful evidence even for a white PNG on transparency.
  return (pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114) * pixels[index + 3] / 255;
}

function evaluateCandidate(points, pixels, width, height) {
  const imageArea = width * height, area = areaOf(points), fraction = area / imageArea;
  if (fraction < 0.18 || fraction > 0.992) return null;
  const sides = points.map((p, i) => distance(p, points[(i + 1) % 4]));
  if (Math.min(...sides) < Math.min(width, height) * 0.13) return null;
  const aspect = (sides[0] + sides[2]) / (sides[1] + sides[3]);
  if (aspect < 0.25 || aspect > 4) return null;
  const center = points.reduce((p, q) => ({ x: p.x + q.x / 4, y: p.y + q.y / 4 }), { x: 0, y: 0 });
  const offset = clamp(Math.min(width, height) * 0.014, 4, 13), contrasts = [];
  for (let edge = 0; edge < 4; edge++) {
    const a = points[edge], b = points[(edge + 1) % 4], length = sides[edge];
    let nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if ((center.x - mid.x) * nx + (center.y - mid.y) * ny < 0) { nx *= -1; ny *= -1; }
    const values = [];
    for (let i = 2; i <= 10; i++) {
      const t = i / 12, point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const inside = sampleGray(pixels, width, height, { x: point.x + nx * offset, y: point.y + ny * offset });
      const outside = sampleGray(pixels, width, height, { x: point.x - nx * offset, y: point.y - ny * offset });
      if (inside !== null && outside !== null) values.push(Math.abs(inside - outside));
    }
    contrasts.push(values.length >= 5 ? median(values) : 0);
  }
  const strongSides = contrasts.filter(value => value >= 13).length;
  if (strongSides < 3 || median(contrasts) < 16) return null;
  const edgeScore = clamp(contrasts.reduce((sum, value) => sum + clamp(value / 65, 0, 1), 0) / 4, 0, 1);
  let geometry = 1;
  for (let i = 0; i < 4; i++) {
    const a = points[(i + 3) % 4], p = points[i], b = points[(i + 1) % 4];
    const cosine = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (distance(a, p) * distance(b, p));
    if (Math.abs(cosine) > 0.91) return null;
    geometry -= Math.abs(cosine) * 0.18;
  }
  const paperLuma = [];
  for (let u = 0.15; u < 0.9; u += 0.15) for (let v = 0.15; v < 0.9; v += 0.15) {
    const x = (1 - u) * (1 - v) * points[0].x + u * (1 - v) * points[1].x + u * v * points[2].x + (1 - u) * v * points[3].x;
    const y = (1 - u) * (1 - v) * points[0].y + u * (1 - v) * points[1].y + u * v * points[2].y + (1 - u) * v * points[3].y;
    paperLuma.push(sampleGray(pixels, width, height, { x, y }) || 0);
  }
  const brightness = clamp((median(paperLuma) - 85) / 130, 0, 1);
  if (brightness < 0.3) return null;
  const score = edgeScore * 0.51 + geometry * 0.19 + Math.sqrt(fraction) * 0.2 + brightness * 0.1;
  return { points, score, area: fraction, contrast: median(contrasts) };
}

/** Detects a visible planar paper boundary; does not crop on uncertain input. */
export async function detectPaperCorners(image, { cv: providedCv, canvasFactory = defaultCanvas, maxAnalysisEdge = 1000, confidenceThreshold = 0.78, signal } = {}) {
  if (signal?.aborted) throw new DOMException('已取消纸张校正', 'AbortError');
  const { width: originalWidth, height: originalHeight } = dimensions(image), cv = providedCv || await loadPaperVision();
  const scale = Math.min(1, clamp(maxAnalysisEdge, 400, 1400) / Math.max(originalWidth, originalHeight));
  const width = Math.round(originalWidth * scale), height = Math.round(originalHeight * scale);
  const { canvas, pixels } = imageData(image, width, height, canvasFactory);
  const source = cv.matFromImageData(pixels), gray = new cv.Mat(), blurred = new cv.Mat(), edges = new cv.Mat(), binary = new cv.Mat();
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const candidates = [];
  const inspect = mask => {
    const contours = new cv.MatVector(), hierarchy = new cv.Mat();
    try {
      cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i), approx = new cv.Mat(), hull = new cv.Mat();
        try {
          if (Math.abs(cv.contourArea(contour)) < width * height * 0.16) continue;
          cv.convexHull(contour, hull, false, true);
          const perimeter = cv.arcLength(hull, true);
          for (const epsilon of [0.012, 0.022, 0.035]) {
            cv.approxPolyDP(hull, approx, perimeter * epsilon, true);
            if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
            let points;
            try { points = orderPaperCorners(Array.from({ length: 4 }, (_, j) => ({ x: approx.data32S[j * 2], y: approx.data32S[j * 2 + 1] }))); } catch { continue; }
            const candidate = evaluateCandidate(points, pixels.data, width, height);
            if (candidate) candidates.push(candidate);
          }
        } finally { contour.delete(); approx.delete(); hull.delete(); }
      }
    } finally { contours.delete(); hierarchy.delete(); }
  };
  try {
    cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
    cv.Canny(blurred, edges, 35, 110);
    cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel); inspect(edges);
    cv.threshold(blurred, binary, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    cv.morphologyEx(binary, binary, cv.MORPH_CLOSE, kernel); inspect(binary);
    if (signal?.aborted) throw new DOMException('已取消纸张校正', 'AbortError');
    candidates.sort((a, b) => b.score - a.score);
    const unique = candidates.filter((candidate, i) => candidates.findIndex(other => other.points.every((p, j) => distance(p, candidate.points[j]) < Math.min(width, height) * 0.035)) === i);
    const best = unique[0], second = unique[1];
    const ambiguous = best && second && best.score - second.score < 0.055 && best.points.some((p, i) => distance(p, second.points[i]) > Math.min(width, height) * 0.09);
    const confident = Boolean(best && best.score >= confidenceThreshold && !ambiguous);
    const corners = best ? best.points.map(p => ({ x: p.x / width, y: p.y / height })) : [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    return { corners, confidence: best ? Math.round(best.score * 100) / 100 : 0, needsManual: !confident, status: confident ? 'detected' : 'manual', reason: confident ? '已识别纸张四角。' : ambiguous ? '图中有多个相近的纸面，请确认要使用的四角。' : '没有足够清晰的纸张边缘，已保留原图，请确认四角。' };
  } finally {
    source.delete(); gray.delete(); blurred.delete(); edges.delete(); binary.delete(); kernel.delete(); canvas.width = 1; canvas.height = 1;
  }
}

/** Warps caller-approved normalized corners, preserving source pixels. */
export async function rectifyPaper(image, points, { cv: providedCv, canvasFactory = defaultCanvas, maxOutputEdge = 4096, maxOutputPixels = 16000000, targetAspect, signal } = {}) {
  const normalized = validatePaperCorners(points), original = dimensions(image);
  if (signal?.aborted) throw new DOMException('已取消纸张校正', 'AbortError');
  const cv = providedCv || await loadPaperVision();
  const inputScale = Math.min(1, 3500 / Math.max(original.width, original.height), Math.sqrt(9000000 / (original.width * original.height)));
  const inputWidth = Math.round(original.width * inputScale), inputHeight = Math.round(original.height * inputScale);
  const corners = normalized.map(p => ({ x: p.x * (inputWidth - 1), y: p.y * (inputHeight - 1) }));
  let width = (distance(corners[0], corners[1]) + distance(corners[3], corners[2])) / 2;
  let height = (distance(corners[0], corners[3]) + distance(corners[1], corners[2])) / 2;
  if (targetAspect !== undefined) {
    const ratio = Number(targetAspect);
    if (!Number.isFinite(ratio) || ratio < 0.25 || ratio > 4) throw new Error('目标纸张比例无效。');
    const area = width * height; width = Math.sqrt(area * ratio); height = width / ratio;
  }
  const scale = Math.min(1, clamp(maxOutputEdge, 500, 6000) / Math.max(width, height), Math.sqrt(clamp(maxOutputPixels, 250000, 24000000) / (width * height)));
  width = Math.max(8, Math.round(width * scale)); height = Math.max(8, Math.round(height * scale));
  const input = imageData(image, inputWidth, inputHeight, canvasFactory, { white: true });
  const source = cv.matFromImageData(input.pixels), destination = new cv.Mat();
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap(p => [p.x, p.y]));
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]);
  const transform = cv.getPerspectiveTransform(from, to);
  let output;
  try {
    cv.warpPerspective(source, destination, transform, new cv.Size(width, height), cv.INTER_CUBIC, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
    output = canvasFactory(width, height);
    const ctx = output.getContext('2d'), pixels = ctx.createImageData(width, height);
    pixels.data.set(destination.data); ctx.putImageData(pixels, 0, 0);
    if (signal?.aborted) throw new DOMException('已取消纸张校正', 'AbortError');
    return { image: output, canvas: output, width, height, corners: normalized, status: 'rectified', needsManual: false, close() { output.width = 1; output.height = 1; } };
  } catch (error) { if (output) { output.width = 1; output.height = 1; } throw error; }
  finally { source.delete(); destination.delete(); from.delete(); to.delete(); transform.delete(); input.canvas.width = 1; input.canvas.height = 1; }
}

/** Safe default: uncertain detection returns the untouched caller-owned image. */
export async function preparePaperImage(image, options = {}) {
  let detection;
  try { detection = await detectPaperCorners(image, options); }
  catch (error) {
    if (error.name === 'AbortError') throw error;
    const { width, height } = dimensions(image);
    return { image, width, height, corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], confidence: 0, status: 'manual', needsManual: true, reason: '纸面校正暂不可用，已保留原图，可稍后重试。', error, close() {} };
  }
  if (detection.needsManual) { const { width, height } = dimensions(image); return { ...detection, image, width, height, close() {} }; }
  const result = await rectifyPaper(image, detection.corners, options);
  return { ...result, confidence: detection.confidence, reason: '已自动摆正纸面，原始图片仍保留。' };
}
