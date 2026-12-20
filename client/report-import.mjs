const M='http://schemas.openxmlformats.org/officeDocument/2006/math';
const attr=(node,name)=>[...(node?.attributes||[])].find(a=>a.localName===name)?.value;
const child=(node,name)=>[...(node?.children||[])].find(c=>c.localName===name&&c.namespaceURI===M);
const children=node=>[...(node?.children||[])];
const escapeTex=text=>String(text).replace(/[\\{}_$&#%~^]/g,ch=>({'\\':'\\backslash ','{':'\\{','}':'\\}','_':'\\_','$':'\\$','&':'\\&','#':'\\#','%':'\\%','~':'\\sim ','^':'\\hat{}'}[ch]));
export function ommlToTex(node){
  const part=name=>ommlToTex(child(node,name)),all=()=>children(node).filter(n=>!n.localName.endsWith('Pr')).map(ommlToTex).join('');
  if(node?.nodeType!==1)return '';
  if(node.namespaceURI!==M)return node.localName==='t'?escapeTex(node.textContent):all();
  switch(node.localName){
    case't':return escapeTex(node.textContent);
    case'oMath':case'oMathPara':case'r':case'e':case'num':case'den':case'sub':case'sup':case'deg':case'fName':return all();
    case'f':return `\\frac{${part('num')}}{${part('den')}}`;
    case'sSup':return `{${part('e')}}^{${part('sup')}}`;
    case'sSub':return `{${part('e')}}_{${part('sub')}}`;
    case'sSubSup':return `{${part('e')}}_{${part('sub')}}^{${part('sup')}}`;
    case'sPre':return `{}_{${part('sub')}}^{${part('sup')}}{${part('e')}}`;
    case'rad':return `\\sqrt${part('deg')?'['+part('deg')+']':''}{${part('e')}}`;
    case'nary':{
      const c=attr(child(child(node,'naryPr'),'chr'),'val')||'∫',op={'∫':'\\int','∬':'\\iint','∭':'\\iiint','∮':'\\oint','∑':'\\sum','∏':'\\prod','⋃':'\\bigcup','⋂':'\\bigcap'}[c];if(!op)throw new Error('未支持的大型运算符');return op+(part('sub')?`_{${part('sub')}}`:'')+(part('sup')?`^{${part('sup')}}`:'')+' '+part('e');
    }
    case'd':{
      const pr=child(node,'dPr'),begin=attr(child(pr,'begChr'),'val')??'(',end=attr(child(pr,'endChr'),'val')??')',sep=attr(child(pr,'sepChr'),'val')??'|';
      const delim=c=>c===''?'.':({'{':'\\{','}':'\\}','‖':'\\Vert','⌈':'\\lceil','⌉':'\\rceil','⌊':'\\lfloor','⌋':'\\rfloor'}[c]||c);
      if(!['','(',')','[',']','{','}','|','‖','⌈','⌉','⌊','⌋'].includes(begin)||!['','(',')','[',']','{','}','|','‖','⌈','⌉','⌊','⌋'].includes(end))throw new Error('未支持的定界符');
      return '\\left'+delim(begin)+' '+children(node).filter(n=>n.localName==='e').map(ommlToTex).join(escapeTex(sep))+' \\right'+delim(end);
    }
    case'm':return '\\begin{matrix}'+children(node).filter(n=>n.localName==='mr').map(row=>children(row).filter(n=>n.localName==='e').map(ommlToTex).join('&')).join('\\\\')+'\\end{matrix}';
    case'eqArr':return '\\begin{gathered}'+children(node).filter(n=>n.localName==='e').map(ommlToTex).join('\\\\')+'\\end{gathered}';
    case'func':return `\\operatorname{${part('fName')}} ${part('e')}`;
    case'acc':{
      const c=attr(child(child(node,'accPr'),'chr'),'val')||'̂',cmd={'̂':'hat','ˆ':'hat','̅':'overline','→':'vec','⃗':'vec','̃':'tilde','̇':'dot','̈':'ddot'}[c];if(!cmd)throw new Error('未支持的重音符');return `\\${cmd}{${part('e')}}`;
    }
    case'bar':return `\\${attr(child(child(node,'barPr'),'pos'),'val')==='bot'?'underline':'overline'}{${part('e')}}`;
    case'limLow':return `\\underset{${part('lim')}}{${part('e')}}`;
    case'limUpp':return `\\overset{${part('lim')}}{${part('e')}}`;
    case'lim':return all();
    case'box':case'borderBox':return `{${part('e')}}`;
    case'phant':return `\\phantom{${part('e')}}`;
    default:if(node.localName.endsWith('Pr'))return '';throw new Error(`未支持的公式结构 ${node.localName}`);
  }
}
export async function readReportDocx(buffer,{JSZip=globalThis.JSZip,Parser=globalThis.DOMParser,formula,image}={}){
  if(!JSZip||!Parser)throw new Error('Word 组件未加载，请刷新后重试。');
  const zip=await JSZip.loadAsync(buffer),read=async(name,type='string')=>{const f=zip.file(name);if(!f)return null;if(f._data?.uncompressedSize>20*1024*1024)throw new Error('Word 内部素材超过 20 MB，请压缩后重试。');return f.async(type);};
  const xml=await read('word/document.xml');if(!xml)throw new Error('Word 正文不存在。');
  const parse=s=>{const doc=new Parser().parseFromString(s,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw new Error('Word 文档结构损坏。');return doc;};
  const doc=parse(xml),relsXml=await read('word/_rels/document.xml.rels'),rels=new Map();
  if(relsXml)for(const r of parse(relsXml).getElementsByTagNameNS('*','Relationship'))if(r.getAttribute('TargetMode')!=='External'){
    const pieces=['word',...String(r.getAttribute('Target')||'').split('/')],path=[];for(const p of pieces){if(p==='..')path.pop();else if(p&&p!=='.')path.push(p);}rels.set(r.getAttribute('Id'),path.join('/'));
  }
  const figures=[],warnings=new Set();let count=0;
  const add=value=>{if(figures.length>=100)throw new Error('Word 中的图形与公式超过 100 个，请拆分。');const token=`〔${value.kind==='formula'?'式':'图'}${figures.length+1}〕`;figures.push({...value,token,id:crypto.randomUUID()});return '\n'+token+'\n';};
  const walk=async node=>{
    if(++count>100000)throw new Error('Word 结构过于复杂，请拆分。');if(node.nodeType!==1)return '';
    if(node.namespaceURI===M&&(node.localName==='oMath'||node.localName==='oMathPara')){
      // Explicitly stop instead of silently dropping an unsupported equation.
      let tex;try{tex=ommlToTex(node);}catch{throw new Error('Word 含暂不支持的公式结构。请将该公式另存为图片后插入，原文未替换。');}
      return add({kind:'formula',...await formula(tex),percent:65,name:'Word 公式'});
    }
    if(['blip','imagedata'].includes(node.localName)){
      const id=attr(node,'embed')||attr(node,'id'),path=rels.get(id);
      if(!path?.startsWith('word/media/')||!(/\.(png|jpe?g|webp)$/i.test(path)))throw new Error('Word 含外部或暂不支持的图像格式。请另存为 PNG / JPG 后插入，原文未替换。');
      const bytes=await read(path,'uint8array');if(!bytes)throw new Error('Word 缺少图像素材。');return add({...await image(new Blob([bytes])),name:'Word 插图'});
    }
    if(['object','pict'].includes(node.localName)&&!node.getElementsByTagNameNS('*','imagedata').length)throw new Error('Word 含暂不支持的对象或绘图，请另存为图片后插入，原文未替换。');
    if(node.localName==='drawing'&&!node.getElementsByTagNameNS('*','blip').length)throw new Error('Word 含暂不支持的矢量绘图，请另存为 PNG 后插入，原文未替换。');
    if(node.localName==='t'&&node.namespaceURI!==M)return node.textContent;
    if(node.localName==='tab')return '\t';if(['br','cr'].includes(node.localName))return '\n';
    if(['del','instrText','drawingPr','sectPr','AlternateContent'].includes(node.localName)){if(node.localName==='AlternateContent')throw new Error('Word 含兼容绘图对象，请另存为图片后插入，原文未替换。');return '';}
    let text='';for(const c of children(node))text+=await walk(c);
    if(node.localName==='tbl')warnings.add('表格内容按行重新排版，原表格线和合并单元格不保留。');
    if(node.localName==='tc')return text.trimEnd()+'\t';if(node.localName==='tr')return text.trimEnd()+'\n';if(node.localName==='p')return text+'\n\n';return text;
  };
  const body=doc.getElementsByTagNameNS('*','body')[0];if(!body)throw new Error('Word 正文不存在。');
  const text=(await walk(body)).trim();if(text.length>50000)throw new Error('Word 超过 50,000 字，请拆分。');
  if(figures.length)warnings.add('插图和公式按块排版；可在「图形管理」调整宽度。');return {text,figures,warnings:[...warnings]};
}
