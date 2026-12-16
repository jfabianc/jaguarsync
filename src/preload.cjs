const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jaguar", {
  chooseFolder: title => ipcRenderer.invoke("choose-folder", title),
  scanLibrary: directory => ipcRenderer.invoke("scan-library", directory),
  scanDevice: destination => ipcRenderer.invoke("scan-device", destination),
  contrastDeviceLibrary: options => ipcRenderer.invoke("contrast-device-library", options),
  getTrackCover: filePath => ipcRenderer.invoke("get-track-cover", filePath),
  onSyncProgress: callback => {
    const handler = (_event, progress) => callback(progress);
    ipcRenderer.on("sync-progress", handler);
    return () => ipcRenderer.removeListener("sync-progress", handler);
  },
  onScanProgress: callback => {
    const handler = (_event, progress) => callback(progress);
    ipcRenderer.on("scan-progress", handler);
    return () => ipcRenderer.removeListener("scan-progress", handler);
  },
  listDevices: () => ipcRenderer.invoke("list-devices"),
  planSync: options => ipcRenderer.invoke("plan-sync", options),
  syncTracks: options => ipcRenderer.invoke("sync-tracks", options),
  loadPlaylists: (libraryRoot = "") => ipcRenderer.invoke("load-playlists", libraryRoot),
  savePlaylists: (playlists, libraryRoot = "") => ipcRenderer.invoke("save-playlists", playlists, libraryRoot),
  audioUrl: filePath => `file://${filePath.split("/").map(encodeURIComponent).join("/")}`,
});
