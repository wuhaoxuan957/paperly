import {glyphPathBounds} from './formula-font.mjs?v=20261206-controls1';
const sign=ch=>ch==='−'?'-':ch;
function rootSigns(tex){
  tex=tex.trim();
  while(tex.startsWith('{')&&tex.endsWith('}')){
    let depth=0,end=-1;for(let i=0;i<tex.length;i++){if(tex[i]==='\\'){i++;continue;}if(tex[i]==='{')depth++;else if(tex[i]==='}'&&!--depth){end=i;break;}}
    if(end!==tex.length-1)break;tex=tex.slice(1,-1).trim();
  }
  if(/\\begin\s*\{|\\\\/.test(tex))return null;
  const result=[];let braces=0,parens=0,delimiters=0;
  for(let i=0;i<tex.length;i++){
    let ch=tex[i];
    if(ch==='\\'){
      const command=/^\\([A-Za-z]+|.)/s.exec(tex.slice(i));if(!command)return null;i+=command[0].length-1;
      if(command[1]==='left'||command[1]==='right'){
        delimiters+=command[1]==='left'?1:-1;if(delimiters<0)return null;
        while(/\s/.test(tex[i+1]||'')&&i+1<tex.length)i++;
        if(tex[i+1]==='\\'){const delimiter=/^\\([A-Za-z]+|.)/s.exec(tex.slice(i+1));if(!delimiter)return null;i+=delimiter[0].length;}else i++;
        continue;
      }
      ch=({approx:'≈',to:'→',Rightarrow:'⇒',Leftrightarrow:'⇔'})[command[1]];if(!ch)continue;
    }
    if(ch==='{'){braces++;continue;}if(ch==='}'){if(--braces<0)return null;continue;}if(braces)continue;
    if(ch==='('||ch==='['){parens++;continue;}if(ch===')'||ch===']'){if(--parens<0)return null;continue;}
    if(['=','+','-','−','≈','→','⇒','⇔'].includes(ch))result.push({ch:sign(ch),safe:!parens&&!delimiters});
  }
  return braces||parens||delimiters?null:result;
}
function commandBox(item){
  const b=item.type==='path'?(item.box||glyphPathBounds(item.d)):item.type==='rect'?[item.x,item.y,item.w,item.h]:item.type==='text'?[0,-item.size*.2,item.size*Array.from(item.text).length,item.size]:null,m=item.m;
  if(!b||!Array.isArray(m)||m[1]||m[2])return null;
  const [x,y,w,h]=b,a=x*m[0]+m[4],z=(x+w)*m[0]+m[4],t=y*m[3]+m[5],d=(y+h)*m[3]+m[5];return{left:Math.min(a,z),right:Math.max(a,z),top:Math.min(t,d),bottom:Math.max(t,d)};
}
// Break only in empty source-coordinate columns before root-level relations or
// binary signs. Fraction bars, scripts and complete glyphs never get sliced.
export function wrapFormulaModel(model,maxWidth,inkHeight){
  if(model.kind!=='formula'||!model.autoSize||!(inkHeight>0))return[model];
  const drawing=model.drawing,[vx,vy,vw,vh]=drawing.viewBox,limit=maxWidth*453/inkHeight;
  if(vw<=limit)return[model];
  const items=drawing.commands.map((item,index)=>({item,index,box:commandBox(item)}));
  if(items.some(p=>!p.box&&!(p.item.type==='path'&&!p.item.d.trim())))return[model];
  const visible=items.filter(p=>p.box),root=visible.filter(p=>Math.abs(p.item.m[0]-1)<.001&&Math.abs(p.item.m[3]+1)<.001&&Math.abs(p.item.m[5])<1).sort((a,b)=>a.box.left-b.box.left),cuts=[],semantics=rootSigns(model.tex),operators=root.filter(p=>['=','+','-','−','≈','→','⇒','⇔'].includes(p.item.ch));let depth=0,operatorIndex=0;
  if(!semantics||semantics.length!==operators.length||operators.some((p,i)=>sign(p.item.ch)!==semantics[i].ch))return[model];
  for(const p of root){
    const ch=p.item.ch;if(['(','[','{'].includes(ch)){depth++;continue;}if([')',']','}'].includes(ch)){depth=Math.max(0,depth-1);continue;}
    if(!['=','+','-','−','≈','→','⇒','⇔'].includes(ch))continue;
    const safe=semantics[operatorIndex++].safe;if(depth||!safe)continue;
    const before=visible.filter(q=>q.index!==p.index&&q.box.left<p.box.left),right=before.length?Math.max(...before.map(q=>q.box.right)):vx;
    if(right>=p.box.left||right<=vx)continue;const cut=(right+p.box.left)/2;
    if(visible.some(q=>q.box.left<cut&&q.box.right>cut))continue;cuts.push(cut);
  }
  const spans=[];let left=vx;
  while(vx+vw-left>limit){const cut=cuts.filter(x=>x>left+1&&x-left<=limit).at(-1);if(cut===undefined)return[model];spans.push([left,cut]);left=cut;}
  spans.push([left,vx+vw]);
  const fragments=spans.map(([left,right],i)=>{
    const commands=items.filter(p=>p.box?p.box.left>=left-.001&&p.box.right<=right+.001:i===0).map(p=>p.item);
    return{...model,width:right-left,height:vh,drawing:{...drawing,viewBox:[left,vy,right-left,vh],commands},flowFragment:{index:i,count:spans.length}};
  });
  if(fragments.reduce((n,f)=>n+f.drawing.commands.length,0)!==drawing.commands.length)throw new Error('公式换行未能完整保留笔画。');
  return fragments;
}
