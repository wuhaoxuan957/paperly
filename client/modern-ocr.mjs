// PP-OCRv5 runs entirely in a dedicated local worker. No image leaves this site.
import { planOcrTiles, mergeOcrTileResults } from './ocr-tiles.mjs?v=20261123-font22';
const ASSET = new URL('assets/ocr-modern/', import.meta.url);
let sdkPromise;
const abortError = () => new DOMException('已取消图片识别', 'AbortError');

export function cleanModernText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\u000c/g, '').replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff，。！？；：、）])/gu, '$1').replace(/[ \t]+\n/g, '\n').trim();
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 1;
}

function lineBox(item, index) {
  const points = (item.poly || []).map(p => Array.isArray(p) ? p : [p.x, p.y]).filter(p => p.every(Number.isFinite));
  if (!points.length || !String(item.text ?? '').trim()) return null;
  const left = Math.min(...points.map(p => p[0])), right = Math.max(...points.map(p => p[0]));
  const top = Math.min(...points.map(p => p[1])), bottom = Math.max(...points.map(p => p[1]));
  if (right <= left || bottom <= top) return null;
  return { ...item, text: cleanModernText(item.text), score: Math.max(0, Math.min(1, Number(item.score) || 0)), index, left, right, top, bottom, width: right - left, height: bottom - top, centerY: (top + bottom) / 2 };
}

// A genuine page-wide gutter separates columns; within each column use baselines.
// Keep the original recognized characters: layout reconstruction never guesses text.
export function orderOcrLines(items = []) {
  const boxes = items.map(lineBox).filter(Boolean);
  function order(lines, depth = 0) {
    if (lines.length < 2 || depth > 12) return lines;
    const typicalHeight = median(lines.map(line => line.height));
    const spans = lines.map(line => [line.left, line.right]).sort((a, b) => a[0] - b[0]);
    let end = spans[0][1], gutter = null;
    for (const [start, right] of spans.slice(1)) {
      if (start - end > Math.max(24, typicalHeight * 1.2) && (!gutter || start - end > gutter.width)) gutter = { x: (start + end) / 2, width: start - end };
      end = Math.max(end, right);
    }
    if (gutter) {
      const left = lines.filter(line => line.right < gutter.x), right = lines.filter(line => line.left > gutter.x);
      if (left.length && right.length) return [...order(left, depth + 1), ...order(right, depth + 1)];
    }
    const rows = [];
    for (const line of [...lines].sort((a, b) => a.centerY - b.centerY || a.left - b.left || a.index - b.index)) {
      const row = rows.find(candidate => Math.abs(candidate.centerY - line.centerY) <= Math.min(candidate.height, line.height) * 0.42);
      if (row) { row.lines.push(line); row.centerY = median(row.lines.map(part => part.centerY)); row.height = median(row.lines.map(part => part.height)); }
      else rows.push({ centerY: line.centerY, height: line.height, lines: [line] });
    }
    return rows.sort((a, b) => a.centerY - b.centerY).flatMap(row => row.lines.sort((a, b) => a.left - b.left || a.index - b.index));
  }
  return order(boxes);
}

export function formatModernResult(result, { label = 'PP-OCRv5 中文识别' } = {}) {
  const lines = orderOcrLines(result?.items), height = median(lines.map(line => line.height));
  let text = '', previous;
  for (const line of lines) {
    const sameRow = previous && Math.abs(previous.centerY - line.centerY) <= Math.min(previous.height, line.height) * 0.42;
    const afterColumn = previous && line.top < previous.top - height;
    const blank = previous && (afterColumn || line.top - previous.bottom > height * 0.85);
    text += (previous ? sameRow ? ' ' : blank ? '\n\n' : '\n' : '') + line.text;
    previous = line;
  }
  text = cleanModernText(text);
  const weight = lines.reduce((sum, line) => sum + Array.from(line.text).length, 0);
  const confidence = weight ? Math.round(lines.reduce((sum, line) => sum + line.score * Array.from(line.text).length, 0) / weight * 100) : 0;
  // PP-OCR gives line scores, not character scores. Show entire doubtful lines.
  const uncertain = [...new Set(lines.filter(line => line.score < 0.9 || line.review).map(line => line.text))];
  return { text, confidence, uncertain, label, engine: 'ppocr-v5', lines };
}

function loadSdk() {
  sdkPromise ||= import(new URL('paddleocr.mjs', ASSET).href).catch(error => {
    sdkPromise = null;
    throw new Error('中文识别组件未能加载，请检查网络后重试，或选择备用识别。', { cause: error });
  });
  return sdkPromise;
}

// Exported lifecycle boundary also permits deterministic failure/cancellation tests.
export async function runModernOcr(source, {
  signal, onProgress = () => {}, quality = 'best',
  sdkLoader = loadSdk,
  workerFactory = () => new Worker(new URL('ocr-worker.mjs?v=20261128-redraw2', ASSET), { type: 'module' }),
  initializationTimeout = 180000, recognitionTimeout = 240000, frames, tileCount = 1,
} = {}) {
  let instance, rawWorker, timer, finished = false, rejecting;
  const failure = new Promise((_, reject) => { rejecting = reject; });
  failure.catch(() => {});
  const wait = promise => Promise.race([promise, failure]);
  const terminate = () => { try { rawWorker?.terminate(); } catch { /* Already terminated. */ } };
  const fail = error => { if (!finished) { rejecting(error); terminate(); } };
  const abort = () => fail(abortError());
  const check = () => { if (signal?.aborted) throw abortError(); };
  const deadline = (milliseconds, message) => { clearTimeout(timer); timer = setTimeout(() => fail(new Error(message)), milliseconds); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    check(); onProgress('正在加载新版中文识别组件…', 8);
    deadline(initializationTimeout, '中文识别模型加载超时，请检查网络后重试，或选择备用识别。');
    const { PaddleOCR } = await wait(sdkLoader()); check();
    // initialize:false gives us the instance before any download or ONNX compile.
    instance = await wait(PaddleOCR.create({
      initialize: false,
      lang: 'ch', ocrVersion: 'PP-OCRv5',
      textDetectionModelName: 'PP-OCRv5_mobile_det',
      textRecognitionModelName: 'PP-OCRv5_mobile_rec',
      textDetectionModelAsset: { url: new URL('PP-OCRv5_mobile_det_onnx_infer.tar', ASSET).href },
      textRecognitionModelAsset: { url: new URL('PP-OCRv5_mobile_rec_onnx_infer.tar', ASSET).href },
      textDetectionBatchSize: 1, textRecognitionBatchSize: 1,
      // Single-thread WASM also works without SharedArrayBuffer/COOP/COEP.
      ortOptions: { backend: 'wasm', numThreads: 1, simd: true, proxy: false, wasmPaths: new URL('ort/', ASSET).href },
      worker: { createWorker() {
        check(); rawWorker = workerFactory();
        rawWorker.addEventListener?.('error', event => fail(new Error(event.message || '中文识别进程加载失败。')));
        rawWorker.addEventListener?.('messageerror', () => fail(new Error('中文识别进程通信失败，请重试。')));
        return rawWorker;
      } },
    })); check();
    onProgress('正在准备 PP-OCRv5 模型，首次使用需要下载…', 20);
    await wait(instance.initialize()); check();
    const parameters = {
      textDetLimitSideLen: quality === 'fast' ? 960 : 1536,
      textDetLimitType: 'max', textDetMaxSideLimit: 3200,
      textDetThresh: 0.3, textDetBoxThresh: 0.5, textDetUnclipRatio: 1.5,
      // Retain uncertain lines for manual review instead of silently dropping them.
      textRecScoreThresh: 0.05,
    };
    const collected = [];
    const sequence = frames ? frames() : [{source,tile:{x:0,y:0,width:1,height:1},scale:1}];
    let index = 0;
    for await (const frame of sequence) {
      try {
        check(); index++;
        deadline(recognitionTimeout, `第 ${index} 片识别超时，请裁剪后重试。`);
        onProgress(tileCount>1 ? `正在逐片精读：第 ${index} / ${tileCount} 片…` : '正在识别文字行与手写内容…', 40+Math.round((index-1)/tileCount*50));
        const results = await wait(instance.predict(frame.source, parameters)); check();
        collected.push({result:results?.[0],tile:frame.tile,scale:frame.scale});
      } finally { frame.close?.(); }
    }
    onProgress('正在整理文字顺序与待校对内容…', 95);
    return frames ? mergeOcrTileResults(collected) : collected[0]?.result;
  } catch (error) {
    if (signal?.aborted) throw abortError();
    throw error;
  } finally {
    finished = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
    // terminate is immediate, even if vendor dispose is stuck during init.
    // Give dispose one microtask to reject pending requests, without waiting on it.
    try { Promise.resolve(instance?.dispose()).catch(() => {}); } catch { /* Already disposed. */ }
    terminate();
  }
}

export async function recognizeModernImage(file, { crop = null, signal, onProgress = () => {}, quality = 'best', tileMode = 'auto', ...options } = {}) {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error('请选择 JPG、PNG 或 WebP 图片。');
  if (file.size > 15 * 1024 * 1024) throw new Error('识别图片最大 15 MB，请压缩后重试。');
  let image;
  try {
    if (signal?.aborted) throw abortError();
    onProgress('正在读取图片与裁剪区域…', 0);
    const decoding = createImageBitmap(file, { imageOrientation: 'from-image' });
    let rejectDecode;
    const abortedDecode = new Promise((_, reject) => { rejectDecode = reject; });
    const abortDecode = () => rejectDecode(abortError());
    signal?.addEventListener('abort', abortDecode, { once: true });
    // Browser decoding cannot itself be cancelled. Release a late bitmap as well.
    decoding.then(bitmap => { if (signal?.aborted) bitmap.close?.(); }, () => {});
    try { image = await Promise.race([decoding, abortedDecode]); }
    finally { signal?.removeEventListener('abort', abortDecode); }
    if (signal?.aborted) throw abortError();
    if (!image.width || !image.height || image.width * image.height > 60000000) throw new Error('图片尺寸过大或无法读取，请换一张清晰的图片。');
    const x = Math.round(Math.max(0, Math.min(0.98, crop?.x || 0)) * image.width), y = Math.round(Math.max(0, Math.min(0.98, crop?.y || 0)) * image.height);
    const width = Math.max(1, Math.min(image.width - x, Math.round((crop?.w || 1) * image.width))), height = Math.max(1, Math.min(image.height - y, Math.round((crop?.h || 1) * image.height)));
    const tiles=planOcrTiles(width,height,{mode:tileMode});
    async function* frames() {
      for(const tile of tiles) {
        if(signal?.aborted)throw abortError();
        const ratio=Math.min(1,(quality==='fast'?2400:3200)/Math.max(tile.width,tile.height));
        const page=document.createElement('canvas');page.width=Math.max(1,Math.round(tile.width*ratio));page.height=Math.max(1,Math.round(tile.height*ratio));
        const ctx=page.getContext('2d',{willReadFrequently:true});
        if(!ctx)throw new Error('浏览器无法读取图片，请更换浏览器重试。');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,page.width,page.height);ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,x+tile.x,y+tile.y,tile.width,tile.height,0,0,page.width,page.height);
        yield {source:page,tile,scale:ratio,close(){page.width=1;page.height=1;}};
      }
    }
    const result = formatModernResult(await runModernOcr(null, { ...options, signal, onProgress, quality, frames, tileCount:tiles.length }),{label:tiles.length>1 ? `长图分片精读 · ${tiles.length} 片` : 'PP-OCRv5 中文识别'});
    if (!result.text) throw new Error('没有识别到文字。请裁剪到正文，并使用正面拍摄、清晰的图片。');
    if (result.text.length > 50000) throw new Error('识别结果超过 50,000 字，请裁剪图片后再试。');
    onProgress('识别完成，请对照原图校对', 100);
    return { ...result, tileCount:tiles.length, alternatives: [result], selectedIndex: 0 };
  } finally {
    image?.close?.();
  }
}
