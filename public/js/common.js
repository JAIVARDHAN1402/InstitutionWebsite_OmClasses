// Shared helpers for the admin and student portals.
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FACULTY = ['Manoj Singh', 'Nisha Singh'];
const PROGRAMS = { school: 'School', foundation: 'Foundation', jee: 'IIT JEE', neet: 'NEET' };

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(s.length <= 10 ? s + 'T00:00:00' : s.replace(' ', 'T') + 'Z');
  return isNaN(d) ? esc(s) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function getUser() { return JSON.parse(localStorage.getItem('om_user') || 'null'); }
function logout() {
  localStorage.removeItem('om_token');
  localStorage.removeItem('om_user');
  location.href = '/login';
}
function requireLogin(role) {
  const u = getUser();
  if (!u || !localStorage.getItem('om_token') || u.role !== role) { logout(); return null; }
  return u;
}

// Loading feedback: a thin bar at the top of the page while any request is
// running, and the button that started the request shows a spinner and
// ignores extra clicks until the answer comes back.
let pendingRequests = 0;
function setLoading(delta) {
  pendingRequests = Math.max(0, pendingRequests + delta);
  let bar = document.getElementById('loadBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'loadBar'; document.body.appendChild(bar); }
  bar.classList.toggle('on', pendingRequests > 0);
}

async function api(path, { method = 'GET', body } = {}) {
  const active = document.activeElement;
  const btn = active && active.tagName === 'BUTTON' && !active.disabled ? active : null;
  if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  setLoading(1);
  try {
    const res = await fetch('/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('om_token') },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (res.status === 401 || data.code === 'PASSWORD_CHANGE_REQUIRED') { logout(); throw new Error('Please log in again.'); }
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  } finally {
    setLoading(-1);
    if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
  }
}

/** Uploads one file as the raw request body (the server checks its type and size). */
async function uploadFile(path, file) {
  if (file.size > 4 * 1024 * 1024) throw new Error('The file is too large. The limit is 4 MB.');
  setLoading(1);
  try {
    const res = await fetch('/api' + path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), Authorization: 'Bearer ' + localStorage.getItem('om_token') },
      body: file,
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (res.status === 401) { logout(); throw new Error('Please log in again.'); }
    if (!res.ok) throw new Error(res.status === 413 ? 'The file is too large. The limit is 4 MB.' : data.error || 'Upload failed.');
    return data;
  } finally { setLoading(-1); }
}

/** Downloads a file from the API (needs the login token, so a plain link would not work). */
async function downloadFile(path, fileName) {
  setLoading(1);
  try {
    const res = await fetch('/api' + path, { headers: { Authorization: 'Bearer ' + localStorage.getItem('om_token') } });
    if (res.status === 401) { logout(); throw new Error('Please log in again.'); }
    if (!res.ok) { let d = {}; try { d = await res.json(); } catch { /* not json */ } throw new Error(d.error || 'Download failed.'); }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a'); a.href = url; a.download = fileName || 'notes'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } finally { setLoading(-1); }
}
const fileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

function toast(message, type = 'success') {
  let wrap = $('.toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = message;
  wrap.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

/**
 * Opens a modal. `body` is HTML. `onSubmit(form)` may return false to keep it open.
 * Returns a close() function.
 */
function modal({ title, body, submitText = 'Save', onSubmit, onClose, wide = false, hideFooter = false }) {
  const el = document.createElement('div');
  el.className = 'modal-backdrop';
  el.innerHTML = `<form class="modal" style="${wide ? 'width:min(900px,100%)' : ''}" novalidate>
      <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="x-btn" aria-label="Close">×</button></div>
      <div class="modal-body"><div class="modal-msg"></div>${body}</div>
      ${hideFooter ? '' : `<div class="modal-foot"><button type="button" class="btn ghost cancel">Cancel</button><button class="btn" type="submit">${esc(submitText)}</button></div>`}
    </form>`;
  const close = () => { if (!el.isConnected) return; el.remove(); if (onClose) onClose(); };
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  $('.x-btn', el).onclick = close;
  const cancel = $('.cancel', el); if (cancel) cancel.onclick = close;
  const form = $('form', el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return close();
    const btn = $('button[type=submit]', form); if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    try {
      const keep = await onSubmit(form);
      if (keep !== false) close();
    } catch (err) {
      $('.modal-msg', el).innerHTML = `<div class="alert error">${esc(err.message)}</div>`;
    } finally { if (btn) { btn.disabled = false; btn.classList.remove('busy'); } }
  });
  document.body.appendChild(el);
  const first = $('input:not([type=hidden]),select,textarea', el); if (first) first.focus();
  return close;
}

function confirmBox(message, okText = 'Delete') {
  return new Promise((resolve) => {
    let ok = false;
    modal({
      title: 'Please confirm', body: `<p>${esc(message)}</p>`, submitText: okText,
      onSubmit: () => { ok = true; },
      onClose: () => resolve(ok),
    });
  });
}

function formData(form) {
  const o = {};
  for (const [k, v] of new FormData(form)) o[k] = typeof v === 'string' ? v.trim() : v;
  $$('input[type=checkbox]', form).forEach((c) => { if (c.name) o[c.name] = c.checked; });
  return o;
}

function options(list, selected, { value = 'id', label = 'name', blank } = {}) {
  return (blank !== undefined ? `<option value="">${esc(blank)}</option>` : '') +
    list.map((x) => `<option value="${esc(x[value])}" ${String(x[value]) === String(selected ?? '') ? 'selected' : ''}>${esc(x[label])}</option>`).join('');
}

/** Builds the sidebar and runs hash-based routing between pages. */
function startApp({ pages, user, subtitle }) {
  const nav = $('#sideNav');
  nav.innerHTML = Object.entries(pages).map(([key, p]) => `<a href="#${key}" data-page="${key}"><span class="ico">${p.icon}</span>${esc(p.title)}</a>`).join('');
  $('#sideUser').innerHTML = `<div><b>${esc(user.name)}</b></div><div class="muted">${esc(subtitle)}</div>
    <button class="btn ghost sm" style="margin-top:.7rem;width:100%" id="logoutBtn">Logout</button>`;
  $('#logoutBtn').onclick = logout;
  $('#menuBtn').onclick = () => $('.sidebar').classList.toggle('open');

  async function route() {
    const key = location.hash.slice(1) || Object.keys(pages)[0];
    const page = pages[key] || pages[Object.keys(pages)[0]];
    $$('#sideNav a').forEach((a) => a.classList.toggle('active', a.dataset.page === key));
    $('.sidebar').classList.remove('open');
    $('#pageTitle').textContent = page.title;
    $('#pageActions').innerHTML = '';
    const view = $('#view');
    view.innerHTML = '<div class="empty">Loading…</div>';
    try { await page.render(view); } catch (err) { view.innerHTML = `<div class="alert error">${esc(err.message)}</div>`; }
  }
  window.addEventListener('hashchange', route);
  window.rerender = route;
  route();
}

function openChangePassword() {
  modal({
    title: 'Change password',
    body: `<div class="field"><label>Current password</label><input type="password" name="current" required autocomplete="current-password"></div>
           <div class="field"><label>New password (min 8 characters; admin: 10 with letters &amp; numbers)</label><input type="password" name="next" required minlength="8" autocomplete="new-password"></div>
           <div class="field"><label>Confirm new password</label><input type="password" name="confirm" required autocomplete="new-password"></div>`,
    onSubmit: async (f) => {
      const d = formData(f);
      if (d.next !== d.confirm) throw new Error('New passwords do not match.');
      const r = await api('/auth/change-password', { method: 'POST', body: d });
      if (r.token) localStorage.setItem('om_token', r.token); // other devices are logged out
      toast('Password changed. Other devices have been logged out.');
    },
  });
}
