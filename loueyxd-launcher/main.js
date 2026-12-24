const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { Client, Authenticator } = require('minecraft-launcher-core');

const launcher = new Client();
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 760,
    minWidth: 960,
    minHeight: 620,
    title: 'LoueyXD Launcher',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'loueyxd_launcher.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('launch-game', async (event, config) => {
  const {
    username = 'LoueyXD',
    version = '1.21.4',
    ram = 4,
    javaPath = '',
    fullscreen = false,
  } = config || {};

  const gameRoot = path.join(app.getPath('appData'), '.loueyxd-minecraft');

  let mcType = 'release';
  if (version.startsWith('b1.')) mcType = 'old_beta';
  else if (version.startsWith('a1.') || version.startsWith('c0.') || version.startsWith('in-')) mcType = 'old_alpha';
  else if (version.includes('w')) mcType = 'snapshot';

  const opts = {
    authorization: Authenticator.getAuth(username),
    root: gameRoot,
    version: {
      number: version,
      type: mcType,
    },
    memory: {
      max: `${ram}G`,
      min: '2G',
    },
    window: {
      fullscreen: Boolean(fullscreen),
    },
  };

  if (javaPath && javaPath.trim().length > 0) {
    opts.javaPath = javaPath.trim();
  }

  try {
    event.reply('launch-log', { text: `[Core] Starting download/launch for ${version} as ${username}...`, color: 'text-emerald-400' });
    await launcher.launch(opts);
  } catch (err) {
    event.reply('launch-error', err.message || 'Unknown error while launching Minecraft.');
  }
});

launcher.on('debug', (e) => {
  if (mainWindow) mainWindow.webContents.send('launch-log', { text: `[Debug] ${e}`, color: 'text-zinc-500' });
});

launcher.on('data', (e) => {
  if (mainWindow) mainWindow.webContents.send('launch-log', { text: e, color: 'text-zinc-300' });
});

launcher.on('progress', (e) => {
  if (mainWindow && e.total > 0) {
    const percent = Math.round((e.task / e.total) * 100);
    mainWindow.webContents.send('launch-progress', {
      percent,
      status: `جاري تحميل ${e.type} (${e.task}/${e.total})...`,
    });
  }
});

launcher.on('close', (code) => {
  if (mainWindow) {
    mainWindow.webContents.send('launch-closed', code);
  }
});
