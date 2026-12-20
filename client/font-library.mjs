import { allFonts, getFont, REFERENCE_CATALOG } from './font-catalog.mjs?v=20261214-real12';
import { loadFont, deletePersonalFont } from './font-manager.mjs?v=20261214-real12';

export const FONT_LIBRARY_HTML = `<div class="library-heading"><span class="eyebrow">FIND YOUR HANDWRITING</span><h2 id="modalTitle">字里，藏着你的样子</h2><p>真实字库逐款试写，也可上传你的手写稿照片提取专属笔迹。</p></div><div class="library-tools"><label class="library-search"><span>⌕</span><input id="fontSearch" type="search" placeholder="搜索字体、作者或语言" aria-label="搜索字体"></label><button id="libraryClonePhoto" class="button primary">拍照提取字迹 ✦</button><button id="libraryImport" class="button secondary">导入字体文件 +</button></div><div id="fontFilters" class="font-filters" role="group" aria-label="字体分类"></div><label class="try-writing"><span>试写一句</span><input id="fontSample" maxlength="70" placeholder="见字如面，把平凡的日子写成诗。" aria-label="字体试写内容"></label><div id="fontLibraryGrid" class="font-library-grid"></div><div class="library-bottom"><div><strong id="librarySelection"></strong><small id="libraryCount"></small></div><button id="applyFont" class="button primary">用这款笔迹 →</button></div><details class="reference-catalog"><summary>查看参考站字体目录与来源</summary><p>已接入的同款字体标有「参考同款」。未确认原始字库的编号字体列在这里，取得文件后可直接导入。</p><div id="referenceFonts"></div><a href="https://acnsugnqu4f9.feishu.cn/wiki/WX2YwUb7aiJ9flkYoHkcvFEGnXf" target="_blank" rel="noopener noreferrer">打开参考站字体来源页 ↗</a></details>`;

function element(tag, className, text) {
  const node = document.createElement(tag); if (className) node.className = className;
  if (text !== undefined) node.textContent = text; return node;
}
function link(label, href) { const node = element('a', '', label); node.href = href; node.target = '_blank'; node.rel = 'noopener noreferrer'; return node; }

export function mountFontLibrary(root, { selected, onApply, onImport, onClone, onDelete, onError }) {
  const $ = id => root.querySelector(`#${id}`);
  let current = selected, filter = '全部', observer, active = true, sampleTimer;
  let favorites;
  try { favorites = new Set(JSON.parse(localStorage.getItem('paperly.font-favorites.v1') || '[]').filter(id => typeof id === 'string')); }
  catch { favorites = new Set(); }
  const updateSelection = () => {
    $('librarySelection').textContent = getFont(current)?.name || '请选择字体';
    $('applyFont').disabled = !getFont(current);
    root.querySelectorAll('[data-library-font]').forEach(node => { const chosen = node.dataset.libraryFont === current; node.classList.toggle('chosen', chosen); node.querySelector('.font-select').setAttribute('aria-pressed', String(chosen)); });
  };
  const saveFavorites = () => { try { localStorage.setItem('paperly.font-favorites.v1', JSON.stringify([...favorites])); } catch { /* Session favorites still work. */ } };
  const draw = () => {
    observer?.disconnect();
    const query = $('fontSearch').value.trim().toLowerCase();
    const fonts = allFonts().filter(item => (filter === '全部' || (filter === '收藏' ? favorites.has(item.id) : filter === '参考同款' ? item.reference : filter === '我的字体' ? item.personal : item.style === filter)) && `${item.name} ${item.originalName||''} ${item.author} ${item.language} ${item.description || ''}`.toLowerCase().includes(query));
    $('fontLibraryGrid').replaceChildren();
    $('libraryCount').textContent = `${allFonts().filter(item => !item.personal).length} 款内置 · ${allFonts().filter(item => item.personal).length} 款本机字体 · 当前显示 ${fonts.length} 款`;
    if (!fonts.length) $('fontLibraryGrid').append(element('p', 'library-empty', filter === '我的字体' ? '把你喜欢的字体导入这里，下次打开也能继续使用。' : '还没有找到，换个关键词或分类试试。'));
    let running = 0; const queue = [];
    const pump = () => {
      while (active && running < 2 && queue.length) {
        const task = queue.shift(); running++;
        task().finally(() => { running--; pump(); });
      }
    };
    for (const font of fonts) {
      const card = element('article', 'library-font-card'); card.dataset.libraryFont = font.id;
      const top = element('div', 'font-card-top');
      const title = element('div'); title.append(element('strong', '', font.name), element('small', '', `${font.author} · ${font.language}`));
      const favorite = element('button', 'favorite-font', favorites.has(font.id) ? '★' : '☆'); favorite.setAttribute('aria-label', `${favorites.has(font.id) ? '取消收藏' : '收藏'}${font.name}`); favorite.setAttribute('aria-pressed', String(favorites.has(font.id)));
      favorite.addEventListener('click', () => { favorites.has(font.id) ? favorites.delete(font.id) : favorites.add(font.id); saveFavorites(); draw(); });
      top.append(title, favorite);
      const choose = element('button', 'font-select'); choose.setAttribute('aria-label', `试选${font.name}`);
      const sample = element('span', 'font-live-sample', $('fontSample').value || font.sample);
      const status = element('small', 'font-load-status', '正在准备笔迹…');
      choose.append(sample, status);
      choose.addEventListener('click', async () => {
        current = font.id; updateSelection();
        try { await loadFont(font.id, sample.textContent); }
        catch (error) { onError(error.message); }
      });
      const bottom = element('div', 'font-card-bottom');
      bottom.append(element('span', 'font-tag', font.cloned ? '真迹提取' : font.reference ? '参考同款' : font.personal ? '仅存本机' : font.style));
      const sources = element('span', 'font-sources');
      if (font.source) { const source=link('作者 / 来源 ↗', font.source);source.title=font.originalName?`原字体：${font.originalName}`:'字体来源';sources.append(source); }
      if (font.licenseFile) sources.append(link(font.license, font.licenseFile));
      if (font.personal) {
        const remove = element('button', 'text-button muted', '移除');
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try { await deletePersonalFont(font.id); onDelete(font.id); if (current === font.id) current = 'like'; draw(); }
          catch (error) { remove.disabled = false; onError(error.message); }
        }); sources.append(remove);
      }
      bottom.append(sources); card.append(top, choose, element('p', 'font-description', font.description || '你导入的字体文件，只保存在当前浏览器。'), bottom);
      $('fontLibraryGrid').append(card);
      const task = async () => {
        try {
          await loadFont(font.id, sample.textContent);
          sample.style.fontFamily = `"${font.family}", "WenKai", serif`;
          if (font.styleProfile) {
            const p = font.styleProfile;
            sample.style.display = 'inline-block';
            sample.style.transformOrigin = 'left baseline';
            sample.style.transform = `skewX(${(-p.slantDeg || 0).toFixed(1)}deg) scaleX(${(p.stretchX || 1).toFixed(2)})`;
            if (p.strokeDelta > 0.08) sample.style.webkitTextStroke = `${(p.strokeDelta * 0.45).toFixed(2)}px currentColor`;
          }
          card.classList.add('font-ready'); status.textContent = '点击试选';
        } catch { status.textContent = '加载失败，点击重试'; card.classList.add('font-failed'); }
      };
      card._loadPreview = task;
    }
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { observer.unobserve(entry.target); queue.push(entry.target._loadPreview); } pump(); }, { root: $('fontLibraryGrid'), rootMargin: '100px' });
      for (const card of $('fontLibraryGrid').children) if (card._loadPreview) observer.observe(card);
    } else { for (const card of $('fontLibraryGrid').children) if (card._loadPreview) queue.push(card._loadPreview); pump(); }
    updateSelection();
  };
  for (const name of ['全部', '参考同款', '日常手写', '工整书写', '行草毛笔', '多语手写', '收藏', '我的字体']) {
    const button = element('button', name === filter ? 'active' : '', name); button.setAttribute('aria-pressed', String(name === filter));
    button.addEventListener('click', () => { filter = name; for (const child of $('fontFilters').children) { child.classList.toggle('active', child === button); child.setAttribute('aria-pressed', String(child === button)); } draw(); });
    $('fontFilters').append(button);
  }
  for (const item of REFERENCE_CATALOG) {
    const row = element('div', 'reference-font-row'); const info = element('div'); info.append(element('strong', '', item.name), element('small', '', item.note));
    row.append(info); if (item.source) row.append(link('查看来源 ↗', item.source));
    $('referenceFonts').append(row);
  }
  $('fontSearch').addEventListener('input', draw);
  $('fontSample').addEventListener('input', () => { clearTimeout(sampleTimer); sampleTimer = setTimeout(draw, 250); });
  $('applyFont').addEventListener('click', async () => {
    const button = $('applyFont'); button.disabled = true; button.textContent = '正在载入…';
    try { await loadFont(current); if (active) onApply(current); }
    catch (error) { onError(error.message); button.disabled = false; button.textContent = '重试载入 →'; }
  });
  $('libraryImport').addEventListener('click', onImport);
  if (onClone) $('libraryClonePhoto')?.addEventListener('click', onClone);
  draw();
  return { refresh: draw, close() { active = false; observer?.disconnect(); clearTimeout(sampleTimer); } };
}
