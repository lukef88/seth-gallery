// Ingest new photos from ./inbox into the gallery.
//
// For each image in ./inbox this script:
//   1. reads keywords, title, caption, capture date and camera settings
//   2. works out the species from the keywords
//   3. writes a resized copy to src/photos with ALL metadata removed (GPS included)
//   4. adds an entry to src/data/photos.json
//   5. moves the original to inbox/processed so it is not ingested twice
//
// Originals never leave this computer: inbox/ is in .gitignore.

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import exifr from "exifr";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const config = JSON.parse(await fs.readFile(path.join(root, "gallery.config.json"), "utf8"));
const inboxDir = path.join(root, "inbox");
const processedDir = path.join(inboxDir, "processed");
const photosDir = path.join(root, "src", "photos");
const manifestPath = path.join(root, "src", "data", "photos.json");

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"]);
const ignore = new Set(config.ignoreKeywords.map((k) => k.toLowerCase()));
const parent = config.speciesParentKeyword.toLowerCase();

const slugify = (s) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// Many models already start with the brand ("Canon EOS 80D"), so only add the make when it is missing.
const cameraName = (make, model) => {
  const mk = String(make ?? "").trim(), md = String(model ?? "").trim();
  if (!md) return mk || undefined;
  const brand = mk.split(/\s+/)[0];
  return !mk || md.toLowerCase().startsWith(brand.toLowerCase()) ? md : `${mk} ${md}`;
};

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// XMP language alternatives come back as { lang, value } or arrays of them.
const text = (v) => {
  if (v == null) return undefined;
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === "object" && "value" in v) return text(v.value);
  return String(v);
};

function speciesFrom(meta) {
  // Preferred: Lightroom hierarchy, e.g. "Birds|Kingfishers|Sacred Kingfisher"
  const fromHierarchy = asArray(meta.hierarchicalSubject ?? meta.HierarchicalSubject)
    .map(String)
    .map((h) => h.split("|").map((p) => p.trim()))
    .filter((parts) => parts.length > 1 && parts[0].toLowerCase() === parent)
    .map((parts) => parts[parts.length - 1]);
  if (fromHierarchy.length) return [...new Set(fromHierarchy)];

  // Fallback: every plain keyword that is not on the ignore list
  const flat = [...asArray(meta.Keywords), ...asArray(meta.subject)].map(String).map((k) => k.trim());
  return [...new Set(flat.filter((k) => k && !ignore.has(k.toLowerCase())))];
}

function settingsFrom(meta) {
  const parts = [];
  if (meta.FocalLength) parts.push(`${Math.round(meta.FocalLength)}mm`);
  if (meta.FNumber) parts.push(`f/${meta.FNumber}`);
  if (meta.ExposureTime) {
    parts.push(meta.ExposureTime >= 1 ? `${meta.ExposureTime}s` : `1/${Math.round(1 / meta.ExposureTime)}s`);
  }
  if (meta.ISO) parts.push(`ISO ${meta.ISO}`);
  return parts.join(", ") || undefined;
}

const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
const known = new Set(manifest.map((p) => p.hash));

await fs.mkdir(processedDir, { recursive: true });
const files = (await fs.readdir(inboxDir, { withFileTypes: true }))
  .filter((d) => d.isFile() && IMAGE_EXT.has(path.extname(d.name).toLowerCase()))
  .map((d) => d.name);

if (!files.length) {
  console.log("Nothing to ingest. Export photos into the inbox folder and run this again.");
  process.exit(0);
}

let added = 0;
for (const name of files) {
  const src = path.join(inboxDir, name);
  const buffer = await fs.readFile(src);
  const hash = crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 8);

  if (known.has(hash)) {
    console.log(`skip  ${name} (already in the gallery)`);
    await fs.rename(src, path.join(processedDir, name));
    continue;
  }

  // GPS is deliberately not requested, so location never enters the manifest.
  const meta = (await exifr.parse(buffer, { tiff: true, exif: true, iptc: true, xmp: true, gps: false })) ?? {};
  const species = speciesFrom(meta);
  const taken = meta.DateTimeOriginal ?? meta.CreateDate ?? (await fs.stat(src)).mtime;
  // Use the camera's local date, so a 6am Queensland photo is not filed under the previous day.
  const d = new Date(taken);
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (!species.length) {
    console.warn(`warn  ${name} has no species keyword; it will appear under "Unidentified"`);
  }

  const base = `${date}-${slugify(species[0] ?? "unidentified")}-${hash}`;
  const out = path.join(photosDir, `${base}.jpg`);

  // sharp drops all EXIF, IPTC and XMP unless told to keep it, so GPS is gone here.
  const info = await sharp(buffer)
    .rotate()
    .resize({ width: config.maxLongEdge, height: config.maxLongEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: config.jpegQuality, mozjpeg: true })
    .toFile(out);

  manifest.push({
    id: base,
    hash,
    file: `${base}.jpg`,
    species: species.length ? species : ["Unidentified"],
    title: text(meta.title) ?? text(meta.ObjectName),
    caption: text(meta.description) ?? text(meta.Caption) ?? text(meta.ImageDescription),
    date,
    camera: cameraName(meta.Make, meta.Model),
    lens: meta.LensModel,
    settings: settingsFrom(meta),
    width: info.width,
    height: info.height,
  });
  known.add(hash);
  await fs.rename(src, path.join(processedDir, name));
  added++;
  console.log(`added ${name} as ${species.join(", ") || "Unidentified"}`);
}

manifest.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`\nDone. ${added} new photo${added === 1 ? "" : "s"}, ${manifest.length} in the gallery.`);
