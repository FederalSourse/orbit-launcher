'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbit', {
  /** Call a whitelisted main-process action. Resolves with data or rejects with Error(message). */
  async call(channel, ...args) {
    const res = await ipcRenderer.invoke('orbit:call', channel, args);
    if (!res || res.ok !== true) {
      throw new Error((res && res.error) || 'Неизвестная ошибка');
    }
    return res.data;
  },
  /** Subscribe to launcher events. Returns an unsubscribe function. */
  onEvent(callback) {
    const handler = (_event, payload) => {
      try {
        callback(payload);
      } catch (err) {
        console.error('renderer event handler failed', err);
      }
    };
    ipcRenderer.on('orbit:event', handler);
    return () => ipcRenderer.removeListener('orbit:event', handler);
  },
  /** Subscribe to window maximize/focus state. */
  onWindowState(callback) {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('orbit:window-state', handler);
    return () => ipcRenderer.removeListener('orbit:window-state', handler);
  },
});
