// A source operation accepts one document or one image, regardless of output
// page count. OCR tiles, preview renders and exports are not extra imports.
export function singleImportFile(files) {
  const selected = Array.from(files || []);
  if (!selected.length) return null;
  if (selected.length !== 1) throw new Error('每次只能导入一个文件或一张图片；长截图可以，多页内容也可以。请分次导入。');
  return selected[0];
}
