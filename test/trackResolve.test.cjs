const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveTrackRefs } = require("../src/trackResolve.js");

test("resuelve por ruta exacta", () => {
  const local = [{ id: "/music/a.flac", path: "/music/a.flac", title: "A", artist: "X", album: "One", duration: 10 }];
  const refs = [{ id: "/music/a.flac", path: "/music/a.flac" }];

  assert.deepEqual(resolveTrackRefs(local, refs).map(t => t.id), ["/music/a.flac"]);
});

test("resuelve por artista del álbum y título aunque cambie la ruta", () => {
  const local = [
    { id: "/new-root/Main Album/01 Song.flac", path: "/new-root/Main Album/01 Song.flac", title: "Song", artist: "Guest", albumArtist: "Main Artist", performer: "Guest", album: "Remaster", duration: 100 },
  ];
  const refs = [
    { id: "/old-root/Main Album/01 Song.flac", path: "/old-root/Main Album/01 Song.flac", title: "Song", artist: "Guest", albumArtist: "Main Artist", performer: "Guest", album: "Studio", duration: 101 },
  ];

  const resolved = resolveTrackRefs(local, refs);

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].id, "/new-root/Main Album/01 Song.flac");
});

test("resuelve referencias viejas solo con ruta por nombre de archivo único", () => {
  const local = [
    { id: "/run/media/X/Music/Song One.flac", path: "/run/media/X/Music/Song One.flac", title: "Distinto", artist: "Alguien", album: "Disco", duration: 50 },
  ];
  const refs = [{ id: "/mnt/old/Music/Song One.flac", path: "/mnt/old/Music/Song One.flac" }];

  assert.equal(resolveTrackRefs(local, refs).length, 1);
});

test("omite referencias sin correspondencia en la biblioteca actual", () => {
  const local = [{ id: "/music/a.flac", path: "/music/a.flac", title: "A", artist: "X", album: "One", duration: 10 }];

  assert.deepEqual(resolveTrackRefs(local, [{ id: "/elsewhere/b.flac", path: "/elsewhere/b.flac" }]), []);
  assert.deepEqual(resolveTrackRefs(null, null), []);
});
