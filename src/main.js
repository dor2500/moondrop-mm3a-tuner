const { app, BrowserWindow, session, ipcMain, shell, Menu, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const isDev = !app.isPackaged;
let mainWindow = null;
let tray = null;
let pendingHidCallback = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0c0c0c',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    if (pendingHidCallback) {
      try { pendingHidCallback(''); } catch (_) {}
      pendingHidCallback = null;
    }
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function setupPermissions() {
  const ses = session.defaultSession;

  ses.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'hid' || permission === 'media' || permission === 'clipboard-read') {
      return true;
    }
    return false;
  });

  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'hid' || permission === 'media');
  });

  ses.setDevicePermissionHandler((details) => {
    if (details.deviceType === 'hid') {
      return true;
    }
    return false;
  });

  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    if (pendingHidCallback) {
      try { pendingHidCallback(''); } catch (_) {}
      pendingHidCallback = null;
    }

    const list = (details.deviceList || []).map((d) => ({
      deviceId: d.deviceId,
      vendorId: d.vendorId,
      productId: d.productId,
      productName: d.productName || 'USB Audio Device',
      serialNumber: d.serialNumber || '',
    }));

    if (!mainWindow || mainWindow.isDestroyed()) {
      callback('');
      return;
    }

    pendingHidCallback = callback;
    mainWindow.webContents.send('hid:select-device', list);
  });
}

function setupIpc() {
  ipcMain.on('hid:device-selected', (_event, deviceId) => {
    if (pendingHidCallback) {
      const cb = pendingHidCallback;
      pendingHidCallback = null;
      cb(deviceId || '');
    }
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
  });

  ipcMain.handle('app:save-file', async (_event, { defaultName, content, filters }) => {
    const { dialog } = require('electron');
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName,
      filters: filters || [{ name: 'All Files', extensions: ['*'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('app:open-devtools', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });
}

function setupTray() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  if (!fs.existsSync(iconPath)) return;
  const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('MOONDROP MM3A Sound-Tuning Tool');
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show MM3A Tuner',
      click: () => {
        if (!mainWindow) createWindow();
        else {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupPermissions();
    setupIpc();
    createWindow();
    setupTray();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
