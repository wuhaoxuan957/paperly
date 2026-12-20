import {mountFormulaImport} from './formula-import.mjs?v=20261206-controls1';
import {SYMBOL_LIBRARY_HTML,mountSymbolLibrary} from './symbol-library.mjs?v=20261123-font22';
import {makeFormula} from './formula.mjs?v=20261207-real3';
import {saveReviewedImport} from './import-review.mjs?v=20261206-controls1';
import {mathInkCharacter} from './formula-font.mjs?v=20261206-controls1';
import {writingPen} from './writing-dynamics.mjs?v=20261214-real12';
import {loadFont} from './font-manager.mjs?v=20261214-real12';
import {createOcrCrop} from './ocr-crop.mjs?v=20261123-font22';
import {drawFigure,imageFigure,figureReferences,serialFigure,hydrateFigure,documentIdentity} from './figures.mjs?v=20261214-real12';
const label={formula:'数学公式',image:'电路 / 物理图',drawing:'手绘图形'};
export function mountReportTools({host,getState,insertText,insertFigure,updateFigure,removeFigure,restoreDraft,open,close,notify}){
  const toolbar=document.createElement('div');toolbar.className='technical-tools';toolbar.setAttribute('aria-label','公式、电路物理图与符号工具');
  const actions=[['symbols','插入符号'],['formula','数学公式'],['diagram','提取电路/物理图'],['drawing','绘制图形'],['figures','图形管理'],['save','保存手稿'],['restore','恢复手稿']];
  for(const [id,name] of actions){const b=document.createElement('button');b.className='text-button';b.type='button';b.dataset.report=id;b.textContent=name;toolbar.append(b);}host.before(toolbar);
  const input=document.createElement('input');input.id='reportDraftInput';input.type='file';input.accept='.json,application/json';input.hidden=true;toolbar.append(input);
  function showSymbols(){open('symbols','<h2 id="modalTitle">符号与字库覆盖</h2>'+SYMBOL_LIBRARY_HTML);mountSymbolLibrary(document.getElementById('modalContent'),{font:getState().settings.font,onInsert:ch=>{insertText(ch);notify(`已插入 ${ch}`);}});}
  function showFormula(existing=null){
    open('formula',`<h2 id="modalTitle">数学公式</h2><p>输入 LaTeX，支持分式、上下标、根号、积分、矩阵和希腊字母。预览确认后插入。</p><div id="formulaImportHost"></div><label class="figure-field">公式内容<textarea id="formulaSource" rows="4" maxlength="2000" spellcheck="false" placeholder="例如：\\frac{1}{2}mv^2 = \\int_0^x F(s)\\,ds"></textarea></label><div class="figure-tools" id="formulaExamples"></div><button class="button secondary" id="previewFormula">更新公式预览</button><p id="formulaError" class="figure-error" role="status"></p><canvas id="formulaPreview" class="figure-preview" aria-label="公式预览"></canvas><label class="figure-size">占书写区域宽度 <input id="formulaWidth" type="range" min="15" max="100" value="65"><output id="formulaWidthValue">65%</output></label><p class="technical-note">公式字母与数字跟随正文所选字体、墨色和笔压，分式与上下标保持原有结构。原图保留模式中，未核准的字形仍保留来源形状。</p><label class="checkbox-row" id="formulaConfirmRow" hidden><input id="formulaConfirmed" type="checkbox">我已对照原图核对公式、上下标和符号</label><button class="button primary full-width" id="insertFormula">${existing?'保存公式修改':'插入到光标位置'}</button>`);
    const q=id=>document.getElementById(id);let current=null,version=0,active=true;
    const examples=[['分式','\\frac{a+b}{c}'],['积分','\\int_0^\\infty e^{-x^2}\\,dx=\\frac{\\sqrt{\\pi}}{2}'],['矩阵','A=\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}'],['希腊字母','\\alpha+\\beta=\\gamma,\\quad\\Omega=2\\pi f'],['逻辑运算','(A\\land B)\\lor\\neg C \\Rightarrow D']];
    for(const [name,tex] of examples){const b=document.createElement('button');b.className='text-button';b.textContent=name;b.onclick=()=>{q('formulaSource').value=tex;q('formulaConfirmed').checked=false;preview();};q('formulaExamples').append(b);}
    q('formulaSource').value=existing?.tex||examples[0][1];q('formulaWidth').value=existing?.percent||65;
    const syncWidth=()=>q('formulaWidthValue').textContent=q('formulaWidth').value+'%';syncWidth();q('formulaWidth').oninput=syncWidth;
    async function preview(){
      const v=++version,tex=q('formulaSource').value,settings=getState().settings;
      q('formulaError').textContent='正在排版公式…';
      try{
        const f=await makeFormula(tex);
        const chars=f.drawing.commands.map(c=>c.ch?mathInkCharacter(settings.font,c.ch):c.text||'').join('');
        await loadFont(settings.font,chars+'x0');
        if(!active||v!==version)return;
        current=f;
        const canvas=q('formulaPreview'),ratio=f.drawing.viewBox[2]/f.drawing.viewBox[3];
        canvas.width=1000;
        canvas.height=Math.max(70,Math.min(600,Math.round(960/ratio+40)));
        const c=canvas.getContext('2d'),h=Math.min(canvas.height-40,960/ratio),w=h*ratio;
        const pen=writingPen(settings);
        c.globalAlpha=pen.opacity;
        drawFigure(c,{kind:'formula',...f},(1000-w)/2,20,w,h,settings.ink,{...settings,pressure:pen.pressure});
        q('formulaError').textContent='';
      }catch(e){if(active&&v===version){current=null;q('formulaError').textContent=e.message;}}
    }
    const importer=mountFormulaImport(q('formulaImportHost'),{async onCandidate(tex){q('formulaSource').value=tex;q('formulaConfirmRow').hidden=false;q('formulaConfirmed').checked=false;current=null;await preview();},async onOriginal(model){await insertFigure(model);close();notify('公式已保留原形并融入当前笔迹，可在纸面框选移动。');}});
    q('formulaSource').oninput=()=>{current=null;q('formulaConfirmed').checked=false;};q('previewFormula').onclick=preview;
    q('insertFormula').onclick=async()=>{const b=q('insertFormula');b.disabled=true;try{if(!q('formulaConfirmRow').hidden&&!q('formulaConfirmed').checked)throw new Error('请先对照原图核对公式，并勾选确认。');if(!current||current.tex!==q('formulaSource').value.trim())await preview();if(!current)return;const model={...(existing||{}),kind:'formula',...current,percent:Number(q('formulaWidth').value),name:current.tex.slice(0,60)};if(existing)await updateFigure(model);else await insertFigure(model);close();notify('公式已保存到手稿。');}catch(e){notify(e.message,true);}finally{if(b.isConnected)b.disabled=false;}};
    preview();return()=>{active=false;version++;importer();};
  }
  function showDrawing(existing=null){
    open('drawing',`<h2 id="modalTitle">绘制图形</h2><p>坐标轴、实验装置示意图可以直接绘制，也可插入已有图像。</p><div class="figure-tools"><label>工具<select id="drawTool"><option value="pen">自由笔</option><option value="line">直线</option><option value="arrow">箭头</option><option value="rect">矩形</option><option value="ellipse">椭圆</option></select></label><label>线宽<input id="drawLine" type="range" min="1" max="8" value="3"></label><button class="text-button" id="drawUndo">撤销一笔</button><button class="text-button" id="drawClear">清空画布</button></div><canvas id="drawingCanvas" class="figure-canvas" width="900" height="450" aria-label="绘图画布"></canvas><label class="figure-size">线条轻微抖动 <input id="drawWobble" type="range" min="0" max="8" value="1" step="0.5"><output id="drawWobbleValue">1</output></label><label class="figure-size">占书写区域宽度 <input id="drawWidth" type="range" min="15" max="100" value="75"><output id="drawWidthValue">75%</output></label><p class="technical-note">抖动设为 0 可保留规整线条。画布和原图都会按比例排版，墨水颜色随正文设置。</p><div class="figure-tools"><button class="button secondary" id="drawImage">选择已有原图</button><input type="file" id="drawImageInput" accept="image/png,image/jpeg,image/webp" hidden><button class="button primary" id="insertDrawing">${existing?'保存绘图修改':'插入绘图'}</button></div>`);
    const q=id=>document.getElementById(id),canvas=q('drawingCanvas'),ctx=canvas.getContext('2d');let strokes=structuredClone(existing?.strokes||[]),pending=null,active=true;
    q('drawWobble').value=existing?.wobble??1;q('drawWidth').value=existing?.percent||75;
    const model=()=>({...existing,kind:'drawing',width:900,height:450,strokes:pending?[...strokes,pending]:strokes,wobble:Number(q('drawWobble').value),percent:Number(q('drawWidth').value),name:existing?.name||'手绘图形'});
    const render=()=>{ctx.clearRect(0,0,900,450);drawFigure(ctx,model(),0,0,900,450,getState().settings.ink);q('drawWobbleValue').textContent=q('drawWobble').value;q('drawWidthValue').textContent=q('drawWidth').value+'%';q('drawUndo').disabled=!strokes.length;};
    const point=e=>{const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(900,(e.clientX-r.left)*900/r.width)),Math.max(0,Math.min(450,(e.clientY-r.top)*450/r.height))];};
    canvas.addEventListener('pointerdown',e=>{if(strokes.length>=500){notify('单幅图最多 500 笔，请拆分。',true);return;}e.preventDefault();canvas.setPointerCapture(e.pointerId);pending={tool:q('drawTool').value,lineWidth:Number(q('drawLine').value),points:[point(e)]};render();});
    canvas.addEventListener('pointermove',e=>{if(!pending)return;const p=point(e),last=pending.points.at(-1);if(Math.hypot(p[0]-last[0],p[1]-last[1])<2)return;if(pending.tool==='pen'){if(pending.points.length<1200)pending.points.push(p);}else pending.points=[pending.points[0],p];render();});
    const finish=()=>{if(pending){strokes.push(pending);pending=null;render();}};canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);
    q('drawUndo').onclick=()=>{strokes.pop();render();};q('drawClear').onclick=()=>{strokes=[];pending=null;render();};q('drawWobble').oninput=render;q('drawWidth').oninput=render;
    q('insertDrawing').onclick=async()=>{finish();if(!strokes.length){notify('先画一点内容。',true);return;}try{if(existing)await updateFigure(model());else await insertFigure(model());close();notify('绘图已插入并保存。');}catch(e){notify(e.message,true);}};
    q('drawImage').onclick=()=>q('drawImageInput').click();q('drawImageInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>15*1024*1024)throw new Error('原图最大 15 MB。');const m=await imageFigure(f);if(!active)return;await insertFigure({...m,name:f.name});close();notify('原图已插入并保存。');}catch(e){notify(e.message,true);}};render();return()=>{active=false;};
  }
  function showDiagramExtractor(initialFile=null){
    open('drawing',`<h2 id="modalTitle">识别并提取电路图 / 物理手绘图</h2><p>上传包含电路图、受力图、光路/偏振波形图、函数坐标轴或几何图的照片，自动滤除纸底阴影与本子横线，转为统一墨色手绘线条并适配纸面横线格。</p>
    <div class="figure-tools"><button class="button secondary" id="pickDiagramPhoto">选择电路 / 物理图照片</button><input type="file" id="diagramPhotoInput" accept="image/png,image/jpeg,image/webp" hidden><button class="text-button" id="diagramSelectCrop" hidden aria-pressed="false">框选局部图形</button><button class="text-button muted" id="diagramResetCrop" hidden>恢复全图</button></div>
    <p id="diagramCropHint" class="technical-note">可直接拖入或选择一张含手绘电路图 / 物理图的图片；支持框选其中一个小图单独插入。</p>
    <div id="diagramStageWrap" class="ocr-crop-scroll" hidden><div class="ocr-crop-stage"><img id="diagramSourceImg" alt="待提取的电路或物理图" draggable="false"><div id="diagramCropOverlay" class="ocr-crop-overlay"><div id="diagramCropRegion" class="ocr-crop-region" hidden></div></div></div></div>
    <div id="diagramPreviewBox" hidden><small class="technical-note">去底色与去横线后的纸面手写墨迹预览（自动跟随你的笔迹墨色）：</small><canvas id="diagramInkPreview" class="figure-preview" width="680" height="220" aria-label="提取后的电路物理图墨迹预览"></canvas></div>
    <label class="figure-size">占书写区域宽度 <input id="diagramWidth" type="range" min="18" max="92" value="48"><output id="diagramWidthValue">48%</output></label>
    <label class="checkbox-row"><input id="diagramInline" type="checkbox">与同行文字并排（适合小型坐标轴、矢量箭头或电路符号）</label>
    <div class="figure-tools"><button class="button primary" id="insertDiagramBtn" disabled>插入到纸面（可自由拖动缩放）</button><button class="button secondary" id="cancelDiagramBtn" type="button">关闭退出</button></div>`);
    const q=id=>document.getElementById(id);
    let active=true,fileObj=null,url=null,cropCtrl=null,extracted=null,ver=0;
    q('diagramWidth').oninput=()=>{q('diagramWidthValue').textContent=q('diagramWidth').value+'%';};
    q('cancelDiagramBtn').onclick=()=>close();
    const updateExtracted=async()=>{
      if(!fileObj||!active)return;
      const turn=++ver;
      q('diagramCropHint').textContent='正在去除纸面阴影与横线，提取干净手绘线条…';
      try{
        const region=cropCtrl?.get()||null;
        const m=await imageFigure(fileObj,region,{ink:true,cleanDiagram:true});
        const hydrated=await hydrateFigure({...m,id:crypto.randomUUID(),token:'〔图1〕',name:fileObj.name||'物理 / 电路示意图'});
        if(!active||turn!==ver)return;
        extracted=hydrated;
        q('diagramPreviewBox').hidden=false;
        const c=q('diagramInkPreview'),ctx=c.getContext('2d');
        ctx.clearRect(0,0,c.width,c.height);
        ctx.fillStyle='#fcfaf3';ctx.fillRect(0,0,c.width,c.height);
        const fit=Math.min((c.width-32)/Math.max(1,hydrated.width),(c.height-24)/Math.max(1,hydrated.height));
        const dw=hydrated.width*fit,dh=hydrated.height*fit;
        const st=getState().settings,pen=writingPen(st);
        ctx.globalAlpha=pen.opacity;
        drawFigure(ctx,hydrated,(c.width-dw)/2,(c.height-dh)/2,dw,dh,st.ink,{...st,pressure:pen.pressure});
        ctx.globalAlpha=1;
        q('insertDiagramBtn').disabled=false;
        q('diagramCropHint').textContent=region?'已按框选范围提取干净墨迹，可直接插入纸面，也可重新框选其他小图。':'已自动提取全图电路/物理线条；若图中有多处内容，点「框选局部图形」可只取其中一幅图。';
      }catch(err){
        if(!active||turn!==ver)return;
        extracted=null;q('insertDiagramBtn').disabled=true;
        q('diagramCropHint').textContent=err.message||'框内未检测到清晰线条，请重新框选。';
      }
    };
    const loadFile=f=>{
      if(!f)return;
      if(f.size>15*1024*1024){notify('图片最大 15 MB。',true);return;}
      fileObj=f;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(f);
      cropCtrl?.close();
      const img=q('diagramSourceImg');
      img.onload=()=>{
        if(!active)return;
        q('diagramStageWrap').hidden=false;q('diagramSelectCrop').hidden=false;
        cropCtrl=createOcrCrop({image:img,overlay:q('diagramCropOverlay'),region:q('diagramCropRegion'),toggle:q('diagramSelectCrop'),reset:q('diagramResetCrop'),hint:q('diagramCropHint')});
        q('diagramCropOverlay').addEventListener('pointerup',()=>setTimeout(updateExtracted,20));
        q('diagramResetCrop').addEventListener('click',()=>setTimeout(updateExtracted,20));
        updateExtracted();
      };
      img.src=url;
    };
    q('pickDiagramPhoto').onclick=()=>q('diagramPhotoInput').click();
    q('diagramPhotoInput').onchange=e=>loadFile(e.target.files?.[0]);
    q('insertDiagramBtn').onclick=async()=>{
      if(!extracted)return;
      const b=q('insertDiagramBtn');b.disabled=true;
      try{
        const {image,sourceRedraw,sourceWindow,...serial}=extracted;
        await insertFigure({
          ...serial,
          sourceKind:'image',
          inline:q('diagramInline').checked,
          autoSize:false,
          percent:Number(q('diagramWidth').value),
          name:(fileObj?.name?.replace(/\.[^.]+$/,'')||'电路 / 物理示意图').slice(0,48),
        });
        close();
        notify('电路 / 物理图已提取并放入纸面横线内，可直接按住拖动或缩放。');
      }catch(err){notify(err.message,true);if(b.isConnected)b.disabled=false;}
    };
    if(initialFile)loadFile(initialFile);
    return()=>{active=false;ver++;cropCtrl?.close();if(url)URL.revokeObjectURL(url);};
  }
  function showFigures(){
    open('figures','<h2 id="modalTitle">图形与公式管理</h2><p>可在此调整电路图、物理示意图或公式的排版大小、同行并排方式，或一键删除不需要的素材。</p><div id="figureRecords"></div>');
    const state=getState(),refs=new Set(figureReferences(state.text).map(r=>r.token)),root=document.getElementById('figureRecords');
    if(!refs.size){root.textContent='还没有插入图形或公式。';return;}
    for(const m of state.figures.filter(m=>refs.has(m.token))){
      const row=document.createElement('div');row.className='figure-record';const title=document.createElement('strong');title.textContent=`${m.token} · ${m.sourceKind==='formula'&&m.kind==='image'?'公式墨迹切片':label[m.kind]} · ${m.name}`;row.append(title);
      const canvas=document.createElement('canvas');canvas.width=450;canvas.height=180;canvas.className='figure-preview';
      const size=m.kind==='formula'?m.drawing.viewBox.slice(2):[m.width,m.height],scale=Math.min(430/size[0],160/size[1]);
      const isFormula=m.kind==='formula'||m.sourceKind==='formula',pen=writingPen(state.settings),ctx=canvas.getContext('2d');
      ctx.globalAlpha=isFormula||m.renderMode==='ink'?pen.opacity:1;
      drawFigure(ctx,m,10,10,size[0]*scale,size[1]*scale,state.settings.ink,{...state.settings,pressure:pen.pressure});row.append(canvas);
      const field=document.createElement('label');field.className='figure-size';field.textContent=m.autoSize?'宽度（当前随正文字号匹配） ':'排版宽度 ';const range=document.createElement('input');range.type='range';range.min=15;range.max=100;range.value=m.percent;const out=document.createElement('output');out.textContent=m.percent+'%';range.oninput=()=>out.textContent=range.value+'%';range.onchange=async()=>{try{await updateFigure({...m,percent:Number(range.value),autoSize:false});m.percent=Number(range.value);m.autoSize=false;}catch(e){notify(e.message,true);}};field.append(range,out);row.append(field);
      if(m.kind==='image'){
        const inlineRow=document.createElement('label');inlineRow.className='checkbox-row';
        const inlineBox=document.createElement('input');inlineBox.type='checkbox';inlineBox.checked=Boolean(m.inline);
        inlineBox.onchange=async()=>{try{await updateFigure({...m,inline:inlineBox.checked});m.inline=inlineBox.checked;}catch(e){notify(e.message,true);}};
        inlineRow.append(inlineBox,document.createTextNode('与同行文字并排'));row.append(inlineRow);
      }
      if(m.kind!=='image'){const edit=document.createElement('button');edit.className='text-button';edit.textContent='修改内容';edit.onclick=()=>{const clean=m.kind==='formula'?showFormula(m):showDrawing(m);setCleanup(clean);};row.append(edit);}
      const remove=document.createElement('button');remove.className='text-button danger-text-btn';remove.textContent='🗑 删除此项';remove.onclick=()=>{removeFigure(m.token);showFigures();};row.append(remove);root.append(row);
    }
  }
  async function saveDraftFile(){try{const state=getState();documentIdentity(state.text,state.figures);const refs=new Set(figureReferences(state.text).map(r=>r.token)),data={format:'paperly-report',version:1,name:state.name,text:state.text,settings:state.settings,edits:state.edits,figures:state.figures.filter(m=>refs.has(m.token)).map(serialFigure)};const serialized=JSON.stringify(data);if(serialized.length>50*1024*1024)throw new Error('手稿素材超过 50 MB，请拆分后保存。');const blob=new Blob([serialized],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(state.name||'纸间手稿').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,80)+'.paperly.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);notify('可编辑手稿已保存，包含文字、公式与图形。');}catch(e){notify(e.message,true);}}
  input.onchange=async()=>{try{const file=input.files[0];if(!file)return;if(file.size>50*1024*1024)throw new Error('手稿文件最大 50 MB。');const data=JSON.parse(await file.text());if(data.format!=='paperly-report'||data.version!==1||typeof data.text!=='string'||data.text.length>50000||!Array.isArray(data.figures)||data.figures.length>400)throw new Error('请选择纸间保存的 .paperly.json 手稿。');data.figures=await Promise.all(data.figures.map(hydrateFigure));const tokens=new Set(data.figures.map(m=>m.token));if(tokens.size!==data.figures.length||figureReferences(data.text).some(r=>!tokens.has(r.token)))throw new Error('手稿包含缺失或重复的素材。');await restoreDraft(data);if(data.sourceImport?.sha256)try{saveReviewedImport(data.sourceImport.sha256,{...data,method:data.sourceImport.method});}catch{}notify('可编辑手稿已恢复。');}catch(e){notify(e.message||'手稿格式无效。',true);}finally{input.value='';}};
  let cleanup=null;const setCleanup=fn=>{cleanup?.();cleanup=fn;};
  toolbar.addEventListener('click',e=>{const action=e.target.closest('[data-report]')?.dataset.report;if(!action)return;setCleanup(null);if(action==='symbols')showSymbols();if(action==='formula')setCleanup(showFormula());if(action==='diagram')setCleanup(showDiagramExtractor());if(action==='drawing')setCleanup(showDrawing());if(action==='figures')showFigures();if(action==='save')saveDraftFile();if(action==='restore')input.click();});
  return {close(){setCleanup(null);},showSymbols,showFigures,showDiagramExtractor:file=>setCleanup(showDiagramExtractor(file))};
}
