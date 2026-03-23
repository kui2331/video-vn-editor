import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('electronAPI', {
    selectAssetFolder: () => ipcRenderer.invoke('assets:select-folder'),
    openProject: () => ipcRenderer.invoke('project:open'),
    saveProject: (project) => ipcRenderer.invoke('project:save', project),
    openPreview: (project) => ipcRenderer.invoke('preview:open', project),
    getPreviewProject: () => ipcRenderer.invoke('preview:get-project'),
});
//# sourceMappingURL=preload.js.map