const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, dialog, Notification, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const I18N = require('./renderer/i18n.js');

app.setAppUserModelId('com.glancelist.app');
if (!app.requestSingleInstanceLock()) { app.quit(); }

const dataDir = app.getPath('userData');
const tasksFile = path.join(dataDir, 'tasks.json');
const settingsFile = path.join(dataDir, 'settings.json');
const iconPath = path.join(__dirname, 'assets', 'icon.png');

let win, tray, helper, saveTimer;
let settings = {};

const defaults = () => ({
  bg: '#0b0b0f', fg: '#ffffff', opacity: 100, radius: 18, fontSize: 15,
  showCompleted: true, lang: I18N.has(app.getLocale().slice(0, 2)) ? app.getLocale().slice(0, 2) : 'en',
  mode: 'pinned', startup: true, bounds: null, lastReminder: ''
});

function readJSON(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } }
function writeJSON(f, data) {
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(data, null, 2)); fs.renameSync(f + '.tmp', f); } catch (e) { console.error(e); }
}
const readTasks = () => { const t = readJSON(tasksFile, []); return Array.isArray(t) ? t : []; };
const saveSettings = () => writeJSON(settingsFile, settings);
const L = () => I18N.get(settings.lang);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ---- tiny persistent PowerShell helper: send window to bottom / hide from Alt-Tab ---- */
const PS = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x,int y,int cx,int cy,uint f);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h,int i,int v);
}
"@
while(($l=[Console]::In.ReadLine()) -ne $null){
 $p=$l.Split(' '); $h=[IntPtr][int64]$p[1];
 if($p[0] -eq 'B'){[W]::SetWindowPos($h,[IntPtr]1,0,0,0,0,0x13)|Out-Null}
 if($p[0] -eq 'T'){$s=[W]::GetWindowLong($h,-20); $s=($s -bor 0x80) -band (-bnot 0x40000); [W]::SetWindowLong($h,-20,$s)|Out-Null; [W]::SetWindowPos($h,[IntPtr]0,0,0,0,0,0x37)|Out-Null}
}`;
function helperSend(cmd) {
  if (process.platform !== 'win32' || !win) return;
  try {
    if (!helper) {
      helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      helper.on('exit', () => { helper = null; });
      helper.stdin.on('error', () => {});
    }
    helper.stdin.write(`${cmd} ${win.getNativeWindowHandle().readInt32LE(0)}\n`);
  } catch (e) { console.error(e); }
}
const sendToBottom = () => { if (settings.mode === 'pinned') helperSend('B'); };

function applyMode() {
  if (!win) return;
  if (settings.mode === 'top') win.setAlwaysOnTop(true, 'floating');
  else { win.setAlwaysOnTop(false); sendToBottom(); }
}

function summon() {
  if (!win) return;
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.focus();
  win.webContents.send('focus-input');
  if (settings.mode !== 'top') win.setAlwaysOnTop(false); else win.setAlwaysOnTop(true, 'floating');
}
const toggle = () => (win.isVisible() ? win.hide() : summon());

function validBounds(b) {
  if (!b) return false;
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y < a.y + a.height - 40 && b.y + b.height > a.y + 20;
  });
}

function createWindow() {
  let b = settings.bounds;
  if (!validBounds(b)) {
    const wa = screen.getPrimaryDisplay().workArea;
    b = { width: 340, height: 520, x: wa.x + wa.width - 364, y: wa.y + 24 };
  }
  win = new BrowserWindow({
    ...b, minWidth: 240, minHeight: 220, frame: false, transparent: true, hasShadow: false,
    skipTaskbar: true, resizable: true, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.showInactive(); helperSend('T'); applyMode(); });
  win.on('blur', sendToBottom);
  const persistBounds = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (win && !win.isDestroyed()) { settings.bounds = win.getBounds(); saveSettings(); } }, 400); };
  win.on('move', persistBounds);
  win.on('resize', persistBounds);
}

/* ---- tray ---- */
function pushSettings() { if (win && !win.isDestroyed()) win.webContents.send('settings', settings); }
function patchSettings(p) {
  Object.assign(settings, p);
  saveSettings();
  if ('mode' in p) applyMode();
  if ('startup' in p && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!settings.startup });
  buildTray();
}
async function doExport() {
  const r = await dialog.showSaveDialog(win, { defaultPath: 'glancelist-backup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  writeJSON(r.filePath, { app: 'GlanceList', exportedAt: new Date().toISOString(), tasks: readTasks() });
  return true;
}
async function doImport() {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const raw = readJSON(r.filePaths[0], null);
  const arr = Array.isArray(raw) ? raw : raw && Array.isArray(raw.tasks) ? raw.tasks : null;
  if (!arr) return null;
  const tasks = arr.filter(x => x && typeof x.text === 'string').map(x => ({
    id: String(x.id || Date.now() + Math.random()), text: x.text, done: !!x.done, due: /^\d{4}-\d{2}-\d{2}$/.test(x.due || '') ? x.due : null
  }));
  writeJSON(tasksFile, tasks);
  return tasks;
}
function buildTray() {
  const l = L();
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
    tray.setToolTip('GlanceList');
    tray.on('click', toggle);
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: l[24], click: toggle },
    { type: 'separator' },
    { label: l[19], type: 'radio', checked: settings.mode === 'pinned', click: () => { patchSettings({ mode: 'pinned' }); pushSettings(); } },
    { label: l[20], type: 'radio', checked: settings.mode === 'top', click: () => { patchSettings({ mode: 'top' }); pushSettings(); } },
    { type: 'separator' },
    { label: l[17], type: 'checkbox', checked: settings.showCompleted, click: (i) => { patchSettings({ showCompleted: i.checked }); pushSettings(); } },
    { label: l[23], type: 'checkbox', checked: !!settings.startup, click: (i) => { patchSettings({ startup: i.checked }); pushSettings(); } },
    { label: l[26], click: () => { summon(); win.webContents.send('open-settings'); } },
    { type: 'separator' },
    { label: l[21], click: doExport },
    { label: l[22], click: async () => { const t = await doImport(); if (t) win.webContents.send('tasks:replaced', t); } },
    { type: 'separator' },
    { label: l[25], click: () => app.quit() }
  ]));
}

/* ---- 9:00 reminder ---- */
function checkReminders() {
  const now = new Date();
  if (now.getHours() < 9) return;
  const today = ymd(now);
  if (settings.lastReminder === today) return;
  settings.lastReminder = today; saveSettings();
  const due = readTasks().filter(x => !x.done && x.due === today);
  if (!due.length || !Notification.isSupported()) return;
  const body = due.slice(0, 5).map(x => '• ' + x.text).join('\n') + (due.length > 5 ? `\n+${due.length - 5}` : '');
  const n = new Notification({ title: `${L()[27]} (${due.length})`, body, icon: iconPath });
  n.on('click', summon);
  n.show();
}

/* ---- IPC ---- */
ipcMain.handle('init', () => ({ tasks: readTasks(), settings }));
ipcMain.on('tasks:save', (_e, t) => { if (Array.isArray(t)) writeJSON(tasksFile, t); });
ipcMain.handle('settings:save', (_e, p) => { patchSettings(p || {}); return settings; });
ipcMain.on('win:resize', (_e, { w, h }) => {
  if (!win) return;
  const b = win.getBounds();
  win.setBounds({ x: b.x, y: b.y, width: Math.max(240, Math.round(w)), height: Math.max(220, Math.round(h)) });
});
ipcMain.on('win:hide', () => win && win.hide());
ipcMain.handle('data:export', doExport);
ipcMain.handle('data:import', doImport);

app.on('second-instance', summon);
app.whenReady().then(() => {
  settings = Object.assign(defaults(), readJSON(settingsFile, {}));
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!settings.startup });
  createWindow();
  buildTray();
  globalShortcut.register('Control+Alt+T', summon);
  checkReminders();
  setInterval(checkReminders, 60 * 1000);
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (helper) try { helper.kill(); } catch {} });
app.on('window-all-closed', (e) => e.preventDefault());
