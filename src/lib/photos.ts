import type { ImageMetadata } from "astro";
import raw from "../data/photos.json";
import config from "../../gallery.config.json";

export interface Photo {
  id: string;
  file: string;
  species: string[];
  title?: string;
  caption?: string;
  date: string;
  camera?: string;
  lens?: string;
  settings?: string;
  image: ImageMetadata;
}

export interface Species {
  name: string;
  slug: string;
  photos: Photo[];
  firstSeen: string;
  lifeNumber?: number;
  /** Not a bird: listed under "Other Species" and left out of the numbering. */
  other?: boolean;
}

const modules = import.meta.glob<{ default: ImageMetadata }>("../photos/*.jpg", { eager: true });
const images = new Map(Object.entries(modules).map(([p, m]) => [p.split("/").pop()!, m.default]));

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// Newest first. Entries whose file is missing are skipped rather than breaking the build.
export const photos: Photo[] = (raw as Omit<Photo, "image">[])
  .filter((p) => images.has(p.file))
  .map((p) => ({ ...p, image: images.get(p.file)! }))
  .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

const bySlug = new Map<string, Species>();
for (const photo of photos) {
  for (const name of photo.species) {
    const slug = slugify(name);
    const entry = bySlug.get(slug) ?? { name, slug, photos: [], firstSeen: photo.date };
    entry.photos.push(photo);
    if (photo.date < entry.firstSeen) entry.firstSeen = photo.date;
    bySlug.set(slug, entry);
  }
}

// The life list runs in the order each species was first photographed.
export const species: Species[] = [...bySlug.values()].sort(
  (a, b) => a.firstSeen.localeCompare(b.firstSeen) || a.name.localeCompare(b.name),
);
// Non-bird species named in gallery.config.json get their own unnumbered section.
const otherSlugs = new Set((config.otherSpecies ?? []).map(slugify));
let n = 0;
for (const s of species) {
  if (s.slug === "unidentified") continue;
  if (otherSlugs.has(s.slug)) s.other = true;
  else s.lifeNumber = ++n;
}

export const lifeListCount = n;

export const formatDate = (iso: string, style: "short" | "long" = "short") =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: style === "short" ? "short" : "long",
    year: "numeric",
  });

export const describe = (p: Photo) =>
  [p.settings, p.camera].filter(Boolean).join(", ");
