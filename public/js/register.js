const PROGRAMS = { school: 'School Program', foundation: 'IIT JEE Foundation', jee: 'IIT JEE Preparation', neet: 'NEET Preparation' };
const sel = document.getElementById('batchSel');
fetch('/api/public/programs').then((r) => r.json()).then((list) => {
  sel.innerHTML = '<option value="">Choose your class / program</option>';
  for (const [key, label] of Object.entries(PROGRAMS)) {
    const items = list.filter((b) => b.program === key);
    if (!items.length) continue;
    const g = document.createElement('optgroup');
    g.label = label;
    items.forEach((b) => { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; g.appendChild(o); });
    sel.appendChild(g);
  }
}).catch(() => { sel.innerHTML = '<option value="">Could not load. Refresh the page.</option>'; });

const form = document.getElementById('regForm');
const showError = (text) => {
  const msg = document.getElementById('msg');
  msg.innerHTML = '';
  const d = document.createElement('div'); d.className = 'alert error'; d.textContent = text; msg.appendChild(d);
  msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
};
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (!data.name.trim() || !data.phone.trim() || !data.batch_id || !data.password) return showError('Please fill all fields marked *.');
  if (data.password !== data.confirm) return showError('Passwords do not match.');
  delete data.confirm;
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true; btn.classList.add('busy');
  try {
    const res = await fetch('/api/public/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    document.getElementById('newUser').textContent = out.username;
    form.classList.add('hidden');
    document.getElementById('done').classList.remove('hidden');
  } catch (err) { showError(err.message || 'Registration failed. Please try again.'); }
  finally { btn.disabled = false; btn.classList.remove('busy'); }
});
