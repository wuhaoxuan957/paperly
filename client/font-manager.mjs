import { getFont, registerPersonalFont, unregisterPersonalFont, missingCharacters } from './font-catalog.mjs?v=20261214-real12';
import {loadTechnicalFonts} from './technical-fonts.mjs?v=20261214-real12';

const pending = new Map(), faces = new Map();
const stylesheetLoads = new Map();
function stylesheet(file) {
  if (!stylesheetLoads.has(file)) stylesheetLoads.set(file, new Promise((resolve, reject) => {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL(file, import.meta.url).href;
    link.onload = resolve; link.onerror = () => reject(new Error('字体样式加载失败，请重试。'));
    document.head.append(link);
  }).catch(error => { stylesheetLoads.delete(file); throw error; }));
  return stylesheetLoads.get(file);
}

export async function loadFont(id, text = '见字如面，Hello 123', { isFallback = false } = {}) {
  if (!isFallback) await loadTechnicalFonts(text);
  const font = getFont(id);
  if (!font) throw new Error('这款字体尚未载入，请重新选择。');
  if (font.cloned && font.baseFontId) {
    await loadFont(font.baseFontId, text);
    return font;
  }
  if (!pending.has(id)) {
    pending.set(id, (async () => {
      if (font.css) await stylesheet(font.css);
      else {
        const face = new FontFace(font.family, font.buffer || `url("${new URL(font.file, import.meta.url).href}")`);
        await face.load(); document.fonts.add(face); faces.set(id, face);
      }
    })().catch(error => { pending.delete(id); throw new Error('字体未能加载，请检查网络后重新选择。', { cause: error }); }));
  }
  await pending.get(id);
  // Split CJK webfonts load unicode-range subsets matching `uniqueText`.
  // When `text` only contains symbols outside a CSS font's unicode-range (e.g. δπλφω⇒), `document.fonts.load`
  // legitimately resolves to `[]` — never throw a false incomplete-load error on valid unicode-range misses!
  const uniqueText = Array.from(new Set(String(text || '') + (isFallback ? '' : (font.sample || '')))).join('');
  if (uniqueText && document.fonts?.load) {
    try { await document.fonts.load(`24px "${font.family}"`, uniqueText); } catch {}
  }
  if (!isFallback && id !== 'wenkai') {
    const missingArr = font.personal ? Array.from(new Set(String(text || ''))) : missingCharacters(id, text);
    if (missingArr.length) {
      const fbId = font.handFallback || 'like';
      if (fbId && fbId !== id && fbId !== 'wenkai') {
        const fbMissingSet = new Set(missingCharacters(fbId, missingArr.join('')));
        const coveredByFb = missingArr.filter(ch => !fbMissingSet.has(ch)).join('');
        const stillMissing = missingArr.filter(ch => fbMissingSet.has(ch)).join('');
        if (coveredByFb) await loadFont(fbId, coveredByFb, { isFallback: true });
        if (stillMissing) await loadFont('wenkai', stillMissing, { isFallback: true });
      } else {
        await loadFont('wenkai', missingArr.join(''), { isFallback: true });
      }
    }
  }
  return font;
}

const DB = 'paperly-fonts-v1';
function database() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('当前浏览器不支持保存字体。')); return; }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('fonts', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('浏览器未允许保存字体。'));
  });
}
async function transaction(mode, action) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('fonts', mode), request = action(tx.objectStore('fonts'));
      let value;
      request.onsuccess = () => { value = request.result; };
      tx.oncomplete = () => resolve(value); tx.onerror = tx.onabort = () => reject(new Error('字体保存失败，可能是浏览器空间不足。'));
    });
  } finally { db.close(); }
}
export async function restorePersonalFonts() {
  try { for (const record of await transaction('readonly', store => store.getAll())) registerPersonalFont(record); }
  catch { /* Storage restrictions do not block session-only import. */ }
}
export async function importPersonalFont(file) {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('请选择 TTF、OTF、WOFF 或 WOFF2 字体。');
  if (file.size > 30 * 1024 * 1024) throw new Error('单款字体最大 30 MB。');
  const buffer = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const id = 'user_' + [...digest.slice(0, 12)].map(n => n.toString(16).padStart(2, '0')).join('');
  const record = { id, name: file.name.replace(/\.(ttf|otf|woff2?)$/i, ''), buffer };
  const item = registerPersonalFont(record);
  try { await loadFont(id); }
  catch (error) { unregisterPersonalFont(id); throw error; }
  let saved = true;
  try { await transaction('readwrite', store => store.put(record)); }
  catch { saved = false; }
  item.sessionOnly = !saved;
  return { ...item, saved };
}
export async function saveClonedFont(record) {
  const item = registerPersonalFont({ ...record, cloned: true });
  try { await loadFont(item.id); }
  catch (error) { unregisterPersonalFont(item.id); throw error; }
  let saved = true;
  const stored = {
    id: item.id,
    cloned: true,
    name: item.name,
    baseFontId: item.baseFontId,
    styleProfile: item.styleProfile,
    sampleThumb: item.sampleThumb,
    description: item.description,
  };
  try { await transaction('readwrite', store => store.put(stored)); }
  catch { saved = false; }
  item.sessionOnly = !saved;
  return { ...item, saved };
}
export async function deletePersonalFont(id) {
  if (!getFont(id)?.sessionOnly) await transaction('readwrite', store => store.delete(id));
  if (faces.has(id)) document.fonts.delete(faces.get(id));
  faces.delete(id); pending.delete(id); unregisterPersonalFont(id);
}
