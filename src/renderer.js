const state = {
  tracks: [],
  selected: new Set(),
  playlists: [],
  destination: "",
  deviceName: "",
  devices: [],
  currentTrack: null,
  inspectedTrackId: null,
  coverCache: new Map(),
  inspectSeq: 0,
  pendingPlaylistTrackIds: [],
  pendingPlaylistTracks: [],
  pendingPlaylistSource: null,
  pendingDeletePlaylistId: null,
  libraryRoot: "",
};

const byId = id => document.getElementById(id);
const displayArtist = track => track.artist || track.performer || "Artista desconocido";
const displayAlbumArtist = track => track.albumArtist || track.artist || track.performer || "Artista desconocido";
const displayAlbum = track => track.album || "Álbum desconocido";
const selectedTracks = () => state.tracks.filter(track => state.selected.has(track.id));

function setMessage(text, isError = false) {
  const message = byId("message");
  message.textContent = text;
  message.hidden = false;
  message.classList.toggle("error", isError);
}

function updateScanProgress(progress) {
  const bar = byId("scan-progress");
  const fill = bar.querySelector("span");
  const processed = Number(progress?.processed) || 0;
  const total = Number(progress?.total) || 0;
  bar.hidden = false;
  fill.style.animation = "none";
  fill.style.width = total ? `${Math.round((processed / total) * 100)}%` : "0%";
  setMessage(`Analizando… ${processed} de ${total} archivos de audio.`);
}

function updateSyncProgress(progress) {
  const panel = byId("sync-progress");
  const processed = Number(progress?.processed) || 0;
  const total = Number(progress?.total) || 0;
  const percent = total ? Math.round((processed / total) * 100) : 0;
  panel.hidden = false;
  panel.setAttribute("aria-valuenow", String(percent));
  byId("sync-progress-fill").style.width = `${percent}%`;
  byId("sync-progress-count").textContent = `${processed} de ${total}`;
  byId("sync-progress-title").textContent = processed === 0
    ? "Preparando sincronización…"
    : processed >= total
      ? "Completando sincronización…"
      : "Sincronizando…";
  byId("sync-progress-current").textContent = progress?.current ? `Copiando ${progress.current}` : "";
}

function hideSyncProgress() {
  const panel = byId("sync-progress");
  panel.hidden = true;
  panel.setAttribute("aria-valuenow", "0");
  byId("sync-progress-fill").style.width = "0%";
}

function resetScanProgress() {
  const bar = byId("scan-progress");
  const fill = bar.querySelector("span");
  fill.style.animation = "none";
  fill.style.width = "0%";
  bar.hidden = false;
}

function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return "—";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function formatPlaybackTime(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function renderInspectorMetadata(track) {
  const container = byId("inspector-metadata");
  container.replaceChildren();
  const rows = [];
  const add = (label, value) => {
    if (value !== undefined && value !== null && value !== "" && value !== 0) rows.push([label, String(value)]);
  };
  add("Título", track.title);
  add("Artista", displayArtist(track));
  if (track.albumArtist && track.albumArtist !== displayArtist(track)) add("Artista del álbum", track.albumArtist);
  if (track.performer && track.performer !== track.artist) add("Intérprete", track.performer);
  add("Álbum", displayAlbum(track));
  add("Género", track.genre);
  add("Año", track.year);
  add("Pista", track.trackNumber);
  add("Duración", track.duration ? formatDuration(track.duration) : "");
  add("Formato", track.format ? String(track.format).toUpperCase() : "");
  add("Códec", track.codec);
  add("Bitrate", track.bitrate ? `${Math.round(track.bitrate / 1000)} kbps` : "");
  add("Frecuencia", track.sampleRate ? `${track.sampleRate / 1000} kHz` : "");
  add("Bits por muestra", track.bitsPerSample || "");
  add("Canales", track.channels || "");
  add("Calidad", track.lossless ? "Sin pérdida" : (track.codec || track.bitrate ? "Con pérdida" : ""));
  add("Archivo", String(track.path || "").split("/").pop());
  add("Ruta", track.path);

  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "meta-row";
    const term = document.createElement("dt");
    term.textContent = label;
    const description = document.createElement("dd");
    description.textContent = value;
    row.append(term, description);
    container.append(row);
  }
}

async function inspectTrack(track) {
  if (!track) return;
  state.inspectedTrackId = track.id;
  const seq = ++state.inspectSeq;
  const panel = byId("inspector-panel");
  panel.hidden = false;
  document.querySelector(".app-layout")?.classList.add("inspector-open");
  byId("inspector-heading").textContent = track.title || "Sin título";
  renderInspectorMetadata(track);

  const image = byId("inspector-cover-img");
  const placeholder = byId("inspector-cover-placeholder");
  const placeholderText = placeholder.querySelector("p");
  image.hidden = true;
  image.removeAttribute("src");
  placeholder.hidden = false;
  placeholderText.textContent = "Cargando carátula…";

  let cover = state.coverCache.get(track.id);
  if (cover === undefined) {
    try {
      cover = await window.jaguar.getTrackCover(track.path);
    } catch {
      cover = null;
    }
    state.coverCache.set(track.id, cover);
  }

  if (seq !== state.inspectSeq || state.inspectedTrackId !== track.id) return;
  if (cover?.data) {
    image.src = `data:${cover.mime || "image/jpeg"};base64,${cover.data}`;
    image.hidden = false;
    placeholder.hidden = true;
  } else {
    placeholderText.textContent = "Sin carátula";
  }
}

function closeInspector() {
  state.inspectSeq++;
  state.inspectedTrackId = null;
  byId("inspector-panel").hidden = true;
  document.querySelector(".app-layout")?.classList.remove("inspector-open");
}

function updateControls() {
  const count = state.selected.size;
  byId("track-count").textContent = String(state.tracks.length);
  byId("selection-summary").textContent = `${count} ${count === 1 ? "canción seleccionada" : "canciones seleccionadas"}`;
  byId("sync-button").disabled = count === 0 || !state.destination;
  byId("select-all").disabled = state.tracks.length === 0;
  byId("select-all").textContent = count === state.tracks.length ? "Quitar selección" : "Seleccionar todo";
  for (const checkbox of document.querySelectorAll(".track-row input[type='checkbox']")) {
    checkbox.checked = state.selected.has(checkbox.dataset.trackId);
  }
}

function setActiveTab(tab, focus = false) {
  const isLibrary = tab === "library";
  byId("library-tab-button").setAttribute("aria-selected", String(isLibrary));
  byId("playlists-tab-button").setAttribute("aria-selected", String(!isLibrary));
  byId("library-tab").hidden = !isLibrary;
  byId("playlists-tab").hidden = isLibrary;
  if (focus) byId(isLibrary ? "library-tab-button" : "playlists-tab-button").focus();
}

function createTrackRow(track) {
  const row = document.createElement("div");
  row.className = "track-row";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.dataset.trackId = track.id;
  checkbox.checked = state.selected.has(track.id);
  checkbox.setAttribute("aria-label", `Seleccionar ${track.title}`);
  checkbox.addEventListener("change", () => {
    checkbox.checked ? state.selected.add(track.id) : state.selected.delete(track.id);
    updateControls();
    if (checkbox.checked) inspectTrack(track);
  });
  const info = document.createElement("span");
  info.className = "track-info";
  const title = document.createElement("span");
  title.className = "track-title";
  title.textContent = track.title;
  const subtitle = document.createElement("span");
  subtitle.className = "track-subtitle";
  subtitle.textContent = track.performer && track.performer !== displayAlbumArtist(track) ? track.performer : "";
  info.append(title, subtitle);
  const duration = document.createElement("span");
  duration.className = "track-time";
  duration.textContent = formatDuration(track.duration);
  const play = document.createElement("button");
  play.className = "play-track";
  play.type = "button";
  play.textContent = "▶";
  play.title = `Reproducir ${track.title}`;
  play.setAttribute("aria-label", `Reproducir ${track.title}`);
  play.addEventListener("click", () => playTrack(track));
  const more = document.createElement("button");
  more.className = "track-menu-button";
  more.type = "button";
  more.textContent = "⋯";
  more.title = "Opciones de la canción";
  more.setAttribute("aria-label", `Opciones de ${track.title}`);
  more.addEventListener("click", event => {
    event.stopPropagation();
    showTrackMenu(track, event);
  });
  row.addEventListener("click", event => {
    if (event.target.closest("button, input")) return;
    inspectTrack(track);
  });
  row.addEventListener("contextmenu", event => showTrackMenu(track, event));
  row.append(checkbox, info, duration, play, more);
  return row;
}

function createAlbumGroup(album, tracks, artist = "") {
  const group = document.createElement("details");
  group.className = "album-group";
  const heading = document.createElement("summary");
  heading.className = "album-heading";
  heading.textContent = `${album}${artist ? ` · ${artist}` : ""} · ${tracks.length}`;
  const trackList = document.createElement("div");
  trackList.className = "album-tracks";
  let rendered = false;
  const renderRows = () => {
    if (rendered) return;
    rendered = true;
    for (const track of [...tracks].sort((a, b) => a.title.localeCompare(b.title, "es"))) {
      trackList.append(createTrackRow(track));
    }
  };
  group.addEventListener("toggle", () => {
    if (group.open) renderRows();
  });
  group.append(heading, trackList);
  return group;
}

function renderTracks() {
  const container = byId("tracks");
  container.replaceChildren();
  if (!state.tracks.length) {
    container.innerHTML = '<div class="empty-state"><span>♫</span><strong>Tu música aparecerá aquí</strong><p>Selecciona una carpeta para empezar.</p></div>';
  }
  const artists = new Map();
  for (const track of state.tracks) {
    const artist = displayAlbumArtist(track);
    const album = displayAlbum(track);
    if (!artists.has(artist)) artists.set(artist, new Map());
    const albums = artists.get(artist);
    if (!albums.has(album)) albums.set(album, []);
    albums.get(album).push(track);
  }

  for (const [artist, albums] of [...artists].sort(([a], [b]) => a.localeCompare(b, "es"))) {
    const artistGroup = document.createElement("details");
    artistGroup.className = "artist-group";
    const artistHeading = document.createElement("summary");
    artistHeading.className = "artist-heading";
    const songCount = [...albums.values()].reduce((total, albumTracks) => total + albumTracks.length, 0);
    artistHeading.textContent = `${artist} · ${albums.size} ${albums.size === 1 ? "álbum" : "álbumes"} · ${songCount} ${songCount === 1 ? "canción" : "canciones"}`;
    artistGroup.append(artistHeading);

    for (const [album, tracks] of [...albums].sort(([a], [b]) => a.localeCompare(b, "es"))) {
      artistGroup.append(createAlbumGroup(album, tracks));
    }
    container.append(artistGroup);
  }
  updateControls();
}

function effectiveDuration() {
  const player = byId("audio-player");
  if (Number.isFinite(player.duration) && player.duration > 0) return player.duration;
  return state.currentTrack?.duration || 0;
}

function updatePlayerControls() {
  const player = byId("audio-player");
  const duration = effectiveDuration();
  const current = Number.isFinite(player.currentTime) ? player.currentTime : 0;
  const progress = byId("player-progress");
  progress.disabled = !duration;
  progress.value = duration ? Math.round((current / duration) * 1000) : 0;
  byId("player-current-time").textContent = formatPlaybackTime(current);
  byId("player-duration").textContent = duration ? formatPlaybackTime(duration) : "—";
  byId("play-pause-button").textContent = player.paused ? "▶" : "❚❚";
  byId("play-pause-button").setAttribute("aria-label", player.paused ? "Reproducir" : "Pausar");
}

async function playTrack(track) {
  const player = byId("audio-player");
  state.currentTrack = track;
  inspectTrack(track);
  byId("player-title").textContent = `${track.title} — ${displayArtist(track)}`;
  byId("player-panel").hidden = false;
  player.volume = Number(byId("player-volume").value) / 100;
  player.pause();
  player.src = window.jaguar.audioUrl(track.path);
  player.load();
  updatePlayerControls();
  try {
    await player.play();
    setMessage(`Reproduciendo «${track.title}».`);
  } catch (error) {
    setMessage(`No se pudo reproducir «${track.title}»: ${error.message}`, true);
  } finally {
    updatePlayerControls();
  }
}

async function togglePlayPause() {
  const player = byId("audio-player");
  if (!state.currentTrack) return;
  if (player.paused) {
    try {
      await player.play();
    } catch (error) {
      setMessage(`No se pudo reproducir «${state.currentTrack.title}»: ${error.message}`, true);
    }
  } else {
    player.pause();
  }
  updatePlayerControls();
}

function makeTrackRef(track) {
  const root = state.libraryRoot.replace(/\/$/, "");
  const relPath = root && track.path.startsWith(`${root}/`) ? track.path.slice(root.length + 1) : "";
  return {
    id: track.id,
    path: track.path,
    relPath,
    albumArtist: track.albumArtist || "",
    artist: track.artist || "",
    performer: track.performer || "",
    album: track.album || "",
    title: track.title || "",
    duration: track.duration || 0,
  };
}

function playlistRefs(playlist) {
  if (Array.isArray(playlist.trackRefs) && playlist.trackRefs.length) return playlist.trackRefs;
  return (playlist.trackIds || []).map(id => ({ id, path: id }));
}

function resolvePlaylistTracks(playlist) {
  return window.resolveTrackRefs(state.tracks, playlistRefs(playlist));
}

function openDeletePlaylistDialog(playlist) {
  state.pendingDeletePlaylistId = playlist.id;
  const count = playlist.trackIds.length;
  byId("delete-playlist-hint").textContent = `¿Eliminar la lista «${playlist.name}»? Se quitarán sus ${count} ${count === 1 ? "canción" : "canciones"} de la lista. Los archivos de música no se borrarán.`;
  const dialog = byId("delete-playlist-dialog");
  if (!dialog.open) dialog.showModal();
  byId("cancel-delete-playlist").focus();
}

async function confirmDeletePlaylist(event) {
  event.preventDefault();
  const playlist = state.playlists.find(item => item.id === state.pendingDeletePlaylistId);
  if (!playlist) {
    byId("delete-playlist-dialog").close();
    return;
  }
  try {
    const playlists = state.playlists.filter(item => item.id !== playlist.id);
    await window.jaguar.savePlaylists(playlists, state.libraryRoot);
    state.playlists = playlists;
    renderPlaylists();
    setMessage(`Lista «${playlist.name}» eliminada.`);
  } catch (error) {
    setMessage(`No se pudo eliminar la lista: ${error.message}`, true);
  } finally {
    state.pendingDeletePlaylistId = null;
    const dialog = byId("delete-playlist-dialog");
    if (dialog.open) dialog.close();
  }
}

function renderPlaylists() {
  const container = byId("playlists");
  container.replaceChildren();
  byId("playlist-count").textContent = String(state.playlists.length);
  if (!state.playlists.length) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "Crea listas vacías aquí o añade canciones a ellas desde el menú de cada pista.";
    container.append(hint);
    return;
  }
  for (const playlist of state.playlists) {
    const group = document.createElement("details");
    group.className = "playlist-group";
    const heading = document.createElement("summary");
    heading.className = "playlist-heading";
    heading.textContent = `${playlist.name}${playlist.source?.deviceName ? ` · desde ${playlist.source.deviceName}` : ""} · ${playlist.trackIds.length} ${playlist.trackIds.length === 1 ? "canción" : "canciones"}`;
    const content = document.createElement("div");
    content.className = "playlist-content";
    const actions = document.createElement("span");
    actions.className = "playlist-actions";
    const load = document.createElement("button");
    load.className = "text-button";
    load.textContent = "Seleccionar para sincronizar";
    load.addEventListener("click", () => {
      const resolved = resolvePlaylistTracks(playlist);
      state.selected = new Set(resolved.map(track => track.id));
      renderTracks();
      updateControls();
      if (resolved.length) {
        setMessage(`Lista «${playlist.name}»: ${resolved.length} canciones listas para sincronizar. Elige el dispositivo y pulsa «Sincronizar selección».`);
      } else {
        setMessage(`No se encontraron en la biblioteca actual las canciones de «${playlist.name}». Selecciona la carpeta que las contiene.`, true);
      }
    });
    const remove = document.createElement("button");
    remove.className = "text-button";
    remove.textContent = "×";
    remove.title = "Eliminar lista";
    remove.addEventListener("click", () => openDeletePlaylistDialog(playlist));
    actions.append(load, remove);
    content.append(actions);
    if (playlist.source) {
      const sourceHint = document.createElement("p");
      sourceHint.className = "hint";
      sourceHint.textContent = `Creada contrastando ${playlist.source.deviceName}: ${playlist.source.matchedCount} coincidencias con tu biblioteca local. Al sincronizarla se copian los archivos locales.`;
      content.append(sourceHint);
    }

    const playlistTracks = resolvePlaylistTracks(playlist);
    if (!playlistTracks.length) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = playlist.trackIds.length
        ? "Selecciona la carpeta que contiene estas canciones para verlas y sincronizarlas."
        : "Esta lista está vacía. Añade canciones desde el menú de cada pista.";
      content.append(hint);
    } else {
      const trackList = document.createElement("div");
      trackList.className = "playlist-track-list";
      let renderedTracks = false;
      const renderRows = () => {
        if (renderedTracks) return;
        renderedTracks = true;
        const sorted = [...playlistTracks].sort((a, b) =>
          displayAlbumArtist(a).localeCompare(displayAlbumArtist(b), "es")
          || displayAlbum(a).localeCompare(displayAlbum(b), "es")
          || a.title.localeCompare(b.title, "es"));
        for (const track of sorted) trackList.append(createTrackRow(track));
      };
      group.addEventListener("toggle", () => {
        if (group.open) renderRows();
      });
      content.append(trackList);
    }
    group.append(heading, content);
    container.append(group);
  }
}

function openPlaylistDialog(tracks = [], source = null) {
  state.pendingPlaylistTrackIds = [...new Set(tracks.map(track => track.id))];
  state.pendingPlaylistTracks = tracks.filter((track, index, all) => all.findIndex(item => item.id === track.id) === index);
  state.pendingPlaylistSource = source;
  const count = state.pendingPlaylistTrackIds.length;
  byId("playlist-dialog-hint").textContent = source
    ? `Se encontraron ${source.deviceTrackCount} canciones en ${source.deviceName}. Coinciden ${count} con tu biblioteca local y esas entrarán a la lista. Al sincronizar se copiarán desde tu biblioteca.`
    : count
      ? `Se añadirán ${count} ${count === 1 ? "canción seleccionada" : "canciones seleccionadas"}. Podrás agregar más desde el menú de cada canción.`
      : "La lista se creará vacía. Podrás agregar canciones desde el menú de cada una.";
  byId("playlist-name-input").value = source ? `Desde ${source.deviceName}`.slice(0, 60) : "";
  byId("playlist-dialog").showModal();
  byId("playlist-name-input").focus();
}

async function saveNewPlaylist(event) {
  event.preventDefault();
  const name = byId("playlist-name-input").value.trim();
  if (!name) return;
  const source = state.pendingPlaylistSource;
  const playlist = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name,
    trackIds: state.pendingPlaylistTrackIds,
    trackRefs: state.pendingPlaylistTracks
      .filter(track => state.pendingPlaylistTrackIds.includes(track.id))
      .map(track => makeTrackRef(track)),
    ...(source ? { source } : {}),
  };
  const playlists = [...state.playlists, playlist];
  try {
    await window.jaguar.savePlaylists(playlists, state.libraryRoot);
    state.playlists = playlists;
    state.pendingPlaylistSource = null;
    byId("playlist-dialog").close();
    renderPlaylists();
    setMessage(source
      ? `Lista «${name}» creada desde ${source.deviceName} con ${playlist.trackIds.length} canciones de tu biblioteca. Para llevarla a otro dispositivo, selecciónalo en el paso 02 y usa «Seleccionar para sincronizar».`
      : `Lista «${name}» creada.`);
  } catch (error) {
    setMessage(`No se pudo crear la lista: ${error.message}`, true);
  }
}

function showTrackMenu(track, event) {
  event.preventDefault();
  const menu = byId("track-context-menu");
  menu.replaceChildren();
  const title = document.createElement("p");
  title.className = "context-menu-title";
  title.textContent = track.title;
  menu.append(title);

  if (state.playlists.length) {
    const label = document.createElement("p");
    label.className = "context-menu-label";
    label.textContent = "Añadir a una lista";
    menu.append(label);
    for (const playlist of state.playlists) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "context-menu-item";
      add.textContent = playlist.name;
      add.disabled = playlist.trackIds.includes(track.id);
      add.addEventListener("click", () => addTrackToPlaylist(track, playlist.id));
      menu.append(add);
    }
  }

  const create = document.createElement("button");
  create.type = "button";
  create.className = "context-menu-item context-menu-create";
  create.textContent = "Crear lista nueva…";
  create.addEventListener("click", () => {
    hideTrackMenu();
    openPlaylistDialog([track]);
  });
  menu.append(create);
  menu.hidden = false;
  menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - 300))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - 360))}px`;
}

async function addTrackToPlaylist(track, playlistId) {
  const playlists = state.playlists.map(playlist => {
    if (playlist.id !== playlistId) return playlist;
    const refs = playlistRefs(playlist);
    if (!refs.some(ref => ref.id === track.id)) refs.push(makeTrackRef(track));
    return { ...playlist, trackIds: [...playlist.trackIds, track.id], trackRefs: refs };
  });
  hideTrackMenu();
  try {
    await window.jaguar.savePlaylists(playlists, state.libraryRoot);
    state.playlists = playlists;
    renderPlaylists();
    setMessage(`«${track.title}» añadida a la lista.`);
  } catch (error) {
    setMessage(`No se pudo añadir la canción: ${error.message}`, true);
  }
}

function hideTrackMenu() {
  byId("track-context-menu").hidden = true;
}

function clearTrackSelection(tracks) {
  for (const track of tracks) state.selected.delete(track.id);
}

async function chooseSource() {
  const directory = await window.jaguar.chooseFolder("Selecciona tu biblioteca musical");
  if (!directory) return;
  byId("source-path").textContent = directory;
  byId("choose-source").disabled = true;
  resetScanProgress();
  byId("tracks").setAttribute("aria-busy", "true");
  state.tracks = [];
  state.selected.clear();
  renderTracks();
  renderPlaylists();
  setMessage("Analizando archivos de audio…");
  try {
    state.tracks = await window.jaguar.scanLibrary(directory);
    state.libraryRoot = directory;
    state.selected = new Set();
    try {
      state.playlists = await window.jaguar.loadPlaylists(directory);
    } catch {
      // Las listas anteriores se conservan si la biblioteca no las puede leer.
    }
    renderTracks();
    renderPlaylists();
    setMessage(`Se encontraron ${state.tracks.length} canciones.`);
  } catch (error) {
    setMessage(`No se pudo leer la carpeta: ${error.message}`, true);
  } finally {
    byId("choose-source").disabled = false;
    byId("scan-progress").hidden = true;
    byId("tracks").removeAttribute("aria-busy");
  }
}

async function refreshDevices() {
  try {
    const devices = await window.jaguar.listDevices();
    state.devices = devices;
    const select = byId("device-select");
    select.replaceChildren(new Option(devices.length ? "Selecciona un dispositivo" : "No se encontraron dispositivos", ""));
    for (const device of devices) {
      const option = new Option(`${device.name} · ${device.kind}`, device.path);
      select.add(option);
    }
    if (devices.some(device => device.path === state.destination)) select.value = state.destination;
    if (devices.length) setMessage(`Se encontraron ${devices.length} ubicaciones montadas.`);
  } catch (error) {
    setMessage(`No se pudieron buscar dispositivos: ${error.message}`, true);
  }
}

async function createPlaylistFromDevice() {
  if (!state.tracks.length) {
    setMessage("Primero selecciona tu biblioteca local en el paso 01. Sin esa base no se puede contrastar el dispositivo.", true);
    return;
  }
  if (!state.destination) {
    setMessage("Conecta y selecciona un dispositivo en el paso 02 para analizarlo.", true);
    return;
  }

  const button = byId("contrast-device");
  button.disabled = true;
  resetScanProgress();
  setMessage("Analizando el dispositivo y contrastándolo con tu biblioteca…");
  try {
    const deviceTracks = await window.jaguar.scanDevice(state.destination);
    if (!deviceTracks.length) {
      setMessage("No se encontraron archivos de audio en el dispositivo seleccionado. Revisa que esté desbloqueado y montado.", true);
      return;
    }

    const contrast = await window.jaguar.contrastDeviceLibrary({
      deviceTracks,
      localTracks: state.tracks,
    });
    const localById = new Map(state.tracks.map(track => [track.id, track]));
    const matchedTracks = contrast.matches
      .map(match => localById.get(match.localId))
      .filter(Boolean);

    if (!matchedTracks.length) {
      setMessage(`Se encontraron ${contrast.deviceCount} canciones en el dispositivo, pero ninguna coincide con tu biblioteca local.`, true);
      return;
    }

    const source = {
      kind: "device-contrast",
      deviceName: state.deviceName || state.destination,
      devicePath: state.destination,
      deviceTrackCount: contrast.deviceCount,
      unmatchedDeviceCount: contrast.unmatchedDeviceCount,
      matchedCount: matchedTracks.length,
      createdAt: new Date().toISOString(),
    };
    setMessage(`Contraste listo: ${matchedTracks.length} de ${contrast.deviceCount} canciones del dispositivo sí están en tu biblioteca local.`);
    openPlaylistDialog(matchedTracks, source);
  } catch (error) {
    setMessage(`No se pudo contrastar el dispositivo: ${error.message}`, true);
  } finally {
    button.disabled = false;
    byId("scan-progress").hidden = true;
  }
}

function showSyncResult(result) {
  const dialog = byId("sync-result-dialog");
  const list = byId("sync-result-list");
  const byPath = new Map(state.tracks.map(track => [track.path, track]));
  list.replaceChildren();
  for (const file of result.files || []) {
    const track = byPath.get(file.source);
    const relative = result.musicRoot && file.target.startsWith(`${result.musicRoot}/`)
      ? `Music/${file.target.slice(result.musicRoot.length + 1)}`
      : file.target;
    const item = document.createElement("li");
    item.textContent = track ? `${relative} — ${track.title}` : relative;
    list.append(item);
  }
  if (!list.children.length) {
    const item = document.createElement("li");
    item.textContent = "No se copió ningún archivo.";
    list.append(item);
  }
  byId("sync-result-title").textContent = `Archivos en ${state.deviceName || state.destination || "el dispositivo"}`;
  byId("sync-result-summary").textContent = `${result.copied} copiados, ${result.updated} actualizados, ${result.unchanged} sin cambios, ${result.deleted} eliminados.`;
  if (!dialog.open) dialog.showModal();
}

async function synchronize() {
  const tracks = selectedTracks();
  if (!tracks.length || !state.destination) return;
  const mode = byId("sync-mode").value;
  const options = {
    destination: state.destination,
    tracks,
    mode,
    covers: byId("extract-covers").checked ? "extract" : "embedded",
    coverSize: byId("cover-size").value,
  };
  byId("sync-button").disabled = true;
  updateSyncProgress({ processed: 0, total: 0, current: "" });
  setMessage("Preparando la sincronización…");
  try {
    const plan = await window.jaguar.planSync(options);
    const additions = plan.entries.filter(entry => entry.action === "copy").length;
    const updates = plan.entries.filter(entry => entry.action === "update").length;
    if (plan.deletions.length) {
      const proceed = window.confirm(
        `El modo espejo eliminará ${plan.deletions.length} archivo(s) de audio que no están en la selección, dentro de Music/. No se borrarán otros tipos de archivo. ¿Continuar?`,
      );
      if (!proceed) {
        setMessage("Sincronización cancelada.");
        updateControls();
        return;
      }
    } else if (additions === 0 && updates === 0) {
      clearTrackSelection(tracks);
      setMessage("El dispositivo ya está actualizado.");
      return;
    }
    const result = await window.jaguar.syncTracks(options);
    clearTrackSelection(tracks);
    setMessage(`Listo: ${result.copied} copiados, ${result.updated} actualizados, ${result.deleted} eliminados.`);
    showSyncResult(result);
  } catch (error) {
    setMessage(`No se pudo completar la sincronización: ${error.message}`, true);
  } finally {
    hideSyncProgress();
    updateControls();
  }
}

byId("inspector-close").addEventListener("click", closeInspector);
byId("choose-source").addEventListener("click", chooseSource);
byId("contrast-device").addEventListener("click", createPlaylistFromDevice);
byId("refresh-devices").addEventListener("click", refreshDevices);
byId("device-select").addEventListener("change", event => {
  state.destination = event.target.value;
  state.deviceName = state.devices.find(device => device.path === state.destination)?.name || "";
  updateControls();
});
byId("library-tab-button").addEventListener("click", () => setActiveTab("library"));
byId("playlists-tab-button").addEventListener("click", () => setActiveTab("playlists"));
byId("about-button").addEventListener("click", () => byId("about-dialog").showModal());
document.querySelector('[role="tablist"]').addEventListener("keydown", event => {
  const tabs = [byId("library-tab-button"), byId("playlists-tab-button")];
  const currentIndex = tabs.indexOf(event.target);
  if (currentIndex === -1) return;
  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    event.preventDefault();
    const nextIndex = (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    setActiveTab(nextIndex === 0 ? "library" : "playlists", true);
  } else if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    setActiveTab(event.key === "Home" ? "library" : "playlists", true);
  }
});
byId("new-playlist").addEventListener("click", () => openPlaylistDialog(selectedTracks()));
byId("playlist-form").addEventListener("submit", saveNewPlaylist);
byId("cancel-playlist").addEventListener("click", () => {
  state.pendingPlaylistSource = null;
  byId("playlist-dialog").close();
});
byId("delete-playlist-form").addEventListener("submit", confirmDeletePlaylist);
byId("cancel-delete-playlist").addEventListener("click", () => {
  state.pendingDeletePlaylistId = null;
  byId("delete-playlist-dialog").close();
});
byId("delete-playlist-dialog").addEventListener("close", () => {
  state.pendingDeletePlaylistId = null;
});
byId("sync-button").addEventListener("click", synchronize);
byId("play-pause-button").addEventListener("click", togglePlayPause);
byId("player-progress").addEventListener("input", event => {
  const player = byId("audio-player");
  const duration = effectiveDuration();
  if (!duration) return;
  player.currentTime = (Number(event.target.value) / 1000) * duration;
  byId("player-current-time").textContent = formatPlaybackTime(player.currentTime);
});
byId("player-volume").addEventListener("input", event => {
  byId("audio-player").volume = Number(event.target.value) / 100;
});
for (const eventName of ["loadedmetadata", "durationchange", "timeupdate", "play", "pause", "ended"]) {
  byId("audio-player").addEventListener(eventName, updatePlayerControls);
}
byId("audio-player").addEventListener("error", () => {
  const mediaError = byId("audio-player").error;
  const reason = mediaError?.message || ({
    1: "reproducción cancelada",
    2: "error de lectura del archivo",
    3: "error al decodificar el audio",
    4: "formato de audio no compatible",
  }[mediaError?.code] || "error multimedia desconocido");
  setMessage(`No se pudo reproducir «${byId("player-title").textContent}»: ${reason}.`, true);
});
byId("select-all").addEventListener("click", () => {
  state.selected = state.selected.size === state.tracks.length
    ? new Set()
    : new Set(state.tracks.map(track => track.id));
  renderTracks();
});
document.addEventListener("click", event => {
  if (!byId("track-context-menu").contains(event.target)) hideTrackMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideTrackMenu();
});
window.addEventListener("resize", hideTrackMenu);

window.jaguar.onScanProgress?.(updateScanProgress);
window.jaguar.onSyncProgress?.(updateSyncProgress);
window.jaguar.loadPlaylists()
  .then(playlists => {
    state.playlists = playlists;
    renderPlaylists();
  })
  .catch(error => setMessage(`No se pudieron cargar las listas: ${error.message}`, true));
refreshDevices();
updateControls();
