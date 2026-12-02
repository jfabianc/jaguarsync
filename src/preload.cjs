const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jaguar", {
  chooseFolder: title => ipcRenderer.invoke("choose-folder", title),
  scanLibrary: directory => ipcRenderer.invoke("scan-library", directory),
  listDevices: () => ipcRenderer.invoke("list-devices"),
  planSync: options => ipcRenderer.invoke("plan-sync", options),
  syncTracks: options => ipcRenderer.invoke("sync-tracks", options),
  loadPlaylists: () => ipcRenderer.invoke("load-playlists"),
  savePlaylists: playlists => ipcRenderer.invoke("save-playlists", playlists),
  audioUrl: filePath => `jaguar-audio://local${filePath.split("/").map(encodeURIComponent).join("/")}`,
});
