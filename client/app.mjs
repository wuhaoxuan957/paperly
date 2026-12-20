import {importDocumentImage,importDocumentCanvas,sourcePdfLines} from './document-import.mjs?v=20261214-real12';
import {aiStatus,importAiImage} from './ai-import.mjs?v=20261214-real12';
import { DEFAULTS, FONTS, PAPER_LABELS, sanitizeSettings, createLayout, drawPage, getPageSize, writingArea, exportDimensions, builtinGridSettings } from './layout.mjs?v=20261214-real12';
import { getPhotoScene } from './scene-catalog.mjs?v=20261214-real12';
import { composeNotebookScene } from './paper-scene.mjs?v=20261214-real12';
import { readPaper } from './paper.mjs?v=20261214-real12';
import { PAPER_CORNERS_HTML, mountPaperCorners } from './paper-corners.mjs?v=20261123-font22';
import { createRegionController } from './region-controller.mjs?v=20261214-real12';
import {exportImageBlob,packZipEntry} from './image-export.mjs?v=20261211-lightzip1';
import {ensureLibrary} from './optional-libraries.mjs?v=20261206-light1';
import { getFont, allFonts, missingCharacters } from './font-catalog.mjs?v=20261214-real12';
import { loadFont, importPersonalFont, restorePersonalFonts } from './font-manager.mjs?v=20261214-real12';
import { FONT_LIBRARY_HTML, mountFontLibrary } from './font-library.mjs?v=20261206-real2';
import { HANDWRITING_CLONER_HTML, mountHandwritingCloner } from './handwriting-cloner.mjs?v=20261207-real3';
import { detectCustomPaperLayout, customPaperSettings } from './custom-paper-engine.mjs?v=20261214-real12';
import { recognizeImage, reflowOcrText } from './ocr.mjs?v=20261123-font22';
import { createOcrCrop, OCR_DIALOG_HTML } from './ocr-crop.mjs?v=20261123-font22';
import { emptyTextEdits, sanitizeTextEdits, applyTextEdits, paintRanges, selectedRanges, scaleSelected, resetSelected, rebaseTextEdits, VIVID_RED, moveSelectedToPage } from './text-edits.mjs?v=20261214-real12';
import { createTextPositioner } from './text-positioner.mjs?v=20261214-real12';
import { EXPORT_PREVIEW_HTML, mountExportPreview } from './export-preview.mjs?v=20261211-lightzip1';
import { PHOTO_LIGHT_DEFAULTS } from './photo-lighting.mjs?v=20261206-controls1';
import {confirmCorrection,findCommonTypos,withCorrections} from './typo-corrections.mjs?v=20261123-font22';
import { detectPaperGrid, gridSettings } from './paper-grid.mjs?v=20261123-font22';
import { singleImportFile } from './import-policy.mjs?v=20261123-font22';
import { createBilling } from './billing-client.mjs?v=20261220-free3';
import { WRITING_FIELDS, WRITING_DEFAULTS, WRITING_BOUNDS, writingPen } from './writing-dynamics.mjs?v=20261214-real12';
import { WRITING_CONTROLS_HTML, renderWritingComparison } from './writing-controls.mjs?v=20261206-controls1';
import {FORMULA_LAYOUT_DEFAULTS,FORMULA_LAYOUT_FIELDS,FORMULA_LAYOUT_HTML} from './formula-layout.mjs?v=20261214-real12';
import {INK_FIELDS,INK_CONTROLS_HTML} from './ink-material.mjs?v=20261206-controls1';
import {fontStack,loadTechnicalFonts} from './technical-fonts.mjs?v=20261214-real12';
import {SYMBOL_LIBRARY_HTML,mountSymbolLibrary} from './symbol-library.mjs?v=20261123-font22';
import {figureReferences,nextFigureToken,saveFigure,restoreFigures,hydrateFigure,imageFigure,drawFigure,hasSourceRedraw} from './figures.mjs?v=20261214-real12';
import {mountVisualEditor} from './visual-editor.mjs?v=20261214-real12';
import {moveVisualLine} from './visual-row-move.mjs?v=20261205-move3';
import {mountReportTools} from './report-tools.mjs?v=20261214-real12';
import {makeFormula} from './formula.mjs?v=20261207-real3';
import {mathInkCharacter} from './formula-font.mjs?v=20261206-real2';
import {assertHandwritingImport,pendingHandwritingRegions,rewriteImportedRegion,importSourceKey,readReviewedImport,saveReviewedImport} from './import-review.mjs?v=20261206-controls1';
import {parseMixedTextSegments,canonicalizeFormulaTex,compactMathLines} from './formula-canonical.mjs?v=20261206-noband3';
import {readReportDocx} from './report-import.mjs?v=20261123-font22';
import {PAPER_ERASER_HTML, mountPaperEraser} from './paper-eraser.mjs?v=20261214-real12';
import {PIXEL_ERASER_HTML, mountPixelEraser} from './pixel-eraser.mjs?v=20261219-eraser2';
import {createSpotWriter} from './spot-writer.mjs?v=20261214-real12';

const $ = id => document.getElementById(id);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
document.querySelector('.natural-section').insertAdjacentHTML('afterend',FORMULA_LAYOUT_HTML+WRITING_CONTROLS_HTML+INK_CONTROLS_HTML);
const KEY = 'paperly.draft.v1';
const SLIDERS=['fontSize','lineHeight','charSpacing','naturalness','pressure','correctionRate','marginX','marginTop',...WRITING_FIELDS,...FORMULA_LAYOUT_FIELDS,...INK_FIELDS,...Object.keys(PHOTO_LIGHT_DEFAULTS)];
const SESSION_SCALE={sessionSize:WRITING_BOUNDS.sessionSize[1]/100,sessionInk:WRITING_BOUNDS.sessionInk[1]/100};
const EXAMPLE = `把日子写成诗

亲爱的自己：

见字如面。

总要留一点时间，给那些缓慢而美好的事。比如读一本书，听一场雨，或把心里的话，认认真真地写在纸上。

我们习惯了键盘的声音，却依然会被一封手写信打动。那些不太工整的字，微微倾斜的笔画，藏着一个人独有的温度。

愿你在忙碌的日子里，也能找到属于自己的节奏。不必每一步都走得很快，沿途的风景，也值得好好看看。

生活明朗，万物可爱。
愿所有美好，都与你不期而遇。

                         认真生活的你`;
let settings = { ...DEFAULTS };
let currentPage = 0, layout = null, baseLayout = null, background = null, layoutSourceText = '';
let edits=emptyTextEdits(), undoEdits=[], redoEdits=[], textPositioner=null, spotWriter=null;
let dragPreview=false;
let desiredFont = null, fontLibrary = null, modalCleanup = null, ocrSession = null;
let documentName = '一封写给自己的信', renderTimer, saveTimer, toastTimer;
let interactiveRenderQueued=false;
let renderVersion = 0, zoom = 1, importing = false, exporting = false, lastFocus = null, modalType = '';
let exportFormat = 'pdf', renderError = '';
let regionController = null;
let paperTexturePromise;
const paperScenePromises=new Map();
const sceneAssetPromises=new Map();
let billing = null;
let figures=[], savedFigureIds=[], reportTools=null;
let figuresReady=Promise.resolve();
function loadSceneAsset(scene) {
  if(!sceneAssetPromises.has(scene.id))sceneAssetPromises.set(scene.id,fetch(new URL(scene.file,import.meta.url)).then(response=>{
    if(!response.ok)throw new Error('场景未加载，请重试，或切换正面打印。');return response.blob();
  }).then(blob=>createImageBitmap(blob)).catch(error=>{sceneAssetPromises.delete(scene.id);throw error;}));
  return sceneAssetPromises.get(scene.id);
}
function getPaperScene(targetSettings=settings,hasBackground=Boolean(background)) {
  if(hasBackground&&targetSettings.uploadedPaperMode!=='scene')return Promise.resolve(null);
  const scene=getPhotoScene(targetSettings.photoScene);
  if(hasBackground&&scene.id!=='notebook')return loadSceneAsset(scene);
  if(!paperScenePromises.has(scene.id))paperScenePromises.set(scene.id,(scene.id==='notebook'?loadSceneAsset(scene):Promise.all([loadSceneAsset(scene),loadSceneAsset(getPhotoScene('notebook'))]).then(([desktop,book])=>composeNotebookScene(desktop,book,scene.surface))).catch(error=>{paperScenePromises.delete(scene.id);throw error;}));
  return paperScenePromises.get(scene.id);
}
const getPaperTexture = () => paperTexturePromise ||= fetch(new URL('assets/paper/paper-fiber-v1.png', import.meta.url)).then(response => {
  if (!response.ok) throw new Error('纸张纹理未加载，请刷新重试，或切换正面打印模式。');
  return response.blob();
}).then(blob => createImageBitmap(blob)).catch(error => { paperTexturePromise = null; throw error; });

let initialText = EXAMPLE;
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved?.version === 1) {
    desiredFont = saved.settings?.font;
    settings = sanitizeSettings(saved.settings);
    if (!saved.naturalShapeV2) settings.preserveFontShape = false;
    if (settings.font === 'custom') settings.font = 'wenkai';
    if (settings.paperSize === 'custom') settings.paperSize = 'a4';
    if (saved.settings?.paperSize !== 'custom' && settings.paper === 'grid' && settings.flow === 'grid' && !settings.useRegion && settings.rows === 20 && settings.cols === 20) settings = builtinGridSettings(settings);
    if (typeof saved.text === 'string' && saved.text.length <= 50000) initialText = saved.text;
    if (typeof saved.name === 'string') documentName = saved.name.slice(0, 150);
    edits=sanitizeTextEdits(saved.edits,initialText);
    if(Array.isArray(saved.figureIds))savedFigureIds=saved.figureIds.filter(id=>typeof id==='string').slice(0,400);
  }
} catch { /* Unavailable or damaged local drafts do not block the editor. */ }
$('content').value = initialText;
let previousText=initialText;

function toast(message, error = false) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 6500 : 3500);
}

function busy(active, message = '正在处理…') {
  $('loadingOverlay').hidden = !active;
  $('loadingText').textContent = message;
  document.body.setAttribute('aria-busy', String(active));
}

function saveDraft() {
  clearTimeout(saveTimer);
  $('saveStatus').querySelector('span').textContent = '正在保存…';
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, naturalShapeV2: true, text: $('content').value, name: documentName, settings: { ...settings, font: settings.font }, edits,figureIds:figures.map(m=>m.id) }));
      $('saveStatus').querySelector('span').textContent = '草稿已自动保存';
    } catch {
      $('saveStatus').querySelector('span').textContent = '浏览器未允许保存';
    }
  }, 450);
}

function selectButtons(selector, key, value) {
  document.querySelectorAll(selector).forEach(button => {
    const active = button.dataset[key] === value;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function syncControls() {
  for (const id of SLIDERS) {
    const range = $(id);
    range.value = SESSION_SCALE[id]?Math.round(settings[id]/SESSION_SCALE[id]):settings[id];
    range.style.setProperty('--progress', `${100 * (Number(range.value) - Number(range.min)) / (Number(range.max) - Number(range.min))}%`);
    const output = $(`${id}Value`);
    if (output) output.textContent = `${settings[id]}${['fontSize', 'marginX', 'marginTop'].includes(id) ? ' px' : ''}`;
  }
  for (const id of ['humanize', 'pageNumbers', 'centerTitle','preserveFontShape']) $(id).checked = settings[id];
  for (const id of ['naturalness', 'pressure', ...WRITING_FIELDS]) $(id).disabled = !settings.humanize;
  for(const id of WRITING_FIELDS)$(`${id}Value`).textContent=id==='sessionLength'?`${settings[id]} 字`:id==='fatigueStart'?`${settings[id]}%`:settings[id]?`${$(id).value}%`:'关闭';
  for(const id of INK_FIELDS)$(`${id}Value`).textContent=settings[id]?`${settings[id]}%`:'关闭';
  for(const id of FORMULA_LAYOUT_FIELDS)$(`${id}Value`).textContent=settings[id]+(id==='formulaScale'?'%':' px');
  $('formulaAlign').value=settings.formulaAlign;
  $('photoExposureValue').textContent=`${settings.photoExposure>0?'+':''}${settings.photoExposure}`;
  $('correctionRateValue').textContent = `${Number(settings.correctionRate.toFixed(1))}%`;
  for(const id of ['photoLightStrength','photoShadow','photoVignette'])$(`${id}Value`).textContent=`${settings[id]}%`;
  const direction=['右侧','右下','下方','左下','左侧','左上','上方','右上'][Math.round(settings.photoLightAngle/45)%8];
  $('photoLightAngleValue').textContent=`${settings.photoLightAngle}° · ${direction}`;
  $('photoLightAngle').disabled=!settings.photoLightStrength;
  $('paperRelief').disabled=settings.paperLook!=='photo';
  $('naturalnessValue').textContent=`${settings.naturalness}%`;
  $('photoLightingFields').hidden=settings.paperLook!=='photo';
  const uploadedMode=settings.uploadedPaperMode==='scene'?'scene':'original';
  const originalPaper=Boolean(background&&uploadedMode!=='scene');
  $('photoSceneFields').hidden=settings.paperLook!=='photo';
  $('uploadedSceneControl').hidden=!background;
  $('useUploadedScene').checked=uploadedMode==='scene';
  $('photoScenes').hidden=originalPaper;
  selectButtons('[data-scene]','scene',settings.photoScene||'notebook');
  if($('customPaperModePanel')){
    $('customPaperModePanel').hidden=!background;
    selectButtons('[data-uploaded-mode]','uploadedMode',uploadedMode);
    if($('customPaperScenePicker'))$('customPaperScenePicker').hidden=!background||uploadedMode!=='scene';
    selectButtons('[data-custom-scene]','customScene',settings.photoScene||'notebook');
  }
  $('paperLookNote').textContent=originalPaper?'沿用上传纸张的原背景、颜色和纹理，不额外套上桌面；需要时可微调光影。':'选择桌面场景，纸面自动摆正拉直并与字迹、图形一起贴合在横线内。打印时请选择正面打印。';
  const bindingShadow=!originalPaper;
  $('photoShadowLabel').hidden=!bindingShadow;$('photoShadow').hidden=!bindingShadow;
  $('selectedFontInfo').textContent = `当前：${getFont(settings.font)?.name || '手写字体'} · ${getFont(settings.font)?.language || '中文'}`;
  $('fontLibraryBadge').textContent = `${allFonts().length} 款笔迹 ↗`;
  $('paperSize').value = settings.paperSize;
  $('paperSize').disabled = Boolean(background);
  $('paperSize').querySelector('[value="custom"]').disabled = !background;
  $('customInk').value = settings.ink;
  const activePersonalFont = allFonts().find(f => f.id === settings.font && f.personal) || allFonts().filter(f => f.personal).at(-1);
  let dynCard = document.querySelector('[data-dynamic-font="true"]');
  if (activePersonalFont) {
    if (!dynCard) {
      dynCard = document.createElement('button');
      dynCard.type = 'button';
      dynCard.className = 'font-card';
      dynCard.dataset.dynamicFont = 'true';
      dynCard.innerHTML = '<span>我</span><small></small><i></i>';
      $('fontOptions').append(dynCard);
    }
    dynCard.dataset.font = activePersonalFont.id;
    const span = dynCard.querySelector('span');
    span.style.fontFamily = `"${activePersonalFont.family}", WenKai, serif`;
    if (activePersonalFont.styleProfile) {
      span.style.display = 'inline-block';
      span.style.transform = `skewX(${(-activePersonalFont.styleProfile.slantDeg || 0).toFixed(1)}deg) scaleX(${(activePersonalFont.styleProfile.stretchX || 1).toFixed(2)})`;
    } else {
      span.style.transform = '';
    }
    dynCard.querySelector('small').textContent = activePersonalFont.name.slice(0, 8);
  } else if (dynCard) {
    dynCard.remove();
  }
  selectButtons('[data-font]', 'font', settings.font);
  document.querySelectorAll('[data-font] small').forEach(label=>{label.textContent=getFont(label.closest('[data-font]').dataset.font)?.name||label.textContent;});
  selectButtons('[data-paper]', 'paper', settings.paper);
  selectButtons('[data-look]', 'look', settings.paperLook);
  $('paperStage').classList.toggle('photo-look', settings.paperLook === 'photo');
  selectButtons('[data-tone]', 'tone', settings.tone);
  selectButtons('[data-ink]', 'ink', settings.ink);
  $('inkName').textContent = document.querySelector(`[data-ink="${settings.ink}"]`)?.dataset.name || '自定义';
  $('removeBackground').hidden = !background;
  $('paperMeta').textContent = `${getPageSize(settings).label} · ${background ? '你的纸张' : PAPER_LABELS[settings.paper]} · ${settings.paperLook === 'photo' ? originalPaper?'原纸背景':getPhotoScene(settings.photoScene).name : '正面打印'}`;
  $('paperFileMeta').hidden = !background;
  $('paperFileName').textContent = background?.filename || '';
  $('paperUploadTitle').textContent = background ? '换一张你的纸' : '上传纸张照片或扫描件';
  $('paperUploadHint').textContent = background ? `${background.pageCount} 张纸 · ${background.correction || '保持原纸比例'}` : '图片自动摆正 / PDF 保持原纸比例';
  $('paperUploadNote').textContent = background ? `${background.pageCount > 1 ? '多页纸张按顺序循环使用。' : ''}纸张的原有颜色与纹理保留。纸张仅本次会话有效，刷新需重新上传。` : '上传空白纸张照片，自动识别四角并摆正，再将文字写上去；边缘不清楚时可调整四角。';
  $('adjustPaperCorners').hidden = background?.type !== 'image';
  if ($('openPaperEraserBtn')) {
    $('openPaperEraserBtn').textContent = background?.type === 'image'
      ? '🧹 擦除当前纸面原有字迹'
      : '🧹 上传带字纸张 · 擦除原有字迹';
  }
  $('paperDropzone').classList.toggle('paper-uploaded', Boolean(background));
  document.querySelector('.paper-tones').hidden = Boolean(background);
  $('flow').value = settings.flow;
  $('rows').value = settings.rows; $('cols').value = settings.cols;
  $('autoFit').checked = settings.autoFit;
  $('alignmentCounts').hidden = settings.flow === 'free';
  $('colsLabel').hidden = settings.flow !== 'grid';
  $('gridAutoSection').hidden = !background && settings.paper !== 'grid';
  $('gridDensityField').hidden = Boolean(background) || settings.paper !== 'grid';
  $('gridDensity').value = String(settings.cols);
  $('detectGrid').hidden = !background;
  $('gridStatus').textContent = background?.paperLayout?.kind === 'grid'
    ? `已自动识别 ${background.paperLayout.rows} 行 × ${background.paperLayout.cols} 列方格，字迹与图形严格落入格内。`
    : background?.paperLayout?.kind === 'lines' && uploadedMode === 'scene'
      ? `已将你的纸张自动摆正并拉直 ${background.paperLayout.rows} 行横线，放入「${getPhotoScene(settings.photoScene).name}」，所有字与图形严格落在横线内。`
      : background?.paperLayout?.hasDashedMidlines
        ? `已自动识别高校信笺纸 ${background.paperLayout.rows} 行实线格（已过滤半高虚线与装订线），所有字与图形逐行贴合横线内。`
        : background?.paperLayout?.kind === 'lines'
          ? `已自动识别 ${background.paperLayout.rows} 行横线格，保留原图真实背景与光影，所有字与图形逐行严格落在横线内。`
          : background ? '已载入你的纸张；点击下方「框选书写区域」可拖动红虚线逐行贴合。'
          : settings.paper === 'grid' ? `内置 ${settings.cols} 列 × ${settings.rows} 行小方格，字号自动适配；标点与空格也占一格。` : '';
  $('gridStatus').hidden = !$('gridStatus').textContent;
  $('lineHeight').disabled = settings.flow !== 'free';
  $('charSpacing').disabled = settings.flow === 'grid';
  $('marginX').disabled = settings.useRegion; $('marginTop').disabled = settings.useRegion;
  $('clearRegion').hidden = !settings.useRegion;
  $('regionHint').textContent = settings.useRegion ? '拖动框线调整范围；清除框选后可使用页边距。' : '在纸上拖出一个区域，再调整到合适的位置。';
  $('physicalSize').hidden = !background;
  $('physicalWidth').value = Number(settings.customMmWidth.toFixed(1));
  $('physicalWidth').readOnly = background?.type === 'pdf';
  $('physicalHeight').textContent = `× ${settings.customMmHeight.toFixed(1)} mm`;
  $('physicalNote').textContent = background?.type === 'pdf' ? '已读取 PDF 的实际纸张尺寸。' : '图片按长边 297 mm 初始化，打印前请校准实际纸宽。';
  regionController?.refresh();
  textPositioner?.refresh();
  spotWriter?.refresh();
  if (settings.paperLook === 'photo') { $('writingOverlay').hidden = true; $('regionHint').textContent = '框选时会切换到正面视图；完成后可切回实拍效果。'; }
  $('documentName').replaceChildren();
  const fileIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  fileIcon.classList.add('icon');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-file'); fileIcon.append(use);
  $('documentName').append(fileIcon, document.createTextNode(documentName));
}

function documentFontText(font=settings.font){
  const body=$('content').value.replace(/〔[图式][1-9]\d{0,3}〕/gu,'');
  const spotText=(edits.spotNotes||[]).map(n=>n.text||'').join('');
  const corrections=(edits.corrections||[]).map(c=>c.replacement).join('');
  const symbols=figures.flatMap(f=>[
    ...(f.sourceGlyphs||[]).map(g=>mathInkCharacter(font,g.ch)),
    ...(f.sourceCharacters||[]).map(g=>g.ch),
    ...(f.drawing?.commands||[]).map(c=>c.ch?mathInkCharacter(font,c.ch):c.text||''),
  ]).join('');
  return body+spotText+corrections+symbols;
}
async function ensureFont(key) { const text=(documentFontText(key)||getFont(key)?.sample)+'\nx0一'; await Promise.all([loadFont(key,text),loadTechnicalFonts(text)]); }

function hasManuscriptContent() {
  return Boolean($('content').value.trim() || (edits.spotNotes || []).some(n => n.text && n.text.trim()));
}

function updatePageControls() {
  const count = layout?.pages.length || 1;
  $('pageIndicator').textContent = `${currentPage + 1} / ${count}`;
  $('previousPage').disabled = currentPage <= 0;
  $('nextPage').disabled = currentPage >= count - 1;
  $('emptyPaper').hidden = hasManuscriptContent() || Boolean(spotWriter?.isEnabled?.()) || Boolean(background);
  $('openExport').disabled = !hasManuscriptContent() || Boolean(renderError);
}

async function drawPreview({interactive=false}={}) {
  if (!layout) return;
  const targetLayout = layout, targetPage = currentPage, targetBackground = background;
  const scale = Math.min(dragPreview||interactive?1:2, devicePixelRatio || 1);
  const paperMode = targetLayout.settings.uploadedPaperMode === 'scene' ? 'scene' : 'original';
  const image = targetBackground ? await targetBackground.get(targetPage, scale, paperMode) : null;
  const paperTexture = !targetBackground && targetLayout.settings.paperLook === 'photo' ? await getPaperTexture() : null;
  const paperScene = targetLayout.settings.paperLook === 'photo' ? await getPaperScene(targetLayout.settings,Boolean(targetBackground)) : null;
  if (targetLayout !== layout || targetPage !== currentPage || targetBackground !== background) return;
  drawPage($('previewCanvas').getContext('2d'), layout, currentPage, { scale, background: image, paperTexture, paperScene });
  textPositioner?.refresh();
  spotWriter?.refresh();
  updatePageControls();
}

let visualEditor=null;
function moveEditorLine(lineIndex,dy){
  if(!layout||layoutSourceText!==$('content').value){toast('排版更新中，请稍后再调整。');return;}
  textPositioner?.cancel();
  const result=moveVisualLine(edits,layout,$('content').value,lineIndex,dy);
  if(result.pageIndex<0)return;
  currentPage=result.pageIndex;
  changeTextEdits(result.edits);
}
function openQuickFormulaEditor(model){
  openModal('formula',`<h2 id="modalTitle">修改公式 ${model.token}</h2><p>支持标准 LaTeX 语法（如分式 \\frac{a}{b}、积分 \\int、根号 \\sqrt{}、方框 \\boxed{}），保存后自动统一为当前手写笔迹。</p><label class="correction-field">公式内容（LaTeX）<textarea id="quickFormulaInput" maxlength="2000">${(model.tex||'').replace(/&/g,'&amp;').replace(/</g,'&lt;')}</textarea></label><p id="quickFormulaError" class="ocr-error" role="alert" hidden></p><button id="saveQuickFormula" class="button primary full-width" type="button">保存并更新纸面</button>`);
  $('saveQuickFormula').addEventListener('click',async()=>{
    try{
      const {tex,display}=canonicalizeFormulaTex($('quickFormulaInput').value,{inline:Boolean(model.inline)});
      const compiled=await makeFormula(tex,{display,inline:Boolean(model.inline&&!display)});
      const updated=await hydrateFigure({...model,...compiled,tex,displayStyle:Boolean(display),width:compiled.drawing.viewBox[2],height:compiled.drawing.viewBox[3]});
      await saveFigure(updated);
      figures=figures.map(f=>f.id===model.id?updated:f);
      closeModal();
      scheduleRender();
      toast(`已更新 ${model.token}。`);
    }catch(e){
      $('quickFormulaError').textContent=e.message||'公式语法有误，请检查括号或命令。';
      $('quickFormulaError').hidden=false;
    }
  });
}
function openQuickDiagramEditor(model){
  const curPct=Math.max(18,Math.min(100,Number(model.percent)||58));
  openModal('figures',`<h2 id="modalTitle">调整图形 / 物理电路图 ${model.token}</h2><p>调整图形在纸面上的宽度比例或行内排布，修改后自动保持落在横线格内。</p><label class="range-label" for="quickDiagramPct"><span>纸面宽度占比</span><output id="quickDiagramPctVal">${curPct}%</output></label><input id="quickDiagramPct" type="range" min="18" max="100" step="2" value="${curPct}"><label class="checkbox-row" style="margin:14px 0"><input id="quickDiagramInline" type="checkbox"${model.inline?' checked':''}>与文字同行排布（适合小型电路/受力图标）</label><div style="display:flex;gap:10px;margin-top:16px"><button id="saveQuickDiagram" class="button primary" style="flex:1" type="button">保存并更新纸面</button><button id="deleteQuickDiagram" class="button secondary danger-text-btn" type="button">🗑 删除此图</button></div>`);
  $('quickDiagramPct').addEventListener('input',()=>{$('quickDiagramPctVal').textContent=`${$('quickDiagramPct').value}%`;});
  $('saveQuickDiagram').addEventListener('click',async()=>{
    const updated=await hydrateFigure({...model,percent:Number($('quickDiagramPct').value),inline:$('quickDiagramInline').checked,autoSize:false});
    await saveFigure(updated);
    figures=figures.map(f=>f.id===model.id?updated:f);
    closeModal();
    scheduleRender();
    toast(`已更新 ${model.token} 尺寸与排版，严格对齐横线格内。`);
  });
  $('deleteQuickDiagram').addEventListener('click',()=>{
    const savedPage=currentPage;
    setContent($('content').value.replaceAll(model.token,''),documentName,true);
    currentPage=savedPage;
    closeModal();
    toast(`已从纸面删除 ${model.token}。`);
  });
}
function deleteSelectedOnPaper(){
  if(!layout||layoutSourceText!==$('content').value){toast('排版更新中，请稍后再删除。');return;}
  textPositioner?.cancel();
  const ids=textPositioner?.getSelection();
  if(!ids?.size)return;
  const ranges=selectedRanges(layout,ids);
  if(!ranges.length)return;
  let nextText=$('content').value;
  for(let i=ranges.length-1;i>=0;i--){
    let {start,end}=ranges[i];
    if((start===0||nextText[start-1]==='\n')&&nextText[end]==='\n')end+=1;
    nextText=nextText.slice(0,start)+nextText.slice(end);
  }
  const savedPage=currentPage;
  const keepAdjusting=Boolean(textPositioner?.isEnabled?.());
  setContent(nextText,documentName,true);
  currentPage=savedPage;
  if(keepAdjusting)textPositioner?.setEnabled(true);
  updateEditTools();
  toast('已从纸面删除所选内容。');
}

async function renderNow({interactive=false}={}) {
  clearTimeout(renderTimer);
  interactiveRenderQueued=false;
  const version = ++renderVersion;
  $('renderStatus').textContent = '排版中…';
  $('charCount').textContent = Array.from($('content').value).length.toLocaleString('en-US');
  try {
    await figuresReady;
    await ensureFont(settings.font);
    if (version !== renderVersion) return false;
    const measureContext = document.createElement('canvas').getContext('2d');
    const cache = new Map();
    const measure = (ch, scale = 1) => {
      const key = `${scale}:${ch}`;
      if (!cache.has(key)) {
        measureContext.font = `${settings.fontSize * scale}px ${fontStack(FONTS[settings.font])}`;
        cache.set(key, measureContext.measureText(ch).width);
      }
      return cache.get(key);
    };
    measureContext.font=`1000px ${fontStack(FONTS[settings.font])}`;const mathMetrics=measureContext.measureText('x'),bodyMetrics=measureContext.measureText('国Agyp');measure.inkHeight=(mathMetrics.actualBoundingBoxAscent+mathMetrics.actualBoundingBoxDescent)*settings.fontSize/1000;measure.ascent=bodyMetrics.actualBoundingBoxAscent*settings.fontSize/1000;measure.descent=bodyMetrics.actualBoundingBoxDescent*settings.fontSize/1000;
    const sourceText=$('content').value;
    const nextLayout = createLayout(sourceText, settings, measure,edits.corrections||[],figures);
    nextLayout.uploadedPaper=Boolean(background);
    const fontText=documentFontText(),missing=missingCharacters(settings.font,fontText);
    $('selectedFontInfo').textContent = `当前：${getFont(settings.font)?.name || '手写字体'} · ${getFont(settings.font)?.language || '中文'}`;
    if (missing.length) $('selectedFontInfo').textContent += ` · ${missing.length} 个字符使用后备字体（${missing.slice(0,6).join(' ')}${missing.length>6?'…':''}）`+(missingCharacters('wenkai',fontText).length===0?'；全文同字库可选「工整楷写」':'；可在「插入符号」检查覆盖');
    baseLayout = nextLayout;
    layoutSourceText = sourceText;
    layout = applyTextEdits(baseLayout,edits);
    currentPage = Math.max(0, Math.min(currentPage, layout.pages.length - 1));
    renderError = '';
    await drawPreview({interactive});
    if(version!==renderVersion)return false;
    $('formulaScaleLabel').textContent=layout.sourceSizing?'文字与公式整体大小':'公式整体大小';
    renderWritingComparison(layout);
    const correctionCount=$('simulatedMistakeCount');
    correctionCount.hidden=!settings.correctionRate;
    if(!correctionCount.hidden){
      const count=layout.pages.reduce((sum,page)=>sum+page.filter(g=>g.simulated&&g.struck).length,0);
      correctionCount.textContent=count?`本稿模拟了 ${count} 处笔误。`:'本稿暂无符合当前比例的笔误。';
    }
    $('lineHeightValue').textContent = settings.flow !== 'free'?layout.pitch.toFixed(1):layout.sourceSizing&&layout.pitch>settings.lineHeight?`${settings.lineHeight}（本页 ${layout.pitch}px）`:String(settings.lineHeight);
    if (settings.flow === 'grid') $('charSpacingValue').textContent = '按格子';
    if (settings.flow !== 'free' && settings.autoFit) $('fontSizeValue').textContent = `${layout.settings.fontSize.toFixed(1)} px`;
    $('renderStatus').textContent = '实时预览';
    if(!interactive)visualEditor?.render();
    return true;
  } catch (error) {
    if (version !== renderVersion) return false;
    renderError = error.message || '排版失败，请重试。';
    $('renderStatus').textContent = '需要检查';
    $('openExport').disabled = true;
    toast(renderError, true);
    return false;
  }
}

function scheduleRender({interactive=false,delay=interactive?40:120}={}) {
  if(!interactive||!interactiveRenderQueued){
    clearTimeout(renderTimer);
    interactiveRenderQueued=interactive;
    renderTimer=setTimeout(()=>renderNow({interactive}),delay);
  }
  $('charCount').textContent = Array.from($('content').value).length.toLocaleString('en-US');
  $('renderStatus').textContent = '排版中…';
  saveDraft();
}

function changeSettings(patch,renderOptions) {
  textPositioner?.cancel();
  settings = sanitizeSettings({ ...settings, ...patch });
  if (!background && settings.paper === 'grid' && settings.flow === 'grid' && !settings.useRegion && ['paperSize', 'marginX', 'marginTop', 'fontSize'].some(key => Object.hasOwn(patch, key))) settings = builtinGridSettings(settings, settings.cols);
  syncControls(); scheduleRender(renderOptions);
}

function moveSelectionPage(direction){
  if(!layout||layoutSourceText!==$('content').value){toast('排版更新中，请稍后再调整。');return;}
  textPositioner?.cancel();
  const ids=textPositioner.getSelection(),pages=layout.pages.map((page,index)=>page.some(g=>ids.has(g.sourceStart))?index:-1).filter(index=>index>=0);
  if(pages.length!==1)return;
  const from=pages[0],target=from+direction;
  if(target<0||target>=layout.pages.length)return;
  const next=moveSelectedToPage(edits,layout,from,ids,target);
  regionController.setSelecting(false);currentPage=target;
  changeTextEdits(next);
  toast(`已移到第 ${target+1} 页，可继续拖动微调。`);
}

function updateEditTools() {
  const ids=textPositioner?.getSelection()||new Set();
  $('textSelectionTools').hidden=!ids.size;
  const selected=layout?.pages.flat().filter(g=>ids.has(g.sourceStart))||[],graphics=selected.filter(g=>g.kind==='figure').length,textCount=selected.length-graphics;
  const spotCount=[...ids].filter(id=>typeof id==='string'&&id.startsWith('spot:')).length,labelParts=[];
  if(textCount)labelParts.push(`${textCount} 个字`);
  if(graphics)labelParts.push(`${graphics} 个公式 / 图形`);
  if(spotCount)labelParts.push(`${spotCount} 个定点字迹`);
  $('textSelectionLabel').textContent=`已选 ${labelParts.join('、')||'0 项'}`;
  $('shrinkSelectedFigure').hidden=!graphics;$('growSelectedFigure').hidden=!graphics;$('correctSelectedText').disabled=graphics>0||textCount===0;
  const pages=layout?.pages.map((page,index)=>page.some(g=>ids.has(g.sourceStart))?index:-1).filter(index=>index>=0)||[],sourcePage=pages.length===1?pages[0]:-1;
  $('moveSelectedPreviousPage').disabled=sourcePage<=0;
  $('moveSelectedNextPage').disabled=sourcePage<0||sourcePage>=layout.pages.length-1;
  $('undoTextEdit').disabled=!undoEdits.length;$('redoTextEdit').disabled=!redoEdits.length;
  renderCorrectionRecords();
}

function changeTextEdits(next, {preview=false,previous=edits,dragging=false} = {}) {
  const wasDragging=dragPreview;
  dragPreview=dragging;
  if(!preview){
    if(JSON.stringify(next)===JSON.stringify(previous)){if(wasDragging!==dragging)drawPreview().catch(error=>toast(error.message,true));return;}
    undoEdits.push(previous);if(undoEdits.length>30)undoEdits.shift();redoEdits=[];
  }
  edits=next;
  const prevSpotText=(previous.spotNotes||[]).map(n=>n.text).join('\n');
  const nextSpotText=(next.spotNotes||[]).map(n=>n.text).join('\n');
  if(JSON.stringify(next.corrections||[])!==JSON.stringify(previous.corrections||[])||prevSpotText!==nextSpotText)scheduleRender({interactive:dragging,delay:dragging?16:60});
  else if(baseLayout){layout=applyTextEdits(baseLayout,edits);drawPreview({interactive:dragging}).catch(error=>toast(error.message,true));}
  updateEditTools();spotWriter?.refresh();if(!preview||!dragging)saveDraft();
}

function editHistory(action) {
  textPositioner?.cancel();const source=action==='undo'?undoEdits:redoEdits,target=action==='undo'?redoEdits:undoEdits;
  if(!source.length)return;const previous=edits;target.push(edits);edits=source.pop();
  if(JSON.stringify(edits.corrections||[])!==JSON.stringify(previous.corrections||[]))scheduleRender();
  else if(baseLayout){layout=applyTextEdits(baseLayout,edits);const ids=textPositioner?.getSelection()||new Set(),page=layout.pages.findIndex(p=>p.some(g=>ids.has(g.sourceStart)));if(page>=0)currentPage=page;drawPreview().catch(error=>toast(error.message,true));}
  updateEditTools();saveDraft();
}

function paintSelection(color) {
  const ids=textPositioner.getSelection();if(!ids.size)return;
  changeTextEdits(paintRanges(edits,selectedRanges(layout,ids),color));
}

let correctionRecordSignature='';
function renderCorrectionRecords() {
  const records=edits.corrections||[],signature=JSON.stringify(records);
  if(signature===correctionRecordSignature)return;correctionRecordSignature=signature;
  $('correctionRecords').hidden=!records.length;$('correctionCount').textContent=String(records.length);$('correctionRecordList').replaceChildren();
  for(const record of records){
    const card=document.createElement('div');card.className='correction-record';
    const title=document.createElement('strong');title.textContent=`${record.original} → ${record.replacement}`;
    const reason=document.createElement('p');reason.textContent=`原因：${record.reason}`;
    const locate=document.createElement('button');locate.className='text-button';locate.textContent='定位原字';
    locate.addEventListener('click',()=>{const found=layout.pages.findIndex(page=>page.some(g=>g.sourceStart>=record.start&&g.sourceStart<record.end));if(found>=0)currentPage=found;$('content').focus();$('content').setSelectionRange(record.start,record.end);textPositioner.setTextRange(record.start,record.end);drawPreview().catch(e=>toast(e.message,true));});
    const remove=document.createElement('button');remove.className='text-button';remove.textContent='取消这处划改';remove.addEventListener('click',()=>changeTextEdits(withCorrections(edits,(edits.corrections||[]).filter(item=>item.start!==record.start))));
    card.append(title,reason,locate,remove);$('correctionRecordList').append(card);
  }
}

function showCorrection(proposal) {
  openModal('correction',`<span class="eyebrow">CONFIRMED CORRECTION</span><h2 id="modalTitle">确认错字后再划改</h2><p>原字保留并划掉，正确字紧跟在后面。只有确认这一处后才会改动。</p><form id="correctionForm"><label class="correction-field">原文<strong id="correctionOriginal"></strong></label><label class="correction-field">正确写法<input id="correctionReplacement" type="text" maxlength="24" required autocomplete="off"></label><label class="correction-field">修改原因<textarea id="correctionReason" maxlength="160" required placeholder="请说明为什么要改，例如固定词语写法或具体语境。"></textarea></label><p id="correctionError" class="ocr-error" role="alert" hidden></p><button class="button primary full-width" type="submit">确认划掉，并在后面改正</button></form>`);
  $('correctionOriginal').textContent=proposal.original;$('correctionReplacement').value=proposal.replacement||'';$('correctionReason').value=proposal.reason||'';
  $('correctionForm').addEventListener('submit',event=>{
    event.preventDefault();
    try{const records=confirmCorrection($('content').value,edits.corrections||[],{...proposal,replacement:$('correctionReplacement').value,reason:$('correctionReason').value});changeTextEdits(withCorrections(edits,records));$('correctionRecords').open=true;closeModal();toast('已确认划改，正确字会写在原字后面，原因已记录。');}
    catch(error){$('correctionError').textContent=error.message;$('correctionError').hidden=false;}
  });
}

function correctSelection() {
  if(layout?.pages.flat().some(g=>g.kind==='figure'&&textPositioner.getSelection().has(g.sourceStart))){toast('公式与图形请从图形管理修改，不能按错字划改。');return;}
  const ranges=selectedRanges(layout,textPositioner.getSelection());if(!ranges.length)return;
  const start=ranges[0].start,end=ranges.at(-1).end,original=$('content').value.slice(start,end);
  const complete=layout.pages.flat().filter(g=>g.sourceStart>=start&&g.sourceStart<end&&g.ch.trim()).every(g=>textPositioner.getSelection().has(g.sourceStart));
  if(!complete||/[\r\n\t]/.test(original)||Array.from(original).length>12){toast('请只选中连续的 1～12 个字，不包含换行。',true);return;}
  const suggestion=findCommonTypos(original)[0];
  showCorrection({start,end,original,...(suggestion?.original===original?{replacement:suggestion.replacement,reason:suggestion.reason}:{})});
}

function showTypoSuggestions() {
  const proposals=findCommonTypos($('content').value,edits.corrections||[]);
  openModal('typo-review','<h2 id="modalTitle">核对常见错词</h2><p>仅提示部分常见固定写法，引用、人名及特殊语境需你判断。未确认的内容不会划掉，也不会自动改动。</p><div id="typoSuggestions" class="typo-suggestions"></div>');
  if(!proposals.length){$('typoSuggestions').textContent='未发现词表中的常见错写，没有改动任何字。这不代表整篇没有错字；也可以选中原字手动划改。';return;}
  for(const proposal of proposals){const card=document.createElement('div');card.className='correction-record';const title=document.createElement('strong');title.textContent=`待核对：${proposal.original} → ${proposal.replacement}`;const context=document.createElement('p');context.textContent=`原文：…${proposal.context}…`;const reason=document.createElement('p');reason.textContent=proposal.reason;const button=document.createElement('button');button.className='button secondary';button.textContent='查看并确认';button.addEventListener('click',()=>showCorrection(proposal));card.append(title,context,reason,button);$('typoSuggestions').append(card);}
}

function setContent(text, name, preserveEdits = false) {
  if (Array.from(text).length > 50000 || text.length > 50000) throw new Error('文档超过 50,000 字，请拆分后再导入。');
  textPositioner?.setEnabled(false);
  edits=preserveEdits?rebaseTextEdits(edits,previousText,text):emptyTextEdits();
  undoEdits=[];redoEdits=[];textPositioner?.setEnabled(false);textPositioner?.clear();previousText=text;
  $('content').value = text;
  documentName = name;
  currentPage = 0;
  syncControls(); scheduleRender();
}

function insertReportText(text){
  const input=$('content');
  if(input.value.length-(input.selectionEnd-input.selectionStart)+text.length>50000)throw new Error('文档超过 50,000 字，请拆分后继续。');
  input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');input.dispatchEvent(new window.Event('input',{bubbles:true}));
}
async function compileMarkdownMathText(rawText,existingFigures=[]){
  if(!/(?:\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$[^\n$]+?(?<!\\)\$)/u.test(rawText))return null;
  const nextFigures=[...existingFigures],outLines=[];
  for(const line of String(rawText).split('\n')){
    if(!line.trim()){outLines.push('');continue;}
    const parts=parseMixedTextSegments(line);
    if(!parts.some(p=>p.kind==='formula')){outLines.push(line);continue;}
    let built='';
    for(const part of parts){
      if(part.kind==='text'){built+=part.text;continue;}
      if(nextFigures.length>=400)throw new Error('文档公式超过 400 个，请分段导入。');
      const {tex,display}=canonicalizeFormulaTex(part.tex,{inline:part.inline});
      const compiled=await makeFormula(tex,{display,inline:Boolean(part.inline&&!display)});
      const token=nextFigureToken(nextFigures,'formula');
      nextFigures.push({id:crypto.randomUUID(),token,kind:'formula',sourceKind:'formula',inline:Boolean(part.inline&&!display),displayStyle:Boolean(display),name:'统一手写公式',...compiled,width:compiled.drawing.viewBox[2],height:compiled.drawing.viewBox[3],inkHeight:453,autoSize:true,percent:75,importLayoutVersion:1});
      built+=token;
    }
    outLines.push(built);
  }
  return{text:outLines.join('\n'),figures:nextFigures};
}
async function insertReportFigure(value){
  if(figures.length>=400)throw new Error('每份草稿最多保存 400 个素材，请先保存手稿并拆分。');
  const token=nextFigureToken(figures,value.kind),model=await hydrateFigure({...value,token,id:crypto.randomUUID()});
  if($('content').value.length+token.length+2>50000)throw new Error('文字已达到上限，请拆分。');
  await saveFigure(model);figures.push(model);insertReportText(`\n${token}\n`);
}
reportTools=mountReportTools({host:document.querySelector('.editor-footer'),getState:()=>({text:$('content').value,name:documentName,settings,edits,figures}),insertText:insertReportText,insertFigure:insertReportFigure,
  async updateFigure(model){await saveFigure(model);figures=figures.map(m=>m.id===model.id?model:m);scheduleRender();},
  removeFigure(token){setContent($('content').value.replaceAll(token,''),documentName,true);},
  async restoreDraft(data){
    const next=await Promise.all(data.figures.map(m=>hydrateFigure({...m,id:crypto.randomUUID()})));for(const m of next)await saveFigure(m);
    figures=next;savedFigureIds=[];settings=sanitizeSettings(data.settings);setContent(data.text,String(data.name||'我的手写稿').slice(0,150));edits=sanitizeTextEdits(data.edits,data.text);setSource('text');scheduleRender();
  },open:openModal,close:closeModal,notify:toast});

function setSource(mode) {
  const fileMode = mode === 'file';
  $('textTab').classList.toggle('active', !fileMode);
  $('fileTab').classList.toggle('active', fileMode);
  $('textTab').setAttribute('aria-selected', String(!fileMode));
  $('fileTab').setAttribute('aria-selected', String(fileMode));
  $('fileSource').hidden = !fileMode;
  document.querySelector('.editor-panel').classList.toggle('file-mode', fileMode);
}

function decodeText(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('gb18030').decode(bytes); }
}

async function extractPdf(buffer, original = false) {
  await ensureLibrary('pdf');
  if (!window.pdfjsLib) throw new Error('PDF 解析组件没有加载成功，请刷新后重试。');
  const base = new URL('assets/', import.meta.url);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', base).href;
  let pdf;
  try {
    pdf = await window.pdfjsLib.getDocument({ data: buffer, cMapUrl: new URL('cmaps/', base).href, cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', base).href, isEvalSupported: false }).promise;
    if (pdf.numPages > 200) throw new Error('PDF 超过 200 页，请拆分后再导入。');
    const pages = [], importedFigures=[],importWarnings=[];
    if(original&&pdf.numPages>20)throw new Error('原页保留模式每次最多 20 页，请拆分 PDF。');
    let length = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      $('loadingText').textContent = `正在提取第 ${pageNumber} / ${pdf.numPages} 页…`;
      const page = await pdf.getPage(pageNumber);
      if(original){
        $('loadingText').textContent=`正在保留第 ${pageNumber} / ${pdf.numPages} 页…`;
        const unscaled=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2,1800/Math.max(unscaled.width,unscaled.height))}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('PDF 原页读取失败。')),'image/png'));
        const model=await imageFigure(blob),token=`〔图${pageNumber}〕`;importedFigures.push({...model,id:crypto.randomUUID(),token,name:`PDF 第 ${pageNumber} 页`,percent:100});pages.push(token);canvas.width=1;canvas.height=1;page.cleanup();continue;
      }
      const content=await page.getTextContent(),unscaled=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2,2200/Math.max(unscaled.width,unscaled.height))}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      try{
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        const lines=sourcePdfLines(content.items,viewport),rich=await importDocumentCanvas(canvas,{pdfLines:lines.length?lines:null,onProgress(message){$('loadingText').textContent=`第 ${pageNumber} / ${pdf.numPages} 页 · ${message}`;}}),mapping=new Map();
        for(const m of rich.figures){const token=`〔图${importedFigures.length+1}〕`;mapping.set(m.token,token);importedFigures.push({...m,token});}
        const value=rich.text.replace(/〔[图式][1-9]\d{0,3}〕/gu,token=>mapping.get(token)||token);pages.push(value);length+=value.length;importWarnings.push(...rich.warnings);
      }finally{canvas.width=1;canvas.height=1;page.cleanup();}
      if(length>50000||importedFigures.length>400)throw new Error('导入内容超过 50,000 字或 400 个图形，请拆分 PDF。');
    }
    const text = pages.join('\n\n').trim();
    if(original)return {text,figures:importedFigures,warnings:['PDF 原页已保留，原页内的文字和公式不会转成可编辑手写笔迹。']};
    if (!text) throw new Error('这份 PDF 没有文字层。可以把要识别的页面导出为图片，再使用图片文字识别。');
    return {text,figures:importedFigures,warnings:[...new Set(importWarnings)],preserved:importedFigures.length};
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('这份 PDF 已加密，请解密后再导入。');
    throw error;
  } finally { if (pdf) await pdf.destroy(); }
}

async function importFile(file, {pdfChosen=false,pdfOriginal=false} = {}) {
  if (!file || importing) return;
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp'].includes(extension)) { showImageOcr(file); $('fileInput').value = ''; return; }
  if (!['txt', 'md', 'docx', 'pdf'].includes(extension)) { toast('请选择文字文档、PDF 或 JPG / PNG / WebP 图片。旧版 DOC 请先另存为 DOCX。', true); return; }
  if (file.size > 25 * 1024 * 1024) { toast('文件超过 25 MB，请压缩或拆分后重试。', true); return; }
  if(extension==='pdf'&&!pdfChosen){
    openModal('pdf-import','<h2 id="modalTitle">如何导入这份 PDF？</h2><p>默认一起处理正文、公式、图表和扫描页。复杂公式按原形墨迹切片保留，避免误读。</p><button id="pdfTextImport" class="button primary full-width">自动导入正文、公式和图形</button><p class="technical-note">文字重新排成手写稿；公式和表格保持原有结构，去除底色并统一墨色。导入后可框选移动。</p><button id="pdfPageImport" class="button secondary full-width">完整原页保留（最多 20 页）</button><p class="technical-note">保留每页公式和图表的外观，原页内文字不会变成手写笔迹。</p>');
    $('pdfTextImport').onclick=()=>{closeModal();importFile(file,{pdfChosen:true});};$('pdfPageImport').onclick=()=>{closeModal();importFile(file,{pdfChosen:true,pdfOriginal:true});};return;
  }
  importing = true; busy(true, '正在读取文档…');
  try {
    const buffer = await file.arrayBuffer();
    let text,rich=null;
    if (extension === 'docx') {
      await ensureLibrary('zip');
      rich=await readReportDocx(buffer,{JSZip:window.JSZip,Parser:window.DOMParser,formula:makeFormula,image:imageFigure});text=rich.text;
    } else if (extension === 'pdf') {const result=await extractPdf(buffer,pdfOriginal);if(typeof result==='string')text=result;else{rich=result;text=result.text;}}
    else {
      text = decodeText(buffer);
      const parsedMath=await compileMarkdownMathText(text.replace(/\r\n?/g,'\n'));
      if(parsedMath){text=parsedMath.text;rich={text,figures:parsedMath.figures,warnings:[]};}
    }
    text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trimEnd();
    if (!text.trim()) throw new Error('文件里没有可转换的文字。');
    if(!pdfOriginal)assertHandwritingImport(text,rich?.figures||[]);
    const imported=await Promise.all((rich?.figures||[]).map(hydrateFigure));for(const model of imported)await saveFigure(model);
    figures=imported;savedFigureIds=[];
    setContent(text, file.name);
    setSource('text');
    await renderNow();
    const formulas=rich?.figures?.filter(m=>m.kind==='formula').length||0,originals=(rich?.figures?.length||0)-formulas;
    toast(`已导入「${file.name}」。${formulas?formulas+' 个公式已转为可编辑手写公式。':''}${originals?originals+' 处内容保留原形，可框选移动。':''}${rich?.warnings.join(' ')||'可继续编辑文字与排版。'}`,Boolean(rich?.warnings.length));
  } catch (error) { toast(error.message || '文件读取失败，请确认文件没有损坏。', true); }
  finally { importing = false; busy(false); $('fileInput').value = ''; }
}

function openModal(type, html) {
  if ($('modalBackdrop').hidden) lastFocus = document.activeElement;
  modalCleanup?.(); modalCleanup = null; fontLibrary = null;
  reportTools?.close();
  modalType = type;
  $('modal').className = `modal${type === 'preview' ? ' preview-modal' : type === 'user-admin' ? ' admin-console-modal' : type === 'paper-eraser' ? ' eraser-modal' : type === 'guide' ? ' guide-modal' : ['fonts','cloner','symbols','formula','drawing','figures'].includes(type) ? ' library-modal' : type === 'ocr' ? ' ocr-modal' : type === 'generated' ? ' generated-modal' : ''}`;
  $('modalContent').innerHTML = html;
  $('modalBackdrop').hidden = false;
  document.body.style.overflow = 'hidden';
  $('modal').focus();
}

function closeModal() {
  if (exporting) return;
  modalCleanup?.(); modalCleanup = null; fontLibrary = null;
  reportTools?.close();
  $('modalBackdrop').hidden = true;
  document.body.style.overflow = '';
  modalType = '';
  lastFocus?.focus();
}

const TEMPLATE_CARDS = [
  ['ruled', '日常手记', '把普通日子，写得认真一点'],
  ['grid', '方格之间', '让想法在小小格子里生长'],
  ['blank', '自由留白', '留一点空白，给想象'],
  ['letter', '见字如面', '有些心意，适合写在信里'],
];

function showTemplates() {
  openModal('templates', `<div class="modal-icon">${icon('book')}</div><h2 id="modalTitle">今天，想写在哪张纸上？</h2><p>同样的文字，也可以有不同的心情。</p><div class="template-grid">${TEMPLATE_CARDS.map(([key, title, desc]) => `<button class="template-card" data-template="${key}"><span class="paper-mini ${key}"></span><strong>${title}</strong><small>${desc}</small></button>`).join('')}</div>`);
}

function showGuide() {
  openModal('guide', `<div class="modal-icon">${icon('pen')}</div>
  <h2 id="modalTitle">纸间 · 完整使用指南</h2>
  <p>从文字、公式与物理电路手绘图，到严丝合缝落在你纸面横线格里的真实手写照片。</p>
  <div class="guide-grid">
    <div class="guide-card">
      <div class="guide-card-head"><span>01</span><h3>完全免费，不限次数</h3></div>
      <p>纸间已<strong>取消所有付款功能</strong>：不用充值、不用买套餐、没有订单，也没有自动扣费。<strong>不登录也可以直接编辑、排版和导出，导出不限次数</strong>。账号登录是可选的，仅用于免费的 AI 图片识别和管理员功能；AI 识别由部署者配置的多模态 API 提供，高峰期可能排队，感谢理解。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>02</span><h3>文字、数学公式与电路/物理手绘图导入</h3></div>
      <p>支持直接粘贴文字（含 Markdown / LaTeX <code>$...$</code>、<code>$$...$$</code> 公式自动转手写），或导入 TXT、MD、Word（DOCX）、PDF（25 MB、50,000 字内）及 JPG / PNG / WebP 实拍长截图（15 MB 内，支持本机 PP-OCRv5 与 DeepSeek 多模态智能切刀分片识别）。<br><strong>电路与物理图支持</strong>：拍照识别时自动定位电路图、受力分析图、光路/偏振波形图、函数坐标轴与几何图，自动滤除原笔记本横线底纹与阴影转为统一墨色；也可点工具栏<strong>「提取电路/物理图」</strong>框选局部图形单独插入，或使用<strong>「数学公式 / 绘制图形 / 插入符号」</strong>自由创作。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>03</span><h3>挑选字库或上传照片提取专属笔迹</h3></div>
      <p>内置 17 款自然手写字库，支持开启自然起伏、笔触轻重、连写节奏与错字划改模拟。点击右侧<strong>「上传手写稿照片 · 提取我的专属字体」</strong>或导入 <code>.ttf / .otf / .woff2</code> 字库，系统会自动分析你字迹的倾斜度、宽高比、笔画粗细与实拍墨色，用于全文与公式书写。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>04</span><h3>擦除纸面原有字迹 + 点击纸面任意位置直接写（自由排版）</h3></div>
      <p>• <strong>擦除原有字迹</strong>：在右侧<strong>「用你自己的纸张」</strong>点击<strong>「🧹 上传带字纸张 · 擦除原有字迹」</strong>（或上传纸张后点击<strong>「🧹 擦除当前纸面原有字迹」</strong>），支持<strong>一键自动擦除蓝/彩笔手写字迹</strong>（完整保留黑字印刷、下划线与红色印章），也可用<strong>涂抹擦除 / 框选擦除</strong>清除任意黑笔签名与字迹，自动修补真实纸张底色与颗粒纹理。<br>• <strong>左键定点自由排版</strong>：点击预览区上方<strong>「✍ 点击纸面直接写」</strong>，在纸面任意位置（如签字栏后、填空下划线上）<strong>点击鼠标左键</strong>即可直接输入手写字，支持自由拖动微调、<code>A− / A+</code> 缩放、<code>↺ / ↻</code> 倾斜旋转、局部改色与一键删除。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>05</span><h3>自定义纸张双模式与全功能纸面编排</h3></div>
      <p>上传实拍本子、日记纸、高校虚实线信笺或方格纸后，可自由切换<strong>「直接用我的原图背景」</strong>（保留真实桌面与光影，逐行贴合横线弧度）或<strong>「摆正纸面放入桌面场景」</strong>（拉直横线放入书桌本册 / 电脑桌 / 普通学习桌），文字与图形 100% 落在横线内。点击<strong>「调整文字、公式与图形」</strong>或按住图形四角即可缩放拖动，配<strong>「🗑 删除所选」</strong>与<strong>「✓ 完成并退出调整」</strong>。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>06</span><h3>高清打印与轻量照片包导出</h3></div>
      <p>点击右上角<strong>「导出手稿」</strong>（快捷键 <code>Ctrl / ⌘ + Enter</code>），支持导出 <strong>PDF</strong>（完整多页手稿）、<strong>轻量 JPG</strong>、<strong>无损 PNG</strong>（取消勾选「保留纸张背景」可导出透明底纯笔迹，直接打印到实体信纸上）以及<strong>轻量 ZIP</strong>（逐页压缩照片包，体积缩小约 95%，支持网页内逐页预览保存），提供 150 / 300 / 600 DPI 三档清晰度。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>07</span><h3>建议箱与问题反馈</h3></div>
      <p>网站左上角的<strong>「建议箱」</strong>按钮（未登录也可以提交）可以写下使用中遇到的问题、希望增加的功能或改进建议，还可以留下微信号 / QQ / 邮箱等联系方式。<strong>管理员会在管理后台「建议箱」中查看并处理</strong>。请不要在建议中填写密码、支付密钥等敏感信息。</p>
    </div>
    <div class="guide-card">
      <div class="guide-card-head"><span>08</span><h3>常见问题</h3></div>
      <p>• <strong>需要登录或付费吗？</strong>编辑、排版、导出全部免费，不限次数，不登录也能用。只有 AI 图片识别需要免费登录账号；AI 服务由部署者配置，可能按调用次数计费，高峰期可能排队，请稍后再试。<br>• <strong>网站会扣费吗？</strong>不会。所有充值、套餐、订单和自动扣费功能都已取消。<br>• <strong>有建议或问题？</strong>用左上角「建议箱」告诉我，尽量不要填写密码等敏感信息。</p>
    </div>
  </div>
  <div class="guide-note">${icon('lock')} <strong>隐私与数据安全</strong>：手稿文字、自定义字体与排版草稿自动保存在当前浏览器本地（亦可用底部「保存手稿 / 恢复手稿」备份迁移）；账号密码采用 PBKDF2-SHA256 单向加盐哈希存储，任何人均无法查看明文密码。共享电脑使用后可点击「清空」并退出账号。<br>建议箱仅保存你主动提交的建议内容、当前账号与选填联系方式，仅管理员可见。<br>开源字体授权声明：<a href="assets/WenKai-OFL.txt" target="_blank" rel="noopener">霞鹜文楷</a> / <a href="assets/LongCang-OFL.txt" target="_blank" rel="noopener">龙藏体</a> / <a href="assets/MaShanZheng-OFL.txt" target="_blank" rel="noopener">马善政毛笔楷体</a> 均遵循 SIL OFL 开源许可，完整字库授权可在字体库内逐款查看。</div>`);
}

async function showExport() {
  if (!hasManuscriptContent()) { toast('先写一点文字（或点「点击纸面直接写」左键落笔），再把它带走吧。'); return; }
  if (exporting || importing) return;
  exportFormat = 'pdf';
  const count = layout?.pages.length || 1;
  openModal('export', `<div class="modal-icon">${icon('download')}</div><h2 id="modalTitle">把这一份温度带走</h2><p>纸上的每一点细节，都会被好好保留。</p>
  <div class="format-options" role="group" aria-label="导出格式"><button class="format-choice" data-format="jpg" aria-pressed="false"><b>轻量 JPG</b><small>当前页 · 文件更小</small></button><button class="format-choice" data-format="png" aria-pressed="false"><b>PNG</b><small>当前页无损图片</small></button><button class="format-choice selected" data-format="pdf" aria-pressed="true"><b>PDF</b><small>完整手写文稿</small></button><button class="format-choice" data-format="zip" aria-pressed="false"><b>轻量 ZIP</b><small>逐页轻量照片包</small></button></div>
  <label class="modal-field" id="exportZipFormatRow" hidden>包内图片格式<select id="exportZipFormat"><option value="jpg" selected>轻量照片 · JPG（推荐 · 体积缩小约 95%）</option><option value="png">无损原图 · PNG（体积较大 · 支持透明底）</option></select></label>
  <label class="modal-field">打印清晰度<select id="exportQuality"><option value="300">高清打印 · 300 DPI</option><option value="600">超清打印 · 600 DPI</option><option value="150">轻巧分享 · 150 DPI（推荐轻量照片）</option></select></label>
  <label class="modal-field" id="exportScopeRow">导出范围<select id="exportScope"><option value="all">全部 ${count} 页</option><option value="current">当前第 ${currentPage + 1} 页</option></select></label>
  <div class="export-include"><label><input id="includePaper" type="checkbox" checked>保留纸张背景</label><small>关闭后只导出笔迹，适合打印到已有纸张上。PNG 为透明背景，JPG / PDF / 轻量 ZIP 为纯白背景。</small></div>
  <div id="exportSummary" class="export-summary"></div><button class="button primary full-width" id="confirmExport">${icon('download')}生成并预览</button><small class="export-note">直接生成图片或 PDF，网页内预览后保存<br>打印到现有纸张时，请选择「实际大小 / 100%」，先试印一页。</small>`);
  updateExportSummary();
}

function exportPages() {
  if (['png','jpg'].includes(exportFormat) || $('exportScope')?.value === 'current') return [currentPage];
  return layout.pages.map((_, index) => index);
}

function updateExportSummary() {
  if (modalType !== 'export' || !layout) return;
  $('exportScopeRow').hidden = ['png','jpg'].includes(exportFormat);
  if ($('exportZipFormatRow')) $('exportZipFormatRow').hidden = exportFormat !== 'zip';
  const dpi = Number($('exportQuality').value);
  const pages = exportPages();
  const [w, h] = exportDimensions(layout, dpi);
  const zipPhotoFmt = $('exportZipFormat')?.value === 'png' ? 'PNG' : 'JPG';
  const extraNote = exportFormat === 'pdf'
    ? '（图片式手写文稿）'
    : exportFormat === 'jpg'
      ? '（压缩图片，适合分享；精细打印可选 PNG / PDF）'
      : exportFormat === 'zip'
        ? zipPhotoFmt === 'JPG'
          ? '（逐页轻量 JPG 照片包，体积小巧易传）'
          : '（逐页无损 PNG 原图包）'
        : '';
  $('exportSummary').textContent = `${getPageSize(settings).label} · ${pages.length} 页 · ${dpi} DPI · 每页 ${w} × ${h} px · ${exportFormat === 'zip' ? `ZIP / ${zipPhotoFmt}` : exportFormat.toUpperCase()}${extraNote}`;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function startExport() {
  if (exporting) return;
  exporting = true;
  const format = exportFormat;
  const zipPhotoFormat = format === 'zip' && $('exportZipFormat')?.value === 'png' ? 'png' : 'jpg';
  const dpi = Number($('exportQuality').value);
  const includePaper = $('includePaper').checked;
  const scope = $('exportScope').value;
  clearTimeout(renderTimer);
  if (!await renderNow()) { exporting = false; return; }
  const pages = ['png','jpg'].includes(format) || scope === 'current' ? [currentPage] : layout.pages.map((_, i) => i);
  const outputLayout = layout;
  const outputText = $('content').value;
  const manualNotes=(edits.corrections||[]).map((record,i)=>`${i+1}. ${record.original} → ${record.replacement}\n原因：${record.reason}`);
  const simulatedNotes=outputLayout.pages.flat().filter(g=>g.simulated&&g.struck).map(g=>`模拟：${g.ch} → ${outputText.slice(g.sourceStart,g.sourceEnd)}\n原因：${g.reason}`);
  const correctionNotes=[...manualNotes,...simulatedNotes].join('\n\n');
  const dimensions = exportDimensions(outputLayout, dpi);
  if (dimensions[0] * dimensions[1] > 45000000) { exporting = false; toast('当前纸张在此 DPI 下图片过大，请降低清晰度后重试。', true); return; }
  const scale = dimensions[0] / outputLayout.width;
  const name = documentName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 60) || '纸间手稿';
  const canvas = document.createElement('canvas');
  exporting = true; busy(true, '正在准备高清手稿…');
  try {
    let pdf, zip, resultBlob;
    const zipPreviews = [];
    if (format === 'pdf') {
      await ensureLibrary('pdfExport');
      if (!window.jspdf?.jsPDF) throw new Error('PDF 导出组件未加载，请刷新页面后重试。');
      const size = getPageSize(settings);
      pdf = new window.jspdf.jsPDF({ orientation: size.w > size.h ? 'landscape' : 'portrait', unit: 'mm', format: size.mm, compress: true });
      pdf.setProperties({ title: name, subject: '纸间手写文稿', creator: '纸间 Paperly' });
    } else if (format === 'zip') {
      await ensureLibrary('zip');
      if (!window.JSZip) throw new Error('图片打包组件未加载，请刷新后重试。');
      zip = new window.JSZip();
    }
    const pagePaperMode = includePaper
      ? 'paper'
      : (['pdf','jpg'].includes(format) || (format === 'zip' && zipPhotoFormat === 'jpg'))
        ? 'white'
        : 'transparent';
    const uploadedPaperMode = outputLayout.settings.uploadedPaperMode === 'scene' ? 'scene' : 'original';
    for (let i = 0; i < pages.length; i++) {
      $('loadingText').textContent = `正在生成第 ${i + 1} / ${pages.length} 页…`;
      const paperImage = background && includePaper ? await background.get(pages[i], scale, uploadedPaperMode) : null;
      const paperTexture = includePaper && !background && outputLayout.settings.paperLook === 'photo' ? await getPaperTexture() : null;
      const paperScene = includePaper && outputLayout.settings.paperLook === 'photo' ? await getPaperScene(outputLayout.settings,Boolean(background)) : null;
      drawPage(canvas.getContext('2d'), outputLayout, pages[i], { dpi, background: paperImage, paperTexture, paperScene, paperMode: pagePaperMode });
      if (pdf) {
        const [width, height] = getPageSize(settings).mm;
        if (i) pdf.addPage([width, height], width > height ? 'landscape' : 'portrait');
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.96), 'JPEG', 0, 0, width, height, undefined, 'FAST');
      } else if (zip) {
        const entry = await packZipEntry(canvas, dpi, zipPhotoFormat);
        zipPreviews.push(entry.blob);
        zip.file(`${name}-${String(pages[i] + 1).padStart(3, '0')}.${entry.ext}`, entry.bytes);
      } else resultBlob=await exportImageBlob(canvas,dpi,format);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (pdf) resultBlob=pdf.output('blob');
    if (zip) {
      $('loadingText').textContent = '正在压缩打包轻量照片…';
      resultBlob=await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }
    $('loadingText').textContent='正在生成高清手稿…';
    exporting=false;
    const filename=['png','jpg'].includes(format)?`${name}-${pages[0]+1}.${format}`:format==='pdf'?`${name}.pdf`:`${name}-${zipPhotoFormat==='jpg'?'轻量照片':'手写原图'}.zip`;
    openModal('generated',EXPORT_PREVIEW_HTML);
    const resultPreview=mountExportPreview({root:$('modalContent'),blob:resultBlob,filename,format,onSave:download,onClose:closeModal,correctionNotes,previewBlobs:zipPreviews});
    modalCleanup=()=>resultPreview.close();
    toast('已生成，可在网页里预览并保存。');
  } catch (error) { toast(error.message || '导出失败，请降低清晰度后重试。', true); }
  finally { canvas.width = 1; canvas.height = 1; exporting = false; busy(false); }
}

function showHandwritingCloner(initialFile = null) {
  openModal('cloner', HANDWRITING_CLONER_HTML);
  const cloner = mountHandwritingCloner($('modalContent'), {
    initialFile,
    sampleText: $('content').value,
    onComplete({ font, companionPatch }) {
      changeSettings({ font: font.id, ...(companionPatch || {}) });
      closeModal();
      toast(`已生成并换上你的专属手写字体「${font.name}」，支持全文及公式书写。`);
    },
    onError: message => toast(message, true),
  });
  modalCleanup = () => cloner.close();
}

async function importCustomFonts(files) {
  if (!files?.length) return;
  const firstImage = [...files].find(f => /\.(jpe?g|png|webp)$/i.test(f.name) || /^image\/(png|jpeg|webp)$/i.test(f.type));
  if (firstImage) {
    $('fontInput').value = '';
    showHandwritingCloner(firstImage);
    return;
  }
  busy(true, '正在载入你的字体…');
  let imported = 0, saved = true, last;
  try {
    for (const file of [...files]) {
      try { last = await importPersonalFont(file); saved &&= last.saved; imported++; }
      catch (error) { toast(`${file.name}：${error.message}`, true); }
    }
    if (last) { changeSettings({ font: last.id }); if (modalType === 'fonts') showFontLibrary(); }
    if (imported) toast(`已导入 ${imported} 款字体，${saved ? '已保存在当前浏览器，下次可继续使用。' : '浏览器未允许保存，当前会话仍可使用。'}`);
  } finally { busy(false); $('fontInput').value = ''; }
}

function showFontLibrary() {
  openModal('fonts', FONT_LIBRARY_HTML);
  fontLibrary = mountFontLibrary($('modalContent'), {
    selected: settings.font,
    onApply: id => { changeSettings({ font: id }); closeModal(); toast(`已换上${getFont(id).name}。`); },
    onImport: () => $('fontInput').click(),
    onClone: () => showHandwritingCloner(),
    onDelete: id => { if (settings.font === id) changeSettings({ font: 'like' }); },
    onError: message => toast(message, true),
  });
  modalCleanup = () => fontLibrary?.close();
}

function showImageOcr(file) {
  if (file.size > 15 * 1024 * 1024) { toast('识别图片最大 15 MB，请压缩后重试。', true); return; }
  openModal('ocr', OCR_DIALOG_HTML);
  const url = URL.createObjectURL(file), session = { controller: null, active: true, raw: '', entryText: $('content').value }; ocrSession = session;
  const aiOption=document.createElement('option');aiOption.value='deepseek-vision';aiOption.textContent='AI 增强 · DeepSeek（检查连接中）';aiOption.disabled=true;$('ocrEngine').prepend(aiOption);
  const desktopOption=document.createElement('option');desktopOption.value='doubao-desktop';desktopOption.textContent='豆包电脑版（检查连接中）';desktopOption.disabled=true;$('ocrEngine').prepend(desktopOption);
  const aiNote=document.createElement('p');aiNote.id='ocrAiNote';aiNote.className='technical-note';$('startOcr').before(aiNote);
  const syncOcrEngine = () => { const engine=$('ocrEngine').value,modern=engine!=='tesseract',desktop=engine==='doubao-desktop',cloud=engine==='deepseek-vision',ai=desktop||cloud; $('ocrLanguage').disabled=modern;$('ocrPageMode').disabled=modern;$('ocrQuality').disabled=ai;aiNote.textContent=desktop?'多模态长图智能切刀模式：自动在段落空白间隙安全切片，完整识别文字与积分、分式、矩阵等抽象公式，统一为当前手写笔迹直接落到本子上。识别中请勿切换豆包会话。':cloud?'多模态长图智能切刀模式：自动在空白间隙处安全切片，逐片精准识别正文与复杂数学公式，统一为当前手写字体直接落到纸面上。':'本机离线识别模式：长截图自动按空白行安全切片，结合本地公式模型统一转为手写公式，图片不上传。';$('ocrProgress').querySelector('p').textContent=desktop?'正在通过豆包多模态分片识别并统一公式笔迹…':cloud?'正在调用多模态模型分片识别并统一公式笔迹…':'正在本机智能切片识别正文与公式…'; };
  $('ocrEngine').addEventListener('change', syncOcrEngine); syncOcrEngine();
  let engineChanged=false;$('ocrEngine').addEventListener('change',()=>{engineChanged=true;});
  aiStatus().then(status=>{if(!session.active)return;aiOption.disabled=!status.enabled;aiOption.textContent=status.enabled?`多模态 AI · ${status.model||'DeepSeek'}（智能切刀 · 需免费登录）`:'AI 增强 · 未配置密钥';desktopOption.disabled=!status.doubao?.enabled;desktopOption.textContent=status.doubao?.enabled?'多模态 · 豆包电脑版（智能切刀 · 已连接）':'豆包电脑版 · 本机连接未开启';if(!engineChanged&&!importing){if(status.doubao?.enabled){$('ocrEngine').value='doubao-desktop';syncOcrEngine();}else if(status.enabled){$('ocrEngine').value='deepseek-vision';syncOcrEngine();}}}).catch(()=>{if(session.active){aiOption.textContent='AI 增强 · 服务未连接';desktopOption.textContent='豆包电脑版 · 服务未连接';}});
  $('ocrImage').src = url; $('ocrCropImage').src = url; $('ocrFilename').textContent = file.name;
  const crop = createOcrCrop({ image: $('ocrCropImage'), overlay: $('ocrCropOverlay'), region: $('ocrCropRegion'), toggle: $('ocrSelectCrop'), reset: $('ocrResetCrop'), hint: $('ocrCropHint') });
  const reviewCards=new Map(),applyError=document.createElement('div'),applyMessage=document.createElement('p'),reviewNext=document.createElement('button');
  applyError.id='ocrApplyError';applyError.className='ocr-error';applyError.hidden=true;applyError.tabIndex=-1;applyError.setAttribute('role','alert');
  reviewNext.type='button';reviewNext.className='button secondary';reviewNext.textContent='去核对第一处';reviewNext.hidden=true;applyError.append(applyMessage,reviewNext);
  $('replaceOcr').parentElement.before(applyError);
  const showApplyError=(message,token)=>{
    applyMessage.textContent=message;reviewNext.hidden=!token;applyError.hidden=false;applyError.scrollIntoView({block:'center'});applyError.focus({preventScroll:true});
    reviewNext.onclick=()=>{const card=reviewCards.get(token);if(card){card.scrollIntoView({block:'start'});card.querySelector('textarea')?.focus({preventScroll:true});}};
  };
  $('startOcr').insertAdjacentHTML('afterend','<button id="keepOcrImage" class="button secondary full-width">框选提取电路图 / 物理图 / 公式贴片</button><p class="technical-note">识别时会自动抠出电路图、物理受力/光路/波形手绘图并去横线底纹放入纸面；也可先框选局部图形点上方按钮单独提取为透明手绘墨迹图。</p>');
  $('keepOcrImage').addEventListener('click',async()=>{if(importing)return;const button=$('keepOcrImage');button.disabled=true;try{const model=await imageFigure(file,crop.get(),{ink:true,cleanDiagram:true});if(!session.active)return;await insertReportFigure({...model,name:'手绘物理/电路示意图',sourceKind:'diagram',autoSize:false,percent:56});closeModal();setSource('text');toast('已提取干净手绘物理/电路图并自动对齐到纸面横线内，可拖动或缩放。');}catch(e){toast(e.message,true);}finally{if(button.isConnected)button.disabled=false;}});
  const symbols=document.createElement('details');symbols.innerHTML='<summary>校对数学与计算机符号</summary>'+SYMBOL_LIBRARY_HTML;$('ocrReview').append(symbols);mountSymbolLibrary(symbols,{font:settings.font,onInsert:ch=>{const input=$('ocrText');input.setRangeText(ch,input.selectionStart,input.selectionEnd,'end');input.focus();}});
  const review = index => {
    session.selected = index;
    const result = session.alternatives[index];
    $('ocrText').value = result.edited ?? result.text;
    $('ocrConfidence').textContent = result.source==='reviewed-cache'?`${result.label} · 来自此前保存的校对稿`:result.source==='ai'?`${result.label} · ${result.provider||'AI'} 识别，未核准部分请对照原图`:`${result.label} · 参考置信度 ${result.confidence}% · 请校对`;
    $('ocrUncertainChips').replaceChildren();
    for (const word of result.uncertain) {
      const button = document.createElement('button'); button.textContent = word;
      button.addEventListener('click', () => { const at = $('ocrText').value.indexOf(word); if (at >= 0) { $('ocrText').focus(); $('ocrText').setSelectionRange(at, at + word.length); } else { button.disabled = true; } });
      $('ocrUncertainChips').append(button);
    }
    $('ocrUncertain').hidden = !result.uncertain.length;
  };
  $('ocrAlternative').addEventListener('change', () => { session.alternatives[session.selected].edited = $('ocrText').value; review(Number($('ocrAlternative').value)); });
  modalCleanup = () => { session.active = false; session.controller?.abort(); crop.close(); importing = false; URL.revokeObjectURL(url); if (ocrSession === session) ocrSession = null; };
  $('startOcr').addEventListener('click', async () => {
    if (importing) return;
    session.controller = new AbortController(); importing = true;
    $('startOcr').hidden = true; $('ocrProgress').hidden = false; $('ocrError').hidden = true; for (const id of ['ocrEngine', 'ocrLanguage', 'ocrQuality', 'ocrPageMode', 'ocrSelectCrop', 'ocrResetCrop']) $(id).disabled = true;
    $('ocrCropOverlay').style.pointerEvents = 'none';
    try {
      const region=crop.get();session.sourceKey=null;if(!region||(region.x===0&&region.y===0&&region.w===1&&region.h===1))try{session.sourceKey=await importSourceKey(file);}catch{/* Recognition still works when local fingerprinting is unavailable. */}
      const cached=session.sourceKey?await readReviewedImport(session.sourceKey):null;
      const options={engine:$('ocrEngine').value,language:$('ocrLanguage').value,quality:$('ocrQuality').value,pageMode:$('ocrPageMode').value,crop:region,signal:session.controller.signal,onProgress(message,percent){if(!session.active)return;$('ocrProgressText').textContent=message;$('ocrPercent').textContent=`${percent}%`;$('ocrProgressBar').value=percent;}};
      const rich = cached||await (['deepseek-vision','doubao-desktop'].includes(options.engine)?importAiImage(file,options):importDocumentImage(file,options));
      if (!session.active) return;
      session.rich=rich;
      if(['doubao-desktop','deepseek-vision'].includes(options.engine)&&(rich.automaticReady||cached)){
        if($('content').value!==session.entryText)throw new Error('编辑区在识别期间已更新，已保留原稿和识别结果。');
        $('ocrText').value=rich.text;$('ocrReflow').checked=false;
        if(!await apply(false,{automatic:true}))throw new Error(session.applyFailure||'自动落纸未完成，原稿已保留。');
        return;
      }
      const pending=Math.max(pendingHandwritingRegions(rich.text,rich.figures).length,rich.aiPendingTokens?.length||0);
      const redrawn=rich.figures.filter(hasSourceRedraw).length;
      const option={...rich,label:cached?'复用本机整篇校对结果':`${rich.recognizedMath||0} 个公式已转写${redrawn?' · '+redrawn+' 处按原形重绘':''}${pending?' · '+pending+' 处待核对':''}${rich.segmentCount?' · '+rich.segmentCount+' 段识别':''}${rich.cachedSegments?' · 复用 '+rich.cachedSegments+' 段结果':''}`},result={...option,alternatives:[option],selectedIndex:0};
      session.alternatives = result.alternatives;
      $('ocrAlternative').replaceChildren();
      result.alternatives.forEach((option, index) => { const node = document.createElement('option'); node.value = index; node.textContent = `${option.label} · 参考置信度 ${option.confidence}%`; $('ocrAlternative').append(node); });
      $('ocrAlternative').value = result.selectedIndex;
      $('ocrAlternativeRow').hidden = result.alternatives.length < 2;
      review(result.selectedIndex);
      const preserved=document.createElement('div');preserved.className='preserved-import';
      for(const model of rich.figures){
        const card=document.createElement('div'),label=document.createElement('small');reviewCards.set(model.token,card);let preview;
        if(model.kind==='formula'||hasSourceRedraw(model)){
          await loadFont(settings.font,(model.kind==='formula'?model.drawing.commands.map(c=>c.ch||c.text||'').join(''):model.sourceRedraw.glyphs.map(g=>g.ch).join(''))+'x0一');
          if(!session.active)return;
          preview=document.createElement('canvas');const ratio=model.kind==='formula'?model.drawing.viewBox[2]/model.drawing.viewBox[3]:model.width/model.height;preview.width=640;preview.height=Math.max(48,Math.ceil(600/ratio)+24);
          const context=preview.getContext('2d'),pen=writingPen(settings);context.globalAlpha=pen.opacity;
          drawFigure(context,model,20,12,600,600/ratio,settings.ink,{...settings,pressure:pen.pressure});preview.setAttribute('aria-label',model.kind==='formula'?'已核准的可编辑手写公式':'沿原图笔画重绘的内容');preview.style.width='100%';
        }else{preview=document.createElement('img');preview.src=model.data;preview.alt=model.name;}
        label.textContent=model.token+' · '+(model.kind==='formula'?'可编辑手写公式':hasSourceRedraw(model)?'原形笔迹重绘 · 可调整大小和墨色':model.sourceKind==='formula'?'尚未核准，保留原形':model.name);card.append(label,preview);preserved.append(card);
        if(hasSourceRedraw(model)){const compare=document.createElement('details'),summary=document.createElement('summary'),original=document.createElement('img');summary.textContent='对照原图';original.src=model.data;original.alt='重绘前的原图内容';compare.append(summary,original);card.append(compare);}
        if(model.kind==='image'&&model.sourceKind==='formula'){
          const kind=document.createElement('select'),input=document.createElement('textarea'),rewrite=document.createElement('button'),message=document.createElement('p');
          kind.innerHTML='<option value="formula">公式</option><option value="text">普通文字</option>';kind.setAttribute('aria-label','本段内容类型');input.rows=3;input.maxLength=2000;input.setAttribute('aria-label','对照原图填写本段完整内容');input.placeholder='对照上方原图填写公式（LaTeX）或普通文字';rewrite.type='button';rewrite.className='button secondary';rewrite.textContent='校对后用字库重写';message.setAttribute('role','status');card.append(kind,input,rewrite,message);
          if(rich.source==='ai'){
            input.value=rich.aiCandidates?.[model.token]||'';kind.value=rich.aiCandidateKinds?.[model.token]||'formula';message.textContent=input.value?'AI 已填写候选，请对照原图确认或修改后重写。':'此处 AI 尚未读清，原形完整保留。';
            const candidateCanvas=document.createElement('canvas'),candidateLabel=document.createElement('small');candidateCanvas.className='figure-preview';candidateCanvas.setAttribute('aria-label','AI 候选的当前字库预览');candidateLabel.className='ai-candidate-label';candidateLabel.textContent='AI 候选预览 · 尚未核准';card.append(candidateLabel,candidateCanvas);let candidateVersion=0;
            const previewCandidate=async()=>{const v=++candidateVersion;candidateCanvas.hidden=candidateLabel.hidden=true;if(kind.value!=='formula'||!input.value.trim())return;try{const candidate=await makeFormula(input.value);await loadFont(settings.font,candidate.drawing.commands.map(c=>c.ch||c.text||'').join('')+'x0');if(!session.active||v!==candidateVersion)return;const ratio=candidate.drawing.viewBox[2]/candidate.drawing.viewBox[3];candidateCanvas.width=640;candidateCanvas.height=Math.max(60,Math.min(400,Math.ceil(600/ratio)+24));const h=Math.min(candidateCanvas.height-24,600/ratio),pen=writingPen(settings),ctx=candidateCanvas.getContext('2d');ctx.globalAlpha=pen.opacity;drawFigure(ctx,{kind:'formula',...candidate},20,12,h*ratio,h,settings.ink,{...settings,pressure:pen.pressure});candidateCanvas.hidden=candidateLabel.hidden=false;}catch{/* The correction button reports invalid formula syntax. */}};
            input.addEventListener('input',previewCandidate);kind.addEventListener('change',previewCandidate);await previewCandidate();if(!session.active)return;
            const keep=document.createElement('button');keep.type='button';keep.className='text-button ai-keep-source';keep.textContent='我已核对，保留原形';keep.disabled=!hasSourceRedraw(model);keep.onclick=()=>{session.rich.aiPendingTokens=session.rich.aiPendingTokens.filter(t=>t!==model.token);keep.disabled=true;candidateCanvas.hidden=candidateLabel.hidden=true;message.textContent='已确认保留原形，可继续调整大小和墨色。';applyError.hidden=true;};card.append(keep);
          }
          rewrite.onclick=async()=>{rewrite.disabled=true;try{
            const edited=$('ocrText').value,next=await rewriteImportedRegion({...session.rich,text:edited},model.token,{kind:kind.value,value:input.value});if(!session.active)return;
            session.rich={...next,aiPendingTokens:next.aiPendingTokens?.filter(t=>t!==model.token)};$('ocrText').value=next.text;applyError.hidden=true;const pending=Math.max(pendingHandwritingRegions(next.text,next.figures).length,session.rich.aiPendingTokens?.length||0);message.textContent=pending?`本段已重写，还有 ${pending} 处待核对。`:'本段已重写，可以整篇写入纸面。';label.textContent=model.token+' · 已对照原图重写';input.disabled=kind.disabled=true;rewrite.hidden=true;
            if(next.source==='ai'){const marker=card.querySelector('.ai-candidate-label');if(marker)marker.textContent='已按当前字库重写';const keep=card.querySelector('.ai-keep-source');if(keep)keep.hidden=true;$('ocrConfidence').textContent=`${next.figures.filter(f=>f.kind==='formula').length} 个公式已转写 · ${pending} 处待核对 · ${next.provider||'AI'} 识别`;}
          }catch(e){message.textContent=e.message;}finally{if(rewrite.isConnected)rewrite.disabled=false;}};
        }
      }
      $('ocrReview').append(preserved);
      $('ocrReview').hidden = false; $('ocrProgress').hidden = true;
    } catch (error) {
      if (!session.active) return;
      $('ocrProgress').hidden = true; $('startOcr').hidden = false; for (const id of ['ocrEngine', 'ocrLanguage', 'ocrQuality', 'ocrPageMode', 'ocrSelectCrop', 'ocrResetCrop']) $(id).disabled = false;
      syncOcrEngine();
      $('ocrCropOverlay').style.pointerEvents = '';
      if (error.name !== 'AbortError') { $('ocrError').textContent = error.message || '图片识别失败，请换一张更清晰的图片。'; $('ocrError').hidden = false; }
    } finally { if (session.active) importing = false; }
  });
  $('cancelOcr').addEventListener('click', () => { closeModal(); toast('已取消识别，编辑区文字已保留。'); });
  const apply = async (append,{automatic=false}={}) => {
    if(session.applying)return;
    const edited = $('ocrText').value.trim();
    const text = $('ocrReflow').checked ? reflowOcrText(edited) : edited;
    if (!text) { showApplyError('请先识别或输入一些文字。'); return; }
    const aiPending=(session.rich?.aiPendingTokens||[]).filter(token=>text.includes(token));if(aiPending.length){showApplyError(`还有 ${aiPending.length} 处 AI 候选未对照原图确认。请逐段重写，或核对后保留原形。`,aiPending[0]);return;}
    try{assertHandwritingImport(text,session.rich?.figures||[]);}catch(e){showApplyError(e.message,pendingHandwritingRegions(text,session.rich?.figures||[])[0]?.token);return;}
    applyError.hidden=true;session.applying=true;$('replaceOcr').disabled=$('appendOcr').disabled=true;
    if(session.sourceKey&&session.rich&&text===session.rich.text.trim())try{saveReviewedImport(session.sourceKey,{...session.rich,text});}catch{/* A full browser cache must not discard the current reviewed content. */}
    try { const combined=append&&$('content').value.trim(),mapping=new Map(),next=combined?[...figures]:[];for(const model of session.rich?.figures||[]){const token=nextFigureToken(next,model.kind);mapping.set(model.token,token);next.push({...model,id:crypto.randomUUID(),token});}if(next.length>400)throw new Error('图形素材超过 400 个，请拆分手稿。');const value=text.replace(/〔[图式][1-9]\d{0,3}〕/gu,token=>mapping.get(token)||token),finalText=combined?`${$('content').value}\n\n${value}`:value;if(finalText.length>50000)throw new Error('文档超过 50,000 字，请拆分。');const hydrated=await Promise.all(next.map(hydrateFigure));if(!session.active)return;for(const model of hydrated)await saveFigure(model);if(automatic){if($('content').value!==session.entryText)throw new Error('编辑区已更新，已停止自动替换。');localStorage.setItem('paperly.beforeAutomaticImport.v1',JSON.stringify({version:1,text:$('content').value,name:documentName,settings:{...settings},edits,figureIds:figures.map(m=>m.id)}));}figures=hydrated;setContent(finalText,file.name,Boolean(combined));setSource('text');closeModal();toast(automatic?'识别结果已完整放入纸面；正文与公式笔迹已统一。':'正文和公式 / 图形已一起放入纸面；请对照原稿检查。');return true; }
    catch (error) { session.applyFailure=error.message||'导入未完成，识别结果和当前手稿均保留，请重试。';showApplyError(session.applyFailure);return false; }
    finally{session.applying=false;if(session.active)$('replaceOcr').disabled=$('appendOcr').disabled=false;}
  };
  $('replaceOcr').addEventListener('click', () => apply(false)); $('appendOcr').addEventListener('click', () => apply(true));
}

function confirmPaperCorners(image, detection) {
  busy(false);
  return new Promise((resolve, reject) => {
    openModal('paper-corners', PAPER_CORNERS_HTML);
    let settled = false;
    const editor = mountPaperCorners({ root: $('modalContent'), image, detection, onConfirm(value) { settled = true; closeModal(); busy(true, '正在铺好纸张…'); resolve(value); } });
    modalCleanup = () => { editor.close(); if (!settled) reject(new DOMException('已取消纸张导入', 'AbortError')); };
  });
}

async function calibrateCustomPaperWithAi(sourceImage, targetBg) {
  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  if (!srcW || !srcH) return;
  const scale = Math.min(1, 960 / Math.max(srcW, srcH));
  const c = document.createElement('canvas');
  c.width = Math.max(64, Math.round(srcW * scale));
  c.height = Math.max(64, Math.round(srcH * scale));
  let dataUrl = '';
  try {
    const cCtx = c.getContext('2d');
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(0, 0, c.width, c.height);
    cCtx.drawImage(sourceImage, 0, 0, c.width, c.height);
    dataUrl = c.toDataURL('image/png');
  } finally {
    c.width = c.height = 1;
  }
  if (!dataUrl || dataUrl.length > 8 * 1024 * 1024) return;
  const r = await fetch('/api/ai/calibrate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'paper', image: dataUrl }),
  });
  if (!r.ok || background !== targetBg) return;
  const cal = await r.json();
  if (!cal || background !== targetBg) return;
  // If local pixel detector found no ruled/grid lines, adopt DeepSeek Vision's calibrated layout!
  if (!targetBg.originalPaperLayout && (cal.kind === 'lines' || cal.kind === 'grid') && cal.rows >= 4) {
    const aiLayout = {
      kind: cal.kind,
      archetype: cal.archetype,
      hasDashedMidlines: Boolean(cal.hasDashedMidlines),
      rows: cal.rows,
      cols: cal.cols || 24,
      region: cal.region,
      source: 'deepseek-vision-memory',
    };
    targetBg.originalPaperLayout = aiLayout;
    targetBg.scenePaperLayout = targetBg.scenePaperLayout || { ...aiLayout, paperField: null };
    const origImg = await targetBg.get(0, 1.25, 'original');
    if (origImg) origImg.paperLayout = aiLayout;
    const sceneImg = await targetBg.get(0, 1.25, 'scene');
    if (sceneImg) sceneImg.paperLayout = targetBg.scenePaperLayout;
    applyUploadedPaperMode(settings.uploadedPaperMode === 'scene' ? 'scene' : 'original', cal.inkHex ? { ink: cal.inkHex } : {});
    toast(`DeepSeek 训练记忆库已完成纸张校准：自动对齐 ${aiLayout.rows} 行格并匹配实拍墨色。`);
  }
}

function applyUploadedPaperMode(nextMode, extraPatch = {}) {
  const mode = nextMode === 'scene' ? 'scene' : 'original';
  if (!background) {
    changeSettings({ uploadedPaperMode: mode, ...extraPatch });
    return;
  }
  const activeDims = (mode === 'scene' ? background.sceneDimensions : background.originalDimensions) || background.dimensions || {};
  const activeLayout = (mode === 'scene' ? background.scenePaperLayout : background.originalPaperLayout) || background.paperLayout || null;
  background.paperLayout = activeLayout;
  background.dimensions = activeDims;
  background.grid = activeLayout?.kind === 'grid' ? activeLayout : null;
  const layoutPatch = customPaperSettings(activeLayout);
  if (settings.ink !== DEFAULTS.ink) delete layoutPatch.ink;
  const lightingPatch = mode === 'scene'
    ? {
        paperLook: 'photo',
        photoLightStrength: settings.photoLightStrength || PHOTO_LIGHT_DEFAULTS.photoLightStrength,
        photoVignette: settings.photoVignette || PHOTO_LIGHT_DEFAULTS.photoVignette,
      }
    : {
        paperLook: 'photo',
        photoExposure: 0,
        photoLightStrength: 0,
        photoVignette: 0,
      };
  changeSettings({
    ...activeDims,
    ...lightingPatch,
    ...layoutPatch,
    uploadedPaperMode: mode,
    ...extraPatch,
  });
}

async function importBackground(file, forceManual = false, { calibrateAi = true } = {}) {
  if (!file || importing) return;
  importing = true;
  busy(true, '正在识别纸面格线并准备双模式纸张…');
  let next;
  try {
    if(file.type==='application/pdf'||/\.pdf$/i.test(file.name))await ensureLibrary('pdf');
    next = await readPaper(file, { forceManual, confirmCorners: confirmPaperCorners, onProgress: message => { $('loadingText').textContent = message; } });
    const origImage = await next.get(0, 1.25, 'original');
    const sceneImage = await next.get(0, 1.25, 'scene');
    $('loadingText').textContent = '正在自动对齐横线与方格…';
    try {
      next.originalPaperLayout = next.originalPaperLayout || next.paperLayout || detectCustomPaperLayout(origImage);
      if (origImage) origImage.paperLayout = next.originalPaperLayout;
      next.scenePaperLayout = next.scenePaperLayout || sceneImage?.scenePaperLayout || (sceneImage && sceneImage !== origImage ? detectCustomPaperLayout(sceneImage) : null) || (next.originalPaperLayout ? { ...next.originalPaperLayout, paperField: null } : null);
      if (sceneImage) sceneImage.paperLayout = next.scenePaperLayout;
      next.paperLayout = next.originalPaperLayout;
      next.grid = next.paperLayout?.kind === 'grid' ? next.paperLayout : null;
    } catch {
      next.originalPaperLayout = null;
      next.scenePaperLayout = null;
      next.paperLayout = null;
      next.grid = null;
    }
    const thumbSrc = next.originalImage || origImage;
    const thumb = document.createElement('canvas');
    thumb.width = 42; thumb.height = 54;
    const ctx = thumb.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 42, 54);
    const fit = Math.min(42 / thumbSrc.width, 54 / thumbSrc.height);
    ctx.drawImage(thumbSrc, (42 - thumbSrc.width * fit) / 2, (54 - thumbSrc.height * fit) / 2, thumbSrc.width * fit, thumbSrc.height * fit);
    background?.close?.(); background = next;
    $('paperUploadIcon').replaceChildren(thumb);
    const keepMode = settings.uploadedPaperMode === 'scene' ? 'scene' : 'original';
    const activeDims = (keepMode === 'scene' ? next.sceneDimensions : next.originalDimensions) || next.dimensions;
    const activeLayout = (keepMode === 'scene' ? next.scenePaperLayout : next.originalPaperLayout) || next.paperLayout;
    next.dimensions = activeDims;
    next.paperLayout = activeLayout;
    next.grid = activeLayout?.kind === 'grid' ? activeLayout : null;
    const paperPatch = customPaperSettings(activeLayout);
    if (settings.ink !== DEFAULTS.ink) delete paperPatch.ink;
    settings = sanitizeSettings({
      ...settings,
      ...activeDims,
      paperLook: 'photo',
      uploadedPaperMode: keepMode,
      photoExposure: 0,
      photoLightStrength: keepMode === 'scene' ? PHOTO_LIGHT_DEFAULTS.photoLightStrength : 0,
      photoVignette: keepMode === 'scene' ? PHOTO_LIGHT_DEFAULTS.photoVignette : 0,
      pageNumbers: false,
      ...paperPatch,
    });
    document.querySelector('.advanced-settings').open = true;
    syncControls(); await renderNow(); saveDraft();
    const detected = next.paperLayout;
    toast(
      detected?.kind === 'grid'
        ? `已对齐 ${detected.rows} 行 × ${detected.cols} 列方格，可在右侧切换「原图背景」或「摆正放入桌面」。`
        : detected?.hasDashedMidlines
          ? `已自动识别高校信笺纸 ${detected.rows} 行实线格（过滤半高虚线），可在右侧切换原图背景或三大桌面场景。`
          : detected?.kind === 'lines'
            ? `已自动对齐 ${detected.rows} 行横线，所有字与图形均严格落在横线内；右侧可自由切换「原图背景」或「摆正放入三大桌面」。`
            : `${next.correction || '已载入你的纸张'}，点击「框选书写区域」可微调落笔范围。`,
    );
    if (calibrateAi) calibrateCustomPaperWithAi(thumbSrc, next).catch(() => {});
  } catch (error) { if (next && next !== background) next.close(); if (error.name !== 'AbortError') toast(error.message || '无法读取这份纸张，请换一份试试。', true); }
  finally { importing = false; busy(false); $('backgroundInput').value = ''; $('paperInput').value = ''; }
}

function resetBackground() { background?.close?.(); background = null; if (settings.paperSize === 'custom') { settings.paperSize = 'a4'; settings.useRegion = false; settings.flow = 'free'; } $('paperUploadIcon').innerHTML = icon('upload'); syncControls(); scheduleRender(); }

function importSingleSource(files, paper = false) {
  try {
    const file = singleImportFile(files);
    if (file) return paper ? importBackground(file) : importFile(file);
  } catch (error) {
    toast(error.message, true);
    $('fileInput').value = ''; $('paperInput').value = ''; $('backgroundInput').value = '';
  }
}

async function redetectGrid() {
  if (!background || importing) return;
  importing = true; busy(true, '正在重新识别纸面横线与方格…');
  try {
    const origImg = await background.get(0, 1.25, 'original');
    const detectedOrig = detectCustomPaperLayout(origImg);
    if (!detectedOrig) { toast('未检测到明显横线或方格，可点击下方按钮手动拖动对齐红虚线。', true); return; }
    background.originalPaperLayout = detectedOrig;
    if (origImg) origImg.paperLayout = detectedOrig;
    const sceneImg = await background.get(0, 1.25, 'scene');
    const detectedScene = sceneImg?.scenePaperLayout || (sceneImg && sceneImg !== origImg ? detectCustomPaperLayout(sceneImg) : null) || { ...detectedOrig, paperField: null };
    background.scenePaperLayout = detectedScene;
    if (sceneImg) sceneImg.paperLayout = detectedScene;
    applyUploadedPaperMode(settings.uploadedPaperMode === 'scene' ? 'scene' : 'original');
    await renderNow();
    const detected = background.paperLayout || detectedOrig;
    toast(
      detected.kind === 'grid'
        ? `已对齐 ${detected.rows} 行 × ${detected.cols} 列方格，字迹与图形严格落在格内。`
        : detected.hasDashedMidlines
          ? `已对齐高校信笺纸 ${detected.rows} 行实线格（自动过滤半高虚线），字迹与图形严格落在格内。`
          : `已对齐 ${detected.rows} 行横线，字迹与图形逐行严格落在横线格内。`,
    );
  } catch (error) { toast(error.message || '格线识别未完成，请手动拖动微调。', true); }
  finally { importing = false; busy(false); }
}

$('content').addEventListener('paste', async event => {
  const clipboard = event.clipboardData;
  if (clipboard?.files?.length) { event.preventDefault(); importSingleSource(clipboard.files); return; }
  const text = clipboard?.getData('text/plain');
  if (typeof text === 'string' && $('content').value.length - ($('content').selectionEnd - $('content').selectionStart) + text.length > 50000) { event.preventDefault(); toast('这次粘贴后会超过 50,000 字，请拆分内容；生成页数不影响单次计数。', true); return; }
  if (typeof text === 'string' && /(?:\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$[^\n$]+?(?<!\\)\$)/u.test(text)) { event.preventDefault(); try { const parsed = await compileMarkdownMathText(text.replace(/\r\n?/g, '\n'), figures); if (parsed) { const hydrated = await Promise.all(parsed.figures.map(hydrateFigure)); for (const m of hydrated) await saveFigure(m); figures = hydrated; insertReportText(parsed.text); toast('已自动将粘贴内容中的数学公式统一为当前手写笔迹。'); return; } } catch { /* Fall back to raw text paste. */ } insertReportText(text); }
  if (false) {
  }
});

$('content').addEventListener('input', () => {
  textPositioner?.cancel();edits=rebaseTextEdits(edits,previousText,$('content').value);previousText=$('content').value;
  undoEdits=[];redoEdits=[];textPositioner?.clear();updateEditTools();
  if (documentName === '一封写给自己的信' && $('content').value !== EXAMPLE) documentName = '我的手写稿'; syncControls(); scheduleRender();
});
$('textTab').addEventListener('click', () => setSource('text'));
$('fileTab').addEventListener('click', () => setSource('file'));
document.querySelector('.source-tabs').addEventListener('keydown', event => {
  if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); const next = $('fileTab').getAttribute('aria-selected') === 'true' ? 'text' : 'file'; setSource(next); $(next === 'file' ? 'fileTab' : 'textTab').focus(); }
});
for (const id of ['dropzone', 'chooseFile']) $(id).addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', event => importSingleSource(event.target.files));
for (const type of ['dragenter', 'dragover']) $('dropzone').addEventListener(type, event => { event.preventDefault(); $('dropzone').classList.add('dragover'); });
for (const type of ['dragleave', 'drop']) $('dropzone').addEventListener(type, event => { event.preventDefault(); $('dropzone').classList.remove('dragover'); });
$('dropzone').addEventListener('drop', event => importSingleSource(event.dataTransfer.files));
document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
document.addEventListener('drop', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
for (const id of SLIDERS) {
  $(id).addEventListener('input',()=>changeSettings({[id]:Number($(id).value)*(SESSION_SCALE[id]||1)},{interactive:true}));
  $(id).addEventListener('change',()=>scheduleRender({delay:0}));
}
$('formulaAlign').addEventListener('change',()=>changeSettings({formulaAlign:$('formulaAlign').value}));
$('resetFormulaLayout').addEventListener('click',()=>changeSettings(FORMULA_LAYOUT_DEFAULTS));
$('resetWritingDynamics').addEventListener('click',()=>changeSettings({...WRITING_DEFAULTS}));
$('naturalInkMaterial').addEventListener('click',()=>changeSettings({inkGrain:40,paperRelief:30}));
$('resetInkMaterial').addEventListener('click',()=>changeSettings({inkGrain:0,paperRelief:0}));
$('resetPhotoLighting').addEventListener('click',()=>changeSettings({...PHOTO_LIGHT_DEFAULTS}));
for (const id of ['humanize', 'pageNumbers', 'centerTitle','preserveFontShape']) $(id).addEventListener('change', () => changeSettings({ [id]: $(id).checked }));
$('paperSize').addEventListener('change', () => changeSettings({ paperSize: $('paperSize').value }));
$('customInk').addEventListener('input', () => changeSettings({ ink: $('customInk').value }));
$('fontOptions').addEventListener('click', event => { const button = event.target.closest('[data-font]'); if (button) changeSettings({ font: button.dataset.font }); });
function usePaperPreset(paper) { resetBackground(); changeSettings(paper === 'grid' ? builtinGridSettings(settings) : { paper, useRegion: false, flow: 'free' }); }
$('paperOptions').addEventListener('click', event => { const button = event.target.closest('[data-paper]'); if (button) usePaperPreset(button.dataset.paper); });
document.querySelectorAll('[data-look]').forEach(button => button.addEventListener('click', () => { regionController?.setSelecting(false); changeSettings({paperLook:button.dataset.look}); }));
document.querySelectorAll('[data-scene]').forEach(button=>button.addEventListener('click',()=>changeSettings({photoScene:button.dataset.scene})));
$('useUploadedScene').addEventListener('change',()=>applyUploadedPaperMode($('useUploadedScene').checked?'scene':'original'));
document.querySelectorAll('[data-uploaded-mode]').forEach(button=>button.addEventListener('click',()=>applyUploadedPaperMode(button.dataset.uploadedMode)));
document.querySelectorAll('[data-custom-scene]').forEach(button=>button.addEventListener('click',()=>applyUploadedPaperMode('scene',{photoScene:button.dataset.customScene})));
let restorePhotoAfterRegion = false;
$('selectRegion').addEventListener('click', () => {
  spotWriter?.setEnabled(false);
  textPositioner?.setEnabled(false);
  textPositioner?.clear();
  if (!regionController?.isSelecting?.()) {
    if (settings.paperLook === 'photo') {
      restorePhotoAfterRegion = true;
      changeSettings({ paperLook: 'print' });
    }
  } else if (restorePhotoAfterRegion) {
    restorePhotoAfterRegion = false;
    changeSettings({ paperLook: 'photo' });
  }
});
$('adjustPaperCorners').addEventListener('click', () => { if (background?.originalFile) importBackground(background.originalFile, true); });
document.querySelectorAll('[data-ink]').forEach(button => button.addEventListener('click', () => changeSettings({ ink: button.dataset.ink })));
document.querySelectorAll('[data-tone]').forEach(button => button.addEventListener('click', () => changeSettings({ tone: button.dataset.tone })));
$('shuffle').addEventListener('click', () => { changeSettings({ seed: 1 + Math.floor(Math.random() * 2147483645) }); toast(settings.humanize ? '换了一种落笔的心情。' : '开启「让笔迹自然一点」，即可看到随机变化。'); });
$('resetSettings').addEventListener('click', () => { resetBackground(); settings = { ...DEFAULTS }; syncControls(); scheduleRender(); toast('已恢复默认笔迹与纸张，文字内容已保留。'); });
$('loadExample').addEventListener('click', () => {
  if ($('content').value.trim() && $('content').value !== EXAMPLE) openModal('example', `<h2 id="modalTitle">换一封示例信？</h2><p>这会替换编辑区里的文字。建议先导出当前手稿。</p><button class="button primary full-width" data-action="load-example">载入示例</button><button class="button full-width" data-action="close">保留当前内容</button>`);
  else { setContent(EXAMPLE, '一封写给自己的信'); toast('示例信已放在纸上。'); }
});
$('clearText').addEventListener('click', () => { if ($('content').value) openModal('clear', `<h2 id="modalTitle">让纸页归于空白？</h2><p>编辑区文字和本机保存的文字草稿会被清空。需要保留的话，请先导出。</p><button class="button primary full-width" data-action="clear">清空文字</button><button class="button full-width" data-action="close">再想一想</button>`); });
function showPixelEraser(image, filename = 'paper.png') {
  openModal('paper-eraser', PIXEL_ERASER_HTML);
  const editor = mountPixelEraser({
    root: $('modalContent'),
    sourceImage: image,
    filename,
    onSave: ({ file, filename: name }) => download(file, name),
    onClose: closeModal,
    notify: toast,
    onApply: async ({ file }) => {
      closeModal();
      await importBackground(file, false, { calibrateAi: false });
    },
  });
  modalCleanup = () => editor.close();
}

$('openPixelEraserBtn').addEventListener('click', () => {
  if (importing || exporting) return;
  if (background?.type === 'image' && background.originalImage) {
    try {
      showPixelEraser(background.originalImage, background.filename);
    } catch (error) {
      closeModal();
      toast(error.message || '无法读取当前纸张。', true);
    }
  } else {
    $('pixelEraserInput').click();
  }
});
$('pixelEraserInput').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) {
    toast('选择的图片不能超过 15 MB。', true);
    return;
  }
  let image;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    showPixelEraser(image, file.name);
  } catch (error) {
    if (modalType === 'paper-eraser') closeModal();
    toast(error.message || '无法读取图片，请重新选择。', true);
  } finally {
    image?.close();
  }
});

async function showPaperEraserForSource(imageBitmapOrImg, sourceFilename = 'paper.png') {
  openModal('paper-eraser', PAPER_ERASER_HTML);
  const eraser = mountPaperEraser({
    root: $('modalContent'),
    sourceImage: imageBitmapOrImg,
    filename: sourceFilename,
    notify: toast,
    onCancel: () => closeModal(),
    async onApply({ file, startSpotWriting }) {
      closeModal();
      await importBackground(file, false);
      if (startSpotWriting) {
        if ($('content').value === EXAMPLE && documentName === '一封写给自己的信') {
          $('content').value = '';
          previousText = '';
          documentName = sourceFilename.replace(/\.[^.]+$/, '') || '我的手写稿';
          await renderNow();
        }
        regionController?.setSelecting(false);
        textPositioner?.setEnabled(false);
        spotWriter?.setEnabled(true);
        toast('已换上擦除后的干净底纸！现在可在纸面任意位置点击鼠标左键直接落笔书写。');
      } else {
        toast('已将擦除原有字迹后的纸张设为当前底纸。');
      }
    },
  });
  modalCleanup = () => eraser.close();
}

$('openPaperEraserBtn')?.addEventListener('click', async () => {
  if (importing || exporting) return;
  if (background?.type === 'image' && background.originalImage) {
    await showPaperEraserForSource(background.originalImage, background.filename || 'paper.png');
  } else {
    $('erasePaperInput')?.click();
  }
});
$('erasePaperInput')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
    toast('请选择 JPG、PNG 或 WebP 格式的带字纸张图片。', true);
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    toast('纸张图片最大支持 15 MB。', true);
    return;
  }
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    await showPaperEraserForSource(bmp, file.name);
    bmp.close?.();
  } catch (e) {
    toast(e.message || '读取纸张图片失败，请换一张试试。', true);
  }
});

$('previousPage').addEventListener('click', () => { if (currentPage > 0) { textPositioner?.cancel();textPositioner?.clear();currentPage--; drawPreview().catch(error => toast(error.message, true)); } });
$('nextPage').addEventListener('click', () => { if (layout && currentPage < layout.pages.length - 1) { textPositioner?.cancel();textPositioner?.clear();currentPage++; drawPreview().catch(error => toast(error.message, true)); } });
function setZoom(next) { zoom = Math.max(0.65, Math.min(1.8, next)); $('paperHolder').style.width = `${zoom * 100}%`; $('paperHolder').style.maxWidth = zoom === 1 ? '' : 'none'; $('zoomLabel').textContent = zoom === 1 ? '适应页面' : `${Math.round(zoom * 100)}%`; }
$('zoomOut').addEventListener('click', () => setZoom(zoom - 0.15));
$('zoomIn').addEventListener('click', () => setZoom(zoom + 0.15));
$('zoomLabel').addEventListener('click', () => setZoom(1));
$('expandPreview').addEventListener('click', async () => { clearTimeout(renderTimer); if (!await renderNow()) return; try { const mode = layout.settings.uploadedPaperMode === 'scene' ? 'scene' : 'original'; const image = background ? await background.get(currentPage, 1.5, mode) : null; openModal('preview', '<h2 id="modalTitle">纸上见 · 完整预览</h2><div class="watermarked-preview"><canvas id="expandedCanvas" class="expanded-canvas" aria-label="完整手稿预览"></canvas></div>'); drawPage($('expandedCanvas').getContext('2d'), layout, currentPage, { scale: 1.5, background: image, paperTexture: !background && layout.settings.paperLook === 'photo' ? await getPaperTexture() : null, paperScene: layout.settings.paperLook === 'photo' ? await getPaperScene(layout.settings,Boolean(background)) : null }); } catch (error) { toast(error.message, true); } });
$('chooseFont').addEventListener('click', () => $('fontInput').click());
$('cloneHandwritingBtn')?.addEventListener('click', () => showHandwritingCloner());
$('openFontLibrary').addEventListener('click', showFontLibrary);
$('fontInput').addEventListener('change', event => importCustomFonts(event.target.files));
$('chooseBackground').addEventListener('click', () => $('paperInput').click());
$('backgroundInput').addEventListener('change', event => importSingleSource(event.target.files, true));
$('paperInput').addEventListener('change', event => importSingleSource(event.target.files, true));
$('paperDropzone').addEventListener('click', () => $('paperInput').click());
for (const type of ['dragenter', 'dragover']) $('paperDropzone').addEventListener(type, event => { event.preventDefault(); $('paperDropzone').classList.add('dragover'); });
for (const type of ['dragleave', 'drop']) $('paperDropzone').addEventListener(type, event => { event.preventDefault(); $('paperDropzone').classList.remove('dragover'); });
$('paperDropzone').addEventListener('drop', event => importSingleSource(event.dataTransfer.files, true));
$('detectGrid').addEventListener('click', redetectGrid);
$('gridDensity').addEventListener('input', () => changeSettings(builtinGridSettings(settings, $('gridDensity').value)));
$('clearPaper').addEventListener('click', resetBackground);
$('removeBackground').addEventListener('click', resetBackground);
$('flow').addEventListener('change', () => changeSettings({ flow: $('flow').value }));
for (const id of ['rows', 'cols']) $(id).addEventListener('change', () => changeSettings({ [id]: Number($(id).value) }));
$('autoFit').addEventListener('change', () => changeSettings({ autoFit: $('autoFit').checked }));
$('clearRegion').addEventListener('click', () => { regionController.setSelecting(false); changeSettings({ useRegion: false }); });
$('physicalWidth').addEventListener('change', () => {
  if (background?.type !== 'image') return;
  const width = Math.max(50, Math.min(1200, Number($('physicalWidth').value) || 210));
  changeSettings({ customMmWidth: width, customMmHeight: width * settings.customHeight / settings.customWidth });
});
$('openExport').addEventListener('click', showExport);
document.querySelectorAll('[data-dialog]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.dialog === 'guide') showGuide();
  else if (button.dataset.dialog === 'paper') { $('paperDropzone').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('paperDropzone').focus({ preventScroll: true }); }
  else showTemplates();
}));
$('closeModal').addEventListener('click', closeModal);
$('modalBackdrop').addEventListener('click', event => { if (event.target === $('modalBackdrop')) closeModal(); });
$('modalContent').addEventListener('click', event => {
  const template = event.target.closest('[data-template]');
  if (template) { usePaperPreset(template.dataset.template); closeModal(); toast(`已换上${PAPER_LABELS[settings.paper]}。`); }
  const format = event.target.closest('[data-format]');
  const isLightExport = fmt => fmt === 'jpg' || (fmt === 'zip' && ($('exportZipFormat')?.value || 'jpg') === 'jpg');
  if (format) {
    const previous = exportFormat;
    exportFormat = format.dataset.format;
    if (isLightExport(exportFormat) && !isLightExport(previous)) $('exportQuality').value = '150';
    else if (!isLightExport(exportFormat) && isLightExport(previous)) $('exportQuality').value = '300';
    selectButtons('[data-format]', 'format', exportFormat);
    updateExportSummary();
  }
  if (event.target.closest('#confirmExport')) startExport();
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'close') closeModal();
  if (action === 'clear') { setContent('', '我的手写稿'); closeModal(); $('content').focus(); }
  if (action === 'load-example') { setContent(EXAMPLE, '一封写给自己的信'); closeModal(); }
});
$('modalContent').addEventListener('change', event => {
  if (event.target?.id === 'exportZipFormat' && $('exportQuality')) {
    $('exportQuality').value = event.target.value === 'jpg' ? '150' : '300';
  }
  updateExportSummary();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !exporting && !importing && $('modalBackdrop').hidden) { event.preventDefault(); showExport(); }
  if (!$('modalBackdrop').hidden) {
    if (event.key === 'Escape') closeModal();
    if (event.key === 'Tab') {
      const controls = [...$('modal').querySelectorAll('button:not(:disabled), [href], select, input, [tabindex="0"]')].filter(el => !el.hidden && el.offsetParent !== null);
      if (!controls.length) return;
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === $('modal'))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === $('modal'))) { event.preventDefault(); first.focus(); }
    }
  }
});

regionController = createRegionController({ overlay: $('writingOverlay'), region: $('writingRegion'), button: $('selectRegion'), holder: $('paperHolder'), caption: $('stageCaption'), getSettings: () => settings, onChange: changeSettings, onExit() { if (restorePhotoAfterRegion) { restorePhotoAfterRegion = false; changeSettings({ paperLook: 'photo' }); } } });
$('editTextPositions').addEventListener('click',()=>{regionController.setSelecting(false);spotWriter?.setEnabled(false);});
textPositioner=createTextPositioner({overlay:$('textEditOverlay'),holder:$('paperHolder'),svg:$('textSelectionSvg'),button:$('editTextPositions'),exitButton:$('exitTextPositions'),unit:$('textMoveUnit'),getLayout:()=>layout,getPage:()=>currentPage,getEdits:()=>edits,onChange:changeTextEdits,onSelect:updateEditTools,onHistory:editHistory,onDelete:deleteSelectedOnPaper,onToggle(on){if(on)spotWriter?.setEnabled(false);}});
spotWriter=createSpotWriter({
  overlay:$('spotWriteOverlay'),
  holder:$('paperHolder'),
  button:$('spotWriteBtn'),
  exitButton:$('exitSpotWriteBtn'),
  clearButton:$('clearSpotNotesBtn'),
  getLayout:()=>layout,
  getPage:()=>currentPage,
  getEdits:()=>edits,
  onChange:changeTextEdits,
  notify:toast,
  onToggle(on){
    if(on){
      regionController?.setSelecting(false);
      textPositioner?.setEnabled(false);
      if(background&&$('content').value===EXAMPLE&&documentName==='一封写给自己的信'){
        $('content').value='';
        previousText='';
        documentName=(background.filename||'我的手写稿').replace(/\.[^.]+$/,'');
        scheduleRender({delay:10});
        toast('已自动清空默认示例文字，现在可在纸面任意位置点击鼠标左键直接输入！');
      }
    }
    updatePageControls();
  },
});
visualEditor=mountVisualEditor({container:$('visualEditor'),textarea:$('content'),toggleBtn:$('toggleVisualEditor'),getFigures:()=>figures,getSettings:()=>settings,onApplyText:next=>setContent(next,documentName,true),onMoveLine:moveEditorLine,onFocusToken:token=>{if(!layout)return;const pIdx=layout.pages.findIndex(p=>p.some(g=>g.kind==='figure'&&g.model?.token===token));if(pIdx>=0){currentPage=pIdx;const hit=layout.pages[pIdx].find(g=>g.kind==='figure'&&g.model?.token===token);if(hit){regionController.setSelecting(false);textPositioner.setTextRange(hit.sourceStart,hit.sourceEnd);}drawPreview().catch(e=>toast(e.message,true));}},onEditFormula:openQuickFormulaEditor,onEditDiagram:openQuickDiagramEditor});
$('textMoveUnit').addEventListener('change',()=>{regionController.setSelecting(false);textPositioner.clear();textPositioner.setEnabled(true);});
$('clearTextSelection').addEventListener('click',()=>textPositioner.clear());
$('doneTextSelection')?.addEventListener('click',()=>textPositioner.setEnabled(false));
$('deleteSelectedContent')?.addEventListener('click',deleteSelectedOnPaper);
$('moveSelectedPreviousPage').addEventListener('click',()=>moveSelectionPage(-1));
$('moveSelectedNextPage').addEventListener('click',()=>moveSelectionPage(1));
$('undoTextEdit').addEventListener('click',()=>editHistory('undo'));$('redoTextEdit').addEventListener('click',()=>editHistory('redo'));
document.querySelectorAll('[data-selection-color]').forEach(button=>button.addEventListener('click',()=>paintSelection(button.dataset.selectionColor)));
$('selectionColor').addEventListener('change',()=>paintSelection($('selectionColor').value));
$('compactMathBtn').addEventListener('click',()=>{const cur=$('content').value;if(!cur.trim()){toast('编辑区还没有内容。');return;}const next=compactMathLines(cur);if(next===cur){toast('当前排版已经很紧凑了。');return;}setContent(next,documentName,true);toast('已合并松散公式行并清理多余空行。');});$('shrinkSelectedFigure').addEventListener('click',()=>{const ids=textPositioner.getSelection();if(ids.size)changeTextEdits(scaleSelected(edits,layout,currentPage,ids,1/1.08));});$('growSelectedFigure').addEventListener('click',()=>{const ids=textPositioner.getSelection();if(ids.size)changeTextEdits(scaleSelected(edits,layout,currentPage,ids,1.08));});$('resetSelectedText').addEventListener('click',()=>changeTextEdits(resetSelected(edits,layout,textPositioner.getSelection())));
$('correctSelectedText').addEventListener('click',correctSelection);$('checkTypos').addEventListener('click',showTypoSuggestions);
for(const eventName of ['select','mouseup','keyup'])$('content').addEventListener(eventName,()=>{
  const {selectionStart:start,selectionEnd:end}=$('content');
  if(start<end){regionController.setSelecting(false);textPositioner.setTextRange(start,end);}
});
updateEditTools();
function syncAccountQuickBar(state = {}) {
  const logged = Boolean(state.username);
  if ($('accountGuestGroup')) $('accountGuestGroup').hidden = logged;
  if ($('accountUserGroup')) $('accountUserGroup').hidden = !logged;
  if (logged && $('quickAccountName')) {
    $('quickAccountName').textContent = state.isAdmin ? `管理员 · ${state.username}` : state.username;
  }
  if ($('quickAdminBtn')) $('quickAdminBtn').hidden = !(logged && state.isAdmin);
}

billing=createBilling({
  open(html,cleanup,modalKind='account'){openModal(modalKind,html);modalCleanup=cleanup;},
  close:closeModal,
  toast,
  onChange(state){syncAccountQuickBar(state);},
});
$('quickLoginBtn')?.addEventListener('click',()=>billing.showAuth('login',closeModal));
$('quickRegisterBtn')?.addEventListener('click',()=>billing.showAuth('register',closeModal));
$('quickAccountBtn')?.addEventListener('click',()=>billing.showPlans());
$('quickAdminBtn')?.addEventListener('click',()=>window.open('/admin','_blank','noopener'));
$('quickLogoutBtn')?.addEventListener('click',()=>billing.logout());
$('quickSuggestionBtn')?.addEventListener('click',()=>billing.showSuggestionBox());
billing.refresh().catch(()=>{});
async function initialize() {
  figuresReady=restoreFigures(savedFigureIds).then(value=>{figures=value;}).catch(error=>toast(error.message,true));
  await figuresReady;const brokenSliceTokens=new Set(figures.filter(f=>f.kind==='image'&&f.name==='原图图形保留'&&f.height>=500).map(f=>f.token));if(brokenSliceTokens.size){figures=figures.filter(f=>!brokenSliceTokens.has(f.token));for(const tok of brokenSliceTokens)initialText=initialText.replaceAll(tok,'');}if(/(?:\n {2}〔[式图]\d+〕|(?:题目|解|令|则|所以|因此|答案)[：:]?\n\s*〔式\d+〕)/u.test(initialText))initialText=compactMathLines(initialText);if($('content').value!==initialText){$('content').value=initialText;previousText=initialText;edits=sanitizeTextEdits(edits,initialText);}
  await restorePersonalFonts();
  if (desiredFont && getFont(desiredFont)) settings.font = desiredFont;
  syncControls();
  $('charCount').textContent = Array.from(initialText).length.toLocaleString('en-US');
  $('renderStatus').textContent = '载入手写字体…';
  await renderNow();
  for (const id of ['like', 'pingfang', 'chill']) if (id !== settings.font) loadFont(id, '见字面').catch(() => {});
}
initialize();
