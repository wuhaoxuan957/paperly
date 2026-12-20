// A paper photograph is one surface: the paper, rules and ink share the same
// geometry. Keeping this separate also lets ink-only exports stay print-flat.
import {applyPhotoLighting} from './photo-lighting.mjs?v=20261206-controls1';
export const PHOTO_MESH = Object.freeze({ columns: 12, rows: 18 });

export function createPaperCanvas(reference, width, height) {
  let canvas;
  if (typeof document !== 'undefined' && document.createElement) canvas = document.createElement('canvas');
  else if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(width, height);
  else {
    try { canvas = new reference.constructor(width, height); } catch { /* descriptive error below */ }
  }
  if (!canvas?.getContext) throw new Error('当前浏览器不能建立纸张绘制画布。');
  canvas.width = width; canvas.height = height;
  return canvas;
}

// Coordinates deliberately leave a small view of the open notebook and desk.
// The bend is strongest by the binding and fades towards the outer page edge.
export function notebookFrame(width,height,geometry='notebook') {
  if(geometry==='sheet-desk')return {x:.085*width,y:.186*height,w:.83*width,h:.788*height};
  if(geometry==='sheet-study')return {x:.045*width,y:.032*height,w:.91*width,h:.936*height};
  const scale=geometry==='desk' ? .82 : geometry==='study' ? .96 : 1;
  return {x:(geometry==='desk' ? .09 : geometry==='study' ? .02 : 0)*width,y:(geometry==='desk' ? .18 : geometry==='study' ? .025 : 0)*height,w:width*scale,h:height*scale};
}
function bookOutline(ctx,width,height) {
  ctx.beginPath();ctx.moveTo(0,height*.015);
  ctx.bezierCurveTo(width*.025,height*.023,width*.05,height*.032,width*.06,height*.042);
  ctx.bezierCurveTo(width*.18,height*.023,width*.38,height*.031,width*.55,height*.031);
  ctx.lineTo(width*.946,height*.034);ctx.quadraticCurveTo(width*.973,height*.034,width*.973,height*.052);
  ctx.lineTo(width*.980,height*.955);ctx.quadraticCurveTo(width*.983,height*.974,width*.954,height*.973);
  ctx.bezierCurveTo(width*.62,height*.96,width*.24,height*.994,width*.046,height*.976);
  ctx.lineTo(0,height*.99);ctx.closePath();
}
// Reuse the actual approved notebook photograph. Only the desktop outside the
// book is replaced; its existing paper fibres, fold and facing page stay intact.
export function composeNotebookScene(desktop,notebook,geometry,reference=desktop) {
  const canvas=createPaperCanvas(reference,desktop.width,desktop.height),ctx=canvas.getContext('2d');
  ctx.drawImage(desktop,0,0,canvas.width,canvas.height);
  const frame=notebookFrame(canvas.width,canvas.height,geometry);
  ctx.save();ctx.translate(frame.x,frame.y);bookOutline(ctx,frame.w,frame.h);
  ctx.shadowColor='rgba(25,24,20,.25)';ctx.shadowBlur=frame.w*.013;ctx.shadowOffsetY=frame.h*.006;ctx.fillStyle='#8e8d80';ctx.fill();
  ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  ctx.clip();ctx.drawImage(notebook,0,0,frame.w,frame.h);ctx.restore();
  return canvas;
}
export function paperPhotoPoint(u, v, width, height, geometry='notebook') {
  if(geometry==='original')return {x:u*width,y:v*height};
  if(geometry==='sheet-desk'){
    return { x: (0.085 + 0.83 * u) * width, y: (0.186 + 0.788 * v) * height };
  }
  if(geometry==='sheet-study'){
    return { x: (0.045 + 0.91 * u) * width, y: (0.032 + 0.936 * v) * height };
  }
  if(geometry!=='notebook') {
    const frame=notebookFrame(width,height,geometry),p=paperPhotoPoint(u,v,frame.w,frame.h);
    return {x:frame.x+p.x,y:frame.y+p.y};
  }
  const left = 0.066 - 0.016 * v;
  const right = 0.968 + 0.008 * v;
  const top = 0.034 + 0.005 * u;
  const bottom = 0.971 - 0.003 * u;
  const fold = 0.007 * Math.exp(-8 * u) * Math.sin(Math.PI * v);
  const bow = -0.0045 * Math.sin(Math.PI * u) * (0.3 + 0.7 * v);
  return { x: (left + (right - left) * u) * width, y: (top + (bottom - top) * v + fold + bow) * height };
}

function outline(ctx, width, height, geometry='notebook') {
  const step = 18;
  ctx.beginPath();
  for (let i = 0; i <= step; i++) { const p = paperPhotoPoint(i / step, 0, width, height,geometry); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
  for (let i = 1; i <= step; i++) { const p = paperPhotoPoint(1, i / step, width, height,geometry); ctx.lineTo(p.x, p.y); }
  for (let i = step - 1; i >= 0; i--) { const p = paperPhotoPoint(i / step, 1, width, height,geometry); ctx.lineTo(p.x, p.y); }
  for (let i = step - 1; i >= 0; i--) { const p = paperPhotoPoint(0, i / step, width, height,geometry); ctx.lineTo(p.x, p.y); }
  ctx.closePath();
}

function random(index, salt = 0) {
  let n = Math.imul(index + 97, 374761393) ^ Math.imul(salt + 19, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function drawPaperMaterial(ctx, width, height, { tone = '#fffef9', texture = null, photo = true } = {}) {
  ctx.fillStyle = tone; ctx.fillRect(0, 0, width, height);
  if (!photo) return;
  ctx.save();
  if (texture) {
    // The source is unruled paper material, never a photograph of another page.
    // Multiplication keeps the user's selected paper tone instead of bleaching it.
    ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.58;
    ctx.drawImage(texture, 0, 0, width, height);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  } else {
    // Sparse, faint fibres, not dots or grain sprinkled over the handwriting.
    // This remains inexpensive even at 600 DPI because it uses logical paths.
    ctx.strokeStyle = 'rgba(95, 81, 57, 0.035)'; ctx.lineWidth = 0.33;
    ctx.beginPath();
    for (let i = 0; i < 820; i++) {
      const x = random(i, 1) * width, y = random(i, 2) * height;
      const length = 0.8 + random(i, 3) * 3.6, slope = (random(i, 4) - 0.5) * 0.8;
      ctx.moveTo(x, y); ctx.quadraticCurveTo(x + length * 0.45, y + slope * 0.7, x + length, y + slope);
    }
    ctx.stroke();
  }
  const material = ctx.createLinearGradient(0, 0, width, height);
  material.addColorStop(0, 'rgba(151, 135, 104, 0.045)');
  material.addColorStop(0.52, 'rgba(255, 255, 255, 0.015)');
  material.addColorStop(1, 'rgba(111, 105, 88, 0.035)');
  ctx.fillStyle = material; ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawTriangle(ctx, source, sourcePoints, destinationPoints) {
  const [a, b, c] = sourcePoints, [p, q, r] = destinationPoints;
  const determinant = a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y);
  if (Math.abs(determinant) < 1e-9) return;
  const ax = (p.x * (b.y - c.y) + q.x * (c.y - a.y) + r.x * (a.y - b.y)) / determinant;
  const bx = (p.x * (c.x - b.x) + q.x * (a.x - c.x) + r.x * (b.x - a.x)) / determinant;
  const cx = (p.x * (b.x * c.y - c.x * b.y) + q.x * (c.x * a.y - a.x * c.y) + r.x * (a.x * b.y - b.x * a.y)) / determinant;
  const ay = (p.y * (b.y - c.y) + q.y * (c.y - a.y) + r.y * (a.y - b.y)) / determinant;
  const by = (p.y * (c.x - b.x) + q.y * (a.x - c.x) + r.y * (b.x - a.x)) / determinant;
  const cy = (p.y * (b.x * c.y - c.x * b.y) + q.y * (c.x * a.y - a.x * c.y) + r.y * (a.x * b.y - b.x * a.y)) / determinant;
  // Antialiasing otherwise leaves pale hairline seams between mesh triangles.
  // Expand the clip by less than a preview pixel, not the image geometry.
  const mid = { x: (p.x + q.x + r.x) / 3, y: (p.y + q.y + r.y) / 3 };
  const expanded = destinationPoints.map(point => {
    const dx = point.x - mid.x, dy = point.y - mid.y, length = Math.hypot(dx, dy) || 1;
    return { x: point.x + dx / length * 0.38, y: point.y + dy / length * 0.38 };
  });
  ctx.save(); ctx.beginPath(); ctx.moveTo(expanded[0].x, expanded[0].y);
  ctx.lineTo(expanded[1].x, expanded[1].y); ctx.lineTo(expanded[2].x, expanded[2].y); ctx.closePath(); ctx.clip();
  ctx.transform(ax, ay, bx, by, cx, cy);
  // Only submit the source cell, avoiding 432 full-page texture reads at 600 DPI.
  const x = Math.max(0, Math.min(a.x, b.x, c.x) - 2), y = Math.max(0, Math.min(a.y, b.y, c.y) - 2);
  const w = Math.min(source.width, Math.max(a.x, b.x, c.x) + 2) - x;
  const h = Math.min(source.height, Math.max(a.y, b.y, c.y) + 2) - y;
  ctx.drawImage(source, x, y, w, h, x, y, w, h);
  ctx.restore();
}

function drawNotebook(ctx, width, height, pitch) {
  // Warm, muted desktop. The visible strip is intentionally small.
  const desk = ctx.createLinearGradient(0, 0, width, height);
  desk.addColorStop(0, '#afa78f'); desk.addColorStop(0.68, '#b5a276'); desk.addColorStop(1, '#998663');
  ctx.fillStyle = desk; ctx.fillRect(0, 0, width, height);
  const deskLight = ctx.createRadialGradient(width * 0.72, height * 0.14, 0, width * 0.72, height * 0.14, height);
  deskLight.addColorStop(0, 'rgba(255,255,240,0.11)'); deskLight.addColorStop(1, 'rgba(25,29,27,0.12)');
  ctx.fillStyle = deskLight; ctx.fillRect(0, 0, width, height);
  // A restrained dark cover beneath the paper, with a softened contact shadow.
  ctx.save(); ctx.shadowColor = 'rgba(13,19,17,0.24)'; ctx.shadowBlur = width * 0.018; ctx.shadowOffsetY = height * 0.005;
  ctx.fillStyle = '#424542'; ctx.beginPath(); ctx.moveTo(width * 0.025, height * 0.022);
  ctx.lineTo(width * 0.958, height * 0.039); ctx.lineTo(width * 0.970, height * 0.984);
  ctx.quadraticCurveTo(width * 0.56, height * 0.986, width * 0.035, height * 0.988); ctx.closePath(); ctx.fill(); ctx.restore();
  // The facing page continues beyond the frame, so this reads as an open book.
  ctx.save(); ctx.beginPath(); ctx.moveTo(-width * 0.01, -height * 0.01);
  ctx.lineTo(width * 0.103, height * 0.02); ctx.bezierCurveTo(width * 0.092, height * 0.30, width * 0.089, height * 0.70, width * 0.107, height * 0.972);
  ctx.quadraticCurveTo(width * 0.053, height * 0.984, -width * 0.01, height * 0.992); ctx.closePath();
  ctx.fillStyle = '#e0dfd5'; ctx.fill(); ctx.clip();
  const facing = ctx.createLinearGradient(0, 0, width * 0.115, 0);
  facing.addColorStop(0, 'rgba(84,80,67,0.03)'); facing.addColorStop(0.48, 'rgba(255,255,249,0.12)');
  facing.addColorStop(0.85, 'rgba(49,49,42,0.22)'); facing.addColorStop(1, 'rgba(37,39,34,0.34)');
  ctx.fillStyle = facing; ctx.fillRect(0, 0, width * 0.12, height);
  ctx.strokeStyle = 'rgba(141,120,109,0.25)'; ctx.lineWidth = 0.65;
  const rulePitch = Math.max(height * 0.02, pitch * 0.94);
  for (let y = height * 0.07; y < height; y += rulePitch) {
    ctx.beginPath(); ctx.moveTo(0, y - height * 0.009); ctx.quadraticCurveTo(width * 0.06, y - height * 0.001, width * 0.105, y + height * 0.006); ctx.stroke();
  }
  ctx.restore();
  // The slim line is the fold seam, not a black rectangular border.
  ctx.save(); ctx.strokeStyle = 'rgba(55,55,46,0.28)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(width * 0.102, height * 0.024); ctx.bezierCurveTo(width * 0.095, height * 0.30, width * 0.094, height * 0.70, width * 0.108, height * 0.971); ctx.stroke(); ctx.restore();
}

export function drawPaperPhotograph(ctx, flatPage, width, height, { pitch = 40, scene = null, inkOnly = false, tone = '#fffef9', lighting = {}, geometry='notebook', forExport = false } = {}) {
  const photoOptions={binding:notebookFrame(width,height,geometry)};
  ctx.save();
  if (scene) ctx.drawImage(scene, 0, 0, width, height);
  else if(geometry==='notebook')drawNotebook(ctx, width, height, pitch);
  else {ctx.fillStyle='#d1c3a8';ctx.fillRect(0,0,width,height);}
  if (scene && inkOnly) {
    ctx.save(); outline(ctx,width,height,geometry);ctx.clip();
    ctx.globalCompositeOperation='multiply';ctx.globalAlpha=0.18;ctx.fillStyle=tone;ctx.fillRect(0,0,width,height);ctx.restore();
  }
  const isFlatSheet = geometry === 'sheet-desk' || geometry === 'sheet-study';
  if (!scene || isFlatSheet) {
    outline(ctx, width, height, geometry);
    ctx.shadowColor = isFlatSheet ? 'rgba(20, 17, 13, 0.27)' : 'rgba(18, 23, 20, 0.21)';
    ctx.shadowBlur = width * (isFlatSheet ? 0.015 : 0.009);
    ctx.shadowOffsetX = width * (isFlatSheet ? 0.002 : 0.004);
    ctx.shadowOffsetY = height * 0.006;
    ctx.fillStyle = isFlatSheet ? '#efeadd' : '#dbdbd0';
    ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  }
  ctx.save(); outline(ctx, width, height,geometry); ctx.clip();
  const separateInk = forExport && scene && inkOnly;
  const inkCanvas = separateInk ? createPaperCanvas(ctx.canvas, ctx.canvas.width, ctx.canvas.height) : null;
  const mesh = inkCanvas ? inkCanvas.getContext('2d', { willReadFrequently: true }) : ctx;
  if (inkCanvas) mesh.setTransform(ctx.getTransform());
  else if (scene && inkOnly) ctx.globalCompositeOperation = 'multiply';
  mesh.imageSmoothingEnabled = true; mesh.imageSmoothingQuality = 'high';
  const { columns, rows } = PHOTO_MESH;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const u0 = col / columns, u1 = (col + 1) / columns, v0 = row / rows, v1 = (row + 1) / rows;
      const src = [
        { x: u0 * flatPage.width, y: v0 * flatPage.height }, { x: u1 * flatPage.width, y: v0 * flatPage.height },
        { x: u1 * flatPage.width, y: v1 * flatPage.height }, { x: u0 * flatPage.width, y: v1 * flatPage.height }
      ];
      const dst = [paperPhotoPoint(u0, v0, width, height,geometry), paperPhotoPoint(u1, v0, width, height,geometry), paperPhotoPoint(u1, v1, width, height,geometry), paperPhotoPoint(u0, v1, width, height,geometry)];
      drawTriangle(mesh, flatPage, [src[0], src[1], src[2]], [dst[0], dst[1], dst[2]]);
      drawTriangle(mesh, flatPage, [src[0], src[2], src[3]], [dst[0], dst[2], dst[3]]);
    }
  }
  if (inkCanvas) {
    try {
      if (mesh.isContextLost?.()) throw new Error('实拍笔迹绘制失败，请降低清晰度后重试。');
      // Composite the warped ink once instead of blending hundreds of full-size layers.
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(inkCanvas, 0, 0, width, height);
    } finally {
      inkCanvas.width = 1;
      inkCanvas.height = 1;
    }
  }
  if (scene && inkOnly) { ctx.restore(); applyPhotoLighting(ctx,width,height,lighting,photoOptions);ctx.restore(); return; }
  // Soft natural illumination, applied to ink and paper equally.
  const exposure = ctx.createLinearGradient(width * 0.1, 0, width, height);
  exposure.addColorStop(0, isFlatSheet ? 'rgba(67,64,52,0.04)' : 'rgba(67,67,53,0.09)');
  exposure.addColorStop(0.45, 'rgba(255,255,247,0.015)');
  exposure.addColorStop(1, isFlatSheet ? 'rgba(52,50,42,0.055)' : 'rgba(52,55,45,0.10)');
  ctx.fillStyle = exposure; ctx.fillRect(0, 0, width, height);
  if (!isFlatSheet) {
    const binding = ctx.createLinearGradient(width * 0.102, 0, width * 0.27, 0);
    binding.addColorStop(0, 'rgba(43,45,35,0.27)'); binding.addColorStop(0.17, 'rgba(66,67,52,0.12)');
    binding.addColorStop(0.48, 'rgba(99,98,77,0.035)'); binding.addColorStop(1, 'rgba(99,98,77,0)');
    ctx.fillStyle = binding; ctx.fillRect(0, 0, width, height);
  }
  const softLight = ctx.createRadialGradient(width * 0.65, height * 0.20, 0, width * 0.65, height * 0.20, height * 0.9);
  softLight.addColorStop(0, 'rgba(255,255,248,0.045)'); softLight.addColorStop(1, 'rgba(45,48,41,0.028)');
  ctx.fillStyle = softLight; ctx.fillRect(0, 0, width, height);
  ctx.restore();
  // Several fine fore-edge leaves convey paper thickness without a hard frame.
  ctx.strokeStyle = 'rgba(243,241,227,0.53)'; ctx.lineWidth = 0.65;
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    for (let j = 0; j <= 18; j++) {
      const p = paperPhotoPoint(j / 18, 1, width, height,geometry);
      j ? ctx.lineTo(p.x, p.y + 0.85 + i * 1.05) : ctx.moveTo(p.x, p.y + 0.85 + i * 1.05);
    }
    ctx.stroke();
  }
  applyPhotoLighting(ctx,width,height,lighting,photoOptions);
  ctx.restore();
}
