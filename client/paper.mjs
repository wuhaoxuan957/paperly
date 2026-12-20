import { detectPaperCorners, validatePaperCorners } from './paper-rectify.mjs?v=20261123-font22';
import {
  detectPaperQuadFallback,
  detectCustomPaperLayout,
  warpQuadToFlatCanvas,
  rectifyPaperSheetForScene,
  isIdentityQuad,
} from './custom-paper-engine.mjs?v=20261214-real12';

const IDENTITY_CORNERS = Object.freeze([
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]);

function imageDimensions(width, height) {
  const ratio = width / height;
  if (!Number.isFinite(ratio) || ratio < 0.25 || ratio > 4) throw new Error('这张图片比例过长，请先裁剪成一张纸的范围。');
  const factor = 1123 / Math.max(width, height);
  return {
    paperSize: 'custom',
    customWidth: Math.round(width * factor),
    customHeight: Math.round(height * factor),
    customMmWidth: 297 * width / Math.max(width, height),
    customMmHeight: 297 * height / Math.max(width, height),
  };
}

function quadFlatDimensions(origW, origH, corners) {
  if (isIdentityQuad(corners)) return { w: origW, h: origH };
  const pts = corners.map(p => ({ x: p.x * origW, y: p.y * origH }));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = Math.max(64, Math.round((dist(pts[0], pts[1]) + dist(pts[3], pts[2])) / 2));
  const h = Math.max(64, Math.round((dist(pts[0], pts[3]) + dist(pts[1], pts[2])) / 2));
  const scale = Math.min(1, 2400 / Math.max(w, h));
  return { w: Math.max(64, Math.round(w * scale)), h: Math.max(64, Math.round(h * scale)) };
}

async function detectCornersFast(original, visionOptions = {}) {
  try {
    const cvPromise = detectPaperCorners(original, { ...visionOptions, timeoutMs: 2800 });
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000));
    return await Promise.race([cvPromise, timeoutPromise]);
  } catch {
    const scale = Math.min(1, 720 / Math.max(original.width, original.height));
    const c = document.createElement('canvas');
    c.width = Math.max(32, Math.round(original.width * scale));
    c.height = Math.max(32, Math.round(original.height * scale));
    try {
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(original, 0, 0, c.width, c.height);
      const fb = detectPaperQuadFallback(ctx.getImageData(0, 0, c.width, c.height));
      return {
        corners: fb.corners,
        confidence: fb.confidence,
        needsManual: false,
        status: fb.status,
        reason: fb.status === 'detected' ? '已自动识别纸面四角并保留真实桌面背景。' : '已保留原图实景背景。',
      };
    } finally {
      c.width = c.height = 1;
    }
  }
}

export async function readPaper(file, { pdfjs = window.pdfjsLib, onProgress = () => {}, confirmCorners, forceManual = false, initialCorners = null, visionOptions = {} } = {}) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
    throw new Error('纸张支持 JPG、PNG、WebP 图片，或 PDF 扫描件。');
  }
  if (file.size > (isPdf ? 25 : 15) * 1024 * 1024) throw new Error(isPdf ? '纸张 PDF 最大支持 25 MB。' : '纸张图片最大支持 15 MB。');
  if (!isPdf) {
    const original = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let rectifiedCanvas = null;
    try {
      onProgress('正在逐行追踪纸面格线与真实光影…');
      let corners = IDENTITY_CORNERS.map(p => ({ ...p }));
      let sceneCorners = IDENTITY_CORNERS.map(p => ({ ...p }));
      let detectedLayout = null;

      if (initialCorners || forceManual) {
        const detected = initialCorners
          ? { corners: validatePaperCorners(initialCorners), confidence: 1, needsManual: false, status: 'manual-confirmed' }
          : await detectCornersFast(original, visionOptions);
        corners = detected.corners;
        if (forceManual && confirmCorners) {
          const chosen = await confirmCorners(original, {
            ...detected,
            reason: '拖动四个角点对齐纸面四角；原图真实桌面背景与自然光影会自动保留。',
          });
          corners = chosen ? validatePaperCorners(chosen) : IDENTITY_CORNERS.map(p => ({ ...p }));
        }
        sceneCorners = corners;
      } else {
        // First trace printed lines/grids directly on the unwarped original photo!
        // Mode 1 ("直接用我的原图背景") keeps exact uncropped 1:1 photo geometry (`IDENTITY_CORNERS`),
        // while Mode 2 ("摆正纸面放入桌面场景") uses `sceneCorners` / `detectedLayout` to crop & rectify!
        detectedLayout = detectCustomPaperLayout(original);
        if (!detectedLayout) {
          const quad = await detectCornersFast(original, visionOptions);
          sceneCorners = quad.corners;
        }
      }

      const flatDim = quadFlatDimensions(original.width, original.height, corners);
      const sceneFlatDim = quadFlatDimensions(original.width, original.height, sceneCorners);
      const capScale = Math.min(1, 2200 / Math.max(flatDim.w, flatDim.h));
      const cw = Math.max(64, Math.round(flatDim.w * capScale));
      const ch = Math.max(64, Math.round(flatDim.h * capScale));

      // `originalCanvas` preserves exact uncropped original photo geometry for Mode 1 ("直接用我的原图背景")
      const origScale = Math.min(1, 2200 / Math.max(original.width, original.height));
      const ow = Math.max(64, Math.round(original.width * origScale));
      const oh = Math.max(64, Math.round(original.height * origScale));
      const originalCanvas = isIdentityQuad(corners)
        ? warpQuadToFlatCanvas(original, IDENTITY_CORNERS, ow, oh)
        : warpQuadToFlatCanvas(original, corners, cw, ch);

      if (!detectedLayout && !isIdentityQuad(corners)) {
        detectedLayout = detectCustomPaperLayout(originalCanvas);
      }

      // `rectifiedCanvas` straightens curved/foreshortened lines & trims outer desk / facing book pages
      // for Mode 2 ("把纸摆正放到电脑桌 / 书桌三大场景背景上")!
      const sb = detectedLayout?.sheetBounds;
      const sceneAspectW = sb ? Math.max(64, Math.round(original.width * Math.max(0.25, sb.right - sb.left))) : sceneFlatDim.w;
      const sceneAspectH = sb ? Math.max(64, Math.round(original.height * Math.max(0.25, sb.bottom - sb.top))) : sceneFlatDim.h;
      const sceneScale = Math.min(1, 2200 / Math.max(sceneAspectW, sceneAspectH));
      const sw = Math.max(64, Math.round(sceneAspectW * sceneScale));
      const sh = Math.max(64, Math.round(sceneAspectH * sceneScale));
      rectifiedCanvas = rectifyPaperSheetForScene(original, sceneCorners, detectedLayout, sw, sh);
      const scenePaperLayout = rectifiedCanvas.scenePaperLayout || (detectedLayout ? { ...detectedLayout, paperField: null } : null);

      originalCanvas.originalPhoto = original;
      originalCanvas.paperCorners = corners;
      originalCanvas.paperLayout = detectedLayout;
      rectifiedCanvas.paperLayout = scenePaperLayout;

      const originalDimensions = imageDimensions(
        isIdentityQuad(corners) ? original.width : flatDim.w,
        isIdentityQuad(corners) ? original.height : flatDim.h,
      );
      const sceneDimensions = imageDimensions(sceneAspectW, sceneAspectH);

      return {
        type: 'image',
        filename: file.name,
        pageCount: 1,
        dimensions: originalDimensions,
        originalDimensions,
        sceneDimensions,
        originalFile: file,
        originalImage: original,
        corners,
        paperLayout: detectedLayout,
        originalPaperLayout: detectedLayout,
        scenePaperLayout,
        hasPerspectiveQuad: !isIdentityQuad(corners) || Boolean(detectedLayout?.paperField),
        correction: detectedLayout?.hasDashedMidlines
          ? '已自动识别高校虚实线信笺纸实线行格，过滤虚线并贴合透视光影'
          : detectedLayout?.kind === 'lines'
            ? '已逐行追踪印刷横线弧度，支持原图背景与摆正放入桌面双模式'
            : !isIdentityQuad(corners)
              ? '已自动贴合纸面透视并保留原图真实背景'
              : '已保留原图真实背景与自然光影',
        get: async (_index = 0, _scale = 1.25, mode = 'original') =>
          mode === 'scene' ? rectifiedCanvas : originalCanvas,
        close() {
          if (originalCanvas) {
            delete originalCanvas.originalPhoto;
            delete originalCanvas.paperLayout;
            originalCanvas.width = originalCanvas.height = 1;
          }
          if (rectifiedCanvas) {
            delete rectifiedCanvas.scenePaperLayout;
            delete rectifiedCanvas.paperLayout;
            rectifiedCanvas.width = rectifiedCanvas.height = 1;
          }
          original.close?.();
        },
      };
    } catch (error) {
      if (rectifiedCanvas) rectifiedCanvas.width = rectifiedCanvas.height = 1;
      original.close?.();
      throw error;
    }
  }
  if (!pdfjs) throw new Error('PDF 纸张组件未加载，请刷新页面后重试。');
  const base = new URL('assets/', import.meta.url);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', base).href;
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: new URL('cmaps/', base).href, cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', base).href, isEvalSupported: false }).promise;
    if (pdf.numPages > 20) throw new Error('纸张模板 PDF 最多支持 20 页，长文会循环使用这些纸张。');
    let firstView;
    for (let i = 1; i <= pdf.numPages; i++) {
      onProgress(`正在检查第 ${i} / ${pdf.numPages} 张纸…`);
      const view = (await pdf.getPage(i)).getViewport({ scale: 1 });
      if (!firstView) firstView = view;
      if (Math.abs(view.width / view.height - firstView.width / firstView.height) > 0.015) throw new Error('这份纸张 PDF 的页面尺寸不一致，请先统一尺寸后上传。');
    }
    const dimensions = imageDimensions(firstView.width, firstView.height);
    dimensions.customMmWidth = firstView.width * 25.4 / 72;
    dimensions.customMmHeight = firstView.height * 25.4 / 72;
    const cache = new Map();
    const tasks = new Set();
    let disposed = false;
    const source = {
      type: 'pdf', filename: file.name, pageCount: pdf.numPages, dimensions,
      async get(index, scale = 1.5) {
        if (disposed) throw new Error('纸张已被替换。');
        const number = index % pdf.numPages + 1;
        const key = `${number}:${scale}`;
        if (cache.has(key)) { const cached = cache.get(key); cache.delete(key); cache.set(key, cached); return cached; }
        const promise = (async () => {
          const page = await pdf.getPage(number);
          const original = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: dimensions.customWidth * scale / original.width });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
          tasks.add(task);
          try { await task.promise; }
          finally { tasks.delete(task); }
          if (disposed) { canvas.width = 1; canvas.height = 1; throw new Error('纸张已被替换。'); }
          return canvas;
        })();
        cache.set(key, promise);
        while (cache.size > 3) {
          const oldestKey = cache.keys().next().value;
          const old = cache.get(oldestKey); cache.delete(oldestKey);
          old.then(canvas => { canvas.width = 1; canvas.height = 1; }).catch(() => {});
        }
        try { return await promise; }
        catch (error) { cache.delete(key); throw error; }
      },
      close() {
        disposed = true;
        for (const task of tasks) task.cancel();
        for (const promise of cache.values()) promise.then(canvas => { canvas.width = 1; canvas.height = 1; }).catch(() => {});
        cache.clear(); pdf.destroy().catch(() => {});
      },
    };
    return source;
  } catch (error) {
    if (pdf) await pdf.destroy();
    if (error.name === 'PasswordException') throw new Error('纸张 PDF 已加密，请解密后上传。');
    throw error;
  }
}
