const { app, BrowserWindow, dialog, ipcMain, screen } = require("electron");
const { createReadStream, createWriteStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { parseFile } = require("music-metadata");
const sharp = require("sharp");
const { contrastTracks } = require("./trackContrast.cjs");
const { stripEmbeddedCover } = require("./stripCover.cjs");

const AUDIO_EXTENSIONS = new Set([
  ".aac", ".aiff", ".ape", ".flac", ".m4a", ".m4b", ".mp3", ".oga",
  ".ogg", ".opus", ".wav", ".wma",
]);

if (process.platform === "linux") {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
  app.commandLine.appendSwitch("disable-gpu");
  app.disableHardwareAcceleration();
}

function createWindow() {
  const { width: workAreaWidth, height: workAreaHeight } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(1700, Math.max(960, Math.floor(workAreaWidth * 0.94))),
    height: Math.min(1800, Math.max(640, Math.floor(workAreaHeight * 0.92))),
    minWidth: Math.min(920, workAreaWidth),
    minHeight: Math.min(600, workAreaHeight),
    icon: path.join(__dirname, "assets", "jaguarsync-icon.png"),
    backgroundColor: "#17100a",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.once("ready-to-show", () => {
    window.center();
    window.show();
    window.focus();
  });
  window.loadFile(path.join(__dirname, "index.html"));
}

function trackDestination(track, destination) {
  const artist = safeSegment(track.albumArtist || track.artist || track.performer || "Artista desconocido");
  const album = safeSegment(track.album || "Álbum desconocido");
  return path.join(destination, artist, album, path.basename(track.path));
}

function getTrackTargets(tracks, destination) {
  const counts = new Map();
  return tracks.map(track => {
    const original = trackDestination(track, destination);
    const key = original.toLowerCase();
    const count = counts.get(key) || 0;
    counts.set(key, count + 1);
    if (count === 0) return { track, target: original };
    const extension = path.extname(original);
    const name = path.basename(original, extension);
    return {
      track,
      target: path.join(path.dirname(original), `${name} (${count + 1})${extension}`),
    };
  });
}

function safeSegment(value) {
  const safe = String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return safe && safe !== "." && safe !== ".." ? safe : "Sin título";
}

function isStorageVolume(name) {
  const normalized = name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return /^(internal shared storage|internal storage|shared storage|almacenamiento interno compartido|almacenamiento interno|memoria interna|phone|sd card|tarjeta sd|external storage)$/.test(normalized);
}

async function resolveMtpDestination(destination) {
  const match = path.resolve(destination).match(/^(.*\/gvfs\/mtp:[^/]+)$/);
  if (!match) return destination;
  const mountRoot = match[1];
  const children = await fs.readdir(mountRoot, { withFileTypes: true });
  const volume = children.find(child => child.isDirectory() && isStorageVolume(child.name));
  if (!volume) {
    throw new Error("No se encontró el almacenamiento interno del teléfono. Desbloquéalo, abre su almacenamiento desde el gestor de archivos y vuelve a intentarlo.");
  }
  return path.join(mountRoot, volume.name);
}

async function getPlan({ destination, tracks, mode }) {
  if (!destination || !Array.isArray(tracks) || !["copy", "mirror"].includes(mode)) {
    throw new Error("Faltan datos válidos para preparar la sincronización.");
  }
  destination = await resolveMtpDestination(destination);
  const resolvedDestination = await fs.realpath(destination);
  const musicRoot = path.join(resolvedDestination, "Music");
  const entries = [];
  const wanted = new Set();
  for (const { track, target } of getTrackTargets(tracks, musicRoot)) {
    await assertNoSymlinkComponents(resolvedDestination, target);
    wanted.add(path.resolve(target));
    let action = "copy";
    try {
      const current = await fs.stat(target);
      const source = await fs.stat(track.path);
      action = current.size === source.size && current.mtimeMs >= source.mtimeMs
        ? "same"
        : "update";
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    entries.push({ source: track.path, target, action });
  }
  const deletions = mode === "mirror"
    ? await findUnmatchedAudio(musicRoot, wanted)
    : [];
  return { entries, deletions, musicRoot };
}

async function assertNoSymlinkComponents(root, target) {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("La ruta de destino sale de la carpeta seleccionada.");
  }
  let current = root;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) {
        throw new Error("No se puede sincronizar a través de enlaces simbólicos en el dispositivo.");
      }
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
  }
}

async function findUnmatchedAudio(root, wanted) {
  const deletions = [];
  async function visit(directory) {
    let children;
    try {
      children = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const child of children) {
      const absolute = path.join(directory, child.name);
      if (child.isSymbolicLink()) continue;
      if (child.isDirectory()) {
        await visit(absolute);
      } else if (child.isFile() && AUDIO_EXTENSIONS.has(path.extname(child.name).toLowerCase())
        && !wanted.has(path.resolve(absolute))) {
        deletions.push(absolute);
      }
    }
  }
  await visit(root);
  return deletions;
}

const FOLDER_COVER_NAMES = [
  "cover.jpg", "cover.jpeg", "cover.png", "cover.webp", "cover.gif",
  "front.jpg", "front.jpeg", "front.png", "front.webp",
  "folder.jpg", "folder.jpeg", "folder.png", "folder.webp",
  "album.jpg", "album.jpeg", "album.png", "album.webp",
];

async function findFolderCover(directory) {
  let names;
  try {
    names = await fs.readdir(directory);
  } catch {
    return null;
  }
  const byLowerName = new Map(names.map(name => [name.toLowerCase(), name]));
  for (const preferred of FOLDER_COVER_NAMES) {
    const actual = byLowerName.get(preferred);
    if (actual) return path.join(directory, actual);
  }
  const generic = names.find(name => /^(cover|front|folder|album)\.(jpe?g|png|webp|gif)$/i.test(name));
  return generic ? path.join(directory, generic) : null;
}

async function loadCoverImage(filePath) {
  try {
    const metadata = await parseFile(filePath, { skipCovers: false });
    const picture = metadata.common.picture?.[0];
    if (picture?.data?.length) {
      return { data: Buffer.from(picture.data), mime: picture.format || "image/jpeg" };
    }
  } catch {
    // Sin imagen incrustada legible; se busca una carátula externa de la carpeta.
  }
  const folderCover = await findFolderCover(path.dirname(filePath));
  if (!folderCover) return null;
  try {
    return { data: await fs.readFile(folderCover), mime: "" };
  } catch {
    return null;
  }
}

async function extractCover(track, targetDirectory, coverSize) {
  if (!track?.path) return false;
  const cover = await loadCoverImage(track.path);
  if (!cover) return false;
  await fs.mkdir(targetDirectory, { recursive: true });
  const image = sharp(cover.data);
  if (coverSize !== "original") {
    const size = Number(coverSize);
    image.resize(size, size, { fit: "inside", withoutEnlargement: true });
  }
  await image
    .jpeg({ quality: 90 })
    .toFile(path.join(targetDirectory, "cover.jpg"));
  return true;
}

async function copyTrackFile(entry, removeEmbeddedCover) {
  if (removeEmbeddedCover) {
    try {
      const sourceBuffer = await fs.readFile(entry.source);
      const stripped = stripEmbeddedCover(sourceBuffer, path.extname(entry.source));
      await fs.writeFile(entry.target, stripped || sourceBuffer);
      const stat = await fs.stat(entry.source);
      await fs.utimes(entry.target, stat.atime, stat.mtime).catch(() => {});
      return;
    } catch {
      // Si no se puede limpiar en memoria, se copia el archivo tal cual.
    }
  }
  try {
    await fs.copyFile(entry.source, entry.target);
  } catch (error) {
    if (error.code !== "ENOTSUP" && error.code !== "EOPNOTSUPP") throw error;
    await pipeline(createReadStream(entry.source), createWriteStream(entry.target));
  }
}

async function syncTracks(options, onProgress = null) {
  const plan = await getPlan(options);
  const syncRoot = plan.musicRoot;
  await fs.mkdir(syncRoot, { recursive: true });
  const processedCovers = new Set();
  const total = plan.entries.length + plan.deletions.length;
  let processed = 0;
  const reportProgress = current => {
    onProgress?.({ processed, total, current });
  };
  reportProgress("");
  for (const entry of plan.entries) {
    if (entry.action !== "same") {
      await fs.mkdir(path.dirname(entry.target), { recursive: true });
      await copyTrackFile(entry, options.covers === "extract");
    }
    const coverDirectory = path.dirname(entry.target);
    if (options.covers === "extract" && !processedCovers.has(coverDirectory)) {
      const hasCover = await extractCover(
        options.tracks.find(track => track.path === entry.source),
        coverDirectory,
        options.coverSize,
      );
      if (hasCover) processedCovers.add(coverDirectory);
    }
    processed++;
    reportProgress(path.basename(entry.target));
  }
  for (const file of plan.deletions) {
    await fs.unlink(file);
    processed++;
    reportProgress(path.basename(file));
  }
  return {
    copied: plan.entries.filter(entry => entry.action === "copy").length,
    updated: plan.entries.filter(entry => entry.action === "update").length,
    unchanged: plan.entries.filter(entry => entry.action === "same").length,
    deleted: plan.deletions.length,
    musicRoot: plan.musicRoot,
    files: plan.entries
      .filter(entry => entry.action !== "same")
      .map(entry => ({ source: entry.source, target: entry.target, action: entry.action })),
  };
}

async function collectAudioFiles(directory, files = []) {
  const children = await fs.readdir(directory, { withFileTypes: true });
  for (const child of children) {
    if (child.name.startsWith(".")) continue;
    const absolute = path.join(directory, child.name);
    if (child.isSymbolicLink()) continue;
    if (child.isDirectory()) {
      await collectAudioFiles(absolute, files);
    } else if (child.isFile() && AUDIO_EXTENSIONS.has(path.extname(child.name).toLowerCase())) {
      files.push(absolute);
    }
  }
  return files;
}

async function readTrackMetadata(absolute) {
  const fallback = {
    id: absolute,
    path: absolute,
    title: path.basename(absolute, path.extname(absolute)),
    artist: "",
    albumArtist: "",
    performer: "",
    album: "",
    genre: "",
    year: 0,
    trackNumber: 0,
    duration: 0,
    format: path.extname(absolute).slice(1).toLowerCase(),
    codec: "",
    bitrate: 0,
    sampleRate: 0,
    bitsPerSample: 0,
    channels: 0,
    lossless: false,
  };
  try {
    const metadata = await parseFile(absolute, { skipCovers: true });
    return {
      track: {
        ...fallback,
        title: metadata?.common.title || fallback.title,
        artist: metadata?.common.artist || "",
        albumArtist: metadata?.common.albumartist || metadata?.common.albumartists?.[0] || "",
        performer: metadata?.common.artist || "",
        album: metadata?.common.album || "",
        genre: (metadata?.common.genre || []).join(", "),
        year: metadata?.common.year || 0,
        trackNumber: metadata?.common.track?.no || 0,
        duration: metadata?.format.duration || 0,
        format: metadata?.format.container || fallback.format,
        codec: metadata?.format.codec || "",
        bitrate: Math.round(metadata?.format.bitrate || 0),
        sampleRate: metadata?.format.sampleRate || 0,
        bitsPerSample: metadata?.format.bitsPerSample || 0,
        channels: metadata?.format.numberOfChannels || 0,
        lossless: Boolean(metadata?.format.lossless),
      },
      failed: false,
    };
  } catch {
    return { track: fallback, failed: true };
  }
}

async function walkAudio(directory, options = {}) {
  const files = await collectAudioFiles(directory);
  const tracks = new Array(files.length);
  let next = 0;
  let processed = 0;
  let failed = 0;
  const concurrency = Math.min(8, Math.max(1, files.length));

  async function worker() {
    while (next < files.length) {
      const index = next++;
      const result = await readTrackMetadata(files[index]);
      tracks[index] = result.track;
      if (result.failed) failed++;
      processed++;
      if (options.onProgress && (processed % 100 === 0 || processed === files.length)) {
        options.onProgress({ processed, total: files.length, failed });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return tracks;
}

async function scanAudio(directory, sender = null) {
  let lastProgress = null;
  const tracks = await walkAudio(directory, {
    onProgress: progress => {
      lastProgress = progress;
      sender?.send("scan-progress", progress);
    },
  });
  if (lastProgress?.failed) {
    console.warn(`JaguarSync: ${lastProgress.failed} archivo(s) sin metadatos legibles; se usaron los nombres de archivo.`);
  }
  return tracks;
}

async function getTrackCover(filePath) {
  if (!filePath || typeof filePath !== "string") return null;
  const cover = await loadCoverImage(filePath);
  if (!cover?.data?.length) return null;
  try {
    const resized = await sharp(cover.data)
      .rotate()
      .resize(600, 600, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { mime: "image/jpeg", data: resized.toString("base64") };
  } catch {
    return {
      mime: cover.mime || "image/jpeg",
      data: Buffer.from(cover.data).toString("base64"),
    };
  }
}

async function scanDevice(destination, sender = null) {
  if (!destination || typeof destination !== "string") {
    throw new Error("Selecciona primero un dispositivo para analizarlo.");
  }
  const resolved = await fs.realpath(await resolveMtpDestination(destination));
  const musicRoot = path.join(resolved, "Music");
  try {
    if ((await fs.stat(musicRoot)).isDirectory()) return scanAudio(musicRoot, sender);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return scanAudio(resolved, sender);
}

async function listDevices() {
  const devices = new Map();
  function addDevice(devicePath, kind, name = path.basename(devicePath).replace(/^mtp:host=/, "").replace(/_/g, " ")) {
    if (devices.has(devicePath)) return;
    devices.set(devicePath, {
      path: devicePath,
      name: name || "Dispositivo",
      kind,
    });
  }

  async function addMtpMount(mountPath) {
    const rawName = path.basename(mountPath).replace(/^mtp:host=/, "").replace(/_/g, " ");
    const entries = await fs.readdir(mountPath, { withFileTypes: true });
    const volumes = entries.filter(entry => entry.isDirectory() && isStorageVolume(entry.name));
    if (volumes.length) {
      for (const volume of volumes) {
        addDevice(path.join(mountPath, volume.name), volume.name, rawName);
      }
    } else {
      addDevice(mountPath, "Teléfono / MTP", rawName);
    }
  }

  const mountInfo = await fs.readFile("/proc/self/mountinfo", "utf8");
  for (const line of mountInfo.split("\n")) {
    const fields = line.split(" - ", 1)[0].split(" ");
    const mountPath = fields[4]
      ?.replace(/\\040/g, " ")
      .replace(/\\011/g, "\t")
      .replace(/\\134/g, "\\");
    if (!mountPath || !/^\/(?:media|run\/media|run\/user\/\d+\/gvfs)(?:\/|$)/.test(mountPath)) continue;
    if (mountPath.endsWith("/gvfs")) continue;
    if (mountPath.includes("/gvfs/")) {
      if (!path.basename(mountPath).startsWith("mtp:")) continue;
      try {
        await addMtpMount(mountPath);
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "EACCES") throw error;
      }
      continue;
    }
    addDevice(mountPath, mountPath.includes("/gvfs/") ? "Teléfono / MTP" : "Almacenamiento USB");
  }

  const gvfsRoot = path.join("/run/user", String(process.getuid()), "gvfs");
  try {
    const mounts = await fs.readdir(gvfsRoot, { withFileTypes: true });
    for (const mount of mounts) {
      if (mount.isDirectory() && /^mtp:/i.test(mount.name)) {
        const mountPath = path.join(gvfsRoot, mount.name);
        try {
          await addMtpMount(mountPath);
        } catch (error) {
          if (error.code !== "ENOENT" && error.code !== "EACCES") throw error;
        }
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "EACCES") throw error;
  }

  return [...devices.values()];
}

function legacyPlaylistFile() {
  return path.join(app.getPath("userData"), "playlists.json");
}

function playlistFile(libraryRoot) {
  return typeof libraryRoot === "string" && libraryRoot
    ? path.join(libraryRoot, "playlists.json")
    : legacyPlaylistFile();
}

async function loadPlaylists(libraryRoot) {
  const file = playlistFile(libraryRoot);
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const legacy = legacyPlaylistFile();
  if (file !== legacy) {
    try {
      const playlists = JSON.parse(await fs.readFile(legacy, "utf8"));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(playlists, null, 2), "utf8");
      return playlists;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  return [];
}

async function savePlaylists(playlists, libraryRoot) {
  const file = playlistFile(libraryRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(playlists, null, 2), "utf8");
  return true;
}

ipcMain.handle("choose-folder", async (_event, title) => {
  const result = await dialog.showOpenDialog({ title, properties: ["openDirectory"] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle("scan-library", (event, directory) => scanAudio(directory, event.sender));
ipcMain.handle("scan-device", (event, destination) => scanDevice(destination, event.sender));
ipcMain.handle("contrast-device-library", (_event, options) => contrastTracks(options?.localTracks, options?.deviceTracks));
ipcMain.handle("list-devices", () => listDevices());
ipcMain.handle("get-track-cover", (_event, filePath) => getTrackCover(filePath));
ipcMain.handle("plan-sync", (_event, options) => getPlan(options));
ipcMain.handle("sync-tracks", (event, options) => syncTracks(options, progress => event.sender.send("sync-progress", progress)));
ipcMain.handle("load-playlists", (_event, libraryRoot) => loadPlaylists(libraryRoot));
ipcMain.handle("save-playlists", (_event, playlists, libraryRoot) => savePlaylists(playlists, libraryRoot));

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
