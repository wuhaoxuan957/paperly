let loading;
export const SOURCE_FONTS={main:'PaperlySourceKaTeXMain',math:'PaperlySourceKaTeXMath'};
// These local print fonts are used only to check source shapes. Output continues
// through the selected handwriting font and the existing v32 renderer.
export async function loadSourceFonts(){
  if(typeof globalThis.FontFace!=='function'||!globalThis.document?.fonts)return [];
  loading||=Promise.all([
    ['main','KaTeX_Main-Regular.woff2'],['math','KaTeX_Math-Italic.woff2']
  ].map(async([kind,file])=>{
    const face=new FontFace(SOURCE_FONTS[kind],`url("${new URL('assets/formula-ocr/source-fonts/'+file,import.meta.url)}")`);
    await face.load();document.fonts.add(face);return SOURCE_FONTS[kind];
  })).catch(()=>{loading=null;return [];});return loading;
}
