import { parseMoney, PAYMENT_PLANS } from './payment-plans.mjs?v=20261123-font22';

export const MAX_MERCHANT_RECORDS = 100;
const TRANSACTION = /^[A-Za-z0-9_-]{12,64}$/;
const PAID_STATES = new Set(['已收款', '支付成功', '交易成功', '收款成功', 'SUCCESS', 'paid']);
const REFUND_STATES = /已退款|全额退款|部分退款|退款成功|退款处理中|REFUND/i;

function cleanCell(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/^`/, '');
}

function amountText(value) {
  return cleanCell(value).replace(/^[¥￥]\s*/, '').replace(/元$/, '').trim();
}

function paymentState(value) {
  const state = cleanCell(value);
  if (REFUND_STATES.test(state)) return 'refunded';
  return PAID_STATES.has(state) ? 'paid' : 'unknown';
}

export function normalizeMerchantRecord(value, index = 0) {
  const record = value && typeof value === 'object' ? value : {};
  const transaction = cleanCell(record.transaction);
  const amount = amountText(record.amount);
  const fen = parseMoney(amount);
  const status = ['paid', 'refunded', 'unknown'].includes(record.status) ? record.status : 'unknown';
  const source = cleanCell(record.source).slice(0, 120) || `第 ${index + 1} 条`;
  const errors = [];
  if (!TRANSACTION.test(transaction)) errors.push('缺少有效的完整交易单号');
  if (fen === null || fen < 1 || fen > 1000000) errors.push('金额须为 0.01 至 10000 元，最多两位小数');
  return { transaction, amount, fen, status, source, errors };
}

function csvRows(input, delimiter) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (character === delimiter || character === '\n')) {
      row.push(cell);
      cell = '';
      if (character === '\n') {
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
      }
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error('CSV 引号未闭合，请核对文件。');
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

function headerName(value) {
  return cleanCell(value).replace(/[\s()（）]/g, '');
}

function recordsFromCsv(input, source) {
  const rows = csvRows(input, input.includes('\t') ? '\t' : ',');
  const headerIndex = rows.findIndex(row => {
    const names = row.map(headerName);
    return names.some(name => ['交易单号', '微信交易单号', '微信支付订单号', '微信订单号'].includes(name)) &&
      names.some(name => ['金额', '金额元', '交易金额', '交易金额元', '订单金额', '总金额'].includes(name));
  });
  if (headerIndex < 0) throw new Error('表格需包含“交易单号、金额、状态”表头。');
  const names = rows[headerIndex].map(headerName);
  const column = aliases => names.findIndex(name => aliases.includes(name));
  let transactionColumn = column(['微信支付订单号', '微信交易单号', '微信订单号']);
  if (transactionColumn < 0) transactionColumn = column(['交易单号']);
  const amountColumn = column(['金额', '金额元', '交易金额', '交易金额元', '订单金额', '总金额']);
  const statusColumn = column(['状态', '交易状态', '当前状态', '支付状态', '收款状态']);
  const directionColumn = column(['收/支', '收支', '收支类型']);
  const typeColumn = column(['交易类型', '业务类型']);
  return rows.slice(headerIndex + 1).filter(row => !/^(总交易单数|总计|汇总)/.test(cleanCell(row[0]))).map((row, index) => {
    let status = paymentState(statusColumn < 0 ? '' : row[statusColumn]);
    if (typeColumn >= 0 && /退款/.test(cleanCell(row[typeColumn]))) status = 'refunded';
    if (directionColumn >= 0 && /支出|转出/.test(cleanCell(row[directionColumn]))) status = 'unknown';
    return {
      transaction: cleanCell(row[transactionColumn]),
      amount: amountText(row[amountColumn]),
      status,
      source: `${source} · 第 ${headerIndex + index + 2} 行`,
    };
  });
}

function receiptTransaction(input) {
  const labels = /(?:微信支付订单号|微信交易单号|微信订单号|交易单号|订单号)\s*[:：]?\s*([A-Za-z0-9_-]{8,64})(?![A-Za-z0-9_-])(?:[ \t]*\n[ \t]*([0-9]{4,24})(?=[ \t]*(?:\n|$)))?/g;
  const matches = [...input.matchAll(labels)];
  // A remaining numeric fragment may be the rest of an OCR-split identifier.
  if (matches.some(match => /^[ \t]+[0-9]/.test(input.slice(match.index + match[0].length)))) return '';
  const found = matches.map(match => match[1] + (match[2] || ''));
  const unique = [...new Set(found)];
  return unique.length === 1 ? unique[0] : '';
}

function receiptAmount(input) {
  const labels = [...input.matchAll(/合计|总金额|实付金额|订单金额|收款金额|交易金额/g)];
  const totals = [...input.matchAll(/(?:合计|总金额|实付金额|订单金额|收款金额|交易金额)\s*[:：]?\s*[¥￥]?\s*([0-9]+(?:\.[0-9]{1,2})?)(?![0-9A-Za-z_.,万亿仟百十分%])/g)].map(match => match[1]);
  if (labels.length && labels.length !== totals.length) return '';
  const amounts = labels.length ? totals : [...input.matchAll(/[¥￥]\s*([0-9]+(?:\.[0-9]{1,2})?)(?![0-9A-Za-z_.,万亿仟百十分%])/g)].map(match => match[1]);
  const unique = [...new Set(amounts.map(value => parseMoney(value)))];
  return unique.length === 1 && unique[0] !== null ? (unique[0] / 100).toFixed(2) : '';
}

function recordFromReceipt(input, source) {
  const states = input.split(/\s+/).map(line => line.replace(/^[✅✔✓☑]+/, ''));
  const status = states.some(state => REFUND_STATES.test(state)) ? 'refunded' :
    states.some(state => PAID_STATES.has(state)) ? 'paid' : 'unknown';
  return { transaction: receiptTransaction(input), amount: receiptAmount(input), status, source };
}

export function parseMerchantRecords(value, source = '粘贴内容') {
  const input = String(value).normalize('NFKC').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!input) throw new Error('先粘贴商家收款记录或导入文件。');
  if (input.length > 150000) throw new Error('内容过长，请分批导入，每批最多 100 条。');
  const firstLines = input.split('\n').slice(0, 25);
  const looksLikeCsv = firstLines.some(line => /交易单号|微信支付订单号|微信订单号/.test(line) && /[,\t]/.test(line) && /金额/.test(line));
  const records = looksLikeCsv ? recordsFromCsv(input, source) :
    input.split(/\n[ \t]*-{3,}[ \t]*\n/).filter(part => part.trim()).map((part, index) => recordFromReceipt(part, `${source} · 第 ${index + 1} 条`));
  if (!records.length) throw new Error('没有找到收款记录，请检查文件内容。');
  if (records.length > MAX_MERCHANT_RECORDS) throw new Error('每批最多 100 条收款记录，请分批导入。');
  return records;
}

function validOrder(order) {
  if (order.kind === 'recharge') return Number.isSafeInteger(order.fen) && order.fen > 0 && order.fen <= 1000000 && order.credits === 0;
  const plan = PAYMENT_PLANS.find(item => item.id === order.plan_id);
  return order.kind === 'package' && plan && order.fen === plan.fen && order.credits === plan.credits;
}

function reviewOrder(order) {
  return Object.fromEntries(['id', 'account_id', 'username', 'kind', 'plan_id', 'fen', 'credits', 'status', 'created_at', 'claimed_transaction'].map(key => [key, order[key]]));
}

// Matching is read-only. Importing a receipt never supplies the approval's verified flag.
export function matchMerchantRecords(records, orders) {
  const normalized = records.map(normalizeMerchantRecord);
  const counts = new Map();
  for (const record of normalized) counts.set(record.transaction, (counts.get(record.transaction) || 0) + 1);
  return normalized.map((record, index) => {
    const result = (status, reason, order) => ({ index, record, status, reason, ...(order ? { order: reviewOrder(order) } : {}) });
    if (record.errors.length) return result('invalid', record.errors.join('；'));
    if (record.status !== 'paid') return result('unconfirmed', record.status === 'refunded' ? '记录显示退款，需人工处理' : '记录中没有明确的已收款状态');
    if (counts.get(record.transaction) > 1) return result('duplicate', '本次导入中交易单号重复，请保留一条后重试');
    if (orders.some(order => order.verified_transaction === record.transaction)) return result('used', '该交易单号已经入账');
    const candidates = orders.filter(order => order.status === 'review' && order.claimed_transaction === record.transaction);
    if (candidates.length > 1) return result('ambiguous', '多笔待审核订单提交了相同单号，需核实付款人归属');
    if (!candidates.length) return result('unmatched', '未找到提交相同完整单号的待审核订单');
    const order = candidates[0];
    if (order.fen !== record.fen) return result('amount-mismatch', '收款金额与网站订单金额不一致', order);
    if (!validOrder(order)) return result('invalid-order', '订单金额或套餐数据异常，需人工核实', order);
    return result('matched', '单号与金额匹配，请对照原始记录确认到账及账号归属', order);
  });
}
