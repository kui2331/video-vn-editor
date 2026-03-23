const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  selectAssetFolder: () => ipcRenderer.invoke('assets:select-folder'),
  refreshAssetFolder: (folderPath: string) => ipcRenderer.invoke('assets:refresh-folder', folderPath),
  openProject: () => ipcRenderer.invoke('project:open'),
  saveProject: (project: unknown) => ipcRenderer.invoke('project:save', project),
  exportGame: (project: unknown) => ipcRenderer.invoke('game:export', project),
  openPreview: (project: unknown) => ipcRenderer.invoke('preview:open', project),
  getPreviewProject: () => ipcRenderer.invoke('preview:get-project'),
})
