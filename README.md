# Bird photo gallery

A static photo gallery with an automatic life list. Photos go in a folder, species come from the photo's own keywords, and location data is removed before anything is published.

Hosting is free on Cloudflare Pages. The only running cost is the domain.

## How it works

1. Export photos from Lightroom (or any editor) into the `inbox` folder.
2. Run `npm run ingest`. Each photo is resized, stripped of all metadata (GPS included), and added to the gallery. The species is read from its keywords.
3. Commit and push. Cloudflare rebuilds the site in a minute or two.

The site has three kinds of page:

- **Home:** the latest photo, large, followed by everything else newest first.
- **Life list:** every species, numbered in the order it was first photographed.
- **Species pages:** all photos of one bird, built automatically for each species.

Clicking a photo opens a full-screen viewer with arrow-key navigation. The address bar updates as you go, so any photo can be shared by copying the link.

## First-time setup

You need Node.js 20 or newer.

```
npm install
npm run dev
```

The dev site runs at http://localhost:4321. It will show an empty state until the first ingest.

Edit `gallery.config.json` to set the site name and tagline.

## Keywording species

The ingest script looks for species in two ways.

**Preferred (Lightroom hierarchy):** create a parent keyword called `Birds` and put each species under it, optionally with a family level in between:

```
Birds
  Kingfishers
    Sacred Kingfisher
    Laughing Kookaburra
  Parrots
    Rainbow Lorikeet
```

The species is the last level of anything under `Birds`. Other keywords on the photo (places, "Backyard", "Favourite") are ignored. Rename the parent with `speciesParentKeyword` in the config.

**Fallback (plain keywords):** if a photo has no hierarchy, every plain keyword counts as a species except those listed in `ignoreKeywords`. This suits phone apps and simpler editors.

A photo with two species tagged appears on both species pages. A photo with no species keyword is filed under "Unidentified" and stays off the numbered life list until it is named.

The photo's Title and Caption fields (IPTC) are shown in the viewer if filled in. Camera, lens and exposure settings are read automatically.

## Lightroom export settings

Make an export preset with these settings:

- **File type:** JPEG, quality 90 or higher. The ingest step does the final compression.
- **Size:** long edge 2400 px or larger. The ingest step caps size at 2400 px.
- **Metadata:** All Metadata, with "Write Keywords as Lightroom Hierarchy" ticked.
- **Location:** tick "Remove Location Info" as well. The ingest step strips GPS regardless, so this is a second safeguard.
- **Export to:** this project's `inbox` folder.

## Deploying to Cloudflare Pages

1. Push this project to a GitHub repository (private is fine).
2. In the Cloudflare dashboard go to Workers & Pages, create a Pages project, and connect the repository.
3. Use build command `npm run build` and output directory `dist`.
4. Under Custom domains, add the domain. If it is registered with Cloudflare, DNS is set up automatically.
5. Set `site` in `astro.config.mjs` to the final domain.

Every push to the main branch publishes a new version. Pull requests get their own preview links, which is handy for checking a batch before it goes live.

## Privacy

- Originals stay on this computer. The `inbox` folder is in `.gitignore`, and processed originals move to `inbox/processed`.
- Published images carry no EXIF, IPTC or XMP data. GPS is never read into the manifest either.
- For sensitive species or active nests, keep place names out of titles and captions too.

## Removing a photo

Delete its entry from `src/data/photos.json` and its file from `src/photos`, then commit.

## When the collection grows

Resized photos are around 0.5 to 1 MB each, so a few hundred sit comfortably in a GitHub repository. Past roughly 1,000 photos, move the image files to Cloudflare R2 (cheap storage with no bandwidth charges) and keep only the manifest in the repository. The page templates need only small changes for that.

## Project layout

```
inbox/                 drop exported photos here (not committed)
scripts/ingest.mjs     reads keywords, strips metadata, resizes, updates the manifest
src/data/photos.json   one entry per photo, newest first
src/photos/            the published, metadata-free images
src/lib/photos.ts      builds species pages and the life list from the manifest
src/pages/             home, life list and species pages
gallery.config.json    site name, tagline and keyword rules
```
