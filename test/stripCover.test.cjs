const test = require("node:test");
const assert = require("node:assert/strict");
const { stripEmbeddedCover } = require("../src/stripCover.cjs");

function flacBlock(type, payload, isLast) {
  const header = Buffer.alloc(4);
  header[0] = (isLast ? 0x80 : 0x00) | type;
  header.writeUIntBE(payload.length, 1, 3);
  return Buffer.concat([header, payload]);
}

function id3Frame(id, payload) {
  const header = Buffer.alloc(10);
  header.write(id, 0, "ascii");
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function syncsafe(size) {
  return Buffer.from([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
}

function mp4Atom(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(header.length + payload.length, 0);
  header.write(type, 4, "ascii");
  return Buffer.concat([header, payload]);
}

test("FLAC: elimina el bloque PICTURE y conserva el audio", () => {
  const input = Buffer.concat([
    Buffer.from("fLaC", "ascii"),
    flacBlock(0, Buffer.alloc(34), false),
    flacBlock(6, Buffer.from("PICDATA"), true),
    Buffer.from("AUDIO"),
  ]);

  const output = stripEmbeddedCover(input, ".flac");

  assert.ok(output);
  assert.equal(output.toString("ascii", 0, 4), "fLaC");
  assert.ok(!output.includes("PICDATA"));
  assert.ok(output.includes("AUDIO"));
  assert.ok(output[4] & 0x80, "STREAMINFO queda como último bloque");
});

test("MP3: elimina el frame APIC y conserva título y audio", () => {
  const body = Buffer.concat([
    id3Frame("TIT2", Buffer.from([3, ...Buffer.from("Song\0", "latin1")])),
    id3Frame("APIC", Buffer.from("APICDATA")),
  ]);
  const header = Buffer.concat([Buffer.from("ID3", "ascii"), Buffer.from([3, 0, 0]), syncsafe(body.length)]);
  const input = Buffer.concat([header, body, Buffer.from("AUDIO")]);

  const output = stripEmbeddedCover(input, ".mp3");

  assert.ok(output);
  assert.ok(!output.includes("APICDATA"));
  assert.ok(output.includes("Song"));
  assert.ok(output.includes("AUDIO"));
});

test("MP4: elimina el atom covr dentro de ilst", () => {
  const ilst = mp4Atom("ilst", Buffer.concat([
    mp4Atom("covr", Buffer.from("COVERDATA")),
    mp4Atom("©xyz", Buffer.from("KEEP")),
  ]));
  const meta = mp4Atom("meta", Buffer.concat([Buffer.alloc(4), ilst]));
  const udta = mp4Atom("udta", meta);
  const input = mp4Atom("moov", udta);

  const output = stripEmbeddedCover(input, ".m4a");

  assert.ok(output);
  assert.ok(!output.includes("COVERDATA"));
  assert.ok(output.includes("KEEP"));
  assert.equal(output.readUInt32BE(0), output.length);
});

test("formatos no soportados devuelven null", () => {
  assert.equal(stripEmbeddedCover(Buffer.from("data"), ".ogg"), null);
  assert.equal(stripEmbeddedCover(Buffer.from("data"), ".wav"), null);
});
