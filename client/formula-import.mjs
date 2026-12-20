import {createOcrCrop} from './ocr-crop.mjs?v=20261123-font22';
import {ensureLibrary} from './optional-libraries.mjs?v=20261206-light1';
import {recognizeImage} from './ocr.mjs?v=20261123-font22';
import {imageFigure} from './figures.mjs?v=20261206-controls1';
import {pdfMathCandidate,safeOcrMathCandidate,fractionSplit} from './math-recognition.mjs?v=20261123-font22';
import {complexMathInk} from './formula-handwriting.mjs?v=20261123-font22';
import {paperToInk} from './ink-cutout.mjs?v=20261123-font22';
import {brokenMathText} from './math-source-policy.mjs?v=20261124-sheet32';
import {compareLinearMathInk,loadFormulaAlphabet} from './formula-glyphs.mjs?v=20261127-v32locked3';
import {sourceFormulaTex,formulaTextTex} from './formula-source-structure.mjs?v=20261125-import1';
import {recognizeSourceFormula} from './formula-source-recognition.mjs?v=20261206-controls1';
export function mountFormulaImport(host,{onCandidate,onOriginal}){
  host.innerHTML=`<details class="formula-import" open><summary>从 PDF / 图片识别公式</summary><p class="technical-note">选择文件后框选一个公式。PDF 优先读取文字层；扫描件用本机文字 OCR，再生成可编辑公式草稿。复杂嵌套、手写连笔、矩阵不保证识别，必须对照原图确认。文件不会上传。</p><label class="figure-field">选择 PDF / 图片<input id="mathFile" type="file" accept=".pdf,image/png,image/jpeg,image/webp"></label><label class="figure-field" id="mathPageRow" hidden>PDF 页码<input id="mathPage" type="number" min="1" value="1"></label><div id="mathCropBox" hidden><div class="ocr-crop-tools"><button type="button" id="mathSelectCrop" class="text-button">框选公式</button><button type="button" id="mathResetCrop" class="text-button" hidden>恢复全图</button></div><p id="mathCropHint" class="technical-note"></p><div class="ocr-crop-scroll"><div class="ocr-crop-stage"><img id="mathImage" alt="公式原图，识别后请对照" draggable="false"><div id="mathOverlay" class="ocr-crop-overlay"><div id="mathRegion" class="ocr-crop-region" hidden></div></div></div></div><label class="figure-field">识别方式<select id="mathEngine"><option value="tesseract">公式字形 · 兼容 OCR（含上下标位置）</option><option value="ppocr-v5">中文增强 · PP-OCRv5</option></select></label><label class="figure-field">公式结构<select id="mathMode"><option value="auto">单行 / PDF 上下标</option><option value="fraction">单个上下分式（分子在上、分母在下）</option></select></label><div class="figure-tools"><button type="button" id="mathRecognize" class="button secondary">识别框选公式</button><button type="button" id="mathKeep" class="text-button">保留框选原图</button></div></div><p id="mathStatus" class="technical-note" role="status"></p></details>`;
  const q=id=>host.querySelector('#'+id);let active=true,pdf=null,pageItems=null,viewport=null,blob=null,url=null,busy=false,revision=0,controller=null;
  const crop=createOcrCrop({image:q('mathImage'),overlay:q('mathOverlay'),region:q('mathRegion'),toggle:q('mathSelectCrop'),reset:q('mathResetCrop'),hint:q('mathCropHint')});
  const status=message=>{if(active)q('mathStatus').textContent=message;};
  const lock=value=>{busy=value;for(const id of ['mathFile','mathPage','mathEngine','mathMode','mathRecognize','mathKeep','mathSelectCrop','mathResetCrop'])q(id).disabled=value;q('mathOverlay').style.pointerEvents=value?'none':'';};
  const png=canvas=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('读取图片失败。')),'image/png'));
  const show=async value=>{if(!active)return;blob=value;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);q('mathImage').src=url;q('mathCropBox').hidden=false;crop.clear();};
  async function renderPage(){
    const page=await pdf.getPage(Math.min(pdf.numPages,Math.max(1,Math.round(Number(q('mathPage').value)||1))));
    try{const original=page.getViewport({scale:1});viewport=page.getViewport({scale:Math.min(3,2400/Math.max(original.width,original.height))});pageItems=(await page.getTextContent()).items;const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);try{await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;await show(await png(canvas));}finally{canvas.width=1;canvas.height=1;}}finally{page.cleanup();}
  }
  q('mathFile').onchange=async()=>{
    const file=q('mathFile').files[0];if(!file||busy)return;lock(true);status('正在读取原稿…');const v=++revision;
    try{
      blob=null;pageItems=null;viewport=null;q('mathCropBox').hidden=true;q('mathPageRow').hidden=true;if(pdf){await pdf.destroy();pdf=null;}
      if(file.size>25*1024*1024)throw new Error('文件最大 25 MB，请拆分后导入。');
      if(/\.pdf$/i.test(file.name)){
        await ensureLibrary('pdf');
        if(!window.pdfjsLib)throw new Error('PDF 组件未加载，请刷新后重试。');const base=new URL('assets/',import.meta.url);window.pdfjsLib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.js',base).href;
        const next=await window.pdfjsLib.getDocument({data:await file.arrayBuffer(),cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,isEvalSupported:false}).promise;
        if(!active||v!==revision){await next.destroy();return;}pdf=next;if(pdf.numPages>200)throw new Error('PDF 最多 200 页，请拆分。');q('mathPage').value=1;q('mathPage').max=pdf.numPages;q('mathPageRow').hidden=false;await renderPage();
      }else{if(!/\.(png|jpe?g|webp)$/i.test(file.name))throw new Error('请选择 PDF、JPG、PNG 或 WebP。');await show(file);}
      status('先框选一个公式，再识别；原图会留在这里供你校对。');
    }catch(error){status(error.message||'文件读取失败。');}finally{if(active)lock(false);}
  };
  q('mathPage').onchange=async()=>{if(!pdf||busy)return;lock(true);blob=null;q('mathCropBox').hidden=true;try{await renderPage();status('已切换页面，请重新框选公式。');}catch(e){status(e.message);}finally{if(active)lock(false);}};
  const recognize=async(image,selection=null)=>{
    const file=new File([image],'formula.png',{type:image.type||'image/png'});
    const result=await recognizeImage(file,{engine:q('mathEngine').value,language:'eng',pageMode:'6',crop:selection,quality:'best',signal:controller.signal,onProgress:(message,percent)=>status(`${message} · ${percent}%`)});
    const bitmap=await createImageBitmap(image),r=selection||{x:0,y:0,w:1,h:1},canvas=document.createElement('canvas');
    try{canvas.width=Math.max(1,Math.round(bitmap.width*r.w));canvas.height=Math.max(1,Math.round(bitmap.height*r.h));const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,bitmap.width*r.x,bitmap.height*r.y,bitmap.width*r.w,bitmap.height*r.h,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);paperToInk(pixels);const option=result.alternatives[result.selectedIndex],tex=safeOcrMathCandidate(option,{complexInk:complexMathInk(pixels)}),alphabet=await loadFormulaAlphabet(),known=tex&&compareLinearMathInk(pixels,option.text,alphabet).verified?formulaTextTex(tex):sourceFormulaTex(pixels,alphabet);if(known)return known;return(await recognizeSourceFormula(pixels,{signal:controller.signal,onProgress:message=>status(message),witness:option.text}))?.tex;}finally{bitmap.close();canvas.width=1;canvas.height=1;}
  };
  const preserve=async()=>{const model=await imageFigure(blob,crop.get(),{ink:true});if(active)await onOriginal({...model,sourceKind:'formula',autoSize:true,name:'完整公式 · 原形手写墨迹'});};
  q('mathRecognize').onclick=async()=>{
    if(!blob||busy)return;lock(true);controller=new AbortController();status('正在读取公式，请稍候…');
    try{
      let tex,warning='OCR 是公式草稿，尤其需要核对希腊字母、0/O、1/l、正负号、根号和上下标。';
      if(q('mathMode').value==='fraction'){
        const image=await createImageBitmap(blob),r=crop.get()||{x:0,y:0,w:1,h:1},c=document.createElement('canvas');
        try{c.width=Math.max(1,Math.round(image.width*r.w));c.height=Math.max(1,Math.round(image.height*r.h));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,image.width*r.x,image.height*r.y,image.width*r.w,image.height*r.h,0,0,c.width,c.height);
          const cut=fractionSplit(ctx.getImageData(0,0,c.width,c.height)),gap=Math.max(2,Math.round(c.height*.025));
          const part=async(y,h)=>{if(h<4)throw new Error('分子或分母太小，请重新框选。');const segment=document.createElement('canvas');segment.width=c.width;segment.height=h;try{segment.getContext('2d').drawImage(c,0,y,c.width,h,0,0,c.width,h);return await recognize(await png(segment));}finally{segment.width=1;segment.height=1;}};
          const numerator=await part(0,cut-gap),denominator=await part(cut+gap,c.height-cut-gap);
          if(numerator&&denominator)tex=`\\frac{${numerator}}{${denominator}}`;
        }finally{image.close();c.width=1;c.height=1;}
      }else{const candidate=pageItems&&pdfMathCandidate(pageItems,viewport,crop.get());if(candidate&&!brokenMathText(candidate.text)){tex=candidate.tex;warning=candidate.warning;}else if(!pageItems)tex=await recognize(blob,crop.get());}
      if(active){if(tex){await onCandidate(tex);status(warning+' 请在下方修正并勾选确认后插入。');}else{status('已保留完整公式，分式和上下标随原式一起写入。');await preserve();}}
    }catch(error){if(active&&error.name!=='AbortError'){try{await preserve();}catch{status('暂时无法读取完整原图，请重新选择清晰的原稿。');}}}finally{if(active)lock(false);controller=null;}
  };
  q('mathKeep').onclick=async()=>{if(!blob||busy)return;lock(true);try{await preserve();}catch(e){status(e.message);}finally{if(active)lock(false);}};
  return()=>{active=false;revision++;controller?.abort();crop.close();if(url)URL.revokeObjectURL(url);if(pdf)void pdf.destroy().catch(()=>{});};
}
