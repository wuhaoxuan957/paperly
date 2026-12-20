export const OCR_DIALOG_HTML = `<span class="eyebrow">IMAGE TO HANDWRITING</span><h2 id="modalTitle">先读懂，再落笔</h2><p>高精度识别，校对后写到你的纸上。</p><div class="ocr-source"><img id="ocrImage" alt="待识别的文字图片"><div><strong id="ocrFilename"></strong><div class="ocr-options"><label>识别引擎<select id="ocrEngine"><option value="ppocr-v5">中文增强 · PP-OCRv5</option><option value="tesseract">兼容识别 · 备用</option></select></label><label>识别语言<select id="ocrLanguage"><option value="chi_sim+eng">简体中文 + 英文</option><option value="eng">仅英文</option></select></label><label>识别精度<select id="ocrQuality"><option value="best">高精度 · 推荐</option><option value="fast">快速 · 小文件</option></select></label></div><label>图片排版<select id="ocrPageMode"><option value="3">自动判断（含多栏）</option><option value="6">单栏正文 / 单段文字</option><option value="11">零散文字 / 票据</option></select></label><small>中文增强支持印刷与手写文字，长截图自动分片、保留重叠并按位置去重。首次下载模型与运行组件，随后复用浏览器缓存。模糊、连笔和涂改仍需对照原图校对。</small></div></div><details class="ocr-crop-details" id="ocrCropDetails"><summary>裁剪文字区域，排除水印和背景</summary><div class="ocr-crop-tools"><button id="ocrSelectCrop" class="text-button" aria-pressed="false">框选文字区域</button><button id="ocrResetCrop" class="text-button muted" hidden>恢复全图</button></div><p id="ocrCropHint"></p><div class="ocr-crop-scroll"><div class="ocr-crop-stage"><img id="ocrCropImage" alt="原图，展开后可框选文字区域" draggable="false"><div id="ocrCropOverlay" class="ocr-crop-overlay"><div id="ocrCropRegion" class="ocr-crop-region" hidden></div></div></div></div></details><button id="startOcr" class="button primary full-width">识别正文、公式与图形</button><div id="ocrProgress" class="ocr-progress" hidden><div><span id="ocrProgressText">准备识别…</span><strong id="ocrPercent">0%</strong></div><progress id="ocrProgressBar" max="100" value="0"></progress><p>识别与图片增强均在本机完成，图片不会上传。</p><button id="cancelOcr" class="text-button">取消识别</button></div><div id="ocrReview" hidden><div class="ocr-review-heading"><label for="ocrText">校对识别结果</label><span id="ocrConfidence"></span></div><label id="ocrAlternativeRow" class="ocr-alternative" hidden>比较识别版本<select id="ocrAlternative"></select></label><div id="ocrUncertain" class="ocr-uncertain" hidden><strong>这些字词建议核对，点击可定位</strong><div id="ocrUncertainChips"></div><small>提示反映模型信心，不代表正确率；姓名、数字和手写内容请对照原图。</small></div><textarea id="ocrText" maxlength="50000" spellcheck="false"></textarea><label class="checkbox-row"><input id="ocrReflow" type="checkbox">合并图片换行，按手稿版面重新排版</label><div class="ocr-apply-actions"><button id="replaceOcr" class="button primary">替换编辑区文字</button><button id="appendOcr" class="button secondary">追加到末尾</button></div></div><p id="ocrError" class="ocr-error" role="alert" hidden></p>`;

export function createOcrCrop({ image, overlay, region, toggle, reset, hint }) {
  let crop = null, selecting = false, drag = null;
  const clamp = value => Math.max(0, Math.min(1, value));
  const point = event => { const rect = image.getBoundingClientRect(); return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }; };
  const paint = () => {
    region.hidden = !crop;
    overlay.classList.toggle('selecting', selecting);
    toggle.setAttribute('aria-pressed', String(selecting));
    toggle.textContent = selecting ? '结束框选' : '框选文字区域'; reset.hidden = !crop;
    if (crop) Object.assign(region.style, { left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` });
    hint.textContent = crop ? `仅识别框内文字 · 约 ${Math.round(crop.w * 100)}% 宽 × ${Math.round(crop.h * 100)}% 高` : '全图识别。可框选正文，排除水印、背景和无关文字。';
  };
  toggle.addEventListener('click', () => { selecting = !selecting; paint(); });
  const clear=()=>{crop=null;selecting=false;drag=null;paint();};
  reset.addEventListener('click',clear);
  const down = event => { if (!selecting) return; event.preventDefault(); drag = point(event); overlay.setPointerCapture(event.pointerId); };
  const move = event => {
    if (!drag) return;
    const end = point(event); crop = { x: Math.min(drag.x, end.x), y: Math.min(drag.y, end.y), w: Math.abs(drag.x - end.x), h: Math.abs(drag.y - end.y) }; paint();
  };
  const up = event => { if (!drag) return; move(event); drag = null; if (crop.w < 0.02 || crop.h < 0.02) crop = null; selecting = false; paint(); };
  overlay.addEventListener('pointerdown', down); overlay.addEventListener('pointermove', move); overlay.addEventListener('pointerup', up); overlay.addEventListener('pointercancel', up);
  paint();
  return { get: () => crop, clear, close() { overlay.removeEventListener('pointerdown', down); overlay.removeEventListener('pointermove', move); overlay.removeEventListener('pointerup', up); overlay.removeEventListener('pointercancel', up); } };
}
