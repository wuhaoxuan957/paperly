// Click-anywhere direct paper writing & freeform typesetting controller (`✍ 点击纸面直接写`).
// Left-click any spot on the paper (e.g. right after "准假人签字：" or above any blank underline)
// to place, type, drag, resize, tilt, recolor, or delete handwritten text directly on the sheet.

import { pagePoint, flatPoint } from './text-positioner.mjs?v=20261214-real12';
import { FONTS } from './font-catalog.mjs?v=20261214-real12';
import { fontStack } from './technical-fonts.mjs?v=20261214-real12';
import { sanitizeSpotNotes } from './text-edits.mjs?v=20261214-real12';

export function measureSpotNoteFlatBox(note, layout, measureCtx) {
  const { width: w, height: h, settings: s } = layout;
  const scaleMul = Math.max(0.45, Math.min(3.0, Number(note.sizeScale) || 1));
  const baseSize = s.fontSize * scaleMul;
  const family = FONTS[s.font] || FONTS.wenkai;
  const lines = String(note.text || '点击输入').replace(/\r\n?/g, '\n').split('\n');
  const lineStep = Math.max(baseSize * 1.32, s.lineHeight * scaleMul * 0.92);
  if (measureCtx) measureCtx.font = `${baseSize}px ${fontStack(family)}`;

  let maxLineW = baseSize * 1.4;
  for (const line of lines) {
    const chars = Array.from(line);
    if (!chars.length) continue;
    let lw = 0;
    for (const ch of chars) {
      const cw = !ch.trim()
        ? baseSize * 0.45
        : measureCtx
          ? measureCtx.measureText(ch).width
          : (/[\u4e00-\u9fff\uff00-\uffef]/u.test(ch) ? baseSize : baseSize * 0.58);
      lw += cw + s.charSpacing * scaleMul;
    }
    if (lw > maxLineW) maxLineW = lw;
  }
  const totalH = (lines.length - 1) * lineStep + baseSize * 1.18;
  const ax = note.x * w;
  const ay = note.y * h;
  return {
    x: ax - 3,
    y: ay - baseSize * 0.62,
    w: maxLineW + 8,
    h: totalH + 4,
    anchorX: ax,
    anchorY: ay,
  };
}

export function createSpotWriter({
  overlay,
  holder,
  button,
  exitButton = null,
  clearButton = null,
  getLayout,
  getPage,
  getEdits,
  onChange,
  onToggle = () => {},
  notify = () => {},
}) {
  let enabled = false;
  let activeId = null;
  let editingId = null;
  let drag = null;
  const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;

  const isDirectOriginalPhoto = layout =>
    Boolean(layout?.uploadedPaper && layout.settings.paperLook === 'photo' && layout.settings.uploadedPaperMode !== 'scene');

  const toFlatPoint = (event, allowOutside = false) => {
    const layout = getLayout();
    const rect = holder.getBoundingClientRect();
    if (!layout || !rect.width || !rect.height) return null;
    const raw = {
      x: ((event.clientX - rect.left) / rect.width) * layout.width,
      y: ((event.clientY - rect.top) / rect.height) * layout.height,
    };
    if (isDirectOriginalPhoto(layout)) {
      if (!allowOutside && (raw.x < 0 || raw.y < 0 || raw.x > layout.width || raw.y > layout.height)) return null;
      return raw;
    }
    return flatPoint(layout, raw, allowOutside);
  };

  const toScreenPercent = (flatX, flatY, layout) => {
    const pt = isDirectOriginalPhoto(layout)
      ? { x: flatX, y: flatY }
      : pagePoint(layout, { x: flatX, y: flatY });
    return {
      leftPct: (pt.x / layout.width) * 100,
      topPct: (pt.y / layout.height) * 100,
    };
  };

  const getNotes = () => sanitizeSpotNotes(getEdits()?.spotNotes || []);

  const commitNotes = (nextNotes, options = {}) => {
    const cur = getEdits() || { colors: [], moves: {}, scales: {} };
    const clean = sanitizeSpotNotes(nextNotes);
    const nextEdits = { ...cur };
    if (clean.length) nextEdits.spotNotes = clean;
    else delete nextEdits.spotNotes;
    onChange(nextEdits, options);
  };

  const pruneEmptyNotes = (exceptId = null) => {
    const cur = getNotes();
    const filtered = cur.filter(n => n.id === exceptId || (n.text && n.text.trim()));
    if (filtered.length !== cur.length) {
      commitNotes(filtered, { preview: false });
    }
  };

  function refresh() {
    const layout = getLayout();
    const allNotes = getNotes();
    if (button) {
      button.setAttribute('aria-pressed', String(enabled));
      button.classList.toggle('selected', enabled);
      button.textContent = enabled ? '✍ 正在纸面点击书写（左键点任意处落笔）' : '✍ 点击纸面直接写';
    }
    if (exitButton) exitButton.hidden = !enabled;
    if (clearButton) clearButton.hidden = allNotes.length === 0;
    overlay.hidden = !enabled;
    onToggle(enabled);
    if (!enabled || !layout) {
      overlay.replaceChildren();
      return;
    }

    const page = getPage();
    const pageNotes = allNotes.filter(n => (n.page || 0) === page);
    overlay.replaceChildren();

    for (const note of pageNotes) {
      const box = measureSpotNoteFlatBox(note, layout, measureCtx);
      const tl = toScreenPercent(box.x, box.y, layout);
      const br = toScreenPercent(box.x + box.w, box.y + box.h, layout);
      const el = document.createElement('div');
      el.className = `spot-note-box${note.id === activeId ? ' selected' : ''}`;
      el.dataset.spotId = note.id;
      el.style.left = `${Math.min(tl.leftPct, br.leftPct)}%`;
      el.style.top = `${Math.min(tl.topPct, br.topPct)}%`;
      el.style.width = `${Math.max(2.5, Math.abs(br.leftPct - tl.leftPct))}%`;
      el.style.height = `${Math.max(2.0, Math.abs(br.topPct - tl.topPct))}%`;
      if (note.angleDeg) el.style.transform = `rotate(${note.angleDeg}deg)`;
      el.title = '拖动调整位置 · 点击修改文字、大小或删除';
      overlay.append(el);
    }

    if (editingId) {
      const editingNote = pageNotes.find(n => n.id === editingId);
      if (editingNote) renderEditorPopup(editingNote, layout);
      else editingId = null;
    }
  }

  function renderEditorPopup(note, layout) {
    const box = measureSpotNoteFlatBox(note, layout, measureCtx);
    const anchorScreen = toScreenPercent(box.anchorX, box.y + box.h + 6, layout);
    const aboveScreen = toScreenPercent(box.anchorX, Math.max(4, box.y - 8), layout);

    const pop = document.createElement('div');
    pop.className = 'spot-editor-pop';
    const placeAbove = anchorScreen.topPct > 76;
    pop.style.left = `${Math.max(2, Math.min(62, anchorScreen.leftPct))}%`;
    if (placeAbove) {
      pop.style.bottom = `${Math.max(4, 100 - aboveScreen.topPct)}%`;
    } else {
      pop.style.top = `${Math.max(2, Math.min(86, anchorScreen.topPct))}%`;
    }
    pop.addEventListener('pointerdown', e => e.stopPropagation());

    const ta = document.createElement('textarea');
    ta.rows = Math.min(4, Math.max(1, (note.text || '').split('\n').length));
    ta.placeholder = '输入要写在这里的字（Enter 确定，Shift+Enter 换行）';
    ta.value = note.text || '';
    ta.setAttribute('aria-label', '在此处直接写入的手写文字');

    let beforeEditSnapshot = getEdits();
    let edited = false;

    ta.addEventListener('input', () => {
      edited = true;
      const updated = getNotes().map(n => (n.id === note.id ? { ...n, text: ta.value } : n));
      commitNotes(updated, { preview: true, dragging: true });
    });

    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finishInlineEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finishInlineEdit();
      }
    });

    const tools = document.createElement('div');
    tools.className = 'spot-editor-tools';

    const updateNoteProp = patchFn => {
      const before = getEdits();
      const updated = getNotes().map(n => (n.id === note.id ? patchFn(n) : n));
      commitNotes(updated, { previous: before });
      refresh();
    };

    const leftGroup = document.createElement('div');
    leftGroup.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap';

    const btnSmaller = document.createElement('button');
    btnSmaller.type = 'button';
    btnSmaller.textContent = 'A−';
    btnSmaller.title = '缩小此处字号';
    btnSmaller.onclick = () => updateNoteProp(n => ({ ...n, sizeScale: Math.max(0.45, Math.round(((n.sizeScale || 1) - 0.1) * 100) / 100) }));

    const btnLarger = document.createElement('button');
    btnLarger.type = 'button';
    btnLarger.textContent = 'A+';
    btnLarger.title = '放大此处字号';
    btnLarger.onclick = () => updateNoteProp(n => ({ ...n, sizeScale: Math.min(3.0, Math.round(((n.sizeScale || 1) + 0.1) * 100) / 100) }));

    const btnTiltL = document.createElement('button');
    btnTiltL.type = 'button';
    btnTiltL.textContent = '↺';
    btnTiltL.title = '逆时针微调角度';
    btnTiltL.onclick = () => updateNoteProp(n => ({ ...n, angleDeg: Math.max(-30, (n.angleDeg || 0) - 1) }));

    const btnTiltR = document.createElement('button');
    btnTiltR.type = 'button';
    btnTiltR.textContent = '↻';
    btnTiltR.title = '顺时针微调角度';
    btnTiltR.onclick = () => updateNoteProp(n => ({ ...n, angleDeg: Math.min(30, (n.angleDeg || 0) + 1) }));

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = note.color || layout.settings.ink || '#29466c';
    colorInput.title = '单独设置此处墨水颜色';
    colorInput.style.cssText = 'width:22px;height:22px;padding:0;border:1px solid #d5dcd0;border-radius:4px;cursor:pointer;background:#fff';
    colorInput.addEventListener('input', () => {
      const updated = getNotes().map(n => (n.id === note.id ? { ...n, color: colorInput.value } : n));
      commitNotes(updated, { preview: true, dragging: true });
    });
    colorInput.addEventListener('change', () => {
      updateNoteProp(n => ({ ...n, color: colorInput.value }));
    });

    leftGroup.append(btnSmaller, btnLarger, btnTiltL, btnTiltR, colorInput);

    const rightGroup = document.createElement('div');
    rightGroup.style.cssText = 'display:flex;align-items:center;gap:4px';

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'spot-del-btn';
    btnDel.textContent = '删除';
    btnDel.onclick = () => {
      const before = beforeEditSnapshot;
      editingId = null;
      activeId = null;
      commitNotes(getNotes().filter(n => n.id !== note.id), { previous: before });
      refresh();
    };

    const btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.className = 'spot-ok-btn';
    btnOk.textContent = '确定';
    btnOk.onclick = () => finishInlineEdit();

    function finishInlineEdit() {
      const val = ta.value;
      editingId = null;
      if (!val.trim()) {
        activeId = null;
        commitNotes(getNotes().filter(n => n.id !== note.id), { previous: beforeEditSnapshot });
      } else if (edited) {
        commitNotes(
          getNotes().map(n => (n.id === note.id ? { ...n, text: val } : n)),
          { previous: beforeEditSnapshot },
        );
      }
      refresh();
    }

    rightGroup.append(btnDel, btnOk);
    tools.append(leftGroup, rightGroup);
    pop.append(ta, tools);
    overlay.append(pop);

    requestAnimationFrame(() => {
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(ta.value.length, ta.value.length);
    });
  }

  overlay.addEventListener('pointerdown', event => {
    if (!enabled || event.button !== 0) return;
    const layout = getLayout();
    const p = toFlatPoint(event);
    if (!layout || !p) return;

    const hitEl = event.target.closest('[data-spot-id]');
    if (hitEl) {
      event.preventDefault();
      const id = hitEl.dataset.spotId;
      if (editingId && editingId !== id) {
        editingId = null;
        pruneEmptyNotes();
      }
      activeId = id;
      const targetNote = getNotes().find(n => n.id === id);
      if (!targetNote) return;
      overlay.setPointerCapture?.(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        id,
        startFlat: p,
        origX: targetNote.x,
        origY: targetNote.y,
        before: getEdits(),
        moved: false,
      };
      refresh();
      return;
    }

    // Clicked on empty paper -> commit/prune previous inline box & create a brand-new writing spot right here!
    event.preventDefault();
    editingId = null;
    pruneEmptyNotes();
    const before = getEdits();
    const newId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `spot-${Date.now()}`;
    const newNote = {
      id: newId,
      page: getPage(),
      x: Math.max(0.01, Math.min(0.97, p.x / layout.width)),
      y: Math.max(0.015, Math.min(0.985, p.y / layout.height)),
      text: '',
      sizeScale: 1,
      angleDeg: 0,
    };
    activeId = newId;
    editingId = newId;
    commitNotes([...getNotes(), newNote], { preview: true, previous: before });
    refresh();
  });

  overlay.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const layout = getLayout();
    const p = toFlatPoint(event, true);
    if (!layout || !p) return;
    const dx = (p.x - drag.startFlat.x) / layout.width;
    const dy = (p.y - drag.startFlat.y) / layout.height;
    if (Math.hypot(p.x - drag.startFlat.x, p.y - drag.startFlat.y) > 2.2) {
      drag.moved = true;
      editingId = null;
    }
    if (!drag.moved) return;
    const nx = Math.max(0.005, Math.min(0.985, drag.origX + dx));
    const ny = Math.max(0.01, Math.min(0.99, drag.origY + dy));
    const updated = getNotes().map(n => (n.id === drag.id ? { ...n, x: nx, y: ny } : n));
    commitNotes(updated, { preview: true, dragging: true });
    const boxEl = overlay.querySelector(`[data-spot-id="${drag.id}"]`);
    if (boxEl) {
      const movedNote = updated.find(n => n.id === drag.id);
      if (movedNote) {
        const box = measureSpotNoteFlatBox(movedNote, layout, measureCtx);
        const tl = toScreenPercent(box.x, box.y, layout);
        const br = toScreenPercent(box.x + box.w, box.y + box.h, layout);
        boxEl.style.left = `${Math.min(tl.leftPct, br.leftPct)}%`;
        boxEl.style.top = `${Math.min(tl.topPct, br.topPct)}%`;
      }
    }
  });

  overlay.addEventListener('pointerup', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const done = drag;
    drag = null;
    if (done.moved) {
      commitNotes(getNotes(), { previous: done.before });
      refresh();
    } else {
      // Single click on an existing spot note opens its inline text/style editor!
      editingId = done.id;
      refresh();
    }
  });

  overlay.addEventListener('pointercancel', () => {
    if (drag) {
      onChange(drag.before, { preview: true, dragging: false });
      drag = null;
      refresh();
    }
  });

  overlay.addEventListener('keydown', event => {
    if (!enabled) return;
    if (event.target.tagName === 'TEXTAREA' || event.target.tagName === 'INPUT') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (editingId || activeId) {
        editingId = null;
        activeId = null;
        pruneEmptyNotes();
        refresh();
      } else {
        setEnabled(false);
      }
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && activeId) {
      event.preventDefault();
      const before = getEdits();
      const targetId = activeId;
      activeId = null;
      editingId = null;
      commitNotes(getNotes().filter(n => n.id !== targetId), { previous: before });
      refresh();
      return;
    }
    if (activeId && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const layout = getLayout();
      if (!layout) return;
      event.preventDefault();
      const stepPx = event.shiftKey ? 8 : 1.5;
      const dx = ({ ArrowLeft: -stepPx, ArrowRight: stepPx }[event.key] || 0) / layout.width;
      const dy = ({ ArrowUp: -stepPx, ArrowDown: stepPx }[event.key] || 0) / layout.height;
      const before = getEdits();
      const updated = getNotes().map(n =>
        n.id === activeId
          ? { ...n, x: Math.max(0.005, Math.min(0.985, n.x + dx)), y: Math.max(0.01, Math.min(0.99, n.y + dy)) }
          : n,
      );
      commitNotes(updated, { previous: before });
      refresh();
    }
  });

  function setEnabled(value) {
    const next = Boolean(value);
    if (!next && enabled) {
      drag = null;
      editingId = null;
      activeId = null;
      pruneEmptyNotes();
    }
    enabled = next;
    refresh();
  }

  button?.addEventListener('click', () => setEnabled(!enabled));
  exitButton?.addEventListener('click', () => setEnabled(false));
  clearButton?.addEventListener('click', () => {
    const cur = getNotes();
    if (!cur.length) return;
    const before = getEdits();
    activeId = null;
    editingId = null;
    commitNotes([], { previous: before });
    refresh();
    notify('已清空纸面上的全部点击书写内容。');
  });

  return {
    refresh,
    setEnabled,
    isEnabled: () => enabled,
  };
}
