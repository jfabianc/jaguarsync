(function (global) {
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

  function filenameKey(track) {
    const rawPath = String(track.path || track.id || "").replace(/\\/g, "/");
    const base = rawPath.split("/").pop() || "";
    return normalizeText(base.replace(/\.[^.]*$/, ""));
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

  function artistOf(track) {
    return normalizeText(track.artist || track.performer || "");
  }

  function albumArtistOf(track) {
    return normalizeText(track.albumArtist || track.artist || track.performer || "");
  }

  function keysFor(track, kind) {
    const title = normalizeText(track.title);
    const album = normalizeText(track.album);
    const artist = artistOf(track);
    const albumArtist = albumArtistOf(track);
    const filename = filenameKey(track);
    switch (kind) {
      case "album-artist-album-title":
        return albumArtist && album && title ? [`${albumArtist}|${album}|${title}`] : [];
      case "artist-album-title":
        return artist && album && title ? [`${artist}|${album}|${title}`] : [];
      case "album-artist-title":
        return albumArtist && title ? [`${albumArtist}|${title}`] : [];
      case "artist-title":
        return artist && title ? [`${artist}|${title}`] : [];
      case "filename-title":
        return filename && title ? [`${filename}|${title}`] : [];
      case "filename":
        return filename ? [filename] : [];
      default:
        return [];
    }
  }

  function resolveTrackRefs(localValue, refsValue) {
    const localTracks = Array.isArray(localValue)
      ? localValue.filter(track => track && typeof track === "object" && (track.id || track.path))
      : [];
    const refs = Array.isArray(refsValue)
      ? refsValue.filter(ref => ref && typeof ref === "object" && (ref.id || ref.path))
      : [];
    if (!localTracks.length || !refs.length) return [];

    const localById = new Map(localTracks.map(track => [track.id || track.path, track]));
    const usedLocal = new Set();
    const resolvedByRef = new Map();

    refs.forEach((ref, refIndex) => {
      const track = localById.get(ref.id || ref.path);
      if (track && !usedLocal.has(track.id || track.path)) {
        resolvedByRef.set(refIndex, track);
        usedLocal.add(track.id || track.path);
      }
    });

    const phases = [
      { kind: "album-artist-album-title" },
      { kind: "artist-album-title" },
      { kind: "album-artist-title" },
      { kind: "artist-title" },
      { kind: "filename-title" },
      { kind: "filename", uniqueOnly: true },
    ];

    for (const phase of phases) {
      const localByKey = new Map();
      localTracks.forEach(track => {
        if (usedLocal.has(track.id || track.path)) return;
        for (const key of keysFor(track, phase.kind)) {
          if (!localByKey.has(key)) localByKey.set(key, []);
          localByKey.get(key).push(track);
        }
      });

      refs.forEach((ref, refIndex) => {
        if (resolvedByRef.has(refIndex)) return;
        let best = null;
        let bestDistance = Infinity;
        for (const key of keysFor(ref, phase.kind)) {
          const candidates = localByKey.get(key) || [];
          if (phase.uniqueOnly && candidates.length !== 1) continue;
          for (const candidate of candidates) {
            const candidateId = candidate.id || candidate.path;
            if (usedLocal.has(candidateId)) continue;
            if (!durationsCompatible(candidate, ref)) continue;
            const a = durationOf(candidate);
            const b = durationOf(ref);
            const distance = a && b ? Math.abs(a - b) : 0.5;
            if (distance < bestDistance) {
              bestDistance = distance;
              best = candidate;
            }
          }
        }
        if (best) {
          resolvedByRef.set(refIndex, best);
          usedLocal.add(best.id || best.path);
        }
      });
    }

    return refs.map((_, index) => resolvedByRef.get(index)).filter(Boolean);
  }

  const api = { resolveTrackRefs, normalizeText };
  global.resolveTrackRefs = resolveTrackRefs;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
