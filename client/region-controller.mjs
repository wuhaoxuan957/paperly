import { getPageSize, writingArea } from './layout.mjs?v=20261214-real12';

export function createRegionController({ overlay, region, button, holder, getSettings, onChange, onExit, caption }) {
  let selecting = false, drag = null;
  const clamp = value => Math.max(0, Math.min(1, value));
  const point = event => {
    const bounds = holder.getBoundingClientRect();
    return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) };
  };

  // Inject floating one-click Exit / Done & Delete Region toolbar right on the calibration overlay!
  let floatBar = overlay.querySelector('.region-floating-bar');
  if (!floatBar && typeof document !== 'undefined') {
    floatBar = document.createElement('div');
    floatBar.className = 'region-floating-bar';
    floatBar.innerHTML = `<button type="button" class="region-done-btn" data-region-action="done">✓ 完成校准并退出</button><button type="button" class="region-clear-btn" data-region-action="clear">🗑 清除框选</button>`;
    floatBar.addEventListener('pointerdown', e => e.stopPropagation());
    floatBar.addEventListener('click', e => {
      e.stopPropagation();
      const act = e.target.closest('[data-region-action]')?.dataset.regionAction;
      if (act === 'done') {
        setSelecting(false);
        onExit?.();
      } else if (act === 'clear') {
        setSelecting(false);
        onChange({ useRegion: false });
        onExit?.();
      }
    });
    overlay.append(floatBar);
  }

  // Inject live SVG row/column calibration guide lines inside `#writingRegion`
  let guideSvg = region.querySelector('.region-grid-guides');
  if (!guideSvg && typeof document !== 'undefined') {
    guideSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    guideSvg.setAttribute('class', 'region-grid-guides');
    guideSvg.setAttribute('viewBox', '0 0 1000 1000');
    guideSvg.setAttribute('preserveAspectRatio', 'none');
    guideSvg.setAttribute('aria-hidden', 'true');
    region.prepend(guideSvg);
  }

  function renderGuides(settings) {
    if (!guideSvg) return;
    const rows = Math.max(1, Math.min(100, Math.round(settings.rows || 22)));
    const cols = Math.max(1, Math.min(100, Math.round(settings.cols || 24)));
    const showRows = settings.flow === 'lines' || settings.flow === 'grid' || settings.paper === 'ruled';
    const showCols = settings.flow === 'grid';
    const parts = [];
    if (showRows) {
      const displayRows = settings.flow === 'free'
        ? Math.max(1, Math.floor((writingArea(settings).h) / Math.max(20, settings.lineHeight || 40)))
        : rows;
      for (let r = 1; r < displayRows; r++) {
        const y = ((r / displayRows) * 1000).toFixed(2);
        parts.push(`<line x1="0" y1="${y}" x2="1000" y2="${y}"/>`);
      }
    }
    if (showCols) {
      for (let c = 1; c < cols; c++) {
        const x = ((c / cols) * 1000).toFixed(2);
        parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="1000" class="col-line"/>`);
      }
    }
    guideSvg.innerHTML = parts.join('');
  }

  function refresh() {
    const settings = getSettings(), size = getPageSize(settings), area = writingArea(settings);
    Object.assign(region.style, {
      left: `${area.x / size.w * 100}%`,
      top: `${area.y / size.h * 100}%`,
      width: `${area.w / size.w * 100}%`,
      height: `${area.h / size.h * 100}%`,
    });
    renderGuides(settings);
    const label = region.querySelector('.region-label');
    if (label) {
      label.textContent = settings.flow === 'grid'
        ? `对齐方格 · ${settings.rows}行 × ${settings.cols}列`
        : settings.flow === 'lines'
          ? `对齐横线 · 共 ${settings.rows} 行格`
          : '书写区域（拖动四角对齐）';
    }
    overlay.hidden = !selecting;
    button.classList.toggle('selecting', selecting);
    button.setAttribute('aria-pressed', String(selecting));
    button.querySelector('span').textContent = selecting ? '完成校准并融合实景' : settings.useRegion ? '校准格线与书写区域' : '框选并校准书写区域';
    caption.textContent = selecting ? '拖动上下边框贴合首末条横线 · 右侧调节「区域行数」即可逐行严丝合缝对齐' : '每一个字，都有一点不一样。';
  }
  function setSelecting(value) {
    selecting = value;
    if (selecting && !getSettings().useRegion) {
      const s = getSettings(), size = getPageSize(s), area = writingArea(s);
      onChange({ useRegion: true, regionX: area.x / size.w, regionY: area.y / size.h, regionW: area.w / size.w, regionH: area.h / size.h });
    }
    refresh();
  }
  button.addEventListener('click', () => setSelecting(!selecting));
  overlay.addEventListener('pointerdown', event => {
    if (!selecting || event.button !== 0) return;
    event.preventDefault();
    const p = point(event), s = getSettings();
    const corner = event.target.closest('[data-corner]')?.dataset.corner;
    drag = { pointerId: event.pointerId, start: p, original: { x: s.regionX, y: s.regionY, w: s.regionW, h: s.regionH }, type: corner || (event.target.closest('#writingRegion') ? 'move' : 'new') };
    overlay.setPointerCapture?.(event.pointerId);
  });
  overlay.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const p = point(event), o = drag.original;
    let x, y, w, h;
    if (drag.type === 'move') {
      w = o.w; h = o.h;
      x = Math.max(0, Math.min(1 - w, o.x + p.x - drag.start.x));
      y = Math.max(0, Math.min(1 - h, o.y + p.y - drag.start.y));
    } else {
      const anchor = drag.type === 'new' ? drag.start : { x: drag.type.includes('w') ? o.x + o.w : o.x, y: drag.type.includes('n') ? o.y + o.h : o.y };
      x = Math.min(anchor.x, p.x); y = Math.min(anchor.y, p.y);
      w = Math.abs(anchor.x - p.x); h = Math.abs(anchor.y - p.y);
      if (w < 0.06 || h < 0.06) return;
    }
    onChange({ useRegion: true, regionX: x, regionY: y, regionW: w, regionH: h });
    refresh();
  });
  const finish = () => { drag = null; };
  overlay.addEventListener('pointerup', finish);
  overlay.addEventListener('pointercancel', finish);
  region.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selecting) {
      event.preventDefault();
      setSelecting(false);
      onExit?.();
      return;
    }
    if (!selecting || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const s = getSettings(), step = event.shiftKey ? 0.015 : 0.0015;
    let x = s.regionX, y = s.regionY;
    if (event.key === 'ArrowLeft') x -= step;
    if (event.key === 'ArrowRight') x += step;
    if (event.key === 'ArrowUp') y -= step;
    if (event.key === 'ArrowDown') y += step;
    onChange({ regionX: Math.max(0, Math.min(1 - s.regionW, x)), regionY: Math.max(0, Math.min(1 - s.regionH, y)) });
    refresh();
  });
  return { refresh, setSelecting, isSelecting: () => selecting };
}
