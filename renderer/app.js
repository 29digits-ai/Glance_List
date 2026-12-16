(async function () {
  const $ = (s) => document.querySelector(s);
  let tasks = [], S = {}, undo = [], sel = null, editing = null, dragId = null, saveT;
  const L = () => I18N.get(S.lang);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const fmt = (s) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  const persist = () => api.saveTasks(tasks);
  const snap = () => { undo.push(JSON.stringify(tasks)); if (undo.length > 50) undo.shift(); };
  const commit = () => { persist(); render(); };
  const isVisible = (t) => !t.done || S.showCompleted;

  function doUndo() {
    if (!undo.length) return;
    tasks = JSON.parse(undo.pop());
    commit();
  }

  /* ---------- styling & language ---------- */
  function applyStyle() {
    const r = document.documentElement.style;
    const n = parseInt(S.bg.replace('#', ''), 16);
    r.setProperty('--bg', `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${S.opacity / 100})`);
    r.setProperty('--bg-solid', S.bg);
    r.setProperty('--fg', S.fg);
    r.setProperty('--radius', S.radius + 'px');
    r.setProperty('--fs', S.fontSize + 'px');
  }
  function applyLang() {
    document.documentElement.lang = S.lang;
    document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
    $('#newTask').placeholder = L()[0];
    $('#clearBtn').textContent = L()[10];
    $('#gear').title = L()[26];
  }
  function applyAll() { applyStyle(); applyLang(); render(); }
  function saveSettings(p) { Object.assign(S, p); clearTimeout(saveT); saveT = setTimeout(() => api.saveSettings(p), 250); }

  /* ---------- render ---------- */
  function dueLabel(due) {
    if (due === ymd(new Date())) return L()[1];
    if (due === addDays(1)) return L()[2];
    return fmt(due);
  }
  function render() {
    const ul = $('#list');
    const keep = ul.scrollTop;
    ul.innerHTML = '';
    const today = ymd(new Date());
    tasks.forEach((t) => {
      if (!isVisible(t)) return;
      const li = el('li', 'task' + (t.done ? ' done' : '') + (t.id === sel ? ' sel' : ''));
      li.draggable = editing !== t.id;
      li.dataset.id = t.id;
      const cb = el('div', 'cb' + (t.done ? ' on' : ''));
      cb.onclick = (e) => { e.stopPropagation(); snap(); t.done = !t.done; commit(); };
      const body = el('div', 'body');
      if (editing === t.id) {
        const inp = el('input', 'edit'); inp.value = t.text;
        const finish = (ok) => { if (editing !== t.id) return; editing = null; const v = inp.value.trim(); if (ok && v && v !== t.text) { snap(); t.text = v; persist(); } render(); };
        inp.onkeydown = (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
        inp.onblur = () => finish(true);
        body.append(inp);
        setTimeout(() => { inp.focus(); inp.select(); }, 0);
      } else {
        body.append(el('div', 'txt', t.text));
        if (t.due) body.append(el('div', 'due' + (t.due < today && !t.done ? ' overdue' : ''), dueLabel(t.due)));
      }
      const x = el('button', 'x', '✕');
      x.onclick = (e) => { e.stopPropagation(); removeTask(t.id); };
      li.append(cb, body, x);
      li.onclick = () => { sel = t.id; document.querySelectorAll('li.task').forEach((n) => n.classList.toggle('sel', n.dataset.id === sel)); };
      li.ondblclick = () => { editing = t.id; render(); };
      li.oncontextmenu = (e) => { e.preventDefault(); sel = t.id; render(); openMenu(e, t); };
      li.ondragstart = (e) => { dragId = t.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); };
      li.ondragend = () => { dragId = null; document.querySelectorAll('li.task').forEach((n) => n.classList.remove('above', 'below')); };
      li.ondragover = (e) => { e.preventDefault(); const r = li.getBoundingClientRect(); const up = e.clientY < r.top + r.height / 2; li.classList.toggle('above', up); li.classList.toggle('below', !up); };
      li.ondragleave = () => li.classList.remove('above', 'below');
      li.ondrop = (e) => {
        e.preventDefault();
        const r = li.getBoundingClientRect();
        const after = e.clientY >= r.top + r.height / 2;
        if (dragId && dragId !== t.id) reorder(dragId, t.id, after);
        dragId = null;
      };
      ul.append(li);
    });
    ul.scrollTop = keep;
    const done = tasks.filter((t) => t.done).length;
    $('#counter').textContent = L()[11].replace('{0}', done).replace('{1}', tasks.length);
  }

  /* ---------- task operations ---------- */
  function addTask(text) {
    text = text.trim(); if (!text) return;
    snap();
    const t = { id: uid(), text, done: false, due: null };
    tasks.push(t); sel = t.id; commit();
    const ul = $('#list'); ul.scrollTop = ul.scrollHeight;
  }
  function removeTask(id) { snap(); tasks = tasks.filter((t) => t.id !== id); if (sel === id) sel = null; commit(); }
  function reorder(id, targetId, after) {
    snap();
    const from = tasks.findIndex((t) => t.id === id);
    const [item] = tasks.splice(from, 1);
    let to = tasks.findIndex((t) => t.id === targetId);
    tasks.splice(to + (after ? 1 : 0), 0, item);
    commit();
  }
  function moveBy(id, dir) {
    const vis = tasks.filter(isVisible);
    const i = vis.findIndex((t) => t.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= vis.length) return;
    snap();
    const a = tasks.indexOf(vis[i]), b = tasks.indexOf(vis[j]);
    [tasks[a], tasks[b]] = [tasks[b], tasks[a]];
    commit();
  }
  function setDue(id, due) { const t = tasks.find((x) => x.id === id); if (!t) return; snap(); t.due = due; commit(); }

  /* ---------- context menu ---------- */
  const menu = $('#menu');
  function closeMenu() { menu.hidden = true; menu.innerHTML = ''; }
  function openMenu(e, t) {
    menu.innerHTML = '';
    const l = L();
    const item = (label, fn, cls) => { const d = el('div', 'mi' + (cls ? ' ' + cls : '')); d.append(el('span', null, label)); if (fn) d.onclick = (ev) => { ev.stopPropagation(); closeMenu(); fn(); }; return d; };
    menu.append(item(l[5], () => moveBy(t.id, -1)), item(l[6], () => moveBy(t.id, 1)), item(l[7], () => { editing = t.id; render(); }));
    const due = item(l[8], null, 'has'); due.append(el('span', null, '›'));
    const sub = el('div', 'sub');
    sub.append(item(l[1], () => setDue(t.id, ymd(new Date()))), item(l[2], () => setDue(t.id, addDays(1))), item(l[3], () => setDue(t.id, addDays(7))), el('div', 'sep'), item(l[4], () => setDue(t.id, null)));
    due.append(sub);
    menu.append(due, item(l[9], () => removeTask(t.id)));
    menu.hidden = false;
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - mw - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - mh - 4)) + 'px';
    due.onmouseenter = () => { sub.classList.remove('flip'); const r = sub.getBoundingClientRect(); sub.style.display = 'block'; const rr = sub.getBoundingClientRect(); if (rr.right > innerWidth) sub.classList.add('flip'); sub.style.display = ''; };
  }
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });

  /* ---------- settings panel ---------- */
  const panel = $('#settings');
  function closeSettings() { panel.hidden = true; panel.innerHTML = ''; }
  function openSettings() {
    const l = L();
    panel.innerHTML = '';
    const h = el('h3', null, l[26]);
    const row = (label, ctrl) => { const r = el('div', 'row'); r.append(el('span', null, label), ctrl); return r; };
    const color = (key) => { const i = el('input'); i.type = 'color'; i.value = S[key]; i.oninput = () => { S[key] = i.value; applyStyle(); saveSettings({ [key]: i.value }); }; return i; };
    const range = (key, min, max) => { const i = el('input'); i.type = 'range'; i.min = min; i.max = max; i.value = S[key]; i.oninput = () => { S[key] = +i.value; applyStyle(); saveSettings({ [key]: +i.value }); }; return i; };
    const check = (key, onchg) => { const i = el('input'); i.type = 'checkbox'; i.checked = !!S[key]; i.onchange = () => { saveSettings({ [key]: i.checked }); onchg && onchg(); }; return i; };
    const sel = el('select');
    Object.entries(I18N.names).forEach(([k, v]) => { const o = el('option', null, v); o.value = k; if (k === S.lang) o.selected = true; sel.append(o); });
    sel.onchange = () => { saveSettings({ lang: sel.value }); applyAll(); openSettings(); };
    const radios = el('div');
    [['pinned', l[19]], ['top', l[20]]].forEach(([v, label]) => {
      const r = el('div', 'row rad'); const i = el('input'); i.type = 'radio'; i.name = 'mode'; i.checked = S.mode === v;
      i.onchange = () => saveSettings({ mode: v }); r.append(i, el('span', null, label)); radios.append(r);
    });
    const btns = el('div', 'btns');
    const bExp = el('button', 'ghost', l[21]); bExp.onclick = () => api.exportData();
    const bImp = el('button', 'ghost', l[22]); bImp.onclick = async () => { const t = await api.importData(); if (t) { snap(); tasks = t; render(); } };
    const bClose = el('button', 'ghost', l[28]); bClose.onclick = closeSettings;
    btns.append(bExp, bImp, bClose);
    panel.append(h, row(l[12], color('bg')), row(l[13], color('fg')), row(l[14] + ' ' + '(50–100%)', range('opacity', 50, 100)),
      row(l[15], range('radius', 0, 32)), row(l[16], range('fontSize', 12, 22)), row(l[17], check('showCompleted', render)),
      row(l[23], check('startup')), row(l[18], sel), radios, btns);
    panel.hidden = false;
  }
  $('#gear').onclick = openSettings;

  /* ---------- wiring ---------- */
  const input = $('#newTask');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { addTask(input.value); input.value = ''; } });
  $('#addBtn').onclick = () => { addTask(input.value); input.value = ''; input.focus(); };
  $('#clearBtn').onclick = () => { if (!tasks.some((t) => t.done)) return; snap(); tasks = tasks.filter((t) => !t.done); commit(); };

  document.addEventListener('keydown', (e) => {
    const inField = e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'radio' && e.target.type !== 'range';
    if (e.key === 'Escape') {
      if (!menu.hidden) return closeMenu();
      if (!panel.hidden) return closeSettings();
      if (editing) return;
      return api.hide();
    }
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !(inField && e.target.value)) { e.preventDefault(); return doUndo(); }
    if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && sel) { e.preventDefault(); return moveBy(sel, e.key === 'ArrowUp' ? -1 : 1); }
    if (e.key === 'Delete' && sel && !inField) removeTask(sel);
  });

  // resize grip
  const grip = $('#grip');
  grip.addEventListener('pointerdown', (e) => {
    grip.setPointerCapture(e.pointerId);
    const sx = e.screenX, sy = e.screenY, w = innerWidth, h = innerHeight;
    const mv = (ev) => api.resize(w + ev.screenX - sx, h + ev.screenY - sy);
    const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
  });

  // events from main process
  api.on('focus-input', () => { input.focus(); });
  api.on('open-settings', openSettings);
  api.on('settings', (s) => { S = s; applyAll(); if (!panel.hidden) openSettings(); });
  api.on('tasks:replaced', (t) => { snap(); tasks = t; render(); });

  // refresh relative labels (Today/Tomorrow/overdue) after midnight
  setInterval(render, 60 * 1000);

  const init = await api.init();
  tasks = init.tasks; S = init.settings;
  applyAll();
})();
