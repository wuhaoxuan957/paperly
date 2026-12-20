export const EXPORT_PREVIEW_HTML = `<span class="eyebrow">READY TO KEEP</span><h2 id="modalTitle">手稿已生成</h2><p id="generatedDescription"></p><div class="generated-stage"><div class="watermarked-preview" id="generatedImagePreview" hidden><img id="generatedImage" alt="已生成手稿的预览" hidden></div><p id="generatedStatus">正在准备预览…</p></div><div class="generated-pages" id="generatedPages" hidden><button id="generatedPrevious" class="button secondary" aria-label="预览上一页">上一页</button><span id="generatedPageLabel"></span><button id="generatedNext" class="button secondary" aria-label="预览下一页">下一页</button></div><div class="generated-actions"><button id="saveGenerated" class="button primary">保存文件</button><button id="editAgain" class="button secondary">继续编辑</button></div><small class="export-note">预览含「纸间」水印，保存的图片、PDF 和压缩包内图片均不带水印。</small>`;

import {ensureLibrary} from './optional-libraries.mjs?v=20261206-light1';
export function mountExportPreview({root,blob,filename,format,onSave,onClose,correctionNotes='',previewBlobs=null}) {
  const $=id=>root.querySelector(`#${id}`),image=$('generatedImage');
  let disposed=false,url=null,pdf=null,task=null,renderTask=null,pageIndex=0,version=0;
  const fileSize=blob.size>=1024*1024?`${(blob.size/1024/1024).toFixed(2)} MB`:`${Math.max(1,Math.round(blob.size/1024))} KB`;
  const zipImages=format==='zip'&&Array.isArray(previewBlobs)&&previewBlobs.length?previewBlobs:null;
  $('generatedDescription').textContent=zipImages?`${filename} · ${fileSize}（共 ${zipImages.length} 张照片）`:`${filename} · ${fileSize}`;
  $('saveGenerated').textContent=`保存 ${format.toUpperCase()} 文件`;
  $('saveGenerated').addEventListener('click',()=>onSave(blob,filename));
  $('editAgain').addEventListener('click',onClose);
  if(correctionNotes){const notes=document.createElement('button');notes.className='button secondary';notes.textContent='保存改字原因 TXT';notes.id='saveCorrectionNotes';notes.addEventListener('click',()=>onSave(new Blob(['\uFEFF',correctionNotes],{type:'text/plain;charset=utf-8'}),filename.replace(/\.[^.]+$/,'')+'-改字原因.txt'));root.querySelector('.generated-actions').append(notes);}
  const showBlob=next=>{if(disposed)return;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(next);image.src=url;image.hidden=false;$('generatedImagePreview').hidden=false;$('generatedStatus').hidden=true;};
  const showZipPage=()=>{
    if(!zipImages||disposed)return;
    $('generatedPrevious').disabled=pageIndex===0;
    $('generatedNext').disabled=pageIndex===zipImages.length-1;
    $('generatedPageLabel').textContent=`${pageIndex+1} / ${zipImages.length}`;
    showBlob(zipImages[pageIndex]);
  };
  async function drawPdfPage(){
    const turn=++version;
    renderTask?.cancel();$('generatedStatus').hidden=false;$('generatedStatus').textContent='正在显示这一页…';
    $('generatedPrevious').disabled=pageIndex===0;$('generatedNext').disabled=pageIndex===pdf.numPages-1;
    $('generatedPageLabel').textContent=`${pageIndex+1} / ${pdf.numPages}`;
    let canvas;
    try{
      const page=await pdf.getPage(pageIndex+1);if(disposed||turn!==version)return;
      const initial=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(2,1400/initial.height)});
      canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
      renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport:view});await renderTask.promise;
      const preview=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('无法生成预览。')),'image/png'));
      if(!disposed&&turn===version)showBlob(preview);
    }catch(error){if(!disposed&&turn===version&&error.name!=='RenderingCancelledException'){$('generatedStatus').textContent='网页预览暂不可用，仍可点击保存文件。';}}
    finally{if(canvas){canvas.width=1;canvas.height=1;}}
  }
  $('generatedPrevious').addEventListener('click',()=>{if(pageIndex>0){pageIndex--;zipImages?showZipPage():drawPdfPage();}});
  $('generatedNext').addEventListener('click',()=>{const total=zipImages?zipImages.length:pdf?.numPages||0;if(pageIndex<total-1){pageIndex++;zipImages?showZipPage():drawPdfPage();}});
  if(format==='png'||format==='jpg')showBlob(blob);
  else if(format==='zip'){
    if(zipImages){$('generatedPages').hidden=zipImages.length<2;showZipPage();}
    else $('generatedStatus').textContent='逐页轻量照片已打包完成，点击保存即可。';
  }
  else (async()=>{
    try{
      await ensureLibrary('pdf');if(disposed)return;
      const pdfjs=window.pdfjsLib;if(!pdfjs)throw new Error('PDF 预览组件尚未载入。');
      const data=await blob.arrayBuffer();if(disposed)return;
      pdfjs.GlobalWorkerOptions.workerSrc=new URL('assets/pdf.worker.min.js',import.meta.url).href;
      task=pdfjs.getDocument({data:new Uint8Array(data),isEvalSupported:false});pdf=await task.promise;
      if(disposed){await pdf.destroy();return;}
      $('generatedPages').hidden=pdf.numPages<2;await drawPdfPage();
    }catch(error){if(!disposed)$('generatedStatus').textContent='PDF 已生成，预览暂不可用，可直接保存文件。';}
  })();
  return {close(){disposed=true;version++;renderTask?.cancel();task?.destroy()?.catch(()=>{});if(url)URL.revokeObjectURL(url);image.removeAttribute('src');}};
}
