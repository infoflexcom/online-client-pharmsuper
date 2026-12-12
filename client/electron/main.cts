import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import text from '../resources/en.json';

app.setName(text.appName);
app.setAppUserModelId('com.infoflex.pos');
let localServerProcess: ChildProcess | undefined;

type InstallMode = { mode: 'server' } | { mode: 'client'; serverUrl: string };

function savedInstallMode(): InstallMode | undefined {
  if (process.env.INFOFLEX_SERVER_MODE === 'server') return { mode: 'server' };
  if (process.env.INFOFLEX_SERVER_URL) return { mode: 'client', serverUrl: process.env.INFOFLEX_SERVER_URL };
  const path = join(app.getPath('userData'), 'connection.json');
  if (!existsSync(path)) return undefined;
  try {
    const config = JSON.parse(readFileSync(path, 'utf8')) as InstallMode;
    if (config.mode === 'server') return config;
    if (config.mode === 'client' && typeof config.serverUrl === 'string') return config;
  } catch { /* reconfigure with the startup wizard */ }
  return undefined;
}

async function chooseInstallMode(): Promise<InstallMode | undefined> {
  return new Promise((resolve) => {
    let selected: InstallMode | undefined;
    const window = new BrowserWindow({
      title: text.appName, icon: join(__dirname, '../public/infoflex.ico'),
      width: 620, height: 650, resizable: false, show: false,
      webPreferences: { preload: join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    ipcMain.handle('infoflex:configure', (_event, input: unknown) => {
      if (!input || typeof input !== 'object') throw new Error(text.invalidServerAddress);
      const value = input as { mode?: unknown; serverUrl?: unknown };
      if (value.mode === 'server') selected = { mode: 'server' };
      else if (value.mode === 'client' && typeof value.serverUrl === 'string') {
        const url = new URL(value.serverUrl);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
          throw new Error(text.invalidServerAddress);
        selected = { mode: 'client', serverUrl: url.origin };
      } else throw new Error(text.invalidServerAddress);
      const path = join(app.getPath('userData'), 'connection.json');
      mkdirSync(app.getPath('userData'), { recursive: true });
      writeFileSync(path, JSON.stringify(selected), { mode: 0o600 });
      window.close();
      return true;
    });
    window.once('closed', () => { ipcMain.removeHandler('infoflex:configure'); resolve(selected); });
    window.once('ready-to-show', () => window.show());
    void window.loadFile(join(__dirname, 'startup.html'));
  });
}

async function startLocalServer() {
  const port = process.env.INFOFLEX_PORT ?? '4310';
  const origin = `${process.env.INFOFLEX_TLS_CERT_PATH ? 'https' : 'http'}://127.0.0.1:${port}`;
  const appRoot = app.getAppPath();
  const serverEntry = join(appRoot, 'dist', 'server', 'src', 'main.js');
  if (!existsSync(serverEntry)) throw new Error(text.serverMissing);
  const dataDirectory = join(app.getPath('userData'), 'data');
  mkdirSync(dataDirectory, { recursive: true });
  const diagnosticsDirectory = process.env.INFOFLEX_DIAGNOSTICS_DIR;
  let serverLogDescriptor: number | undefined;
  if (diagnosticsDirectory) {
    mkdirSync(diagnosticsDirectory, { recursive: true });
    serverLogDescriptor = openSync(join(diagnosticsDirectory, 'server-output.log'), 'a');
  }
  localServerProcess = spawn(process.execPath, [serverEntry], {
    // app.getAppPath() is app.asar in packaged builds, not a valid OS working directory.
    // Use a real per-user directory; packaged migration paths are resolved from import.meta.url.
    cwd: app.getPath('userData'),
    windowsHide: true,
    stdio: serverLogDescriptor === undefined ? 'ignore' : ['ignore', serverLogDescriptor, serverLogDescriptor],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      INFOFLEX_PORT: port,
      INFOFLEX_DB_PATH: process.env.INFOFLEX_DB_PATH || join(dataDirectory, 'infoflex.sqlite'),
    },
  });
  localServerProcess.once('error', (error) => {
    if (diagnosticsDirectory) appendFileSync(join(diagnosticsDirectory, 'server-output.log'), `spawn error: ${error.stack ?? error.message}\n`);
  });
  const startedAt = Date.now();
  while (Date.now() - startedAt < 30_000) {
    try {
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return origin;
    } catch { /* server is starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(text.serverStartFailed);
}

async function openClient() {
  if (!app.isPackaged && existsSync('.env')) process.loadEnvFile('.env');
  const mode = savedInstallMode() ?? await chooseInstallMode();
  if (!mode) { app.quit(); return; }
  const origin = mode.mode === 'client' ? mode.serverUrl : await startLocalServer();
  const server = new URL(origin);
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

app.whenReady().then(openClient).catch((error: unknown) => {
  const diagnosticsDirectory = process.env.INFOFLEX_DIAGNOSTICS_DIR;
  if (diagnosticsDirectory) {
    mkdirSync(diagnosticsDirectory, { recursive: true });
    const detail = error instanceof Error ? error.stack ?? error.message : String(error);
    appendFileSync(join(diagnosticsDirectory, 'desktop-main.log'), `${new Date().toISOString()} ${detail}\n`);
  }
  dialog.showErrorBox(text.appName, text.desktopError);
  app.quit();
});
app.on('before-quit', () => { if (localServerProcess && !localServerProcess.killed) localServerProcess.kill(); });
app.on('window-all-closed', () => app.quit());
