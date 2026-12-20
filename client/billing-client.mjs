export async function contentHash(text) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text).replace(/\r\n?/g, '\n').trimEnd()))),
    n => n.toString(16).padStart(2, '0'),
  ).join('');
}

export async function billingApi(path, value, { timeoutMs = 0, headers: extraHeaders = {}, signal: externalSignal = null, keepalive = false } = {}) {
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  if (externalSignal && controller) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const activeSignal = controller ? controller.signal : externalSignal;
  try {
    const response = await fetch(new URL('/api/billing' + path, location.href), {
      method: value === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive,
      headers: { ...(value === undefined ? {} : { 'content-type': 'application/json' }), ...extraHeaders },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
      ...(activeSignal ? { signal: activeSignal } : {}),
    });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (activeSignal?.aborted) throw error;
      throw new Error('账号服务返回了无效响应，请稍后重试。');
    }
    if (!response.ok) {
      const error = new Error(data?.error || '账号服务暂时不可用。');
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (controller?.signal.aborted && !externalSignal?.aborted) {
      const timedOut = new Error('请求超时，请检查网络后重试。');
      timedOut.status = 408;
      throw timedOut;
    }
    throw error;
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

const escape = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/**
 * 可选账号 + 建议箱。
 *
 * 纸间已经取消所有付款功能：编辑、排版、导出都不需要账号、不需要付费，也不限次数。
 * 账号只用于免费的 AI 图片识别、建议记录和管理员功能。
 */
export function createBilling({ open, close, toast, onChange = () => {} }) {
  let state = { username: null, isAdmin: false, adminRole: null, hasSession: false };
  let view = 0;
  const $ = id => document.getElementById(id);

  const update = data => {
    state = { ...state, ...data };
    onChange(state);
    return state;
  };
  const cleanup = () => { view++; };
  const mount = (html, modalKind = 'account') => {
    cleanup();
    open(html, cleanup, modalKind);
    return view;
  };

  async function refresh(create = false) {
    let next = await billingApi('/session');
    if (create && !next.hasSession) next = await billingApi('/session', {});
    return update(next);
  }

  async function logout() {
    try {
      await billingApi('/logout', {});
      update({ username: null, isAdmin: false, adminRole: null, hasSession: false });
      toast('已退出当前账号。');
    } catch (error) {
      toast(error.message, true);
    }
  }

  async function showAuth(mode = 'login', afterAuth = close) {
    const registering = mode === 'register';
    if (registering && state.username) {
      toast('当前已经登录账号。', true);
      return;
    }
    mount(`<h2 id="modalTitle">${registering ? '注册纸间账号' : '登录纸间账号'}</h2>
      <p class="modal-note">账号完全免费。登录只用于 AI 图片识别、建议记录和管理员功能；不登录也可以直接编辑、排版和导出，导出不限次数。</p>
      <form id="accountForm">
        <label class="modal-field">账号<input id="accountUsername" autocomplete="username" required minlength="3" maxlength="48" placeholder="3–24 位手机号、中文、字母、数字或下划线"></label>
        <label class="modal-field">密码<input id="accountPassword" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" required minlength="8" maxlength="144" placeholder="8–72 个字符"></label>
        ${registering ? '<label class="modal-field">确认密码<input id="accountPasswordConfirm" type="password" autocomplete="new-password" required minlength="8" maxlength="144" placeholder="再次输入密码"></label>' : ''}
        <p class="modal-note">密码采用单向加盐加密存储，请妥善保管。本站不会向你收取任何费用。</p>
        <button id="submitAccount" class="button primary full-width">${registering ? '免费注册' : '登录账号'}</button>
      </form>
      <button id="switchAccountMode" class="text-button full-width">${registering ? '已有账号？点此登录' : '还没有账号？点此免费注册'}</button>
      <button id="backToPlans" class="text-button full-width">${afterAuth === close ? '返回手写工作台' : '返回账号页'}</button>`);

    $('switchAccountMode').addEventListener('click', () => showAuth(registering ? 'login' : 'register', afterAuth));
    $('backToPlans').addEventListener('click', () => afterAuth === close ? close() : afterAuth());
    $('accountForm').addEventListener('submit', async event => {
      event.preventDefault();
      const username = $('accountUsername').value.trim().normalize('NFKC').toLowerCase().normalize('NFC');
      const password = $('accountPassword').value;
      if (Array.from(username).length < 3 || Array.from(username).length > 24 || !/^[\p{L}\p{N}_]+$/u.test(username)) {
        toast('账号需为 3–24 位中文、字母、数字或下划线。', true);
        return;
      }
      if (Array.from(password).length < 8 || Array.from(password).length > 72) {
        toast('密码需为 8–72 个字符。', true);
        return;
      }
      if (registering && password !== $('accountPasswordConfirm').value) {
        toast('两次输入的密码不一致。', true);
        return;
      }
      const button = $('submitAccount');
      button.disabled = true;
      try {
        // 注册需要先有一个匿名会话；这是账号系统自己的前置条件，与付款无关。
        if (registering && !state.hasSession) await refresh(true);
        const result = await billingApi(registering ? '/register' : '/login', { username, password });
        update(result);
        await refresh();
        toast(registering ? '注册成功！现在可以使用免费的 AI 识别了。' : result.isAdmin ? `管理员 ${result.username} 登录成功。` : `欢迎回来，${result.username}！`);
        if (afterAuth) await afterAuth();
      } catch (error) {
        toast(error.message, true);
        if (button.isConnected) button.disabled = false;
      }
    });
  }

  async function showPlans() {
    try { await refresh(); } catch (error) { toast(error.message, true); return; }
    const logged = Boolean(state.username);
    mount(`<h2 id="modalTitle">纸间账号</h2>
      <p class="modal-note"><strong>纸间现在已经完全免费。</strong>编辑、排版、导出都不限次数，也不需要充值或购买套餐。</p>
      <p class="modal-note">账号是可选的，仅用于免费的 AI 图片识别、建议记录和管理员功能；不登录也能直接使用和导出。</p>
      ${logged
        ? `<div class="account-summary"><span>当前账号：<strong>${escape(state.username)}</strong></span><button id="accountLogout" class="text-button">退出登录</button></div>`
        : `<div class="account-actions"><button id="accountLogin" class="button primary full-width">登录</button><button id="accountRegister" class="button secondary full-width">免费注册</button></div>`}
      ${state.isAdmin ? '<a class="button secondary full-width account-admin-link" href="/admin" target="_blank" rel="noopener">进入管理后台</a>' : ''}
      <button id="continueEditing" class="button primary full-width">继续使用</button>
      <p class="modal-note">本站没有任何充值、套餐、订单或自动扣费。AI 识别由部署者配置的多模态 API 提供，每次调用产生费用由部署者承担。</p>`, 'account');

    $('accountLogin')?.addEventListener('click', () => showAuth('login', close));
    $('accountRegister')?.addEventListener('click', () => showAuth('register', close));
    $('accountLogout')?.addEventListener('click', async () => { await logout(); await showPlans(); });
    $('continueEditing').addEventListener('click', close);
  }

  function showSuggestionBox() {
    const currentView = mount(`<h2 id="modalTitle">纸间 · 建议箱</h2>
      <p class="modal-note">使用中遇到问题，或者有什么想增加的功能，都可以写在这里。管理员会在后台「建议箱」中查看。</p>
      <form id="suggestionForm">
        <label class="modal-field">建议内容
          <textarea id="suggestionContent" rows="6" maxlength="1200" required placeholder="写下你的建议……" style="width:100%;min-height:150px;padding:10px 12px;border:1px solid #d7ded0;border-radius:9px;background:#fff;color:#263b36;font:inherit;line-height:1.7;resize:vertical"></textarea>
        </label>
        <label class="modal-field">联系方式（选填）
          <input id="suggestionContact" maxlength="80" placeholder="微信号 / QQ / 邮箱，方便回复你">
        </label>
        <p class="modal-note">当前账号：<strong>${state.username ? escape(state.username) : '未登录（可匿名提交）'}</strong>。请不要填写密码、支付密钥等敏感信息。</p>
        <button id="submitSuggestion" class="button primary full-width" type="submit">发送建议</button>
      </form>
      <button id="suggestionClose" class="button secondary full-width" type="button">关闭</button>`);
    $('suggestionClose').addEventListener('click', close);
    $('suggestionForm').addEventListener('submit', async event => {
      event.preventDefault();
      const content = String($('suggestionContent').value || '').trim();
      if (Array.from(content).length < 2) {
        toast('请先写下你的建议内容。', true);
        $('suggestionContent').focus();
        return;
      }
      const button = $('submitSuggestion');
      button.disabled = true;
      button.textContent = '正在发送…';
      try {
        const result = await billingApi('/suggestions', { content, contact: String($('suggestionContact').value || '').trim(), page: location.pathname + location.search });
        if (view !== currentView) return;
        mount(`<h2 id="modalTitle">建议已收到</h2>
          <p class="modal-note">${escape(result.message || '感谢你的反馈！')}</p>
          <p class="modal-note">管理员会在后台查看你的建议。如果留了联系方式，可能会联系你。</p>
          <button id="suggestionAnother" class="button primary full-width" type="button">再写一条</button>
          <button id="suggestionClose" class="button secondary full-width" type="button">关闭</button>`);
        $('suggestionAnother').addEventListener('click', showSuggestionBox);
        $('suggestionClose').addEventListener('click', close);
      } catch (error) {
        toast(error.message || '发送失败，请稍后再试。', true);
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = '发送建议';
        }
      }
    });
  }

  // Kept for callers that only need to know the page is usable: no payment, no export limit.
  async function ensure() { return true; }
  async function consume() { return { free: true, charged: false }; }

  return { refresh, showPlans, showAuth, showSuggestionBox, logout, ensure, consume, getState: () => state, close: cleanup };
}
