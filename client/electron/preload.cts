import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('infoflexStartup', {
  configure: (mode: 'server' | 'client', serverUrl?: string) =>
    ipcRenderer.invoke('infoflex:configure', { mode, serverUrl }),
});
