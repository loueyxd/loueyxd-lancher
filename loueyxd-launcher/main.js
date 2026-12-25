const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { Client, Authenticator } = require('minecraft-launcher-core');

const launcher = new Client();
let mainWindow = null;

// Prevent intrusive native error popups on uncaught errors
process.on('uncaughtException', (err) => {
  console.error('[UncaughtException]', err);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('launch-log', {
      text: `[UncaughtException] ${err && err.message ? err.message : String(err)}`,
      color: 'text-rose-400',
    });
  }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  const launcherHtmlPath = path.join(__dirname, 'loueyxd_launcher.html');
  mainWindow.loadFile(launcherHtmlPath);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function saveCharacterProfile(username, character) {
  const safeUser = String(username || 'LoueyXD').replace(/[^A-Za-z0-9_-]/g, '_') || 'LoueyXD';
  const gameRoot = path.join(app.getPath('appData'), '.loueyxd-minecraft');
  const skinsDir = path.join(gameRoot, 'skins');
  fs.mkdirSync(skinsDir, { recursive: true });

  const profilePath = path.join(skinsDir, `${safeUser}.json`);
  fs.writeFileSync(profilePath, JSON.stringify({
    username: safeUser,
    skinId: character.skinId || 'steve',
    capeId: character.capeId || 'none',
    model: character.model || 'classic',
    updatedAt: new Date().toISOString(),
  }, null, 2));

  let skinPngPath = null;
  if (typeof character.customSkinDataUrl === 'string' && character.customSkinDataUrl.startsWith('data:image/png;base64,')) {
    const base64Data = character.customSkinDataUrl.replace(/^data:image\/png;base64,/, '');
    skinPngPath = path.join(skinsDir, `${safeUser}.png`);
    fs.writeFileSync(skinPngPath, Buffer.from(base64Data, 'base64'));
  }

  return { profilePath, skinPngPath };
}

// Allow saving character profile immediately from UI (Apply / Save button)
ipcMain.on('save-character-profile', (event, payload) => {
  const { username = 'LoueyXD', character = null } = payload || {};
  if (!character || typeof character !== 'object') return;
  try {
    const saved = saveCharacterProfile(username, character);
    event.reply('launch-log', { text: `[Skin] Saved profile to ${saved.profilePath}`, color: 'text-emerald-300' });
    if (saved.skinPngPath) {
      event.reply('launch-log', { text: `[Skin] Saved PNG to ${saved.skinPngPath}`, color: 'text-emerald-300' });
    }
  } catch (err) {
    event.reply('launch-log', { text: `[Skin] Error: ${err.message}`, color: 'text-rose-400' });
  }
});

// Listen for real launch requests from the UI
ipcMain.on('launch-game', async (event, config) => {
  const {
    username = 'LoueyXD',
    version = '1.21.4',
    ram = 4,
    javaPath = '',
    fullscreen = false,
    character = null,
  } = config || {};

  const gameRoot = path.join(app.getPath('appData'), '.loueyxd-minecraft');

  // Persist selected character profile locally for launcher/mods
  if (character && typeof character === 'object') {
    try {
      const saved = saveCharacterProfile(username, character);
      if (saved.skinPngPath) {
        event.reply('launch-log', { text: `[Skin] Saved custom skin to ${saved.skinPngPath}`, color: 'text-emerald-300' });
      }
    } catch (skinErr) {
      event.reply('launch-log', { text: `[Skin] Warning: ${skinErr.message}`, color: 'text-amber-300' });
    }
  }

  // Parse version type for modern & legacy Minecraft updates (1.21.5+, 1.22+, 26.x snapshots/releases)
  let cleanVersion = String(version).trim();
  const normalizedVer = cleanVersion.toLowerCase();

  // Strip modded loader prefixes so Mojang version_manifest.json finds the base version
  const moddedPrefixMatch = cleanVersion.match(/^(optifine|fabric|forge|neoforge|quilt)-(.+)$/i);
  if (moddedPrefixMatch) {
    const loaderName = moddedPrefixMatch[1];
    cleanVersion = moddedPrefixMatch[2];
    event.reply('launch-log', {
      text: `[Info] ${loaderName} requires a loader installer. Launching base Minecraft ${cleanVersion}...`,
      color: 'text-amber-300',
    });
  }

  let mcType = 'release';
  if (cleanVersion.toLowerCase().startsWith('b1.') || cleanVersion.toLowerCase().startsWith('beta')) mcType = 'old_beta';
  else if (
    cleanVersion.toLowerCase().startsWith('a1.') ||
    cleanVersion.toLowerCase().startsWith('c0.') ||
    cleanVersion.toLowerCase().startsWith('in-') ||
    cleanVersion.toLowerCase().startsWith('inf-') ||
    cleanVersion.toLowerCase().startsWith('rd-') ||
    cleanVersion.toLowerCase().startsWith('alpha')
  ) {
    mcType = 'old_alpha';
  } else if (
    /^\d{2}w\d{2}[a-z0-9_-]*$/i.test(cleanVersion) ||
    normalizedVer.includes('snapshot') ||
    normalizedVer.includes('rc') ||
    normalizedVer.includes('pre') ||
    normalizedVer.includes('experimental')
  ) {
    mcType = 'snapshot';
  }

  const parsedRam = Math.max(2, Math.min(32, Number(ram) || 4));
  const opts = {
    authorization: Authenticator.getAuth(username),
    root: gameRoot,
    version: {
      number: cleanVersion,
      type: mcType,
    },
    memory: {
      max: `${parsedRam}G`,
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
    event.reply('launch-log', { text: `[Core] Starting download/launch for ${version} (${mcType}) as ${username}...`, color: 'text-emerald-400' });
    await launcher.launch(opts);
  } catch (err) {
    const errMessage = err && err.message ? err.message : 'Unknown error while launching Minecraft.';
    event.reply('launch-error', errMessage);
  }
});

// Forward Minecraft launcher events back to UI console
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

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
