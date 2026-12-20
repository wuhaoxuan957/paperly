import { billingApi as requestBilling } from './billing-client.mjs?v=20261220-free3';

const $ = id => document.getElementById(id);
const billingApi = (path, value) => requestBilling(path, value, { timeoutMs: 12000 });
const text = (tag, value) => { const node = document.createElement(tag); node.textContent = value; return node; };
const message = error => error instanceof TypeError ? '网络连接失败，请检查网络后重试。' : error.message || '加载失败，请重试。';
let access = null, search = '', userFilter = 'all', offset = 0, nextOffset = null, refreshVersion = 0, usersVersion = 0;

function renderOverview(data) {
  const cards = [
    ['全部账户', data.totalAccounts],
    ['已注册账号', data.registeredAccounts],
    ['已封禁账号', data.bannedAccounts ?? 0],
    ['临时账户', data.temporaryAccounts],
    ['累计已导出', data.totalExportsUsed ?? 0],
    ['有效登录会话', data.activeSessions],
  ];
  const root = $('adminOverview');
  root.replaceChildren();
  for (const [label, value] of cards) {
    const card = document.createElement('article');
    card.className = 'admin-stat';
    card.append(text('span', label), text('strong', String(value ?? 0)));
    root.append(card);
  }
}

function renderSuggestions(data) {
  const root = $('adminSuggestions');
  if (!root) return;
  root.replaceChildren();
  const items = data.suggestions || [];
  if (!items.length) {
    const p = text('p', '暂无建议。');
    p.className = 'modal-note';
    root.append(p);
    return;
  }
  for (const item of items) {
    const card = document.createElement('article');
    card.style.cssText = 'border:1px solid #e2e7dc;border-radius:10px;padding:12px 14px;margin:10px 0;background:#fafbf8';
    const meta = text('div', `${item.username ? '@' + item.username : '游客'} · ${new Date(item.createdAt * 1000).toLocaleString('zh-CN')} · ${item.status === 'done' ? '已处理' : '待查看'}`);
    meta.style.cssText = 'font-size:12px;color:#6a7862;margin-bottom:6px';
    const content = text('p', item.content);
    content.style.cssText = 'white-space:pre-wrap;line-height:1.7;margin:0 0 8px;color:#263b36';
    card.append(meta, content);
    if (item.contact) {
      const contact = text('p', `联系方式：${item.contact}`);
      contact.style.cssText = 'font-size:12px;color:#7a866d;margin:0 0 8px';
      card.append(contact);
    }
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';
    if (item.status !== 'done') {
      const done = text('button', '标记已处理');
      done.type = 'button';
      done.className = 'button secondary admin-mini-btn';
      done.addEventListener('click', async () => {
        done.disabled = true;
        try {
          await billingApi(`/admin/suggestions/${encodeURIComponent(item.id)}/handled`, { handled: true });
          await loadSuggestions();
        } catch (error) {
          $('adminStatus').textContent = message(error);
          done.disabled = false;
        }
      });
      actions.append(done);
    }
    const del = text('button', '删除');
    del.type = 'button';
    del.className = 'text-button';
    del.style.color = '#a54f34';
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        del.textContent = '再点一次确认删除';
        setTimeout(() => { if (del.isConnected && armed) { armed = false; del.textContent = '删除'; } }, 3000);
        return;
      }
      del.disabled = true;
      try {
        await billingApi(`/admin/suggestions/${encodeURIComponent(item.id)}/delete`, { confirmed: true });
        await loadSuggestions();
      } catch (error) {
        $('adminStatus').textContent = message(error);
        del.disabled = false;
      }
    });
    actions.append(del);
    card.append(actions);
    root.append(card);
  }
}

async function loadSuggestions() {
  try {
    renderSuggestions(await billingApi('/admin/suggestions'));
  } catch (error) {
    const root = $('adminSuggestions');
    if (root) root.textContent = '加载失败：' + message(error);
  }
}

function renderUsers(data) {
  nextOffset = data.nextOffset;
  const body = $('adminUsers').querySelector('tbody');
  body.replaceChildren();
  for (const user of data.users) {
    const row = document.createElement('tr');
    const name = user.username || `临时账户 · ${user.id.slice(0, 8)}`;
    const account = text('td', name);
    if (user.isAdmin) {
      const badge = text('small', '管理员');
      badge.className = 'admin-role-badge';
      account.append(document.createTextNode(' '), badge);
    }
    if (user.isBanned) {
      const badge = text('small', '已封禁');
      badge.className = 'admin-ban-badge';
      account.append(document.createTextNode(' '), badge);
    }
    const pwdNote = text('small', user.hasPassword ? '密码：已加密（不可查看）' : '未设密码');
    pwdNote.className = 'admin-pwd-note';
    account.append(pwdNote);
    const created = text('td', new Date(user.createdAt * 1000).toLocaleString('zh-CN'));
    const activity = text('td', `${user.activeSessions} 个有效会话 · ${user.exportsUsed} 份已导出`);

    const action = text('td', '');
    const actionWrap = document.createElement('div');
    actionWrap.className = 'admin-row-actions';
    const button = text('button', '强制退出');
    button.type = 'button';
    button.className = 'button secondary admin-mini-btn';
    button.disabled = user.activeSessions === 0;
    button.addEventListener('click', async () => {
      if (!window.confirm(`要注销“${name}”的所有登录会话吗？账号记录会保留。`)) return;
      button.disabled = true;
      try {
        const result = await billingApi(`/admin/users/${encodeURIComponent(user.id)}/logout`, { confirmed: true });
        await refresh();
        if (access) $('adminStatus').textContent = `${name}：已注销 ${result.revokedSessions} 个登录会话，账号记录保留。`;
      } catch (error) {
        $('adminStatus').textContent = message(error);
        button.disabled = false;
      }
    });
    actionWrap.append(button);

    if (!user.isAdmin) {
      const banBtn = text('button', user.isBanned ? '解封' : '封禁');
      banBtn.type = 'button';
      banBtn.className = `button secondary admin-mini-btn${user.isBanned ? '' : ' admin-warn-btn'}`;
      banBtn.addEventListener('click', async () => {
        if (!window.confirm(user.isBanned ? `确认解封账号“${name}”吗？` : `确认封禁账号“${name}”并立即踢下线吗？`)) return;
        banBtn.disabled = true;
        try {
          await billingApi(`/admin/users/${encodeURIComponent(user.id)}/ban`, { banned: !user.isBanned, reason: user.isBanned ? '' : '管理员后台封禁' });
          await refresh();
          if (access) $('adminStatus').textContent = user.isBanned ? `${name}：已解封恢复正常使用。` : `${name}：已封禁并撤销全部登录会话。`;
        } catch (error) {
          $('adminStatus').textContent = message(error);
          banBtn.disabled = false;
        }
      });

      const delBtn = text('button', '注销账号');
      delBtn.type = 'button';
      delBtn.className = 'button secondary admin-mini-btn admin-danger-btn';
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`确定要永久注销并删除“${name}”的账号及关联会话吗？此操作不可恢复。`)) return;
        delBtn.disabled = true;
        try {
          await billingApi(`/admin/users/${encodeURIComponent(user.id)}/delete`, { confirmed: true });
          await refresh();
          if (access) $('adminStatus').textContent = `${name}：账号已永久注销并移除。`;
        } catch (error) {
          $('adminStatus').textContent = message(error);
          delBtn.disabled = false;
        }
      });
      actionWrap.append(banBtn, delBtn);
    }
    action.append(actionWrap);
    row.append(account, created, activity, action);
    body.append(row);
  }
  if (!data.users.length) {
    const row = document.createElement('tr'), cell = text('td', search ? '没有找到匹配账户。' : '暂无账户。');
    cell.colSpan = 4;
    row.append(cell);
    body.append(row);
  }
  $('adminPageInfo').textContent = `第 ${Math.floor(offset / 25) + 1} 页 · 共 ${data.total} 个匹配账户`;
  $('adminPrev').disabled = offset === 0;
  $('adminNext').disabled = nextOffset === null;
}

async function loadUsers() {
  const version = ++usersVersion;
  const params = new URLSearchParams({ offset: String(offset), filter: userFilter });
  if (search) params.set('q', search);
  const data = await billingApi('/admin/users?' + params.toString());
  if (version === usersVersion) renderUsers(data);
}
async function loadOverview() { renderOverview(await billingApi('/admin/overview')); }

async function refresh() {
  const version = ++refreshVersion;
  $('adminStatus').textContent = '正在检查管理权限…';
  $('adminRefresh').disabled = true;
  try {
    const result = await billingApi('/admin/session');
    if (version !== refreshVersion) return;
    access = result;
  } catch (error) {
    if (version !== refreshVersion) return;
    access = null;
    $('adminWorkspace').hidden = true;
    $('adminLogin').hidden = false;
    $('adminStatus').textContent = error.status === 401 ? '请登录指定管理员账号，或使用网站所有者账号进入。' : message(error);
    $('adminSignin').hidden = document.documentElement.dataset.platformLogin === 'false' || ![401, 403].includes(error.status);
    $('adminRefresh').disabled = false;
    return;
  }
  $('adminLogin').hidden = true;
  $('adminSignin').hidden = true;
  $('adminWorkspace').hidden = false;
  $('adminRole').textContent = access.role === 'owner' ? '站点所有者管理员' : '账号管理员';
  $('adminLogout').hidden = access.role === 'owner';
  $('adminStatus').textContent = '管理权限已验证，正在加载账户与建议…';
  const params = new URLSearchParams({ offset: String(offset), filter: userFilter });
  if (search) params.set('q', search);
  const results = await Promise.allSettled([
    billingApi('/admin/overview'),
    billingApi('/admin/users?' + params.toString()),
    billingApi('/admin/suggestions'),
  ]);
  if (version !== refreshVersion) return;
  const renderers = [renderOverview, renderUsers, renderSuggestions];
  const failures = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === 'rejected') failures.push(message(result.reason));
    else try { renderers[i](result.value); } catch (error) { failures.push(message(error)); }
  }
  $('adminStatus').textContent = failures.length
    ? `管理权限已验证，部分数据加载失败：${[...new Set(failures)].join(' ')} 点击“重新检查”可重试。`
    : '管理后台已连接。站点所有付款、充值、套餐功能均已关闭，用户可免费、无限次导出。';
  $('adminRefresh').disabled = false;
  if (location.hash === '#suggestions') $('suggestionsSection')?.scrollIntoView({ block: 'start' });
}

function start() {
  $('adminLogin').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('adminAccountSubmit');
    button.disabled = true;
    $('adminStatus').textContent = '正在登录管理员账号…';
    try {
      await billingApi('/login', { username: $('adminUsername').value.trim(), password: $('adminPassword').value });
      $('adminPassword').value = '';
      await refresh();
    } catch (error) {
      $('adminStatus').textContent = message(error);
    } finally {
      button.disabled = false;
    }
  });
  $('adminRefresh').addEventListener('click', refresh);
  $('adminRetry').addEventListener('click', event => { event.preventDefault(); refresh(); });
  $('adminLogout').addEventListener('click', async () => {
    try { await billingApi('/logout', {}); location.reload(); }
    catch (error) { $('adminStatus').textContent = message(error); }
  });
  $('adminSearchForm').addEventListener('submit', async event => {
    event.preventDefault();
    search = $('adminSearch').value.trim();
    offset = 0;
    try { await loadUsers(); } catch (error) { $('adminStatus').textContent = message(error); }
  });
  $('adminPrev').addEventListener('click', async () => {
    offset = Math.max(0, offset - 25);
    try { await loadUsers(); } catch (error) { $('adminStatus').textContent = message(error); }
  });
  $('adminNext').addEventListener('click', async () => {
    if (nextOffset === null) return;
    offset = nextOffset;
    try { await loadUsers(); } catch (error) { $('adminStatus').textContent = message(error); }
  });
  $('adminRefreshUsers').addEventListener('click', async () => {
    try { await Promise.all([loadUsers(), loadOverview()]); } catch (error) { $('adminStatus').textContent = message(error); }
  });
  $('adminRefreshSuggestions')?.addEventListener('click', loadSuggestions);
  $('adminFilterPills')?.addEventListener('click', async event => {
    const btn = event.target.closest('[data-admin-filter]');
    if (!btn) return;
    userFilter = btn.dataset.adminFilter;
    offset = 0;
    $('adminFilterPills').querySelectorAll('[data-admin-filter]').forEach(b => b.classList.toggle('selected', b === btn));
    try { await loadUsers(); } catch (error) { $('adminStatus').textContent = message(error); }
  });
  refresh();
}

try {
  start();
} catch (error) {
  $('adminStatus').textContent = '管理页面未能启动，请点击“重新检查”重新加载。';
  $('adminLogin').hidden = false;
  console.error('Admin page initialization failed', error);
}
