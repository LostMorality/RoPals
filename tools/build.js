// Packs one zip per store into dist/. Firefox gets its own manifest.
const path = require("node:path");
const fs = require("node:fs");
const zlib = require("node:zlib");
const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "extension");
const DIST = path.join(ROOT, "dist");

function firefoxManifest(manifest) {
  const m = structuredClone(manifest);
  delete m.minimum_chrome_version;
  m.permissions = m.permissions.filter((p) => p !== "background");
  m.background = { scripts: [manifest.background.service_worker] };
  m.browser_specific_settings = {
    gecko: {
      id: "friend-alerts@lostmorality.github.io",
      strict_min_version: "142.0",
      data_collection_permissions: { required: ["none"] },
    },
  };
  return m;
}

function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files) {
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const file = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x21, 12); // fixed date, so the same source gives the same zip
    head.writeUInt32LE(zlib.crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(file.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(at, 42);
    parts.push(head, file, packed);
    index.push(entry, file);
    at += 30 + file.length + packed.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

const names = fs.readdirSync(SRC, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const files = names.map((f) => {
  const full = path.join(f.parentPath, f.name);
  return [path.relative(SRC, full).replaceAll("\\", "/"), fs.readFileSync(full)];
});
files.sort(([a], [b]) => (a < b ? -1 : 1));
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, "manifest.json"), "utf8"));

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "firefox"), { recursive: true });
fs.writeFileSync(path.join(DIST, "friend-alerts-chrome-edge.zip"), zip(files));
const ff = files.map(([n, d]) => [n, n === "manifest.json" ? Buffer.from(JSON.stringify(firefoxManifest(manifest), null, 2)) : d]);
fs.writeFileSync(path.join(DIST, "friend-alerts-firefox.zip"), zip(ff));
for (const [n, d] of ff) {
  const to = path.join(DIST, "firefox", n);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, d);
}
console.log(`dist/ ready, version ${manifest.version}, ${files.length} files each`);
