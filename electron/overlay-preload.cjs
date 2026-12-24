const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('gamePanel', {
  action: (action, value) => ipcRenderer.invoke('overlay:action', action, value),
  listen: callback => {
    const listener = (_, command) => callback(command)
    ipcRenderer.on('overlay:command', listener)
    return () => ipcRenderer.removeListener('overlay:command', listener)
  },
})
