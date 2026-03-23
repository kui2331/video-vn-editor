"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
    selectAssetFolder: () => ipcRenderer.invoke('assets:select-folder'),
    refreshAssetFolder: (folderPath) => ipcRenderer.invoke('assets:refresh-folder', folderPath),
    openProject: () => ipcRenderer.invoke('project:open'),
    saveProject: (project) => ipcRenderer.invoke('project:save', project),
    exportGame: (project) => ipcRenderer.invoke('game:export', project),
    openPreview: (project) => ipcRenderer.invoke('preview:open', project),
    getPreviewProject: () => ipcRenderer.invoke('preview:get-project'),
});
//# sourceMappingURL=preload.cjs.map