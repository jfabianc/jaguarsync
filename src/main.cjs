const { app, BrowserWindow, dialog, ipcMain, protocol, screen } = require("electron");
const { createReadStream, createWriteStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { parseFile } = require("music-metadata");
const sharp = require("sharp");

const AUDIO_EXTENSIONS = new Set([
  ".aac", ".aiff", ".ape", ".flac", ".m4a", ".m4b", ".mp3", ".oga",
  ".ogg", ".opus", ".wav", ".wma",
]);

const AUDIO_CONTENT_TYPES = new Map([
  [".aac", "audio/aac"],
  [".aiff", "audio/aiff"],
  [".ape", "audio/ape"],
  [".flac", "audio/flac"],
  [".m4a", "audio/mp4"],
  [".m4b", "audio/mp4"],
  [".mp3", "audio/mpeg"],
  [".oga", "audio/ogg"],
  [".ogg", "audio/ogg"],
  [".opus", "audio/ogg"],
  [".wav", "audio/wav"],
  [".wma", "audio/x-ms-wma"],
]);

protocol.registerSchemesAsPrivileged([{
  scheme: "jaguar-audio",
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    stream: true,
  },
}]);

function createWindow() {
  const { width: workAreaWidth, height: workAreaHeight } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(1700, Math.max(960, Math.floor(workAreaWidth * 0.94))),
    height: Math.min(1800, Math.max(640, Math.floor(workAreaHeight * 0.92))),
    minWidth: Math.min(920, workAreaWidth),
    minHeight: Math.min(600, workAreaHeight),
    icon: path.join(__dirname, "assets", "jaguarsync-icon.png"),
    backgroundColor: "#17100a",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.loadFile(path.join(__dirname, "index.html"));
}

function registerAudioProtocol() {
  protocol.handle("jaguar-audio", async request => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405 });
    }

    const url = new URL(request.url);
    if (url.hostname !== "local" || url.search || url.hash) {
      return new Response(null, { status: 400 });
    }

    let filePath;
    try {
      filePath = decodeURIComponent(url.pathname);
    } catch {
      return new Response(null, { status: 400 });
    }
    const contentType = AUDIO_CONTENT_TYPES.get(path.extname(filePath).toLowerCase());
    if (!path.isAbsolute(filePath) || !contentType) {
      return new Response(null, { status: 415 });
    }

    let file;
    try {
      file = await fs.stat(filePath);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EACCES") {
        console.warn(`No se pudo abrir el audio ${filePath}: ${error.message}`);
        return new Response(null, { status: 404 });
      }
      throw error;
    }
    if (!file.isFile()) return new Response(null, { status: 404 });

    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
    });
    let start = 0;
    let end = file.size - 1;
    let status = 200;
    const range = request.headers.get("range");
    if (range && file.size > 0) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        headers.set("Content-Range", `bytes */${file.size}`);
        return new Response(null, { status: 416, headers });
      }
      if (match[1]) {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), file.size - 1) : file.size - 1;
      } else {
        const suffixLength = Number(match[2]);
        if (suffixLength <= 0) {
          headers.set("Content-Range", `bytes */${file.size}`);
          return new Response(null, { status: 416, headers });
        }
        start = Math.max(file.size - suffixLength, 0);
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= file.size) {
        headers.set("Content-Range", `bytes */${file.size}`);
        return new Response(null, { status: 416, headers });
      }
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
    }

    const length = file.size === 0 ? 0 : end - start + 1;
    headers.set("Content-Length", String(length));
    if (request.method === "HEAD" || file.size === 0) {
      return new Response(null, { status, headers });
    }
    const stream = createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream), { status, headers });
  });
}

function trackDestination(track, destination) {
  const artist = safeSegment(track.artist || "Artista desconocido");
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

async function extractCover(track, targetDirectory, coverSize) {
  const metadata = await parseFile(track.path, { skipCovers: false });
  const picture = metadata.common.picture?.[0];
  if (!picture) return false;
  await fs.mkdir(targetDirectory, { recursive: true });
  const image = sharp(picture.data);
  if (coverSize !== "original") {
    const size = Number(coverSize);
    image.resize(size, size, { fit: "inside", withoutEnlargement: true });
  }
  await image
    .jpeg({ quality: 90 })
    .toFile(path.join(targetDirectory, "cover.jpg"));
  return true;
}

async function syncTracks(options) {
  const plan = await getPlan(options);
  const syncRoot = plan.musicRoot;
  await fs.mkdir(syncRoot, { recursive: true });
  const processedCovers = new Set();
  for (const entry of plan.entries) {
    if (entry.action !== "same") {
      await fs.mkdir(path.dirname(entry.target), { recursive: true });
      try {
        await fs.copyFile(entry.source, entry.target);
      } catch (error) {
        if (error.code !== "ENOTSUP" && error.code !== "EOPNOTSUPP") throw error;
        await pipeline(createReadStream(entry.source), createWriteStream(entry.target));
      }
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
  }
  for (const file of plan.deletions) await fs.unlink(file);
  return {
    copied: plan.entries.filter(entry => entry.action === "copy").length,
    updated: plan.entries.filter(entry => entry.action === "update").length,
    unchanged: plan.entries.filter(entry => entry.action === "same").length,
    deleted: plan.deletions.length,
  };
}

async function walkAudio(directory, found = []) {
  const children = await fs.readdir(directory, { withFileTypes: true });
  for (const child of children) {
    if (child.name.startsWith(".")) continue;
    const absolute = path.join(directory, child.name);
    if (child.isSymbolicLink()) continue;
    if (child.isDirectory()) {
      await walkAudio(absolute, found);
    } else if (child.isFile() && AUDIO_EXTENSIONS.has(path.extname(child.name).toLowerCase())) {
      const metadata = await parseFile(absolute, { skipCovers: true }).catch(error => {
        console.warn(`No se pudo leer la etiqueta de ${absolute}: ${error.message}`);
        return null;
      });
      found.push({
        id: absolute,
        path: absolute,
        title: metadata?.common.title || path.basename(absolute, path.extname(absolute)),
        artist: metadata?.common.albumartist || metadata?.common.artist || "",
        performer: metadata?.common.artist || "",
        album: metadata?.common.album || "",
        duration: metadata?.format.duration || 0,
      });
    }
  }
  return found;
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

function playlistFile() {
  return path.join(app.getPath("userData"), "playlists.json");
}

ipcMain.handle("choose-folder", async (_event, title) => {
  const result = await dialog.showOpenDialog({ title, properties: ["openDirectory"] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle("scan-library", (_event, directory) => walkAudio(directory));
ipcMain.handle("list-devices", () => listDevices());
ipcMain.handle("plan-sync", (_event, options) => getPlan(options));
ipcMain.handle("sync-tracks", (_event, options) => syncTracks(options));
ipcMain.handle("load-playlists", async () => {
  try {
    return JSON.parse(await fs.readFile(playlistFile(), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
});
ipcMain.handle("save-playlists", async (_event, playlists) => {
  await fs.mkdir(path.dirname(playlistFile()), { recursive: true });
  await fs.writeFile(playlistFile(), JSON.stringify(playlists, null, 2), "utf8");
  return true;
});

app.whenReady().then(() => {
  registerAudioProtocol();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
