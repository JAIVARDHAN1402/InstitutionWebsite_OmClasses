const me = requireLogin('admin');
const state = { batches: [], subjects: [], batchId: localStorage.getItem('om_admin_batch') || '' };

async function loadRefs() {
  [state.batches, state.subjects] = await Promise.all([api('/admin/batches'), api('/admin/subjects')]);
  if (!state.batches.find((b) => String(b.id) === String(state.batchId))) state.batchId = state.batches[0]?.id || '';
}
function setBatch(id) { state.batchId = id; localStorage.setItem('om_admin_batch', id); }
function batchSelect(id = 'batchPick', { all = false } = {}) {
  return `<select id="${id}">${options(state.batches, all ? '' : state.batchId, { blank: all ? 'All batches' : undefined })}</select>`;
}
function actions(html) { $('#pageActions').innerHTML = html; }
const feeText = (b) => `${rupees(b.annual_fee)} <span class="muted">/ ${b.fee_period === 'monthly' ? 'month' : 'year'}</span>`;
const statusTag = (s) => `<span class="tag ${esc(s)}">${esc(s)}</span>`;

// =============== Dashboard ===============
async function renderDashboard(view) {
  const s = await api('/admin/stats');
  const prog = Object.fromEntries(s.byProgram.map((p) => [p.program, p.c]));
  view.innerHTML = `
    <div class="stats">
      <div class="stat-card"><div class="label">Active students</div><div class="value">${s.students}</div><div class="sub">School ${prog.school || 0} · Foundation ${prog.foundation || 0} · JEE ${prog.jee || 0} · NEET ${prog.neet || 0}</div></div>
      <div class="stat-card"><div class="label">Batches</div><div class="value">${s.batches}</div></div>
      <div class="stat-card"><div class="label">Collected this month</div><div class="value">${rupees(s.collectedMonth)}</div><div class="sub">Total ${rupees(s.collected)}</div></div>
      <div class="stat-card"><div class="label">Fees pending</div><div class="value red">${rupees(s.feesDue)}</div><div class="sub">${s.feesOverdue} overdue invoice(s)</div></div>
      <div class="stat-card"><div class="label">New registrations</div><div class="value ${s.pendingRegistrations ? 'red' : ''}">${s.pendingRegistrations}</div><div class="sub"><a href="#students">Review & approve →</a></div></div>
      <div class="stat-card"><div class="label">New enquiries</div><div class="value">${s.newEnquiries}</div><div class="sub"><a href="#enquiries">View enquiries →</a></div></div>
    </div>
    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h3>Syllabus completion by batch</h3><a href="#syllabus" class="btn ghost sm">Manage</a></div>
        ${s.syllabus.map((b) => `<div class="progress-row"><span class="name">${esc(b.name)}</span>
          <div class="progress"><span style="width:${pct(b.done, b.total)}%"></span></div>
          <span class="pct">${b.total ? pct(b.done, b.total) + '%' : '—'}</span></div>`).join('') || '<div class="empty">No batches yet.</div>'}
      </div>
      <div class="panel">
        <div class="panel-head"><h3>Recent payments</h3><a href="#fees" class="btn ghost sm">All fees</a></div>
        ${s.recentPayments.map((p) => `<div class="list-item" style="display:flex;justify-content:space-between;gap:1rem">
            <div><b>${esc(p.student)}</b><div class="date">${fmtDate(p.paid_at)} · ${esc(p.method)} · ${esc(p.receipt_no)}</div></div>
            <b>${rupees(p.amount)}</b></div>`).join('') || '<div class="empty">No payments yet.</div>'}
      </div>
    </div>`;
}

// =============== Batches ===============
function batchForm(b = {}) {
  return `<div class="field"><label>Batch name *</label><input name="name" value="${esc(b.name)}" required placeholder="e.g. Class 11 - IIT JEE (Morning)"></div>
    <div class="grid-2">
      <div class="field"><label>Program *</label><select name="program">
        ${['school', 'foundation', 'jee', 'neet'].map((p) => `<option value="${p}" ${b.program === p ? 'selected' : ''}>${PROGRAMS[p]}</option>`).join('')}</select></div>
      <div class="field"><label>Class *</label><select name="class_level">
        ${[6, 7, 8, 9, 10, 11, 12].map((c) => `<option ${Number(b.class_level) === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Session</label><input name="session" value="${esc(b.session)}" placeholder="2026-27"></div>
      <div class="field"><label>Fee (₹)</label><div style="display:flex;gap:.5rem"><input name="annual_fee" type="number" min="0" value="${esc(b.annual_fee ?? '')}">
        <select name="fee_period" style="width:auto"><option value="yearly">per year</option><option value="monthly" ${b.fee_period === 'monthly' ? 'selected' : ''}>per month</option></select></div></div>
    </div>
    <div class="field"><label>Description</label><textarea name="description">${esc(b.description)}</textarea></div>
    <p class="muted" style="font-size:.85rem">School: Class 6–12 · Foundation: Class 9–10 · IIT JEE: Class 11–12 · NEET: Class 11–12</p>`;
}
function editBatch(b) {
  modal({
    title: b ? 'Edit batch' : 'New batch', body: batchForm(b || {}),
    onSubmit: async (f) => {
      await api(b ? `/admin/batches/${b.id}` : '/admin/batches', { method: b ? 'PUT' : 'POST', body: formData(f) });
      toast(b ? 'Batch updated.' : 'Batch created.'); await loadRefs(); rerender();
    },
  });
}
async function renderBatches(view) {
  await loadRefs();
  actions('<button class="btn" id="addBatch">+ New batch</button>');
  $('#addBatch').onclick = () => editBatch(null);
  view.innerHTML = `<div class="panel"><div class="table-wrap"><table>
    <thead><tr><th>Batch</th><th>Program</th><th>Class</th><th>Session</th><th>Fee</th><th>Students</th><th>Content</th><th></th></tr></thead>
    <tbody>${state.batches.map((b) => `<tr>
      <td><b>${esc(b.name)}</b><div class="muted" style="font-size:.82rem">${esc(b.description)}</div></td>
      <td><span class="tag ${b.program}">${PROGRAMS[b.program]}</span></td><td>${b.class_level}</td><td>${esc(b.session) || '—'}</td>
      <td>${feeText(b)}</td><td>${b.students}</td>
      <td style="font-size:.82rem">${b.syllabus_count ? `${b.syllabus_count} chapters` : '<span class="tag due">No syllabus</span>'}<br>
        ${b.timetable_count ? `${b.timetable_count} classes / week` : '<span class="tag due">No timetable</span>'}</td>
      <td><div class="actions"><button class="btn dark sm" data-edit="${b.id}">Edit</button><button class="btn danger sm" data-del="${b.id}">Delete</button></div></td>
    </tr>`).join('') || '<tr><td colspan="8" class="empty">No batches yet.</td></tr>'}</tbody></table></div></div>`;
  $$('[data-edit]', view).forEach((x) => x.onclick = () => editBatch(state.batches.find((b) => b.id == x.dataset.edit)));
  $$('[data-del]', view).forEach((x) => x.onclick = async () => {
    if (!(await confirmBox('Delete this batch? Its syllabus, timetable, tests and attendance will also be deleted. Students stay but will have no batch.'))) return;
    await api(`/admin/batches/${x.dataset.del}`, { method: 'DELETE' }); toast('Batch deleted.'); rerender();
  });
}

// =============== Fee plans ===============
function feePlanOpts(batchId) {
  const b = state.batches.find((x) => String(x.id) === String(batchId));
  if (!b || !(b.annual_fee > 0)) return '<option value="none">No fee set for this batch (set it on the Batches page)</option>';
  const f = b.annual_fee;
  if (b.fee_period === 'monthly') {
    return `<option value="session">${rupees(f)} every month until March (end of session)</option>
      <option value="month">First month only (${rupees(f)})</option><option value="none">Don't create fees now</option>`;
  }
  return `<option value="full">Full fee ${rupees(f)} in 1 payment</option>
    <option value="two">2 installments of about ${rupees(Math.floor(f / 2))}</option>
    <option value="three">3 installments of about ${rupees(Math.floor(f / 3))}</option>
    <option value="none">Don't create fees now</option>`;
}
function feePlanField(batchId) {
  return `<div class="field"><label>Fees to create</label><select name="fee_plan" class="fee-plan">${feePlanOpts(batchId)}</select></div>`;
}
/** Keeps the fee plan choices in sync with the batch chosen in the open modal. */
function wireFeePlan() {
  const m = $$('.modal').pop(); if (!m) return;
  const bs = $('[name=batch_id]', m), fp = $('.fee-plan', m);
  if (bs && fp) bs.addEventListener('change', () => { fp.innerHTML = feePlanOpts(bs.value); });
}

// =============== Students ===============
function studentForm(s = {}, isNew) {
  return `<div class="grid-2">
      <div class="field"><label>Full name *</label><input name="name" value="${esc(s.name)}" required></div>
      <div class="field"><label>Batch${isNew ? ' *' : ''}</label><select name="batch_id">${options(state.batches, s.batch_id ?? state.batchId, isNew ? {} : { blank: '— No batch —' })}</select></div>
    </div>
    ${isNew ? `<div class="grid-2">
      <div class="field"><label>Login username</label><input disabled value="Created automatically" title="Format XXYYNNNN, e.g. 26SL0001"></div>
      <div class="field"><label>Login password * (min 8)</label><input name="password" type="text" required minlength="8"></div></div>
      <p class="muted" style="font-size:.82rem;margin:-.4rem 0 1rem">Username format <b>XXYYNNNN</b>: admission year + level (SL School, FL Foundation, JL JEE, NL NEET) + number, e.g. 26SL0001.</p>` : ''}
    <div class="grid-2">
      <div class="field"><label>Roll no.</label><input name="roll_no" value="${esc(s.roll_no)}"></div>
      <div class="field"><label>Date of birth</label><input name="dob" type="date" value="${esc(s.dob)}"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Phone</label><input name="phone" value="${esc(s.phone)}"></div>
      <div class="field"><label>Email</label><input name="email" type="email" value="${esc(s.email)}"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Parent name</label><input name="parent_name" value="${esc(s.parent_name)}"></div>
      <div class="field"><label>Parent phone</label><input name="parent_phone" value="${esc(s.parent_phone)}"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Joined on</label><input name="joined_on" type="date" value="${esc(s.joined_on || (isNew ? today() : ''))}"></div>
      ${isNew ? '' : `<div class="field"><label>&nbsp;</label><label style="display:flex;gap:.5rem;align-items:center"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Account active (can log in)</label></div>`}
    </div>
    <div class="field"><label>Address</label><textarea name="address" style="min-height:60px">${esc(s.address)}</textarea></div>
    ${isNew ? feePlanField(s.batch_id ?? state.batchId) : ''}`;
}
function editStudent(s) {
  modal({
    title: s ? 'Edit student' : 'Add student', body: studentForm(s || {}, !s), wide: true,
    onSubmit: async (f) => {
      const d = formData(f);
      const r = await api(s ? `/admin/students/${s.id}` : '/admin/students', { method: s ? 'PUT' : 'POST', body: d });
      rerender();
      if (s) return toast('Student updated.');
      setTimeout(() => modal({
        title: 'Student added', hideFooter: true,
        body: `<p>Share these login details with <b>${esc(d.name)}</b>:</p>
          <div class="panel" style="font-size:1.1rem;margin:0">Username: <b class="red">${esc(r.username)}</b><br>Password: <b>${esc(d.password)}</b></div>
          <p class="muted">${r.feesCreated ? `${r.feesCreated} fee invoice(s) created. See them on the Fees page.` : 'No fees were created.'}</p>`,
      }));
    },
  });
  if (!s) wireFeePlan();
}
async function renderStudents(view) {
  await loadRefs();
  actions(`${batchSelect('stuBatch', { all: true })}<input id="stuQ" placeholder="Search name, roll, phone…"><button class="btn" id="addStu">+ Add student</button>`);
  $('#addStu').onclick = () => editStudent(null);
  let list = [];
  const load = async () => {
    list = await api(`/admin/students?batch_id=${$('#stuBatch').value}&q=${encodeURIComponent($('#stuQ').value)}`);
    const pending = list.filter((s) => s.pending).length;
    view.innerHTML = `${pending ? `<div class="alert info">📝 ${pending} online registration(s) waiting for approval. Check the details, then click <b>Approve</b> to let the student log in, or <b>Reject</b> to remove the request.</div>` : ''}
      <div class="panel"><div class="panel-head"><h3>${list.length} student(s)</h3></div><div class="table-wrap"><table>
      <thead><tr><th>Name</th><th>Username</th><th>Roll</th><th>Batch</th><th>Phone</th><th>Fee due</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((s) => `<tr ${s.pending ? 'style="background:rgba(245,158,11,.06)"' : ''}>
        <td><b>${esc(s.name)}</b><div class="muted" style="font-size:.8rem">Parent: ${esc(s.parent_name) || '—'} ${s.parent_phone ? '· ' + esc(s.parent_phone) : ''}</div></td>
        <td>${esc(s.username)}</td><td>${esc(s.roll_no) || '—'}</td><td>${esc(s.batch_name) || '<span class="muted">None</span>'}</td>
        <td>${esc(s.phone) || '—'}</td><td>${s.fee_due ? `<span class="red">${rupees(s.fee_due)}</span>` : s.fee_count || s.pending ? rupees(0) : '<span class="tag due">No fees yet</span>'}</td>
        <td>${s.pending ? `<span class="tag ongoing">Pending approval</span><div class="muted" style="font-size:.75rem">Registered ${fmtDate(s.created_at)}</div>`
          : s.active ? '<span class="tag paid">Active</span>' : '<span class="tag pending">Inactive</span>'}</td>
        <td><div class="actions">${s.pending
          ? `<button class="btn sm" data-approve="${s.id}">Approve</button>
             <button class="btn dark sm" data-edit="${s.id}">View</button>
             <button class="btn danger sm" data-reject="${s.id}">Reject</button>`
          : `${s.fee_count ? '' : `<button class="btn sm" data-genfee="${s.id}" title="This student has no fees yet">Create fees</button>`}
             <button class="btn dark sm" data-edit="${s.id}">Edit</button>
             <button class="btn dark sm" data-pw="${s.id}">Password</button>
             <button class="btn danger sm" data-del="${s.id}">Delete</button>`}</div></td>
      </tr>`).join('') || '<tr><td colspan="8" class="empty">No students found.</td></tr>'}</tbody></table></div></div>`;
    $$('[data-edit]', view).forEach((x) => x.onclick = () => editStudent(list.find((s) => s.id == x.dataset.edit)));
    $$('[data-pw]', view).forEach((x) => x.onclick = () => modal({
      title: 'Reset password', submitText: 'Reset',
      body: `<div class="field"><label>New password for ${esc(list.find((s) => s.id == x.dataset.pw).name)} (min 8)</label><input name="password" type="text" required minlength="6"></div>`,
      onSubmit: async (f) => { await api(`/admin/students/${x.dataset.pw}/reset-password`, { method: 'POST', body: formData(f) }); toast('Password reset.'); },
    }));
    $$('[data-approve]', view).forEach((x) => x.onclick = () => {
      const st = list.find((s) => s.id == x.dataset.approve);
      modal({
        title: `Approve ${st.name}`, submitText: 'Approve & activate',
        body: `<p class="muted">Phone: ${esc(st.phone) || '—'} · Parent: ${esc(st.parent_name) || '—'} ${st.parent_phone ? '(' + esc(st.parent_phone) + ')' : ''} · Username: <b>${esc(st.username)}</b></p>
          <div class="grid-2"><div class="field"><label>Batch</label><select name="batch_id">${options(state.batches, st.batch_id)}</select></div>
          <div class="field"><label>Roll no.</label><input name="roll_no" placeholder="Optional"></div></div>
          ${feePlanField(st.batch_id)}`,
        onSubmit: async (f) => {
          const r = await api(`/admin/students/${st.id}/approve`, { method: 'POST', body: formData(f) });
          toast(`${st.name} approved. ${r.feesCreated ? r.feesCreated + ' fee invoice(s) created.' : ''}`); load();
        },
      });
      wireFeePlan();
    });
    $$('[data-genfee]', view).forEach((x) => x.onclick = () => {
      const st = list.find((s) => s.id == x.dataset.genfee);
      if (!st.batch_id) return toast('Put the student in a batch first (Edit).', 'error');
      modal({
        title: `Create fees · ${st.name}`, submitText: 'Create fees',
        body: `<p class="muted">Batch: <b>${esc(st.batch_name)}</b> · Batch fee: ${feeText(state.batches.find((b) => b.id == st.batch_id) || {})}</p>
          ${feePlanField(st.batch_id)}
          <div class="field"><label>Start from (first due date is 7 days after this)</label><input type="date" name="start_date" value="${esc(st.joined_on || today())}"></div>`,
        onSubmit: async (f) => { const r = await api(`/admin/students/${st.id}/generate-fees`, { method: 'POST', body: formData(f) }); toast(`${r.created} fee invoice(s) created.`); load(); },
      });
    });
    $$('[data-reject]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Reject this registration? The request will be removed.', 'Reject'))) return;
      await api(`/admin/students/${x.dataset.reject}`, { method: 'DELETE' }); toast('Registration rejected.'); load();
    });
    $$('[data-del]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Permanently delete this student and all their fees, payments, attendance and results? To keep records, edit the student and untick "Account active" instead.'))) return;
      await api(`/admin/students/${x.dataset.del}`, { method: 'DELETE' }); toast('Student deleted.'); load();
    });
  };
  $('#stuBatch').onchange = load;
  let t; $('#stuQ').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  await load();
}

// =============== Syllabus ===============
function syllabusForm(s = {}) {
  return `<div class="grid-2">
      <div class="field"><label>Subject *</label><select name="subject_id">${options(state.subjects, s.subject_id)}</select></div>
      <div class="field"><label>Status</label><select name="status">${['pending', 'ongoing', 'completed'].map((x) => `<option ${s.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>Chapter *</label><input name="chapter" value="${esc(s.chapter)}" required></div>
    <div class="field"><label>Topics / sub-topics</label><input name="topic" value="${esc(s.topic)}" placeholder="Optional, e.g. Projectile motion, relative velocity"></div>
    <div class="grid-3">
      <div class="field"><label>Order</label><input name="sort_order" type="number" value="${esc(s.sort_order ?? '')}"></div>
      <div class="field"><label>Planned date</label><input name="planned_date" type="date" value="${esc(s.planned_date)}"></div>
      <div class="field"><label>Completed on</label><input name="completed_date" type="date" value="${esc(s.completed_date)}"></div>
    </div>
    <div class="field"><label>Notes for students</label><textarea name="notes" style="min-height:60px">${esc(s.notes)}</textarea></div>`;
}
async function renderSyllabus(view) {
  await loadRefs();
  if (!state.batches.length) { view.innerHTML = '<div class="empty">Create a batch first.</div>'; return; }
  actions(`${batchSelect()}<select id="subPick">${options(state.subjects, '', { blank: 'All subjects' })}</select>
    <button class="btn dark" id="bulkBtn">Bulk add</button><button class="btn" id="addSyl">+ Add chapter</button>`);
  const load = async () => {
    setBatch($('#batchPick').value);
    const rows = await api(`/admin/syllabus?batch_id=${state.batchId}&subject_id=${$('#subPick').value}`);
    const bySub = {};
    rows.forEach((r) => (bySub[r.subject] ||= []).push(r));
    const done = rows.filter((r) => r.status === 'completed').length;
    view.innerHTML = `<div class="panel">
        <div class="panel-head"><h3>Overall progress</h3><span class="muted">${done} of ${rows.length} chapters completed</span></div>
        <div class="progress"><span style="width:${pct(done, rows.length)}%"></span></div>
      </div>
      ${Object.entries(bySub).map(([sub, list]) => {
        const d = list.filter((r) => r.status === 'completed').length;
        return `<div class="panel"><div class="panel-head"><h3>${esc(sub)}</h3><span class="muted">${d}/${list.length} · ${pct(d, list.length)}%</span></div>
          <div class="table-wrap"><table><thead><tr><th>#</th><th>Chapter</th><th>Status</th><th>Planned</th><th>Completed</th><th></th></tr></thead><tbody>
          ${list.map((r) => `<tr><td>${r.sort_order}</td>
            <td><b>${esc(r.chapter)}</b>${r.topic ? `<div class="muted" style="font-size:.82rem">${esc(r.topic)}</div>` : ''}</td>
            <td><select data-status="${r.id}" style="width:auto;padding:.3em .5em">${['pending', 'ongoing', 'completed'].map((x) => `<option ${r.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
            <td>${fmtDate(r.planned_date)}</td><td>${fmtDate(r.completed_date)}</td>
            <td><div class="actions"><button class="btn dark sm" data-edit="${r.id}">Edit</button><button class="btn danger sm" data-del="${r.id}">×</button></div></td></tr>`).join('')}
          </tbody></table></div></div>`;
      }).join('') || '<div class="panel empty">No chapters yet. Use "Add chapter" or "Bulk add".</div>'}`;
    $$('[data-status]', view).forEach((x) => x.onchange = async () => {
      await api(`/admin/syllabus/${x.dataset.status}/status`, { method: 'PATCH', body: { status: x.value } }); toast('Status updated.'); load();
    });
    $$('[data-edit]', view).forEach((x) => x.onclick = () => {
      const r = rows.find((y) => y.id == x.dataset.edit);
      modal({ title: 'Edit chapter', body: syllabusForm(r), onSubmit: async (f) => { await api(`/admin/syllabus/${r.id}`, { method: 'PUT', body: formData(f) }); toast('Chapter updated.'); load(); } });
    });
    $$('[data-del]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Delete this chapter from the syllabus?'))) return;
      await api(`/admin/syllabus/${x.dataset.del}`, { method: 'DELETE' }); toast('Chapter deleted.'); load();
    });
  };
  $('#batchPick').onchange = load; $('#subPick').onchange = load;
  $('#addSyl').onclick = () => modal({
    title: 'Add chapter', body: syllabusForm({ subject_id: $('#subPick').value }),
    onSubmit: async (f) => { await api('/admin/syllabus', { method: 'POST', body: { ...formData(f), batch_id: state.batchId } }); toast('Chapter added.'); load(); },
  });
  $('#bulkBtn').onclick = () => modal({
    title: 'Bulk add chapters', submitText: 'Add all',
    body: `<div class="field"><label>Subject</label><select name="subject_id">${options(state.subjects, $('#subPick').value)}</select></div>
      <div class="field"><label>Chapters (one per line)</label><textarea name="lines" style="min-height:220px" placeholder="Units & Measurements\nKinematics\nLaws of Motion"></textarea></div>`,
    onSubmit: async (f) => { const r = await api('/admin/syllabus/bulk', { method: 'POST', body: { ...formData(f), batch_id: state.batchId } }); toast(`${r.added} chapter(s) added.`); load(); },
  });
  await load();
}

// =============== Timetable ===============
function slotForm(t = {}) {
  return `<div class="grid-2">
      <div class="field"><label>Batch *</label><select name="batch_id">${options(state.batches, t.batch_id ?? state.batchId)}</select></div>
      <div class="field"><label>Day *</label><select name="day">${DAYS.slice(1).map((d, i) => `<option value="${i + 1}" ${Number(t.day) === i + 1 ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Start time *</label><input type="time" name="start_time" value="${esc(t.start_time)}" required></div>
      <div class="field"><label>End time *</label><input type="time" name="end_time" value="${esc(t.end_time)}" required></div>
    </div>
    <div class="grid-3">
      <div class="field"><label>Subject</label><select name="subject_id">${options(state.subjects, t.subject_id, { blank: '— Other —' })}</select></div>
      <div class="field"><label>Teacher</label><input name="teacher" value="${esc(t.teacher)}" list="facultyList" placeholder="Choose or type"><datalist id="facultyList">${FACULTY.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></div>
      <div class="field"><label>Room</label><input name="room" value="${esc(t.room)}"></div>
    </div>
    <div class="field"><label>Note</label><input name="note" value="${esc(t.note)}" placeholder="e.g. Doubt session, Test"></div>`;
}
function timetableGrid(rows, editable) {
  const todayDow = new Date().getDay() || 7;
  return `<div class="tt-grid">${DAYS.slice(1).map((d, i) => {
    const slots = rows.filter((r) => r.day === i + 1);
    return `<div class="tt-day ${todayDow === i + 1 ? 'today' : ''}"><h5>${d.slice(0, 3)}</h5>
      ${slots.map((s) => `<div class="tt-slot"><span class="t">${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}</span>
        <b>${esc(s.subject || s.note || 'Class')}</b><div class="meta">${esc(s.teacher)}${s.room ? ' · ' + esc(s.room) : ''}</div>
        ${s.subject && s.note ? `<div class="meta">${esc(s.note)}</div>` : ''}
        ${editable ? `<div class="acts"><button type="button" class="btn dark sm" data-edit="${s.id}">Edit</button><button type="button" class="btn danger sm" data-del="${s.id}">×</button></div>` : ''}
      </div>`).join('') || '<div class="muted" style="text-align:center;font-size:.8rem">—</div>'}</div>`;
  }).join('')}</div>`;
}
function extraForm(e = {}) {
  return `<div class="grid-2">
      <div class="field"><label>Batch *</label><select name="batch_id">${options(state.batches, e.batch_id ?? state.batchId)}</select></div>
      <div class="field"><label>Date *</label><input type="date" name="date" value="${esc(e.date || today())}" min="${e.id ? '' : today()}" required></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Start time *</label><input type="time" name="start_time" value="${esc(e.start_time)}" required></div>
      <div class="field"><label>End time *</label><input type="time" name="end_time" value="${esc(e.end_time)}" required></div>
    </div>
    <div class="grid-3">
      <div class="field"><label>Subject</label><select name="subject_id">${options(state.subjects, e.subject_id, { blank: '— Other —' })}</select></div>
      <div class="field"><label>Teacher</label><input name="teacher" value="${esc(e.teacher)}" list="facultyList2" placeholder="Choose or type"><datalist id="facultyList2">${FACULTY.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></div>
      <div class="field"><label>Room</label><input name="room" value="${esc(e.room)}"></div>
    </div>
    <div class="field"><label>Note</label><input name="note" value="${esc(e.note)}" placeholder="e.g. Doubt session, Revision, Test"></div>
    ${e.id ? '' : '<label style="display:flex;gap:.5rem;align-items:center"><input type="checkbox" name="announce" checked> Also post an announcement to this batch</label>'}`;
}

async function renderTimetable(view) {
  await loadRefs();
  if (!state.batches.length) { view.innerHTML = '<div class="empty">Create a batch first.</div>'; return; }
  actions(`${batchSelect()}<button class="btn dark" id="ttPrint">Print</button><button class="btn dark" id="addExtra">+ Schedule extra class</button><button class="btn" id="addSlot">+ Add weekly class</button>`);
  const load = async () => {
    setBatch($('#batchPick').value);
    const [rows, extras] = await Promise.all([api(`/admin/timetable?batch_id=${state.batchId}`), api(`/admin/extra-classes?batch_id=${state.batchId}`)]);
    view.innerHTML = `<div class="panel"><div class="panel-head"><h3>${esc(state.batches.find((b) => b.id == state.batchId)?.name)} · weekly timetable</h3>
      <span class="muted">${rows.length} class(es) per week</span></div>${timetableGrid(rows, true)}</div>
      <div class="panel"><div class="panel-head"><h3>Upcoming extra classes</h3><span class="muted">One-time classes on a specific date</span></div>
        <div class="table-wrap"><table><thead><tr><th>Date</th><th>Time</th><th>Subject</th><th>Teacher</th><th>Room</th><th>Note</th><th></th></tr></thead><tbody>
        ${extras.map((e) => `<tr><td><b>${fmtDate(e.date)}</b><div class="muted" style="font-size:.8rem">${DAYS[new Date(e.date + 'T00:00:00').getDay() || 7]}</div></td>
          <td>${fmtTime(e.start_time)} – ${fmtTime(e.end_time)}</td><td>${esc(e.subject) || '—'}</td><td>${esc(e.teacher) || '—'}</td><td>${esc(e.room) || '—'}</td><td>${esc(e.note) || '—'}</td>
          <td><div class="actions"><button class="btn dark sm" data-xedit="${e.id}">Edit</button><button class="btn danger sm" data-xdel="${e.id}">Cancel</button></div></td></tr>`).join('')
          || '<tr><td colspan="7" class="empty">No extra classes scheduled. Use "Schedule extra class" to add one.</td></tr>'}
        </tbody></table></div></div>`;
    $$('[data-xedit]', view).forEach((x) => x.onclick = () => {
      const e = extras.find((y) => y.id == x.dataset.xedit);
      modal({ title: 'Edit extra class', body: extraForm(e), onSubmit: async (f) => { await api(`/admin/extra-classes/${e.id}`, { method: 'PUT', body: formData(f) }); toast('Extra class updated.'); load(); } });
    });
    $$('[data-xdel]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Cancel this extra class? It will be removed from students\' timetable.', 'Cancel class'))) return;
      await api(`/admin/extra-classes/${x.dataset.xdel}`, { method: 'DELETE' }); toast('Extra class cancelled.'); load();
    });
    $$('[data-edit]', view).forEach((x) => x.onclick = () => {
      const r = rows.find((y) => y.id == x.dataset.edit);
      modal({ title: 'Edit class', body: slotForm(r), onSubmit: async (f) => { await api(`/admin/timetable/${r.id}`, { method: 'PUT', body: formData(f) }); toast('Class updated.'); load(); } });
    });
    $$('[data-del]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Remove this class from the timetable?', 'Remove'))) return;
      await api(`/admin/timetable/${x.dataset.del}`, { method: 'DELETE' }); toast('Class removed.'); load();
    });
  };
  $('#batchPick').onchange = load;
  $('#ttPrint').onclick = () => window.print();
  $('#addExtra').onclick = () => modal({
    title: 'Schedule extra class', body: extraForm({}), submitText: 'Schedule',
    onSubmit: async (f) => {
      const d = formData(f);
      await api('/admin/extra-classes', { method: 'POST', body: d });
      setBatch(d.batch_id); $('#batchPick').value = d.batch_id;
      toast(d.announce ? 'Extra class scheduled and announced.' : 'Extra class scheduled.'); load();
    },
  });
  $('#addSlot').onclick = () => modal({
    title: 'Add class to timetable', body: slotForm({}),
    onSubmit: async (f) => { const d = formData(f); await api('/admin/timetable', { method: 'POST', body: d }); setBatch(d.batch_id); $('#batchPick').value = d.batch_id; toast('Class added.'); load(); },
  });
  await load();
}

// =============== Attendance ===============
async function renderAttendance(view) {
  await loadRefs();
  if (!state.batches.length) { view.innerHTML = '<div class="empty">Create a batch first.</div>'; return; }
  actions(`${batchSelect()}<input type="date" id="attDate" value="${today()}">`);
  const load = async () => {
    setBatch($('#batchPick').value);
    const rows = await api(`/admin/attendance?batch_id=${state.batchId}&date=${$('#attDate').value}`);
    const marks = Object.fromEntries(rows.map((r) => [r.id, r.status || 'P']));
    const draw = () => {
      const c = { P: 0, A: 0, L: 0 }; Object.values(marks).forEach((v) => c[v]++);
      $('#attSummary').textContent = `Present ${c.P} · Absent ${c.A} · Late ${c.L}`;
      $$('[data-att]', view).forEach((b) => b.classList.toggle('on', marks[b.dataset.att] === b.dataset.v));
    };
    view.innerHTML = `<div class="panel"><div class="panel-head"><h3>Mark attendance · ${fmtDate($('#attDate').value)}</h3>
        <div class="toolbar"><span class="muted" id="attSummary"></span><button class="btn dark sm" id="allP">All present</button><button class="btn" id="saveAtt">Save attendance</button></div></div>
      ${rows.some((r) => r.status) ? '' : '<div class="alert info">Not marked yet for this date. Everyone is set to Present by default; change who was absent or late, then save.</div>'}
      <div class="table-wrap"><table><thead><tr><th>Roll</th><th>Student</th><th style="text-align:right">P / A / L</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.roll_no) || '—'}</td><td>${esc(r.name)}</td><td style="text-align:right"><div class="att-btns">
        ${['P', 'A', 'L'].map((v) => `<button type="button" class="${v}" data-att="${r.id}" data-v="${v}">${v}</button>`).join('')}</div></td></tr>`).join('') || '<tr><td colspan="3" class="empty">No active students in this batch.</td></tr>'}
      </tbody></table></div></div>`;
    $$('[data-att]', view).forEach((b) => b.onclick = () => { marks[b.dataset.att] = b.dataset.v; draw(); });
    $('#allP').onclick = () => { Object.keys(marks).forEach((k) => marks[k] = 'P'); draw(); };
    $('#saveAtt').onclick = async () => {
      await api('/admin/attendance', { method: 'POST', body: { batch_id: state.batchId, date: $('#attDate').value, records: Object.entries(marks).map(([student_id, status]) => ({ student_id, status })) } });
      toast('Attendance saved.'); load();
    };
    draw();
  };
  $('#batchPick').onchange = load; $('#attDate').onchange = load;
  await load();
}

// =============== Tests & results ===============
async function renderTests(view) {
  await loadRefs();
  actions(`${batchSelect('testBatch', { all: true })}<button class="btn" id="addTest">+ New test</button>`);
  const load = async () => {
    const rows = await api(`/admin/tests?batch_id=${$('#testBatch').value}`);
    view.innerHTML = `<div class="panel"><div class="table-wrap"><table>
      <thead><tr><th>Test</th><th>Batch</th><th>Subject</th><th>Date</th><th>Max</th><th>Graded</th><th>Average</th><th></th></tr></thead>
      <tbody>${rows.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.batch_name)}</td><td>${esc(t.subject) || 'All'}</td><td>${fmtDate(t.date)}</td>
        <td>${t.max_marks}</td><td>${t.graded}</td><td>${t.avg_marks ?? '—'}</td>
        <td><div class="actions"><button class="btn sm" data-marks="${t.id}">Enter marks</button><button class="btn danger sm" data-del="${t.id}">×</button></div></td></tr>`).join('')
        || '<tr><td colspan="8" class="empty">No tests yet.</td></tr>'}</tbody></table></div></div>`;
    $$('[data-del]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Delete this test and all its marks?'))) return;
      await api(`/admin/tests/${x.dataset.del}`, { method: 'DELETE' }); toast('Test deleted.'); load();
    });
    $$('[data-marks]', view).forEach((x) => x.onclick = async () => {
      const { test, rows: rs } = await api(`/admin/tests/${x.dataset.marks}/results`);
      modal({
        title: `Marks · ${test.name} (out of ${test.max_marks})`, wide: true, submitText: 'Save marks',
        body: `<div class="table-wrap"><table><thead><tr><th>Roll</th><th>Student</th><th>Marks</th><th>Remarks</th></tr></thead><tbody>
          ${rs.map((r) => `<tr><td>${esc(r.roll_no) || '—'}</td><td>${esc(r.name)}</td>
            <td><input class="mini" type="number" step="0.5" min="0" max="${test.max_marks}" name="m_${r.id}" value="${r.marks ?? ''}"></td>
            <td><input name="r_${r.id}" value="${esc(r.remarks)}"></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No students in this batch.</td></tr>'}
          </tbody></table></div>`,
        onSubmit: async (f) => {
          const d = formData(f);
          await api(`/admin/tests/${test.id}/results`, { method: 'POST', body: { records: rs.map((r) => ({ student_id: r.id, marks: d['m_' + r.id], remarks: d['r_' + r.id] })) } });
          toast('Marks saved.'); load();
        },
      });
    });
  };
  $('#testBatch').onchange = load;
  $('#addTest').onclick = () => modal({
    title: 'New test',
    body: `<div class="field"><label>Test name *</label><input name="name" required placeholder="e.g. Weekly Test 5"></div>
      <div class="grid-2"><div class="field"><label>Batch *</label><select name="batch_id">${options(state.batches, $('#testBatch').value || state.batchId)}</select></div>
      <div class="field"><label>Subject</label><select name="subject_id">${options(state.subjects, '', { blank: 'All / combined' })}</select></div></div>
      <div class="grid-2"><div class="field"><label>Date</label><input type="date" name="date" value="${today()}"></div>
      <div class="field"><label>Max marks *</label><input type="number" name="max_marks" value="100" min="1" required></div></div>`,
    onSubmit: async (f) => { await api('/admin/tests', { method: 'POST', body: formData(f) }); toast('Test created.'); load(); },
  });
  await load();
}

// =============== Fees ===============
async function renderFees(view) {
  await loadRefs();
  actions(`${batchSelect('feeBatch', { all: true })}
    <select id="feeStatus"><option value="">All status</option><option value="due">Due</option><option value="overdue">Overdue</option><option value="paid">Paid</option><option value="waived">Waived</option></select>
    <button class="btn dark" id="payHist">Payment history</button><button class="btn" id="addFee">+ Create fee</button>`);
  const load = async () => {
    const rows = await api(`/admin/fees?batch_id=${$('#feeBatch').value}&status=${$('#feeStatus').value}`);
    const t = today();
    const due = rows.filter((r) => r.status === 'due').reduce((a, r) => a + r.amount, 0);
    const paid = rows.filter((r) => r.status === 'paid').reduce((a, r) => a + r.amount, 0);
    view.innerHTML = `<div class="stats">
        <div class="stat-card"><div class="label">Invoices shown</div><div class="value">${rows.length}</div></div>
        <div class="stat-card"><div class="label">Paid</div><div class="value">${rupees(paid)}</div></div>
        <div class="stat-card"><div class="label">Due</div><div class="value red">${rupees(due)}</div></div></div>
      <div class="panel"><div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Batch</th><th>Fee</th><th>Amount</th><th>Due date</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map((f) => {
        const overdue = f.status === 'due' && f.due_date && f.due_date < t;
        return `<tr><td><b>${esc(f.student)}</b><div class="muted" style="font-size:.8rem">${esc(f.roll_no)}</div></td><td>${esc(f.batch_name) || '—'}</td>
          <td>${esc(f.title)}</td><td>${rupees(f.amount)}</td><td>${fmtDate(f.due_date)}</td>
          <td>${overdue ? statusTag('overdue') : statusTag(f.status)}${f.receipt_no ? `<div class="muted" style="font-size:.75rem">${esc(f.receipt_no)}</div>` : ''}</td>
          <td><div class="actions">
            ${f.status === 'due' ? `<button class="btn sm" data-pay="${f.id}">Record payment</button>` : ''}
            <button class="btn dark sm" data-edit="${f.id}">Edit</button><button class="btn danger sm" data-del="${f.id}">×</button></div></td></tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">No fees found.</td></tr>'}</tbody></table></div></div>`;
    $$('[data-pay]', view).forEach((x) => x.onclick = () => {
      const f = rows.find((r) => r.id == x.dataset.pay);
      modal({
        title: `Record payment · ${f.student}`, submitText: 'Mark as paid',
        body: `<p>${esc(f.title)}: <b>${rupees(f.amount)}</b></p>
          <div class="grid-2"><div class="field"><label>Method</label><select name="method"><option value="cash">Cash</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="bank">Bank transfer</option><option value="card">Card</option></select></div>
          <div class="field"><label>Reference / cheque no.</label><input name="txn_id"></div></div>
          <div class="field"><label>Note</label><input name="note"></div>`,
        onSubmit: async (fm) => { const r = await api(`/admin/fees/${f.id}/record-payment`, { method: 'POST', body: formData(fm) }); toast(`Payment recorded. Receipt ${r.receipt_no}`); load(); },
      });
    });
    $$('[data-edit]', view).forEach((x) => x.onclick = () => {
      const f = rows.find((r) => r.id == x.dataset.edit);
      modal({
        title: `Edit fee · ${f.student}`,
        body: `<div class="field"><label>Title</label><input name="title" value="${esc(f.title)}" required></div>
          <div class="grid-3"><div class="field"><label>Amount (₹)</label><input name="amount" type="number" min="1" value="${f.amount}"></div>
          <div class="field"><label>Due date</label><input name="due_date" type="date" value="${esc(f.due_date)}"></div>
          <div class="field"><label>Status</label><select name="status">${['due', 'paid', 'waived'].map((s) => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
          <p class="muted" style="font-size:.85rem">To record money received, use "Record payment" so a receipt is created.</p>`,
        onSubmit: async (fm) => { await api(`/admin/fees/${f.id}`, { method: 'PUT', body: formData(fm) }); toast('Fee updated.'); load(); },
      });
    });
    $$('[data-del]', view).forEach((x) => x.onclick = async () => {
      if (!(await confirmBox('Delete this fee invoice? Any payment record stays in payment history.'))) return;
      await api(`/admin/fees/${x.dataset.del}`, { method: 'DELETE' }); toast('Fee deleted.'); load();
    });
  };
  $('#feeBatch').onchange = load; $('#feeStatus').onchange = load;
  $('#addFee').onclick = async () => {
    const students = await api('/admin/students');
    modal({
      title: 'Create fee',
      body: `<div class="field"><label>Apply to</label><select name="target" id="feeTarget"><option value="batch">Whole batch (every active student)</option><option value="student">One student</option></select></div>
        <div class="field" id="tBatch"><label>Batch</label><select name="batch_id">${options(state.batches, $('#feeBatch').value || state.batchId)}</select></div>
        <div class="field hidden" id="tStudent"><label>Student</label><select name="student_id">${options(students.filter((s) => s.active).map((s) => ({ id: s.id, name: `${s.name} (${s.batch_name || 'no batch'})` })), '', { blank: 'Choose student' })}</select></div>
        <div class="field"><label>Title *</label><input name="title" required placeholder="e.g. Installment 2 (Aug)"></div>
        <div class="grid-2"><div class="field"><label>Amount (₹) *</label><input name="amount" type="number" min="1" required></div>
        <div class="field"><label>Due date</label><input name="due_date" type="date"></div></div>`,
      onSubmit: async (f) => {
        const d = formData(f);
        if (d.target === 'batch') delete d.student_id; else delete d.batch_id;
        const r = await api('/admin/fees', { method: 'POST', body: d }); toast(`${r.created} fee invoice(s) created.`); load();
      },
    });
    $('#feeTarget').onchange = (e) => { $('#tBatch').classList.toggle('hidden', e.target.value !== 'batch'); $('#tStudent').classList.toggle('hidden', e.target.value === 'batch'); };
  };
  $('#payHist').onclick = async () => {
    const ps = await api('/admin/payments');
    modal({
      title: 'Payment history', wide: true, hideFooter: true,
      body: `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Receipt</th><th>Student</th><th>Fee</th><th>Method</th><th>Ref</th><th>Amount</th></tr></thead><tbody>
        ${ps.map((p) => `<tr><td>${fmtDate(p.paid_at)}</td><td>${esc(p.receipt_no)}</td><td>${esc(p.student)}</td><td>${esc(p.fee_title) || '—'}</td>
          <td>${esc(p.method)}</td><td>${esc(p.txn_id) || '—'}</td><td><b>${rupees(p.amount)}</b></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No payments yet.</td></tr>'}
        </tbody></table></div>`,
    });
  };
  await load();
}

// =============== Announcements ===============
async function renderAnnouncements(view) {
  await loadRefs();
  actions('<button class="btn" id="addAnn">+ New announcement</button>');
  const rows = await api('/admin/announcements');
  view.innerHTML = `<div class="panel">${rows.map((a) => `<div class="list-item" style="display:flex;justify-content:space-between;gap:1rem">
      <div><b>${esc(a.title)}</b> <span class="tag pending">${esc(a.batch_name || 'All students')}</span>
        <div style="white-space:pre-wrap;margin-top:.3rem">${esc(a.body)}</div><div class="date">${fmtDate(a.created_at)}</div></div>
      <div><button class="btn danger sm" data-del="${a.id}">Delete</button></div></div>`).join('') || '<div class="empty">No announcements yet.</div>'}</div>`;
  $$('[data-del]', view).forEach((x) => x.onclick = async () => {
    if (!(await confirmBox('Delete this announcement?'))) return;
    await api(`/admin/announcements/${x.dataset.del}`, { method: 'DELETE' }); toast('Deleted.'); rerender();
  });
  $('#addAnn').onclick = () => modal({
    title: 'New announcement', submitText: 'Publish',
    body: `<div class="field"><label>Title *</label><input name="title" required></div>
      <div class="field"><label>Show to</label><select name="batch_id">${options(state.batches, '', { blank: 'All students' })}</select></div>
      <div class="field"><label>Message</label><textarea name="body" style="min-height:140px"></textarea></div>`,
    onSubmit: async (f) => { await api('/admin/announcements', { method: 'POST', body: formData(f) }); toast('Announcement published.'); rerender(); },
  });
}

// =============== Enquiries ===============
async function renderEnquiries(view) {
  const rows = await api('/admin/enquiries');
  view.innerHTML = `<div class="panel"><div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Name</th><th>Phone</th><th>Interested in</th><th>Message</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map((e) => `<tr><td>${fmtDate(e.created_at)}</td><td><b>${esc(e.name)}</b><div class="muted" style="font-size:.8rem">${esc(e.email)}</div></td>
      <td><a href="tel:${esc(e.phone)}">${esc(e.phone)}</a></td><td>${esc(e.class_interest) || '—'}</td><td style="max-width:280px">${esc(e.message) || '—'}</td>
      <td><select data-st="${e.id}" style="width:auto;padding:.3em .5em">${['new', 'contacted', 'admitted', 'closed'].map((s) => `<option ${e.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td><button class="btn danger sm" data-del="${e.id}">×</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No enquiries yet. They appear here when visitors fill the contact form on the website.</td></tr>'}</tbody></table></div></div>`;
  $$('[data-st]', view).forEach((x) => x.onchange = async () => { await api(`/admin/enquiries/${x.dataset.st}`, { method: 'PATCH', body: { status: x.value } }); toast('Status updated.'); });
  $$('[data-del]', view).forEach((x) => x.onclick = async () => {
    if (!(await confirmBox('Delete this enquiry?'))) return;
    await api(`/admin/enquiries/${x.dataset.del}`, { method: 'DELETE' }); toast('Deleted.'); rerender();
  });
}

// =============== Settings ===============
async function renderSettings(view) {
  await loadRefs();
  view.innerHTML = `<div class="two-col">
    <div class="panel"><div class="panel-head"><h3>Subjects</h3></div>
      <form id="subForm" class="toolbar" style="margin-bottom:1rem"><input name="name" placeholder="New subject, e.g. Biology" required style="flex:1"><button class="btn">Add</button></form>
      ${state.subjects.map((s) => `<div class="list-item" style="display:flex;justify-content:space-between;align-items:center">${esc(s.name)}
        <button class="btn danger sm" data-del="${s.id}">Delete</button></div>`).join('')}
    </div>
    <div class="panel"><div class="panel-head"><h3>Account</h3></div>
      <p>Logged in as <b>${esc(me.name)}</b> (${esc(me.username)})</p>
      <button class="btn dark" id="chPw">Change password</button>
    </div></div>`;
  $('#subForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/admin/subjects', { method: 'POST', body: formData(e.target) }); toast('Subject added.'); rerender(); } catch (err) { toast(err.message, 'error'); }
  };
  $$('[data-del]', view).forEach((x) => x.onclick = async () => {
    if (!(await confirmBox('Delete this subject? All syllabus chapters for it will be deleted too.'))) return;
    await api(`/admin/subjects/${x.dataset.del}`, { method: 'DELETE' }); toast('Subject deleted.'); rerender();
  });
  $('#chPw').onclick = openChangePassword;
}

if (me) {
  loadRefs().then(() => startApp({
    user: me, subtitle: 'Administrator',
    pages: {
      dashboard: { title: 'Dashboard', icon: '🏠', render: renderDashboard },
      students: { title: 'Students', icon: '🎓', render: renderStudents },
      batches: { title: 'Batches', icon: '🗂️', render: renderBatches },
      syllabus: { title: 'Syllabus', icon: '📚', render: renderSyllabus },
      timetable: { title: 'Timetable', icon: '🗓️', render: renderTimetable },
      attendance: { title: 'Attendance', icon: '✅', render: renderAttendance },
      tests: { title: 'Tests & Marks', icon: '📝', render: renderTests },
      fees: { title: 'Fees', icon: '💳', render: renderFees },
      announcements: { title: 'Announcements', icon: '📢', render: renderAnnouncements },
      enquiries: { title: 'Enquiries', icon: '📞', render: renderEnquiries },
      settings: { title: 'Settings', icon: '⚙️', render: renderSettings },
    },
  })).catch((e) => { document.body.innerHTML = `<div class="alert error" style="margin:2rem">${esc(e.message)}</div>`; });
}
