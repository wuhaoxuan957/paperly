import {isSelectable,moveSelected} from './text-edits.mjs?v=20261205-move3';

// Preserve original UTF-16 offsets, including CRLF and astral characters.
export function sourceLineRange(text,lineIndex){
  if(typeof text!=='string'||!Number.isInteger(lineIndex)||lineIndex<0)return null;
  const breaks=/\r\n?|\n/g;let start=0,index=0,match;
  while((match=breaks.exec(text))){
    if(index===lineIndex)return {start,end:match.index};
    start=match.index+match[0].length;index++;
  }
  return index===lineIndex?{start,end:text.length}:null;
}

// Change drawing offsets only; surrounding layout and document order stay intact.
export function moveVisualLine(edits,layout,text,lineIndex,dy){
  const range=sourceLineRange(text,lineIndex);
  if(!range||!layout?.pages||!Number.isFinite(dy)||!dy)return {edits,pageIndex:-1};
  let next=edits,pageIndex=-1;
  for(const [index,page] of layout.pages.entries()){
    const ids=new Set(page.filter(g=>g.sourceStart>=range.start&&g.sourceEnd<=range.end&&isSelectable(g)).map(g=>g.sourceStart));
    if(!ids.size)continue;
    if(pageIndex<0)pageIndex=index;
    next=moveSelected(next,layout,index,ids,0,dy);
  }
  return {edits:next,pageIndex};
}
