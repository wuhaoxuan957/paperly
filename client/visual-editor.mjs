import {figureReferences,drawFigure} from './figures.mjs?v=20261214-real12';
import {writingPen} from './writing-dynamics.mjs?v=20261214-real12';

const TOKEN_SPLIT=/(〔[图式][1-9]\d{0,3}〕)/gu;

function parseLineParts(line){
  const indentMatch=line.match(/^( +)/);
  const indent=indentMatch?indentMatch[1].length:0;
  const body=line.slice(indent);
  const rawParts=body.split(TOKEN_SPLIT);
  const parts=[];
  for(const chunk of rawParts){
    if(!chunk)continue;
    if(/^〔[图式][1-9]\d{0,3}〕$/u.test(chunk))parts.push({kind:'token',token:chunk});
    else parts.push({kind:'text',text:chunk});
  }
  if(!parts.length)parts.push({kind:'text',text:''});
  return{indent,parts};
}

function buildLineFromParts(indent,parts){
  const body=parts.map(p=>p.kind==='token'?p.token:p.text).join('');
  return (indent>0?' '.repeat(indent):'')+body;
}

export function mountVisualEditor({
  container,
  textarea,
  toggleBtn,
  getFigures,
  getSettings,
  onApplyText,
  onMoveLine,
  onFocusToken,
  onEditFormula,
  onEditDiagram,
}){
  let visualMode=false;
  let userToggled=false;
  let renderTimer=null;
  let dragState=null;

  function hasAnyFigures(text){
    return /〔[图式][1-9]\d{0,3}〕/u.test(text||'');
  }

  function syncModeVisibility(){
    if(!userToggled&&hasAnyFigures(textarea.value)){
      visualMode=true;
    }else if(!hasAnyFigures(textarea.value)&&!userToggled){
      visualMode=false;
    }
    textarea.hidden=visualMode;
    container.hidden=!visualMode;
    if(toggleBtn){
      toggleBtn.textContent=visualMode?'切换纯文本':'可视化移公式';
      toggleBtn.classList.toggle('active-mode',visualMode);
      toggleBtn.setAttribute('aria-pressed',String(visualMode));
    }
  }

  function updateLines(mutator){
    const lines=textarea.value.replace(/\r\n?/g,'\n').split('\n');
    const nextLines=mutator(lines);
    if(!Array.isArray(nextLines))return;
    const nextText=nextLines.join('\n');
    if(nextText!==textarea.value){
      onApplyText(nextText);
    }
  }

  function renderFormulaChip(token,figures,settings,pen,{lineIndex,partIndex}){
    const chip=document.createElement('span');
    chip.className='ve-chip';
    chip.draggable=true;
    chip.dataset.token=token;
    chip.title=`${token} · 按住可拖到任意行或文字前后，点击定位纸面位置`;

    const badge=document.createElement('i');
    badge.className='ve-badge';
    badge.textContent=token.slice(1,-1);
    chip.append(badge);

    const model=figures.find(f=>f.token===token);
    if(model){
      try{
        const ratio=model.kind==='formula'
          ?model.drawing.viewBox[2]/Math.max(1,model.drawing.viewBox[3])
          :model.width/Math.max(1,model.height);
        const maxH=44,minH=24;
        let h=Math.max(minH,Math.min(maxH,model.kind==='formula'?Math.round(model.drawing.viewBox[3]/36):36));
        let w=Math.max(22,Math.round(h*ratio));
        if(w>270){h=Math.max(20,Math.round(h*(270/w)));w=270;}
        const c=document.createElement('canvas');
        const dpr=2;
        c.width=(w+8)*dpr;
        c.height=(h+6)*dpr;
        c.style.width=`${w+8}px`;
        c.style.height=`${h+6}px`;
        const ctx=c.getContext('2d');
        ctx.scale(dpr,dpr);
        ctx.globalAlpha=pen.opacity;
        drawFigure(ctx,model,4,3,w,h,settings.ink,{...settings,pressure:pen.pressure});
        chip.append(c);
      }catch{
        const fallback=document.createElement('span');
        fallback.className='ve-chip-fallback';
        fallback.textContent=token;
        chip.append(fallback);
      }
      if(model.kind==='formula'&&onEditFormula){
        const editBtn=document.createElement('button');
        editBtn.type='button';
        editBtn.className='ve-chip-edit';
        editBtn.textContent='✎';
        editBtn.title='编辑此公式 LaTeX';
        editBtn.addEventListener('click',e=>{
          e.stopPropagation();
          onEditFormula(model);
        });
        chip.append(editBtn);
      }else if(model.kind!=='formula'&&onEditDiagram){
        const editBtn=document.createElement('button');
        editBtn.type='button';
        editBtn.className='ve-chip-edit';
        editBtn.textContent='⚙';
        editBtn.title='调整此图形大小与并排方式';
        editBtn.addEventListener('click',e=>{
          e.stopPropagation();
          onEditDiagram(model);
        });
        chip.append(editBtn);
      }
    }else{
      const fallback=document.createElement('span');
      fallback.className='ve-chip-fallback';
      fallback.textContent=token;
      chip.append(fallback);
    }

    const delChipBtn=document.createElement('button');
    delChipBtn.type='button';
    delChipBtn.className='ve-chip-del';
    delChipBtn.textContent='×';
    delChipBtn.title=`删除 ${token}`;
    delChipBtn.addEventListener('click',e=>{
      e.stopPropagation();
      updateLines(lines=>{
        const parsed=parseLineParts(lines[lineIndex]||'');
        parsed.parts.splice(partIndex,1);
        const rebuilt=buildLineFromParts(parsed.indent,parsed.parts);
        if(!rebuilt.trim()&&lines.length>1)lines.splice(lineIndex,1);
        else lines[lineIndex]=rebuilt;
        return lines;
      });
    });
    chip.append(delChipBtn);

    chip.addEventListener('click',e=>{
      e.stopPropagation();
      onFocusToken?.(token);
    });

    chip.addEventListener('dragstart',e=>{
      e.stopPropagation();
      dragState={type:'chip',lineIndex,partIndex,token};
      e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('text/plain',token);
      chip.classList.add('dragging');
    });
    chip.addEventListener('dragend',()=>{
      dragState=null;
      chip.classList.remove('dragging');
      container.querySelectorAll('.drop-above,.drop-below,.drop-merge').forEach(el=>el.classList.remove('drop-above','drop-below','drop-merge'));
    });

    return chip;
  }

  function renderNow(){
    syncModeVisibility();
    if(!visualMode)return;

    const scrollTop=container.scrollTop;
    container.replaceChildren();

    const header=document.createElement('div');
    header.className='ve-toolbar-hint';
    header.innerHTML='<span>💡 点 <b>↑ / ↓</b> 微调当前行纸面位置，按住 <b>⋮⋮</b> 拖动换序，卡片上点 <b>×</b> 可单独删除公式或图形。</span>';
    const headerBtns=document.createElement('div');
    headerBtns.className='ve-toolbar-actions';
    const addLineBtn=document.createElement('button');
    addLineBtn.type='button';
    addLineBtn.className='ve-mini-action';
    addLineBtn.textContent='+ 新增行';
    addLineBtn.addEventListener('click',()=>{
      updateLines(lines=>[...lines,'']);
    });
    const exitVisualBtn=document.createElement('button');
    exitVisualBtn.type='button';
    exitVisualBtn.className='ve-mini-action ve-exit-btn';
    exitVisualBtn.textContent='✕ 退出可视化';
    exitVisualBtn.title='退出可视化编排，返回普通文本框编辑';
    exitVisualBtn.addEventListener('click',()=>{
      userToggled=true;
      visualMode=false;
      syncModeVisibility();
    });
    headerBtns.append(addLineBtn,exitVisualBtn);
    header.append(headerBtns);
    container.append(header);

    const list=document.createElement('div');
    list.className='ve-list';
    const rawLines=textarea.value.replace(/\r\n?/g,'\n').split('\n');
    const figures=getFigures()||[];
    const settings=getSettings();
    const pen=writingPen(settings);

    rawLines.forEach((line,lineIndex)=>{
      const isBlank=!line.trim();
      const row=document.createElement('div');
      row.className='ve-row'+(isBlank?' ve-row-blank':'');
      row.dataset.index=String(lineIndex);

      const handle=document.createElement('span');
      handle.className='ve-handle';
      handle.draggable=true;
      handle.title='按住上下拖动整行';
      handle.textContent='⋮⋮';

      handle.addEventListener('dragstart',e=>{
        dragState={type:'row',fromIndex:lineIndex};
        e.dataTransfer.effectAllowed='move';
        e.dataTransfer.setData('text/plain',String(lineIndex));
        row.classList.add('dragging');
      });
      handle.addEventListener('dragend',()=>{
        dragState=null;
        row.classList.remove('dragging');
        list.querySelectorAll('.drop-above,.drop-below,.drop-merge').forEach(el=>el.classList.remove('drop-above','drop-below','drop-merge'));
      });

      const {indent,parts}=parseLineParts(line);
      const body=document.createElement('div');
      body.className='ve-body';
      if(indent>0){
        body.style.paddingLeft=`${Math.min(180,indent*7)}px`;
        const indentTag=document.createElement('span');
        indentTag.className='ve-indent-pill';
        indentTag.textContent=`右移 ${indent}`;
        indentTag.title='当前行水平右移格数（点 ← 可左移归位）';
        body.append(indentTag);
      }

      if(isBlank){
        const blankInput=document.createElement('input');
        blankInput.type='text';
        blankInput.className='ve-text-input ve-blank-placeholder';
        blankInput.placeholder='（空行 · 可输入文字，或点右侧 × 删除空行）';
        blankInput.value='';
        blankInput.addEventListener('change',()=>{
          updateLines(lines=>{lines[lineIndex]=blankInput.value;return lines;});
        });
        body.append(blankInput);
      }else{
        parts.forEach((part,partIndex)=>{
          if(part.kind==='token'){
            body.append(renderFormulaChip(part.token,figures,settings,pen,{lineIndex,partIndex}));
          }else{
            const input=document.createElement('input');
            input.type='text';
            input.className='ve-text-input';
            input.value=part.text;
            const charLen=Array.from(part.text).length;
            input.style.width=`${Math.max(44,Math.min(340,charLen*15+18))}px`;
            input.addEventListener('input',()=>{
              const n=Array.from(input.value).length;
              input.style.width=`${Math.max(44,Math.min(340,n*15+18))}px`;
            });
            input.addEventListener('change',()=>{
              parts[partIndex]={kind:'text',text:input.value};
              updateLines(lines=>{
                lines[lineIndex]=buildLineFromParts(indent,parts);
                return lines;
              });
            });
            body.append(input);
          }
        });
        // Trailing small input when line ends with a formula chip so user can easily type text after a formula!
        if(parts.at(-1)?.kind==='token'){
          const tail=document.createElement('input');
          tail.type='text';
          tail.className='ve-text-input ve-tail-input';
          tail.placeholder='…';
          tail.title='在此公式后补充同行文字';
          tail.addEventListener('change',()=>{
            if(!tail.value)return;
            updateLines(lines=>{
              lines[lineIndex]=lines[lineIndex]+tail.value;
              return lines;
            });
          });
          body.append(tail);
        }
      }

      const actions=document.createElement('div');
      actions.className='ve-actions';
      const mkBtn=(label,title,fn,disabled=false)=>{
        const b=document.createElement('button');
        b.type='button';
        b.className='ve-btn';
        b.textContent=label;
        b.title=title;
        b.disabled=disabled;
        b.addEventListener('click',e=>{e.stopPropagation();fn();});
        return b;
      };

      // Horizontal left / right indent controls
      if(!isBlank){
        actions.append(
          mkBtn('←','向左移动（减少水平缩进）',()=>{
            updateLines(lines=>{
              lines[lineIndex]=buildLineFromParts(Math.max(0,indent-2),parts);
              return lines;
            });
          },indent===0),
          mkBtn('→','向右移动（增加水平缩进）',()=>{
            updateLines(lines=>{
              lines[lineIndex]=buildLineFromParts(Math.min(32,indent+2),parts);
              return lines;
            });
          }),
        );
      }

      // Merge onto previous line (`↖`)
      if(!isBlank&&lineIndex>0){
        actions.append(mkBtn('↖','并入上一行（与上一行同行排列）',()=>{
          updateLines(lines=>{
            let prevIdx=lineIndex-1;
            while(prevIdx>0&&!lines[prevIdx].trim())prevIdx--;
            const prev=lines[prevIdx].trimEnd();
            const cur=line.trimStart();
            const sep=prev&&!/[：:（(\s]$/.test(prev)?' ':'';
            lines[prevIdx]=prev+sep+cur;
            lines.splice(lineIndex,1);
            return lines;
          });
        }));
      }

      // Split onto new line (`↵`) when row has multiple items (e.g. text + formula or 2 formulas)
      const nonEmptyParts=parts.filter(p=>p.kind==='token'||p.text.trim());
      if(nonEmptyParts.length>=2){
        actions.append(mkBtn('↵','把末尾公式拆到下一行独立显示',()=>{
          updateLines(lines=>{
            const headParts=parts.slice(0,-1);
            const lastPart=parts.at(-1);
            const l1=buildLineFromParts(indent,headParts).trimEnd();
            const l2=lastPart.kind==='token'?lastPart.token:lastPart.text.trimStart();
            lines.splice(lineIndex,1,l1,l2);
            return lines;
          });
        }));
      }

      // Vertical arrows adjust this row's drawing offsets without swapping source lines.
      actions.append(
        mkBtn('↑','仅上移此行（其他内容不动）',()=>onMoveLine?.(lineIndex,-4),isBlank),
        mkBtn('↓','仅下移此行（其他内容不动）',()=>onMoveLine?.(lineIndex,4),isBlank),
        mkBtn('×',isBlank?'删除此空行':'删除此行',()=>{
          updateLines(lines=>{
            lines.splice(lineIndex,1);
            return lines.length?lines:[''];
          });
        }),
      );

      // Row drop zone (supports BOTH row reordering AND dropping an individual formula chip!)
      row.addEventListener('dragover',e=>{
        if(!dragState)return;
        e.preventDefault();
        e.dataTransfer.dropEffect='move';
        const rect=row.getBoundingClientRect();
        const relY=(e.clientY-rect.top)/Math.max(1,rect.height);
        row.classList.remove('drop-above','drop-below','drop-merge');
        if(dragState.type==='chip'){
          if(relY<0.24)row.classList.add('drop-above');
          else if(relY>0.76)row.classList.add('drop-below');
          else row.classList.add('drop-merge');
        }else{
          row.classList.add(relY<0.5?'drop-above':'drop-below');
        }
      });
      row.addEventListener('dragleave',()=>{
        row.classList.remove('drop-above','drop-below','drop-merge');
      });
      row.addEventListener('drop',e=>{
        if(!dragState)return;
        e.preventDefault();
        const rect=row.getBoundingClientRect();
        const relY=(e.clientY-rect.top)/Math.max(1,rect.height);
        row.classList.remove('drop-above','drop-below','drop-merge');
        const state=dragState;
        dragState=null;

        if(state.type==='row'){
          const from=state.fromIndex;
          let to=relY<0.5?lineIndex:lineIndex+1;
          if(from===to||from+1===to)return;
          updateLines(lines=>{
            const [moved]=lines.splice(from,1);
            if(from<to)to--;
            lines.splice(to,0,moved);
            return lines;
          });
        }else if(state.type==='chip'){
          const mode=relY<0.24?'above':relY>0.76?'below':'merge';
          if(mode==='merge'&&state.lineIndex===lineIndex)return;
          updateLines(lines=>{
            const srcParsed=parseLineParts(lines[state.lineIndex]||'');
            srcParsed.parts.splice(state.partIndex,1);
            const srcRem=buildLineFromParts(srcParsed.indent,srcParsed.parts);
            lines[state.lineIndex]=srcRem;

            if(mode==='merge'){
              const cur=lines[lineIndex].trimEnd();
              const sep=cur&&!/[：:（(\s]$/.test(cur)?' ':'';
              lines[lineIndex]=cur+sep+state.token;
            }else{
              const insertAt=mode==='above'?lineIndex:lineIndex+1;
              lines.splice(insertAt,0,state.token);
            }
            // Remove source line if removing its only formula left it completely empty
            return lines.filter((l,idx)=>l.trim().length>0||idx===lines.length-1);
          });
        }
      });

      row.append(handle,body,actions);
      list.append(row);
    });

    container.append(list);
    container.scrollTop=scrollTop;
  }

  function scheduleRender(){
    syncModeVisibility();
    if(!visualMode)return;
    clearTimeout(renderTimer);
    renderTimer=setTimeout(renderNow,90);
  }

  toggleBtn?.addEventListener('click',()=>{
    userToggled=true;
    visualMode=!visualMode;
    renderNow();
  });

  return{
    render:scheduleRender,
    renderImmediate:renderNow,
    enableVisual(){userToggled=false;visualMode=true;renderNow();},
    isVisual:()=>visualMode,
  };
}
