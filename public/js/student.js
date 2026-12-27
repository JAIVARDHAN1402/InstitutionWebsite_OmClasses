const me = requireLogin('student');

function ring(p, label) {
  return `<div style="text-align:center"><div class="ring" style="--p:${p}"><div>${p}%</div></div><div class="muted" style="margin-top:.5rem;font-size:.85rem">${esc(label)}</div></div>`;
}

function extraList(list) {
  return list.map((e) => `<div class="tt-slot extra"><span class="t">${fmtDate(e.date)} · ${DAYS[new Date(e.date + 'T00:00:00').getDay() || 7]} · ${fmtTime(e.start_time)} – ${fmtTime(e.end_time)}</span>
    <b>${esc(e.subject || e.note || 'Class')} <span class="tag ongoing">Extra</span></b>
    <div class="meta">${esc(e.teacher)}${e.room ? ' · ' + esc(e.room) : ''}</div>${e.subject && e.note ? `<div class="meta">${esc(e.note)}</div>` : ''}</div>`).join('');
}

// =============== Dashboard ===============
async function renderDashboard(view) {
  const d = await api('/student/dashboard');
  const m = d.me;
  const classPct = pct(d.syllabus.classDone, d.syllabus.total);
  const myPct = pct(d.syllabus.myDone, d.syllabus.total);
  const attPct = pct(d.attendance.present, d.attendance.total);
  view.innerHTML = `
    <div class="panel" style="background:linear-gradient(120deg,rgba(225,29,46,.22),var(--surface) 60%)">
      <h2 style="margin:0">Welcome, ${esc(m.name.split(' ')[0])} 👋</h2>
      <p class="muted" style="margin:.3rem 0 0">${m.batch_name ? `${esc(m.batch_name)} · <span class="tag ${m.program}">${PROGRAMS[m.program]}</span> · Roll ${esc(m.roll_no) || '—'}` : 'You are not assigned to a batch yet. Please contact the office.'}</p>
    </div>
    <div class="stats">
      <div class="stat-card"><div class="label">Class syllabus done</div><div class="value">${classPct}%</div><div class="sub">${d.syllabus.classDone} of ${d.syllabus.total} chapters</div></div>
      <div class="stat-card"><div class="label">My revision progress</div><div class="value">${myPct}%</div><div class="sub">${d.syllabus.myDone} chapters ticked by you</div></div>
      <div class="stat-card"><div class="label">Attendance</div><div class="value">${d.attendance.total ? attPct + '%' : '—'}</div><div class="sub">${d.attendance.present} of ${d.attendance.total} days</div></div>
      <div class="stat-card"><div class="label">Fees due</div><div class="value ${d.fees.due ? 'red' : ''}">${rupees(d.fees.due)}</div>
        <div class="sub">${d.fees.n ? `Next due ${fmtDate(d.fees.next_due)} · <a href="#fees">Pay now →</a>` : d.fees.total ? 'All clear 🎉' : 'No fees assigned yet'}</div></div>
    </div>
    <div class="two-col">
      <div>
        <div class="panel"><div class="panel-head"><h3>Today's classes</h3><a href="#timetable" class="btn ghost sm">Full timetable</a></div>
          ${d.todayClasses.map((c) => `<div class="tt-slot ${c.extra ? 'extra' : ''}"><span class="t">${fmtTime(c.start_time)} – ${fmtTime(c.end_time)}</span>
            <b>${esc(c.subject || c.note || 'Class')}${c.extra ? ' <span class="tag ongoing">Extra</span>' : ''}</b><div class="meta">${esc(c.teacher)}${c.room ? ' · ' + esc(c.room) : ''}</div></div>`).join('') || '<div class="empty">No classes today.</div>'}
        </div>
        ${d.upcomingExtra.length ? `<div class="panel"><div class="panel-head"><h3>Upcoming extra classes</h3></div>${extraList(d.upcomingExtra)}</div>` : ''}
        <div class="panel"><div class="panel-head"><h3>Currently being taught</h3><a href="#syllabus" class="btn ghost sm">Syllabus</a></div>
          ${d.syllabus.ongoing.map((s) => `<div class="list-item"><span class="tag ongoing">${esc(s.subject)}</span> <b>${esc(s.chapter)}</b></div>`).join('') || '<div class="empty">Nothing marked as ongoing.</div>'}
        </div>
      </div>
      <div class="panel"><div class="panel-head"><h3>Announcements</h3><a href="#announcements" class="btn ghost sm">All</a></div>
        ${d.announcements.map((a) => `<div class="list-item"><b>${esc(a.title)}</b><div style="white-space:pre-wrap">${esc(a.body)}</div><div class="date">${fmtDate(a.created_at)}</div></div>`).join('') || '<div class="empty">No announcements.</div>'}
      </div>
    </div>`;
}

// =============== Syllabus ===============
async function renderSyllabus(view) {
  const rows = await api('/student/syllabus');
  if (!rows.length) { view.innerHTML = '<div class="panel empty">Your teachers have not added the syllabus for your batch yet. It will appear here once they do.</div>'; return; }
  const draw = () => {
    const bySub = {};
    rows.forEach((r) => (bySub[r.subject] ||= []).push(r));
    const classDone = rows.filter((r) => r.status === 'completed').length;
    const myDone = rows.filter((r) => r.my_done).length;
    view.innerHTML = `
      <div class="panel"><div class="two-col" style="align-items:center">
        <div style="display:flex;gap:2rem;justify-content:center;flex-wrap:wrap">${ring(pct(classDone, rows.length), 'Taught in class')}${ring(pct(myDone, rows.length), 'My progress')}</div>
        <div>${Object.entries(bySub).map(([sub, list]) => {
          const c = list.filter((r) => r.status === 'completed').length; const mine = list.filter((r) => r.my_done).length;
          return `<div style="margin-bottom:.9rem"><div style="display:flex;justify-content:space-between"><b>${esc(sub)}</b><span class="muted" style="font-size:.85rem">Class ${pct(c, list.length)}% · Me ${pct(mine, list.length)}%</span></div>
            <div class="progress" style="margin:.35rem 0 .25rem"><span style="width:${pct(c, list.length)}%"></span></div>
            <div class="progress green"><span style="width:${pct(mine, list.length)}%"></span></div></div>`;
        }).join('')}
        <p class="muted" style="font-size:.8rem;margin:0">Red bar: taught in class · Green bar: chapters you have marked as revised</p></div>
      </div></div>
      ${Object.entries(bySub).map(([sub, list]) => `<div class="panel subject-block"><h4>${esc(sub)} <span class="muted" style="font-size:.85rem;font-weight:400">${list.length} chapters</span></h4>
        ${list.map((r) => `<div class="chapter ${r.my_done ? 'done' : ''}">
          <input type="checkbox" data-id="${r.id}" ${r.my_done ? 'checked' : ''} title="Mark as revised by me">
          <div class="title"><span>${esc(r.chapter)}</span>${r.topic ? `<small>${esc(r.topic)}</small>` : ''}${r.notes ? `<small>📌 ${esc(r.notes)}</small>` : ''}</div>
          <div style="text-align:right">${`<span class="tag ${r.status}">${r.status}</span>`}
            <div class="muted" style="font-size:.75rem">${r.status === 'completed' ? 'Done ' + fmtDate(r.completed_date) : r.planned_date ? 'Planned ' + fmtDate(r.planned_date) : ''}</div></div>
        </div>`).join('')}</div>`).join('')}`;
    $$('input[data-id]', view).forEach((c) => c.onchange = async () => {
      c.disabled = true;
      try {
        const r = await api(`/student/syllabus/${c.dataset.id}/toggle`, { method: 'POST' });
        rows.find((x) => x.id == c.dataset.id).my_done = r.done ? 1 : 0;
        draw();
      } catch (e) { toast(e.message, 'error'); c.checked = !c.checked; c.disabled = false; }
    });
  };
  draw();
}

// =============== Timetable ===============
async function renderTimetable(view) {
  const [rows, extras] = await Promise.all([api('/student/timetable'), api('/student/extra-classes')]);
  actions('<button class="btn dark" id="printBtn">Print</button>');
  document.getElementById('printBtn')?.addEventListener('click', () => window.print());
  const todayDow = new Date().getDay() || 7;
  view.innerHTML = `<div class="panel"><div class="tt-grid">${DAYS.slice(1).map((d, i) => {
    const slots = rows.filter((r) => r.day === i + 1);
    return `<div class="tt-day ${todayDow === i + 1 ? 'today' : ''}"><h5>${d.slice(0, 3)}</h5>
      ${slots.map((s) => `<div class="tt-slot"><span class="t">${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}</span><b>${esc(s.subject || s.note || 'Class')}</b>
        <div class="meta">${esc(s.teacher)}${s.room ? ' · ' + esc(s.room) : ''}</div>${s.subject && s.note ? `<div class="meta">${esc(s.note)}</div>` : ''}</div>`).join('')
        || '<div class="muted" style="text-align:center;font-size:.8rem">—</div>'}</div>`;
  }).join('')}</div>${rows.length ? '' : '<div class="empty">Timetable not published yet.</div>'}</div>
    <div class="panel"><div class="panel-head"><h3>Upcoming extra classes</h3><span class="muted">One-time classes in addition to the weekly timetable</span></div>
      ${extraList(extras) || '<div class="empty">No extra classes scheduled.</div>'}</div>`;
}
function actions(html) { $('#pageActions').innerHTML = html; }

// =============== Attendance ===============
async function renderAttendance(view) {
  const rows = await api('/student/attendance');
  const c = { P: 0, A: 0, L: 0 }; rows.forEach((r) => c[r.status]++);
  view.innerHTML = `<div class="stats">
      <div class="stat-card"><div class="label">Attendance</div><div class="value">${rows.length ? pct(c.P + c.L, rows.length) + '%' : '—'}</div></div>
      <div class="stat-card"><div class="label">Present</div><div class="value">${c.P}</div></div>
      <div class="stat-card"><div class="label">Late</div><div class="value">${c.L}</div></div>
      <div class="stat-card"><div class="label">Absent</div><div class="value red">${c.A}</div></div></div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Day</th><th>Status</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${new Date(r.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}</td>
        <td><span class="tag ${r.status}">${{ P: 'Present', A: 'Absent', L: 'Late' }[r.status]}</span></td></tr>`).join('') || '<tr><td colspan="3" class="empty">No attendance recorded yet.</td></tr>'}
    </tbody></table></div></div>`;
}

// =============== Results ===============
async function renderResults(view) {
  const rows = await api('/student/results');
  const avg = rows.length ? Math.round(rows.reduce((a, r) => a + (r.marks / r.max_marks) * 100, 0) / rows.length) : 0;
  view.innerHTML = `<div class="stats">
      <div class="stat-card"><div class="label">Tests taken</div><div class="value">${rows.length}</div></div>
      <div class="stat-card"><div class="label">My average</div><div class="value">${rows.length ? avg + '%' : '—'}</div></div></div>
    <div class="panel"><div class="table-wrap"><table><thead><tr><th>Test</th><th>Subject</th><th>Date</th><th>My marks</th><th>%</th><th>Class avg</th><th>Highest</th><th>Remarks</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.subject) || 'All'}</td><td>${fmtDate(r.date)}</td>
        <td><b>${r.marks}</b> / ${r.max_marks}</td><td>${pct(r.marks, r.max_marks)}%</td><td>${r.class_avg ?? '—'}</td><td>${r.top_marks ?? '—'}</td><td>${esc(r.remarks) || '—'}</td></tr>`).join('')
        || '<tr><td colspan="8" class="empty">No results yet.</td></tr>'}
    </tbody></table></div></div>`;
}

// =============== Fees ===============
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ([...document.scripts].some((s) => s.src === src)) return resolve();
    const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load the payment window. Check your internet connection.'));
    document.head.appendChild(s);
  });
}

async function payFee(fee) {
  const order = await api(`/student/fees/${fee.id}/order`, { method: 'POST' });
  if (order.mode === 'demo') {
    modal({
      title: 'Pay fee (demo mode)', submitText: `Pay ${rupees(fee.amount)}`,
      body: `<div class="alert info">Online payments are in <b>demo mode</b>: no real money is charged. The institute can enable real payments by adding Razorpay keys.</div>
        <p>${esc(fee.title)}</p><h2>${rupees(fee.amount)}</h2>`,
      onSubmit: async () => {
        const r = await api(`/student/fees/${fee.id}/demo-pay`, { method: 'POST' });
        toast(`Payment successful. Receipt ${r.receipt_no}`); rerender(); showReceipt(r.receipt_no);
      },
    });
    return;
  }
  await loadScript('https://checkout.razorpay.com/v1/checkout.js');
  const rzp = new window.Razorpay({
    key: order.key, order_id: order.order_id, amount: order.amount, currency: 'INR',
    name: 'Om Classes', description: order.title,
    prefill: { name: order.name, email: order.email || '', contact: order.phone || '' },
    theme: { color: '#e11d2e' },
    handler: async (resp) => {
      try {
        const r = await api(`/student/fees/${fee.id}/verify`, { method: 'POST', body: resp });
        toast(`Payment successful. Receipt ${r.receipt_no}`); rerender(); showReceipt(r.receipt_no);
      } catch (e) { toast(e.message, 'error'); }
    },
  });
  rzp.on('payment.failed', (r) => toast(r.error?.description || 'Payment failed.', 'error'));
  rzp.open();
}

async function showReceipt(no) {
  const { payment: p, student: s } = await api(`/student/receipt/${encodeURIComponent(no)}`);
  modal({
    title: 'Fee receipt', wide: true, submitText: 'Print / Save PDF',
    body: `<div class="receipt">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap">
        <div><h2 style="margin:0">ॐ Om Classes</h2><div style="color:#555">School · Foundation · IIT JEE · NEET</div></div>
        <div style="text-align:right"><b>Receipt No:</b> ${esc(p.receipt_no)}<br><b>Date:</b> ${fmtDate(p.paid_at)}</div>
      </div><hr style="border:0;border-top:1px solid #ddd;margin:1rem 0">
      <p><b>Student:</b> ${esc(s.name)} &nbsp; <b>Roll:</b> ${esc(s.roll_no) || '—'}<br><b>Batch:</b> ${esc(s.batch_name) || '—'}</p>
      <table><thead><tr><th>Description</th><th>Method</th><th>Reference</th><th style="text-align:right">Amount</th></tr></thead>
        <tbody><tr><td>${esc(p.fee_title) || 'Fee payment'}</td><td style="text-transform:uppercase">${esc(p.method)}</td><td>${esc(p.txn_id) || '—'}</td><td style="text-align:right"><b>${rupees(p.amount)}</b></td></tr></tbody></table>
      ${p.method === 'demo' ? '<p style="color:#b3121f"><b>DEMO receipt: no real payment was made.</b></p>' : ''}
      <p style="color:#555;font-size:.85rem;margin-top:1.5rem">This is a computer-generated receipt.</p></div>`,
    onSubmit: () => {
      document.body.classList.add('print-receipt');
      window.print();
      document.body.classList.remove('print-receipt');
      return false;
    },
  });
}

async function renderFees(view) {
  const d = await api('/student/fees');
  const t = today();
  const due = d.fees.filter((f) => f.status === 'due');
  const total = d.fees.reduce((a, f) => a + f.amount, 0);
  const paid = d.payments.reduce((a, p) => a + p.amount, 0);
  view.innerHTML = `<div class="stats">
      <div class="stat-card"><div class="label">Total fees</div><div class="value">${rupees(total)}</div></div>
      <div class="stat-card"><div class="label">Paid</div><div class="value">${rupees(paid)}</div></div>
      <div class="stat-card"><div class="label">Due</div><div class="value red">${rupees(due.reduce((a, f) => a + f.amount, 0))}</div></div></div>
    ${!d.razorpay && !d.demo ? '<div class="alert info">Online payment is not available right now. Please pay at the office.</div>' : ''}
    ${d.demo ? '<div class="alert info">Payments are in demo mode: no real money will be charged.</div>' : ''}
    <div class="panel"><div class="panel-head"><h3>Fee schedule</h3></div><div class="table-wrap"><table>
      <thead><tr><th>Fee</th><th>Amount</th><th>Due date</th><th>Status</th><th></th></tr></thead><tbody>
      ${d.fees.map((f) => {
        const overdue = f.status === 'due' && f.due_date && f.due_date < t;
        return `<tr><td><b>${esc(f.title)}</b></td><td>${rupees(f.amount)}</td><td>${fmtDate(f.due_date)}</td>
          <td><span class="tag ${overdue ? 'overdue' : f.status}">${overdue ? 'overdue' : f.status}</span></td>
          <td><div class="actions">${f.status === 'due' && (d.razorpay || d.demo) ? `<button class="btn sm" data-pay="${f.id}">Pay now</button>` : ''}
            ${f.receipt_no ? `<button class="btn dark sm" data-rc="${esc(f.receipt_no)}">Receipt</button>` : ''}</div></td></tr>`;
      }).join('') || '<tr><td colspan="5" class="empty">No fees assigned yet.</td></tr>'}</tbody></table></div></div>
    <div class="panel"><div class="panel-head"><h3>Payment history</h3></div><div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Receipt</th><th>Fee</th><th>Method</th><th>Amount</th><th></th></tr></thead><tbody>
      ${d.payments.map((p) => `<tr><td>${fmtDate(p.paid_at)}</td><td>${esc(p.receipt_no)}</td><td>${esc(p.fee_title) || '—'}</td><td style="text-transform:uppercase">${esc(p.method)}</td>
        <td><b>${rupees(p.amount)}</b></td><td><div class="actions"><button class="btn dark sm" data-rc="${esc(p.receipt_no)}">View</button></div></td></tr>`).join('')
        || '<tr><td colspan="6" class="empty">No payments yet.</td></tr>'}</tbody></table></div></div>`;
  $$('[data-pay]', view).forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await payFee(d.fees.find((f) => f.id == b.dataset.pay)); } catch (e) { toast(e.message, 'error'); } finally { b.disabled = false; }
  });
  $$('[data-rc]', view).forEach((b) => b.onclick = () => showReceipt(b.dataset.rc).catch((e) => toast(e.message, 'error')));
}

// =============== Announcements ===============
async function renderAnnouncements(view) {
  const rows = await api('/student/announcements');
  view.innerHTML = `<div class="panel">${rows.map((a) => `<div class="list-item"><b>${esc(a.title)}</b>
    <div style="white-space:pre-wrap;margin-top:.3rem">${esc(a.body)}</div><div class="date">${fmtDate(a.created_at)}</div></div>`).join('') || '<div class="empty">No announcements.</div>'}</div>`;
}

// =============== Profile ===============
async function renderProfile(view) {
  const m = await api('/student/me');
  const row = (k, v) => `<div class="list-item" style="display:flex;justify-content:space-between;gap:1rem"><span class="muted">${k}</span><b>${esc(v) || '—'}</b></div>`;
  view.innerHTML = `<div class="two-col"><div class="panel"><div class="panel-head"><h3>My details</h3></div>
      ${row('Name', m.name)}${row('Username', m.username)}${row('Batch', m.batch_name)}${row('Program', PROGRAMS[m.program])}${row('Session', m.session)}
      ${row('Roll no.', m.roll_no)}${row('Phone', m.phone)}${row('Email', m.email)}${row('Parent', m.parent_name)}${row('Parent phone', m.parent_phone)}
      ${row('Joined on', m.joined_on ? fmtDate(m.joined_on) : '')}
      <p class="muted" style="font-size:.85rem">To correct any details, please contact the office.</p></div>
    <div class="panel"><div class="panel-head"><h3>Security</h3></div><button class="btn dark" id="chPw">Change password</button></div></div>`;
  $('#chPw').onclick = openChangePassword;
}

if (me) {
  startApp({
    user: me, subtitle: 'Student',
    pages: {
      dashboard: { title: 'Dashboard', icon: '🏠', render: renderDashboard },
      syllabus: { title: 'My Syllabus', icon: '📚', render: renderSyllabus },
      timetable: { title: 'Timetable', icon: '🗓️', render: renderTimetable },
      attendance: { title: 'Attendance', icon: '✅', render: renderAttendance },
      results: { title: 'Test Results', icon: '📝', render: renderResults },
      fees: { title: 'Fees & Payments', icon: '💳', render: renderFees },
      announcements: { title: 'Announcements', icon: '📢', render: renderAnnouncements },
      profile: { title: 'Profile', icon: '👤', render: renderProfile },
    },
  });
}
