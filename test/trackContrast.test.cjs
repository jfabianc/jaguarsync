const test = require("node:test");
const assert = require("node:assert/strict");
const { contrastTracks } = require("../src/trackContrast.cjs");

test("contrasta por metadatos entre rutas distintas", () => {
  const local = [
    { id: "/music/Artist One/Album/01 Song.flac", path: "/music/Artist One/Album/01 Song.flac", title: "Canción", artist: "Artista Uno", performer: "Artista Uno", album: "Álbum", duration: 180 },
  ];
  const device = [
    { id: "/usb/Music/otro nombre.mp3", path: "/usb/Music/otro nombre.mp3", title: "cancion", artist: "ARTISTA UNO", performer: "Artista Uno", album: "Album", duration: 181 },
    { id: "/usb/Music/solo-device.mp3", path: "/usb/Music/solo-device.mp3", title: "Solo device", artist: "Otro", performer: "Otro", album: "X", duration: 90 },
  ];

  const result = contrastTracks(local, device);

  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].localId, local[0].id);
  assert.equal(result.unmatchedDeviceCount, 1);
  assert.equal(result.unmatchedLocalCount, 0);
});

test("no cruza títulos iguales de artistas distintos", () => {
  const local = [
    { id: "/local/a.mp3", path: "/local/a.mp3", title: "Intro", artist: "Alpha", performer: "Alpha", album: "One", duration: 30 },
  ];
  const device = [
    { id: "/usb/b.mp3", path: "/usb/b.mp3", title: "Intro", artist: "Beta", performer: "Beta", album: "Two", duration: 30 },
  ];

  assert.equal(contrastTracks(local, device).matches.length, 0);
});

test("respeta uno a uno cuando el dispositivo repite una canción", () => {
  const local = [
    { id: "/local/song.flac", path: "/local/song.flac", title: "Song", artist: "Alpha", performer: "Alpha", album: "One", duration: 100 },
  ];
  const device = [
    { id: "/usb/copy1.mp3", path: "/usb/copy1.mp3", title: "Song", artist: "Alpha", performer: "Alpha", album: "One", duration: 100 },
    { id: "/usb/copy2.mp3", path: "/usb/copy2.mp3", title: "Song", artist: "Alpha", performer: "Alpha", album: "One", duration: 100 },
  ];

  const result = contrastTracks(local, device);

  assert.equal(result.matches.length, 1);
  assert.equal(result.unmatchedDeviceCount, 1);
});

test("acepta un respaldo por nombre de archivo y duración", () => {
  const local = [
    { id: "/local/Alpha - Song.flac", path: "/local/Alpha - Song.flac", title: "Título distinto", artist: "Alpha", performer: "Alpha", album: "One", duration: 100 },
  ];
  const device = [
    { id: "/usb/Alpha - Song.mp3", path: "/usb/Alpha - Song.mp3", title: "Otro título", artist: "", performer: "", album: "", duration: 101 },
  ];

  const result = contrastTracks(local, device);

  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].kind, "filename-duration");
});

test("usa el artista del álbum cuando el artista de pista y el álbum difieren", () => {
  const local = [
    { id: "/local/song.flac", path: "/local/song.flac", title: "Song", artist: "Guest", albumArtist: "Main Artist", performer: "Guest", album: "Studio", duration: 100 },
  ];
  const device = [
    { id: "/usb/song.mp3", path: "/usb/song.mp3", title: "Song", artist: "Someone Else", albumArtist: "Main Artist", performer: "Someone Else", album: "Remaster", duration: 101 },
  ];

  const result = contrastTracks(local, device);

  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].kind, "artist-title");
});

test("entradas inválidas devuelven un resumen vacío", () => {
  const result = contrastTracks(null, undefined);

  assert.deepEqual(result, {
    matches: [],
    deviceCount: 0,
    localCount: 0,
    unmatchedDeviceCount: 0,
    unmatchedLocalCount: 0,
  });
});
