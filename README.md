# GlanceList

A frameless to-do widget that lives on your Windows desktop.

## Get the Windows installer (no installs on your PC — GitHub builds it)
1. Create a free GitHub repository (e.g. `glancelist`).
2. Upload everything in this folder, including the `.github` folder.
3. Open the **Actions** tab → **Build Windows app** → **Run workflow** (it also runs on every push).
4. After ~3–5 minutes open the finished run and download **GlanceList-Windows** (contains the Setup .exe and a Portable .exe).

## Or run it locally (needs Node.js)
    npm install
    npm start

## Usage
- **Ctrl+Alt+T** summon the widget, type, Enter.
- Double-click a task to edit, right-click for the menu, drag to reorder or **Ctrl+↑/↓**, **Ctrl+Z** undo, **Esc** hide.
- Tray icon: show/hide, pin to desktop / always on top, start with Windows, settings, export/import.
- Drag the top strip or the counter text to move; drag the bottom-right corner to resize.
- Data: `%APPDATA%\glancelist\tasks.json` (local only, no network).
