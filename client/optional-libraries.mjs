const pending=new Map();
const libraries={
  pdf:{file:'pdf.min.js',ready:()=>globalThis.pdfjsLib},
  pdfExport:{file:'jspdf.umd.min.js',ready:()=>globalThis.jspdf?.jsPDF},
  zip:{file:'jszip.min.js',ready:()=>globalThis.JSZip},
};

// Load the existing, locally hosted components only when a feature needs them.
export async function ensureLibrary(name){
  const item=libraries[name];if(!item)throw new Error('未知的文档组件。');
  if(item.ready())return item.ready();
  if(!pending.has(name)){
    const script=document.createElement('script');script.async=true;
    script.src=new URL('assets/'+item.file,import.meta.url).href;
    pending.set(name,new Promise((resolve,reject)=>{
      script.onload=()=>item.ready()?resolve(item.ready()):reject(new Error('文档组件未能初始化，请重试。'));
      script.onerror=()=>reject(new Error('文档组件加载失败，请检查网络后重试。'));
      document.head.append(script);
    }).catch(error=>{pending.delete(name);script.remove();throw error;}));
  }
  return pending.get(name);
}
