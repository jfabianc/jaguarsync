const path = require("node:path");

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function safeTracks(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(track => track && typeof track === "object" && (track.id || track.path));
}

function artistKeys(track) {
  return [...new Set([track.albumArtist, track.artist, track.performer].map(normalizeText).filter(Boolean))];
}

function filenameKey(track) {
  const rawPath = String(track.path || track.id || "").replace(/\\/g, "/");
  const base = rawPath.split("/").pop() || "";
  const stem = base.replace(/\.[^.]*$/, "");
  return normalizeText(stem);
}

function durationOf(track) {
  const duration = Number(track.duration);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function durationsCompatible(left, right) {
  const a = durationOf(left);
  const b = durationOf(right);
  return !a || !b || Math.abs(a - b) <= 2;
}

function durationDistance(left, right) {
  const a = durationOf(left);
  const b = durationOf(right);
  if (!a || !b) return 0.5;
  return Math.abs(a - b);
}

function metadataCompatible(left, right) {
  const leftArtists = artistKeys(left);
  const rightArtists = artistKeys(right);
  if (leftArtists.length && rightArtists.length && !leftArtists.some(artist => rightArtists.includes(artist))) {
    return false;
  }
  const leftAlbum = normalizeText(left.album);
  const rightAlbum = normalizeText(right.album);
  return !leftAlbum || !rightAlbum || leftAlbum === rightAlbum;
}

function keysFor(track, kind) {
  const title = normalizeText(track.title);
  const album = normalizeText(track.album);
  const filename = filenameKey(track);
  const artists = artistKeys(track);

  switch (kind) {
    case "metadata-full":
      return title && album ? artists.map(artist => `${artist}|${album}|${title}`) : [];
    case "artist-title":
      return title ? artists.map(artist => `${artist}|${title}`) : [];
    case "album-title":
      return title && album ? [`${album}|${title}`] : [];
    case "filename-title":
      return title && filename ? [`${filename}|${title}`] : [];
    case "filename-duration":
      return filename ? [filename] : [];
    case "title-only":
      return title ? [title] : [];
    default:
      return [];
  }
}

function contrastTracks(localValue, deviceValue) {
  const localTracks = safeTracks(localValue);
  const deviceTracks = safeTracks(deviceValue);
  const usedLocal = new Set();
  const usedDevice = new Set();
  const matches = [];

  const phases = [
    { kind: "metadata-full", requireDuration: true },
    { kind: "artist-title", requireDuration: true },
    { kind: "album-title", requireDuration: true },
    { kind: "filename-title", requireDuration: true, compatibleMetadata: true },
    { kind: "filename-duration", requireDuration: true, compatibleMetadata: true },
    { kind: "title-only", requireDuration: true, compatibleMetadata: true, uniqueOnly: true },
  ];

  for (const phase of phases) {
    const localByKey = new Map();
    localTracks.forEach((track, index) => {
      if (usedLocal.has(index)) return;
      for (const key of keysFor(track, phase.kind)) {
        if (!localByKey.has(key)) localByKey.set(key, []);
        localByKey.get(key).push(index);
      }
    });

    const deviceKeyCounts = new Map();
    if (phase.uniqueOnly) {
      deviceTracks.forEach((track, index) => {
        if (usedDevice.has(index)) return;
        for (const key of keysFor(track, phase.kind)) {
          deviceKeyCounts.set(key, (deviceKeyCounts.get(key) || 0) + 1);
        }
      });
    }

    deviceTracks.forEach((deviceTrack, deviceIndex) => {
      if (usedDevice.has(deviceIndex)) return;

      let bestLocalIndex = -1;
      let bestDistance = Infinity;

      for (const key of keysFor(deviceTrack, phase.kind)) {
        const candidates = localByKey.get(key) || [];
        if (phase.uniqueOnly && (candidates.length !== 1 || deviceKeyCounts.get(key) !== 1)) continue;

        for (const localIndex of candidates) {
          if (usedLocal.has(localIndex)) continue;
          const localTrack = localTracks[localIndex];
          if (phase.requireDuration && !durationsCompatible(localTrack, deviceTrack)) continue;
          if (phase.compatibleMetadata && !metadataCompatible(localTrack, deviceTrack)) continue;
          const distance = durationDistance(localTrack, deviceTrack);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestLocalIndex = localIndex;
          }
        }
      }

      if (bestLocalIndex < 0) return;

      const localTrack = localTracks[bestLocalIndex];
      usedLocal.add(bestLocalIndex);
      usedDevice.add(deviceIndex);
      matches.push({
        kind: phase.kind,
        localId: localTrack.id || localTrack.path,
        localPath: localTrack.path || localTrack.id,
        deviceId: deviceTrack.id || deviceTrack.path,
        devicePath: deviceTrack.path || deviceTrack.id,
        title: localTrack.title || deviceTrack.title || path.basename(String(localTrack.path || "")),
        artist: localTrack.artist || deviceTrack.artist || "",
        album: localTrack.album || deviceTrack.album || "",
        deviceIndex,
      });
    });
  }

  matches.sort((a, b) => a.deviceIndex - b.deviceIndex);

  return {
    matches,
    deviceCount: deviceTracks.length,
    localCount: localTracks.length,
    unmatchedDeviceCount: deviceTracks.length - usedDevice.size,
    unmatchedLocalCount: localTracks.length - usedLocal.size,
  };
}

module.exports = { contrastTracks, normalizeText };
