// Site-local accounts. Passwords are salted PBKDF2 hashes; IPs only enter hashed rate-limit keys.
const ITERATIONS = 100000;
const encoder = new TextEncoder();
const query = (db, sql, ...args) => db.prepare(sql).bind(...args);
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g) || [], n => parseInt(n, 16));
const now = () => Math.floor(Date.now() / 1000);

export class AuthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function normalizeUsername(value) {
  if (typeof value !== 'string') return null;
  const username = value.trim().normalize('NFKC').toLowerCase().normalize('NFC');
  const length = Array.from(username).length;
  return length >= 3 && length <= 24 && /^[\p{L}\p{N}_]+$/u.test(username) ? username : null;
}

function validPassword(value) {
  return typeof value === 'string' && Array.from(value).length >= 8 && Array.from(value).length <= 72;
}

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name:'PBKDF2', hash:'SHA-256', salt, iterations:ITERATIONS }, key, 256));
}

async function passwordHash(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${hex(salt)}$${hex(await derive(password, salt))}`;
}

async function matchesPassword(password, encoded) {
  const match = /^pbkdf2-sha256\$100000\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(encoded || '');
  // Unknown usernames take the same expensive derivation path as known usernames.
  const actual = await derive(password, match ? unhex(match[1]) : new Uint8Array(16));
  const expected = match ? unhex(match[2]) : new Uint8Array(32);
  let different = 0;
  for (let i = 0; i < expected.length; i++) different |= actual[i] ^ expected[i];
  return Boolean(match) && different === 0;
}

async function limitKey(action, value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${action}\0${value}`))));
}

async function recordAttempt(db, key, seconds, maximum) {
  const start = Math.floor(now() / seconds) * seconds;
  const row = await query(db, `INSERT INTO billing_auth_limits (key,window_start,attempts) VALUES (?,?,1)
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window_start<>excluded.window_start THEN 1 ELSE MIN(attempts+1,?) END,window_start=excluded.window_start RETURNING attempts`, key, start, maximum + 1).first();
  if (row.attempts > maximum) throw new AuthError(429, '操作过于频繁，请稍后再试。');
}

async function throttle(db, action, ip, username) {
  const login = action === 'login';
  // The caller supplies the trusted platform IP, never a client-controlled forwarded header.
  // Keep the per-username brute-force cap below; the IP allowance is sized for a class or
  // event sharing one campus NAT (100+ users) instead of a single household.
  await recordAttempt(db, await limitKey(`${action}:ip`, typeof ip === 'string' && ip ? ip : 'unavailable'), login ? 900 : 3600, login ? 300 : 120);
  if (login) await recordAttempt(db, await limitKey('login:username', username), 900, 10);
  await query(db, 'DELETE FROM billing_auth_limits WHERE key IN (SELECT key FROM billing_auth_limits WHERE window_start<? LIMIT 100)', now()-86400).run();
}

export async function authenticateRegistration(db, { username, password, account, ip }) {
  username = normalizeUsername(username);
  if (!username) throw new AuthError(400, '用户名需为 3 至 24 个中文、字母、数字或下划线。');
  if (!validPassword(password)) throw new AuthError(400, '密码需为 8 至 72 个字符。');
  if (!account?.id) throw new AuthError(401, '请先建立网站会话后再注册。');
  if (account.username) throw new AuthError(409, '当前已登录账号，请先退出后再注册。');
  await throttle(db, 'register', ip, username);
  const encoded = await passwordHash(password);
  try {
    const updated = await query(db, 'UPDATE billing_accounts SET username=?,password_hash=? WHERE id=? AND username IS NULL', username, encoded, account.id).run();
    if (!updated.meta?.changes) throw new AuthError(409, '当前账号已完成注册，请使用登录功能。');
  } catch (error) {
    if (/unique|constraint/i.test(error.message)) throw new AuthError(409, '该用户名已被使用，请换一个。');
    throw error;
  }
  return query(db, 'SELECT * FROM billing_accounts WHERE id=?', account.id).first();
}

export async function authenticateLogin(db, { username, password, ip }) {
  username = normalizeUsername(username);
  if (!username || !validPassword(password)) throw new AuthError(400, '请输入有效的用户名和密码（密码 8 至 72 个字符）。');
  await throttle(db, 'login', ip, username);
  const account = await query(db, 'SELECT * FROM billing_accounts WHERE username=?', username).first();
  if (!await matchesPassword(password, account?.password_hash)) throw new AuthError(401, '用户名或密码不正确。');
  return account;
}
