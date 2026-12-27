let role = 'student';
const btn = document.getElementById('submitBtn');
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('active'));
  b.classList.add('active'); role = b.dataset.role;
  btn.textContent = 'Login as ' + (role === 'admin' ? 'Admin' : 'Student');
}));

// Demo credentials (turned off with SHOW_DEMO_LOGINS=false in .env).
fetch('/api/config').then((r) => r.json()).then(({ demoLogins = [] }) => {
  if (!demoLogins.length) return;
  const list = document.getElementById('demoList');
  demoLogins.forEach((d) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'btn dark sm';
    row.style.cssText = 'width:100%;justify-content:space-between;margin-bottom:.4rem;font-weight:500';
    const left = document.createElement('b'); left.textContent = d.label;
    const right = document.createElement('span'); right.className = 'muted'; right.textContent = `${d.username} / ${d.password}`;
    row.append(left, right);
    row.onclick = () => {
      document.querySelector(`.tabs button[data-role="${d.role}"]`).click();
      document.querySelector('[name=username]').value = d.username;
      document.querySelector('[name=password]').value = d.password;
    };
    list.appendChild(row);
  });
  document.getElementById('demoLogins').classList.remove('hidden');
}).catch(() => {});

// Already logged in? Go straight to the portal.
const saved = JSON.parse(localStorage.getItem('om_user') || 'null');
if (saved && localStorage.getItem('om_token')) location.href = saved.role === 'admin' ? '/admin' : '/student';

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  msg.innerHTML = ''; btn.disabled = true; btn.classList.add('busy');
  try {
    const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (data.user.role !== role) throw new Error(`This is a${data.user.role === 'admin' ? 'n admin' : ' student'} account. Use the ${data.user.role === 'admin' ? 'Admin' : 'Student'} tab.`);
    if (data.mustChangePassword) return showChangePassword(data, new FormData(e.target).get('password'));
    finishLogin(data.token, data.user);
  } catch (err) {
    const d = document.createElement('div'); d.className = 'alert error'; d.textContent = err.message || 'Login failed.'; msg.appendChild(d);
  } finally { btn.disabled = false; btn.classList.remove('busy'); }
});

function finishLogin(token, user) {
  localStorage.setItem('om_token', token);
  localStorage.setItem('om_user', JSON.stringify(user));
  location.href = user.role === 'admin' ? '/admin' : '/student';
}

// The account still uses a default / published password: it must be replaced before continuing.
function showChangePassword(data, currentPassword) {
  const old = document.getElementById('loginForm');
  const form = old.cloneNode(false); // drops the login submit handler
  old.replaceWith(form);
  document.querySelector('.tabs').classList.add('hidden');
  document.getElementById('demoLogins').classList.add('hidden');
  const min = data.user.role === 'admin' ? 10 : 8;
  form.innerHTML = `
    <div class="alert info">For your security, please set a new password before continuing.</div>
    <div class="cp-msg"></div>
    <div class="field"><label>New password (at least ${min} characters${data.user.role === 'admin' ? ', letters and numbers' : ''})</label>
      <input name="next" type="password" autocomplete="new-password" required minlength="${min}" /></div>
    <div class="field"><label>Confirm new password</label><input name="confirm" type="password" autocomplete="new-password" required /></div>
    <button class="btn" style="width:100%" type="submit">Save new password &amp; continue</button>`;
  form.querySelector('[name=next]').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.cp-msg'); msg.innerHTML = '';
    const f = Object.fromEntries(new FormData(form));
    const sb = form.querySelector('button[type=submit]');
    if (sb.disabled) return;
    sb.disabled = true; sb.classList.add('busy');
    try {
      if (f.next !== f.confirm) throw new Error('The two passwords do not match.');
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.token },
        body: JSON.stringify({ current: currentPassword, next: f.next }),
      });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error || 'Could not change the password.');
      finishLogin(r.token, data.user);
    } catch (err) {
      const d = document.createElement('div'); d.className = 'alert error'; d.textContent = err.message; msg.appendChild(d);
      sb.disabled = false; sb.classList.remove('busy');
    }
  });
}
