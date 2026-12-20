import { recognizeModernImage } from './modern-ocr.mjs?v=20261123-font22';

const ASSET = new URL('assets/ocr/', import.meta.url);
let library;
function loadLibrary() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!library) library = new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = new URL('tesseract.min.js', ASSET).href;
    script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('识别组件加载失败。'));
    script.onerror = () => reject(new Error('识别组件加载失败，请检查网络后重试。'));
    document.head.append(script);
  }).catch(error => { library = null; throw error; });
  return library;
}

export function cleanOcrText(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\u000c/g, '').replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff，。！？；：、）])/gu, '$1').replace(/[ \t]+\n/g, '\n').trim();
}
export function reflowOcrText(text) {
  return text.split(/\n\s*\n/).map(paragraph => paragraph.split('\n').reduce((out, line) => {
    if (!out) return line.trim();
    const next = line.trim();
    return out + (/[a-zA-Z\d]$/.test(out) && /^[a-zA-Z\d]/.test(next) ? ' ' : '') + next;
  }, '')).join('\n\n');
}

function enhanceImage(context, width, height) {
  const image = context.getImageData(0, 0, width, height), pixels = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) histogram[Math.round(pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114)]++;
  const count = width * height;
  let accumulated = 0, low = 0, high = 255;
  for (let i = 0; i < 256; i++) { accumulated += histogram[i]; if (accumulated >= count * 0.01) { low = i; break; } }
  accumulated = 0;
  for (let i = 255; i >= 0; i--) { accumulated += histogram[i]; if (accumulated >= count * 0.01) { high = i; break; } }
  const range = Math.max(40, high - low);
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    const value = Math.max(0, Math.min(255, ((gray - low) / range * 255 - 128) * 1.12 + 128));
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
  }
  context.putImageData(image, 0, 0);
}

function uncertainText(blocks = []) {
  const pieces = [];
  for (const block of blocks || []) for (const paragraph of block.paragraphs || []) for (const line of paragraph.lines || []) for (const word of line.words || []) {
    const symbols = word.symbols?.length ? word.symbols : [word];
    for (const symbol of symbols) if (symbol.confidence < 80 && symbol.text?.trim()) pieces.push(symbol.text.trim());
  }
  return [...new Set(pieces)];
}

export async function recognizeImage(file, options = {}) {
  const { engine = 'ppocr-v5' } = options;
  if (engine === 'tesseract') return recognizeTesseractImage(file, options);
  return recognizeModernImage(file, options);
}

export async function recognizeTesseractImage(file, { language = 'chi_sim+eng', quality = 'best', pageMode = '3', crop = null, onProgress = () => {}, signal } = {}) {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error('请选择 JPG、PNG 或 WebP 图片。');
  if (file.size > 15 * 1024 * 1024) throw new Error('识别图片最大 15 MB，请压缩后重试。');
  let image, worker, rawWorker, canvas, stopping;
  let aborting = false, reported = 0, pass = 1, finished = false, failed = false;
  let rejectOperation;
  const failure = new Promise((_, reject) => { rejectOperation = reject; });
  // The vendor can report initialization errors before createWorker settles.
  // Keep this rejection handled even when cancellation happens before an await.
  failure.catch(() => {});
  const wait = promise => Promise.race([promise, failure]);
  const stopWorker = () => {
    if (stopping) return stopping;
    const current = worker, raw = rawWorker;
    worker = null; rawWorker = null;
    if (!current && !raw) return Promise.resolve();
    stopping = (async () => {
      try {
        if (current) await current.terminate();
        else await raw.terminate();
      } catch {
        try { await raw?.terminate(); } catch { /* Already stopped. */ }
      }
    })();
    return stopping;
  };
  const fail = reason => {
    if (finished || failed) return;
    failed = true;
    rejectOperation(reason instanceof Error || reason?.name === 'AbortError' ? reason : new Error(reason?.message || String(reason)));
    void stopWorker();
  };
  const check = () => { if (signal?.aborted || aborting) throw new DOMException('已取消图片识别', 'AbortError'); };
  const abort = () => { aborting = true; fail(new DOMException('已取消图片识别', 'AbortError')); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    check(); onProgress('正在读取图片…', 0);
    const decoding = createImageBitmap(file, { imageOrientation: 'from-image' });
    decoding.then(bitmap => { if (finished || aborting) bitmap.close?.(); }, () => {});
    image = await wait(decoding); check();
    if (!image.width || !image.height || image.width * image.height > 60000000) throw new Error('图片尺寸过大或无法读取，请换一张清晰的图片。');
    const x = Math.round(Math.max(0, Math.min(0.98, crop?.x || 0)) * image.width), y = Math.round(Math.max(0, Math.min(0.98, crop?.y || 0)) * image.height);
    const width = Math.max(1, Math.min(image.width - x, Math.round((crop?.w || 1) * image.width))), height = Math.max(1, Math.min(image.height - y, Math.round((crop?.h || 1) * image.height)));
    const precise = quality !== 'fast';
    const ratio = Math.min(2, (precise ? 3600 : 2800) / Math.max(width, height));
    canvas = document.createElement('canvas'); canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.imageSmoothingQuality = 'high'; context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    const api = await wait(loadLibrary()); check();
    const langs = language === 'eng' ? 'eng' : 'chi_sim+eng';
    const creating = api.createWorker(langs, 1, {
      workerPath: new URL('worker.min.js', ASSET).href,
      corePath: ASSET.href,
      langPath: new URL(precise ? 'best/' : './', ASSET).href.replace(/\/$/, ''),
      cachePath: precise ? 'paperly-best-v1' : 'paperly-fast-v1',
      workerBlobURL: false,
      logger: message => {
        if (aborting) return;
        const recognizing = message.status === 'recognizing text';
        const percent = Math.round((recognizing ? (pass === 1 ? 0.3 + message.progress * 0.36 : 0.7 + message.progress * 0.28) : message.progress * 0.28) * 100);
        reported = Math.max(reported, Math.min(99, percent));
        onProgress(recognizing ? (pass === 1 ? '正在高精度识别文字…' : '正在复核增强图像…') : '正在准备本地识别引擎…', reported);
      },
      onWorkerCreated: raw => {
        rawWorker = raw;
        if (finished || failed || aborting) void stopWorker();
      },
      errorHandler: fail,
    });
    creating.then(candidate => {
      if (finished || failed || aborting) Promise.resolve(candidate.terminate()).catch(() => {});
    }, () => {});
    worker = await wait(creating);
    rawWorker ||= worker.worker;
    check();
    const mode = ['3', '6', '11'].includes(pageMode) ? pageMode : '3';
    await wait(worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300', tessedit_pageseg_mode: mode }));
    const { data } = await wait(worker.recognize(canvas, { rotateAuto: true }, { text: true, blocks: true })); check();
    const alternatives = [{ text: cleanOcrText(data.text), confidence: Math.round(data.confidence), uncertain: uncertainText(data.blocks), blocks:data.blocks,imageWidth:canvas.width,imageHeight:canvas.height, label: '原图识别' }];
    if (precise && (data.confidence < 88 || !alternatives[0].text)) {
      pass = 2; reported = 70; onProgress('正在增强图片并复核文字…', 70);
      enhanceImage(context, canvas.width, canvas.height);
      if (mode === '3') await wait(worker.setParameters({ tessedit_pageseg_mode: '6' }));
      const second = (await wait(worker.recognize(canvas, { rotateAuto: true }, { text: true, blocks: true }))).data; check();
      const alternative = { text: cleanOcrText(second.text), confidence: Math.round(second.confidence), uncertain: uncertainText(second.blocks), blocks:second.blocks,imageWidth:canvas.width,imageHeight:canvas.height, label: '增强图像识别' };
      if (alternative.text && alternative.text !== alternatives[0].text) alternatives.push(alternative);
    }
    const bestIndex = alternatives.length > 1 && alternatives[1].confidence > alternatives[0].confidence + 2 && alternatives[1].text.length >= alternatives[0].text.length * 0.8 ? 1 : 0;
    const selected = alternatives[bestIndex], text = selected.text;
    if (!text) throw new Error('没有识别到文字。请使用正面拍摄、清晰且对比度足够的图片。');
    if (text.length > 50000) throw new Error('识别结果超过 50,000 字，请裁剪图片后再试。');
    onProgress('识别完成', 100);
    return { ...selected, alternatives, selectedIndex: bestIndex };
  } catch (error) {
    if (aborting || signal?.aborted) throw new DOMException('已取消图片识别', 'AbortError');
    throw error;
  } finally {
    finished = true;
    signal?.removeEventListener('abort', abort);
    await stopWorker();
    image?.close?.(); if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
}
