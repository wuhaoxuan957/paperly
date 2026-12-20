import { validatePaperCorners } from './paper-rectify.mjs?v=20261123-font22';

export const PAPER_CORNERS_HTML = `<span class="eyebrow">YOUR PAPER</span><h2 id="modalTitle">确认纸张四角</h2><p id="cornerReason"></p><div class="corner-stage" id="cornerStage"><canvas id="cornerCanvas" aria-label="原始纸张图片"></canvas><svg class="corner-polygon" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon id="cornerPolygon"/></svg>${['左上','右上','右下','左下'].map((name,i)=>`<button class="paper-corner" data-paper-corner="${i}" aria-label="${name}角，可拖动或用方向键调整">${i+1}</button>`).join('')}</div><p class="corner-tip">将四个点放在纸面边角；方向键可微调，Shift 加快。</p><p id="cornerError" role="alert" hidden></p><div class="corner-actions"><button id="applyCorners" class="button primary">摆正这张纸</button><button id="keepOriginalPaper" class="button secondary">直接使用原图</button><button id="resetCorners" class="text-button">恢复四角</button></div>`;

export function mountPaperCorners({ root, image, detection, onConfirm }) {
  const $ = id => root.querySelector(`#${id}`), stage = $('cornerStage'), canvas = $('cornerCanvas');
  const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  $('cornerReason').textContent = detection.reason;
  let points = detection.corners.map(p => ({...p})), drag = null;
  const buttons = [...root.querySelectorAll('[data-paper-corner]')];
  const clamp = v => Math.max(0, Math.min(1, v));
  const paint = () => {
    buttons.forEach((button, i) => Object.assign(button.style, {left:`${points[i].x*100}%`,top:`${points[i].y*100}%`}));
    $('cornerPolygon').setAttribute('points', points.map(p => `${p.x*100},${p.y*100}`).join(' '));
    $('cornerError').hidden = true;
  };
  const move = event => {
    if (drag === null) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    points[drag] = {x:clamp((event.clientX-rect.left)/rect.width),y:clamp((event.clientY-rect.top)/rect.height)}; paint();
  };
  for (const [i, button] of buttons.entries()) {
    button.addEventListener('pointerdown', event => { event.preventDefault(); drag=i; button.setPointerCapture?.(event.pointerId); });
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', event => { move(event); drag=null; });
    button.addEventListener('pointercancel', () => { drag=null; });
    button.addEventListener('keydown', event => {
      if (!event.key.startsWith('Arrow')) return;
      event.preventDefault(); const step=event.shiftKey ? 0.01:0.001;
      points[i].x=clamp(points[i].x+({'ArrowLeft':-step,'ArrowRight':step}[event.key]||0));
      points[i].y=clamp(points[i].y+({'ArrowUp':-step,'ArrowDown':step}[event.key]||0)); paint();
    });
  }
  $('applyCorners').addEventListener('click', () => {
    try { const value=validatePaperCorners(points); onConfirm(value); }
    catch(error) { $('cornerError').textContent=error.message; $('cornerError').hidden=false; }
  });
  $('keepOriginalPaper').addEventListener('click', () => onConfirm(null));
  $('resetCorners').addEventListener('click', () => { points=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]; paint(); });
  paint();
  return {close() { canvas.width=1; canvas.height=1; }};
}
