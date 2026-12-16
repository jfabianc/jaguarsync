function stripVorbisPicture(block) {
  if (block.length < 12) return null;
  const vendorLength = block.readUInt32LE(4);
  let offset = 8 + vendorLength;
  if (offset + 4 > block.length) return null;
  const entryCount = block.readUInt32LE(offset);
  offset += 4;

  const keptEntries = [];
  let removed = false;
  for (let i = 0; i < entryCount; i++) {
    if (offset + 4 > block.length) return null;
    const entryLength = block.readUInt32LE(offset);
    const entryStart = offset + 4;
    const entryEnd = entryStart + entryLength;
    if (entryEnd > block.length) return null;
    const entry = block.subarray(entryStart, entryEnd);
    const equals = entry.indexOf(0x3d);
    const key = equals >= 0 ? entry.subarray(0, equals).toString("ascii").toUpperCase() : "";
    if (key === "METADATA_BLOCK_PICTURE") {
      removed = true;
    } else {
      keptEntries.push(Buffer.from(entry));
    }
    offset = entryEnd;
  }
  if (!removed) return block;

  const vendor = block.subarray(8, 8 + vendorLength);
  const parts = [Buffer.from(block.subarray(0, 8)), Buffer.from(vendor), Buffer.alloc(4)];
  parts[2].writeUInt32LE(keptEntries.length, 0);
  for (const entry of keptEntries) {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(entry.length, 0);
    parts.push(length, entry);
  }
  const rebuilt = Buffer.concat(parts);
  if (rebuilt.length > 0xffffff) return null;
  rebuilt[1] = (rebuilt.length >> 16) & 0xff;
  rebuilt[2] = (rebuilt.length >> 8) & 0xff;
  rebuilt[3] = rebuilt.length & 0xff;
  return rebuilt;
}

function stripFlac(buffer) {
  if (buffer.length < 8 || buffer.toString("ascii", 0, 4) !== "fLaC") return null;

  const kept = [];
  let offset = 4;
  let audioStart = -1;
  while (offset + 4 <= buffer.length) {
    const header = buffer[offset];
    const isLast = Boolean(header & 0x80);
    const type = header & 0x7f;
    const length = buffer.readUIntBE(offset + 1, 3);
    const blockEnd = offset + 4 + length;
    if (blockEnd > buffer.length) return null;

    if (type !== 6) {
      let block = Buffer.from(buffer.subarray(offset, blockEnd));
      if (type === 4) {
        block = stripVorbisPicture(block);
        if (!block) return null;
      }
      kept.push(block);
    }

    offset = blockEnd;
    if (isLast) {
      audioStart = offset;
      break;
    }
  }

  if (audioStart < 0 || !kept.length || (kept[0][0] & 0x7f) !== 0) return null;
  kept.forEach((block, index) => {
    block[0] = (block[0] & 0x7f) | (index === kept.length - 1 ? 0x80 : 0x00);
  });
  return Buffer.concat([Buffer.from("fLaC", "ascii"), ...kept, buffer.subarray(audioStart)]);
}

function decodeSyncsafe(buffer, offset) {
  let size = 0;
  for (let i = 0; i < 4; i++) {
    const byte = buffer[offset + i];
    if (byte > 0x7f) return null;
    size = (size << 7) | byte;
  }
  return size;
}

function encodeSyncsafe(size) {
  return Buffer.from([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
}

function stripMp3(buffer) {
  if (buffer.length < 10 || buffer.toString("ascii", 0, 3) !== "ID3") return null;
  const major = buffer[3];
  if (![2, 3, 4].includes(major)) return null;
  const flags = buffer[5];
  const tagSize = decodeSyncsafe(buffer, 6);
  if (tagSize === null) return null;
  const tagEnd = 10 + tagSize;
  if (tagEnd > buffer.length) return null;

  const kept = [];
  let offset = 10;
  if (flags & 0x40) {
    if (offset + 4 > tagEnd) return null;
    const extendedSize = major === 4 ? decodeSyncsafe(buffer, offset) : buffer.readUInt32BE(offset);
    if (extendedSize === null) return null;
    const chunkLength = 4 + extendedSize;
    if (offset + chunkLength > tagEnd) return null;
    kept.push(Buffer.from(buffer.subarray(offset, offset + chunkLength)));
    offset += chunkLength;
  }

  while (offset < tagEnd && buffer[offset] !== 0) {
    if (major === 2) {
      if (offset + 6 > tagEnd) return null;
      const id = buffer.toString("ascii", offset, offset + 3);
      const size = (buffer[offset + 3] << 16) | (buffer[offset + 4] << 8) | buffer[offset + 5];
      const frameEnd = offset + 6 + size;
      if (frameEnd > tagEnd) return null;
      if (id !== "PIC") kept.push(Buffer.from(buffer.subarray(offset, frameEnd)));
      offset = frameEnd;
    } else {
      if (offset + 10 > tagEnd) return null;
      const id = buffer.toString("ascii", offset, offset + 4);
      const size = major === 4 ? decodeSyncsafe(buffer, offset + 4) : buffer.readUInt32BE(offset + 4);
      if (size === null) return null;
      const frameEnd = offset + 10 + size;
      if (frameEnd > tagEnd) return null;
      if (id !== "APIC") kept.push(Buffer.from(buffer.subarray(offset, frameEnd)));
      offset = frameEnd;
    }
  }

  const body = Buffer.concat(kept);
  const padding = Buffer.alloc(1024);
  const header = Buffer.from(buffer.subarray(0, 10));
  header[5] = flags & ~0x10;
  encodeSyncsafe(body.length + padding.length).copy(header, 6);
  const audioStart = tagEnd + (flags & 0x10 ? 10 : 0);
  return Buffer.concat([header, body, padding, buffer.subarray(audioStart)]);
}

function readAtomHeader(buffer, offset, end) {
  if (offset + 8 > end) return null;
  let size = buffer.readUInt32BE(offset);
  const type = buffer.toString("ascii", offset + 4, offset + 8);
  let headerLength = 8;
  if (size === 1) {
    if (offset + 16 > end) return null;
    const bigSize = buffer.readBigUInt64BE(offset + 8);
    if (bigSize > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    size = Number(bigSize);
    headerLength = 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < headerLength || offset + size > end) return null;
  return { type, size, headerLength, offset, end: offset + size };
}

function rebuildAtoms(buffer, start, end, insideIlst) {
  const parts = [];
  let offset = start;
  while (offset < end) {
    const atom = readAtomHeader(buffer, offset, end);
    if (!atom) return null;
    const payloadStart = offset + atom.headerLength;

    if (atom.type === "covr" && insideIlst) {
      offset = atom.end;
      continue;
    }

    if (["moov", "udta", "meta", "ilst"].includes(atom.type)) {
      const childStart = atom.type === "meta" ? payloadStart + 4 : payloadStart;
      if (childStart > atom.end) return null;
      const rebuilt = rebuildAtoms(buffer, childStart, atom.end, insideIlst || atom.type === "ilst");
      if (!rebuilt) return null;
      const prefix = atom.type === "meta" ? buffer.subarray(payloadStart, payloadStart + 4) : null;
      const payloadLength = (prefix ? prefix.length : 0) + rebuilt.length;
      const header = Buffer.alloc(8);
      header.writeUInt32BE(8 + payloadLength, 0);
      header.write(atom.type, 4, "ascii");
      parts.push(header);
      if (prefix) parts.push(Buffer.from(prefix));
      parts.push(rebuilt);
    } else {
      parts.push(Buffer.from(buffer.subarray(offset, atom.end)));
    }
    offset = atom.end;
  }
  return Buffer.concat(parts);
}

function stripMp4(buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const atom = readAtomHeader(buffer, offset, buffer.length);
    if (!atom) return null;
    if (atom.type === "moov") {
      const rebuilt = rebuildAtoms(buffer, offset + atom.headerLength, atom.end, false);
      if (!rebuilt) return null;
      const header = Buffer.alloc(8);
      header.writeUInt32BE(8 + rebuilt.length, 0);
      header.write("moov", 4, "ascii");
      return Buffer.concat([buffer.subarray(0, offset), header, rebuilt, buffer.subarray(atom.end)]);
    }
    offset = atom.end;
  }
  return null;
}

function stripEmbeddedCover(buffer, extension) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return null;
  const ext = String(extension || "").toLowerCase();
  try {
    if (ext === ".flac") return stripFlac(buffer);
    if (ext === ".mp3") return stripMp3(buffer);
    if (ext === ".m4a" || ext === ".mp4") return stripMp4(buffer);
    return null;
  } catch {
    return null;
  }
}

module.exports = { stripEmbeddedCover, stripFlac, stripMp3, stripMp4 };
