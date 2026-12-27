document.querySelector('.menu-toggle')?.addEventListener('click', () => document.querySelector('.nav').classList.toggle('open'));

document.getElementById('yr').textContent = new Date().getFullYear();

// Fees come from the batches the admin manages, so they stay up to date.
fetch('/api/public/programs').then((r) => r.json()).then((batches) => {
  const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
  const per = (p) => (p === 'monthly' ? 'month' : 'year');
  document.querySelectorAll('[data-fee]').forEach((el) => {
    const list = batches.filter((b) => b.program === el.dataset.fee && b.annual_fee > 0);
    if (!list.length) return;
    const byClass = new Map();
    list.forEach((b) => { if (!byClass.has(b.class_level)) byClass.set(b.class_level, b); });
    const items = [...byClass.values()].sort((a, b) => a.class_level - b.class_level);
    const same = items.every((b) => b.annual_fee === items[0].annual_fee && b.fee_period === items[0].fee_period);
    el.innerHTML = '';
    const label = document.createElement('span'); label.className = 'fee-label'; label.textContent = 'Fees';
    el.appendChild(label);
    if (same) {
      const v = document.createElement('b'); v.textContent = `${inr(items[0].annual_fee)} / ${per(items[0].fee_period)}`;
      el.appendChild(v);
    } else {
      const samePeriod = items.every((b) => b.fee_period === items[0].fee_period);
      items.forEach((b) => {
        const row = document.createElement('div');
        row.innerHTML = '<span class="muted"></span> <b></b>';
        row.firstChild.textContent = `Class ${b.class_level}:`;
        row.lastChild.textContent = samePeriod ? inr(b.annual_fee) : `${inr(b.annual_fee)} / ${per(b.fee_period)}`;
        el.appendChild(row);
      });
      if (samePeriod) {
        const note = document.createElement('div'); note.className = 'muted'; note.style.fontSize = '.8rem';
        note.textContent = `per ${per(items[0].fee_period)}`;
        el.appendChild(note);
      }
    }
    el.classList.remove('hidden');
  });
}).catch(() => {});
document.querySelectorAll('.nav a').forEach((a) => a.addEventListener('click', () => document.querySelector('.nav').classList.remove('open')));
const form = document.getElementById('enquiryForm');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('enqMsg');
  const btn = form.querySelector('button');
  btn.disabled = true; btn.classList.add('busy');
  try {
    const res = await fetch('/api/public/enquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    msg.innerHTML = '<div class="alert success">Thank you! We will contact you soon.</div>';
    form.reset();
  } catch (err) {
    msg.innerHTML = '';
    const d = document.createElement('div'); d.className = 'alert error'; d.textContent = err.message || 'Could not send. Try again.'; msg.appendChild(d);
  } finally { btn.disabled = false; btn.classList.remove('busy'); }
});
