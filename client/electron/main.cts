import { app, BrowserWindow, dialog, Menu } from 'electron';
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import text from '../resources/en.json';

app.setName(text.appName);
app.setAppUserModelId('com.infoflex.pos');

async function openClient() {
  if (!app.isPackaged && existsSync('.env')) process.loadEnvFile('.env');
  const protocol = process.env.INFOFLEX_TLS_CERT_PATH ? 'https' : 'http';
  const localServer = `${protocol}://${hostname()}:${process.env.INFOFLEX_PORT ?? '4310'}`;
  const server = new URL(process.env.INFOFLEX_SERVER_URL || localServer);
  if (!['https:', 'http:'].includes(server.protocol) || server.username || server.password ||
      server.pathname !== '/' || server.search || server.hash) throw new Error(text.desktopError);

  Menu.setApplicationMenu(null);
  const window = new BrowserWindow({
    title: text.appName, icon: join(__dirname, '../public/infoflex.ico'),
    width: 1280, height: 840, minWidth: 720, minHeight: 640, show: false,
    backgroundColor: '#07172f',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.session.setPermissionRequestHandler((_web, _permission, done) => done(false));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-redirect', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  await window.loadURL(server.origin);
}

app.whenReady().then(openClient).catch(() => {
  dialog.showErrorBox(text.appName, text.desktopError);
  app.quit();
});
app.on('window-all-closed', () => app.quit());
