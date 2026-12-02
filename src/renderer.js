const state = {
  tracks: [],
  selected: new Set(),
  playlists: [],
  destination: "",
  pendingPlaylistTrackIds: [],
};

const byId = id => document.getElementById(id);
const displayArtist = track => track.artist || "Artista desconocido";
const displayAlbum = track => track.album || "Álbum desconocido";
const selectedTracks = () => state.tracks.filter(track => state.selected.has(track.id));

function setMessage(text, isError = false) {
  const message = byId("message");
  message.textContent = text;
  message.hidden = false;
  message.classList.toggle("error", isError);
}

function formatDuration(seconds) {
  if (!seconds) return "—";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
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
  });
  const info = document.createElement("span");
  info.className = "track-info";
  const title = document.createElement("span");
  title.className = "track-title";
  title.textContent = track.title;
  const subtitle = document.createElement("span");
  subtitle.className = "track-subtitle";
  subtitle.textContent = track.performer !== track.artist ? track.performer : "";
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
  for (const track of [...tracks].sort((a, b) => a.title.localeCompare(b.title, "es"))) {
    trackList.append(createTrackRow(track));
  }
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
    const artist = displayArtist(track);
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

async function playTrack(track) {
  const player = byId("audio-player");
  byId("player-title").textContent = `${track.title} — ${displayArtist(track)}`;
  byId("player-panel").hidden = false;
  player.pause();
  player.src = window.jaguar.audioUrl(track.path);
  player.load();
  try {
    await player.play();
    setMessage(`Reproduciendo «${track.title}».`);
  } catch (error) {
    setMessage(`No se pudo reproducir «${track.title}»: ${error.message}`, true);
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
    heading.textContent = `${playlist.name} · ${playlist.trackIds.length} ${playlist.trackIds.length === 1 ? "canción" : "canciones"}`;
    const content = document.createElement("div");
    content.className = "playlist-content";
    const actions = document.createElement("span");
    actions.className = "playlist-actions";
    const load = document.createElement("button");
    load.className = "text-button";
    load.textContent = "Seleccionar para sincronizar";
    load.addEventListener("click", () => {
      state.selected = new Set(playlist.trackIds.filter(id => state.tracks.some(track => track.id === id)));
      renderTracks();
      setActiveTab("library");
      setMessage(`Lista «${playlist.name}» seleccionada.`);
    });
    const remove = document.createElement("button");
    remove.className = "text-button";
    remove.textContent = "×";
    remove.title = "Eliminar lista";
    remove.addEventListener("click", async () => {
      try {
        state.playlists = state.playlists.filter(item => item.id !== playlist.id);
        await window.jaguar.savePlaylists(state.playlists);
        renderPlaylists();
      } catch (error) {
        setMessage(`No se pudo eliminar la lista: ${error.message}`, true);
      }
    });
    actions.append(load, remove);
    content.append(actions);

    const playlistTracks = state.tracks.filter(track => playlist.trackIds.includes(track.id));
    if (!playlistTracks.length) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = playlist.trackIds.length
        ? "Selecciona la carpeta original de música para ver las canciones de esta lista."
        : "Esta lista está vacía. Añade canciones desde el menú de cada pista.";
      content.append(hint);
    } else {
      const artists = new Map();
      for (const track of playlistTracks) {
        const artist = displayArtist(track);
        const album = displayAlbum(track);
        if (!artists.has(artist)) artists.set(artist, new Map());
        const albums = artists.get(artist);
        if (!albums.has(album)) albums.set(album, []);
        albums.get(album).push(track);
      }
      for (const [artist, albums] of [...artists].sort(([a], [b]) => a.localeCompare(b, "es"))) {
        const artistGroup = document.createElement("details");
        artistGroup.className = "artist-group playlist-artist";
        const artistHeading = document.createElement("summary");
        artistHeading.className = "artist-heading";
        artistHeading.textContent = artist;
        artistGroup.append(artistHeading);
        for (const [album, tracks] of [...albums].sort(([a], [b]) => a.localeCompare(b, "es"))) {
          artistGroup.append(createAlbumGroup(album, tracks));
        }
        content.append(artistGroup);
      }
    }
    group.append(heading, content);
    container.append(group);
  }
}

function openPlaylistDialog(tracks = []) {
  state.pendingPlaylistTrackIds = [...new Set(tracks.map(track => track.id))];
  const count = state.pendingPlaylistTrackIds.length;
  byId("playlist-dialog-hint").textContent = count
    ? `Se añadirán ${count} ${count === 1 ? "canción seleccionada" : "canciones seleccionadas"}. Podrás agregar más desde el menú de cada canción.`
    : "La lista se creará vacía. Podrás agregar canciones desde el menú de cada una.";
  byId("playlist-name-input").value = "";
  byId("playlist-dialog").showModal();
  byId("playlist-name-input").focus();
}

async function saveNewPlaylist(event) {
  event.preventDefault();
  const name = byId("playlist-name-input").value.trim();
  if (!name) return;
  const playlist = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name,
    trackIds: state.pendingPlaylistTrackIds,
  };
  const playlists = [...state.playlists, playlist];
  try {
    await window.jaguar.savePlaylists(playlists);
    state.playlists = playlists;
    byId("playlist-dialog").close();
    renderPlaylists();
    setMessage(`Lista «${name}» creada.`);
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
  const playlists = state.playlists.map(playlist => playlist.id === playlistId
    ? { ...playlist, trackIds: [...playlist.trackIds, track.id] }
    : playlist);
  hideTrackMenu();
  try {
    await window.jaguar.savePlaylists(playlists);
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
  byId("scan-progress").hidden = false;
  byId("tracks").setAttribute("aria-busy", "true");
  state.tracks = [];
  state.selected.clear();
  renderTracks();
  setMessage("Analizando archivos de audio…");
  try {
    state.tracks = await window.jaguar.scanLibrary(directory);
    state.selected = new Set();
    renderTracks();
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
    const select = byId("device-select");
    select.replaceChildren(new Option(devices.length ? "Selecciona un dispositivo" : "No se encontraron dispositivos", ""));
    for (const device of devices) {
      const option = new Option(`${device.name} · ${device.kind}`, device.path);
      select.add(option);
    }
    if (devices.length) setMessage(`Se encontraron ${devices.length} ubicaciones montadas.`);
  } catch (error) {
    setMessage(`No se pudieron buscar dispositivos: ${error.message}`, true);
  }
}

async function chooseDestination() {
  const directory = await window.jaguar.chooseFolder("Selecciona la carpeta del dispositivo USB");
  if (!directory) return;
  state.destination = directory;
  byId("device-path").textContent = directory;
  byId("device-path").hidden = false;
  byId("device-select").value = "";
  updateControls();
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
  } catch (error) {
    setMessage(`No se pudo completar la sincronización: ${error.message}`, true);
  } finally {
    updateControls();
  }
}

byId("choose-source").addEventListener("click", chooseSource);
byId("choose-device").addEventListener("click", chooseDestination);
byId("refresh-devices").addEventListener("click", refreshDevices);
byId("device-select").addEventListener("change", event => {
  state.destination = event.target.value;
  byId("device-path").hidden = true;
  byId("device-path").textContent = "";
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
byId("cancel-playlist").addEventListener("click", () => byId("playlist-dialog").close());
byId("sync-button").addEventListener("click", synchronize);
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

window.jaguar.loadPlaylists()
  .then(playlists => {
    state.playlists = playlists;
    renderPlaylists();
  })
  .catch(error => setMessage(`No se pudieron cargar las listas: ${error.message}`, true));
refreshDevices();
updateControls();
