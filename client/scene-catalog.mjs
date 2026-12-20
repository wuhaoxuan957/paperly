// Photographic surrounds only; paper/ink are rendered together on top.
export const PHOTO_SCENES = Object.freeze([
  Object.freeze({id:'notebook',name:'书桌本册',file:'assets/paper/notebook-photo-v1.png',description:'保留原来的本册实拍效果',surface:'notebook'}),
  Object.freeze({id:'computer',name:'电脑桌',file:'assets/paper/computer-desk-v1.png',description:'普通电脑桌，顶部可见笔记本电脑',surface:'desk'}),
  Object.freeze({id:'study',name:'普通学习桌',file:'assets/paper/plain-study-v1.png',description:'素净桌面，没有额外摆件',surface:'study'}),
]);
export const getPhotoScene=id=>PHOTO_SCENES.find(scene=>scene.id===id)||PHOTO_SCENES[0];
export function photoGeometry(layout) {
  const s=layout.settings;
  if(s.paperLook!=='photo'||(layout.uploadedPaper&&s.uploadedPaperMode!=='scene'))return 'original';
  const surf=getPhotoScene(s.photoScene).surface;
  if(layout.uploadedPaper&&s.uploadedPaperMode==='scene'&&surf!=='notebook'){
    return surf==='desk'?'sheet-desk':'sheet-study';
  }
  return surf;
}
