export const MIN_RECHARGE_FEN = 70;
export const PAYMENT_PLANS = Object.freeze([
  Object.freeze({id:'trial', name:'体验版套餐', fen:70, credits:2}),
  Object.freeze({id:'basic', name:'基础版套餐', fen:200, credits:8}),
  Object.freeze({id:'popular', name:'热门版套餐', fen:450, credits:20}),
  Object.freeze({id:'value', name:'最值版套餐', fen:700, credits:35}),
  Object.freeze({id:'ultimate', name:'无敌版套餐', fen:1200, credits:70}),
]);
export const money = fen => (fen / 100).toFixed(2);
// Decimal text -> integer cents; never use floating point for wallet accounting.
export function parseMoney(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const fen = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(fen) ? fen : null;
}
export const MERCHANT_NAME = '纸间';
export const MERCHANT_COMMAND = '';
