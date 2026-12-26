# Comic Snaps :bookmark:

A gallery for collecting and studying comic book art with friends. Snap a panel, send it to a Telegram group with a caption, and it shows up on the site.

[snaps.jacobkrch.com](https://snaps.jacobkrch.com)

## How it works
```
Telegram group → Cloudflare Worker → GitHub repo → GitHub Pages
```

Photos sent to the Telegram bot get parsed, committed to this repo, and served as a static gallery site. The site rebuilds automatically on each new panel.

## Caption format
```
Title // Issue # // Year // Artist 
```

Optional notes and tags can be appended:
```
Saga // 1 // 2012 // Fiona Staples // incredible double-page spread // sci-fi, space opera
```

Once a series has a panel in the gallery, the artist can be left off and it carries over from that series' most recent post:
```
Saga // 2 // 2012
```

A freeform fallback (`Saga #1 2012 Fiona Staples`) also works for quick entries.

## Telegram commands

Each panel is assigned a numeric ID on creation. The bot responds to:

- `/delete {id}` — remove a panel and its image from the gallery
- `/update {id} {field} {value}` — edit a field (`title`, `issue`, `year`, `artist`, `notes`, `tags`)
- `/help` — show usage instructions

It also has an agent that answers questions, proposes edits, researches descriptions and sources, and restores panels. See [worker/README.md](worker/README.md) for every command.

## Image metadata

A GitHub Action (`compute-image-metadata.yml`) runs whenever `gallery.json` is updated, and can be started by hand. It backfills missing metadata for each panel:

- `width` / `height` — pixel dimensions for layout and aspect-ratio placeholders
- `phash` — DCT-based perceptual hash for structural similarity
- `dominantColors` — three most prominent colors in CIELAB space via k-means clustering
- `dominantWeights` — each dominant color's share of the pixels
- `chromaShare` / `keyColor` — how much of the panel is colored once the paper's tint is removed, and the color those pixels peak at; both used by the color sort
- `colorfulness` — RMS of chromatic channel variance, used to separate B&W art from color panels

After metadata, the action computes embeddings via four models, each stored in its own file:

- **SigLIP** (`embeddings.json`) — 768-dimensional vectors from `google/siglip-base-patch16-224`. Captures semantic and conceptual similarity.
- **DINOv2** (`embeddings-dino.json`) — 384-dimensional vectors from `facebook/dinov2-with-registers-small`, run on the whole panel at its own aspect ratio (short side 256 px, both sides snapped to 14 px patches) rather than the stock centre crop. The vector is the CLS token averaged with the mean patch token, register tokens excluded. Captures structural and perceptual similarity.
- **VGG-16 Gram** (`embeddings-gram.json`) — 30-dimensional vectors derived from Gram matrices at four convolutional layers of VGG-16 (relu1_2, relu2_2, relu3_3, relu4_3), computed on the whole panel at its own aspect ratio (short side 448 px, long side capped at 1024) and reduced via PCA fit on the whole gallery. Captures line style and texture similarity — hatching, stippling, inking approach — independent of composition or subject matter.
- **CSD** (`embeddings-csd.json`) — 768-dimensional style vectors from [CSD](https://arxiv.org/abs/2404.01292) (Contrastive Style Descriptors, `tomg-group-umd/CSD-ViT-L`): OpenAI's CLIP ViT-L/14 image tower fine-tuned so images in the same artistic style point the same way, read through its style head on CLIP's standard 224 px centre crop. On `scripts/embedding-neighbors.py` it beat every other model on artist matching (mAP 0.274 vs 0.176 for Gram) and nearly doubled them on same-artist-in-another-series (0.134 vs 0.074). The published checkpoint is a 2.4 GB training snapshot; the script downloads it once, loads it with only the numpy and argparse types it needs allowlisted, and keeps a 1.2 GB safetensors copy of the backbone and style head in `~/.cache/comic-snaps-models` (override with `CSD_WEIGHTS`), which CI caches. The weights are CC-BY-4.0.

SigLIP, DINOv2 and CSD support incremental updates (only new panels are embedded). Gram embeddings are always fully recomputed because PCA is fit on the full corpus. Each file carries a version tag; a version bump triggers a full recompute automatically.

HuggingFace and torchvision model weights are cached across runs.

## Wiki integration

The metadata script also maintains `artists.json`, `series.json` and `publishers.json`, the first two seeded from distinct artist names and series titles in the gallery and the third from the publishers those series name. When an entry includes a Wikipedia reference but has no description, the script fetches the introductory section of the linked article via the MediaWiki API and fills it in automatically.

## Comic Vine integration

For entries still missing details after the Wikipedia pass, the script falls back to the [Comic Vine API](https://comicvine.gamespot.com/api/). Artists are looked up against `/people/` and series against `/volumes/` (tie-breaking by `count_of_issues`), and whichever fields are still empty get filled in — description, image, birth/death years for artists, publisher and start year for series. HTML descriptions are converted to plain text and trimmed before boilerplate sections like "List of issues". A Comic Vine reference is added to the entry whenever any field is populated from it, and requests are rate-limited to roughly one per second. Requires a `COMIC_VINE_API_KEY` environment variable; the backfill is skipped when unset.

## Metron integration

After Comic Vine, the script queries [Metron](https://metron.cloud) for artists and series that still have gaps, and for the creator credits of each panel's issue. Metron also supplies series covers and publisher details. A Grand Comics Database pass exists too, but CI skips it (`--skip-gcd`), so it only runs locally.

## Sorting

The gallery supports several sort modes exploring different notions of visual ordering:

- **Match** — a visual search's results by how closely each panel fits the phrase, best first (see [Visual search](#visual-search)). Only available while a visual search is running, and picked automatically when one starts; the other sorts still work on the results. Greyed out otherwise, with a ? that explains how to search.
- **Newest / Oldest** — chronological by date added
- **pHash** — nearest-neighbor chain by Hamming distance on perceptual hashes. Groups panels with similar coarse luminance structure. Good for spotting near-duplicates but insensitive to content or style.
- **Color** — hue-angle walk through dominant colors, with chromatic panels separated from achromatic ones. Produces a visible spectrum sweep.
- **SigLIP** — nearest-neighbor chain by cosine distance on SigLIP embeddings. Clusters by subject matter and conceptual content.
- **DINOv2** — nearest-neighbor chain by cosine distance on DINOv2 embeddings. Clusters by visual structure and composition.
- **VGG-16 Gram** — nearest-neighbor chain by cosine distance on Gram embeddings. Clusters by mark-making and rendering style, largely independent of what's depicted.
- **CSD** — nearest-neighbor chain by cosine distance on CSD style embeddings. Clusters by artistic style; the strongest of the embeddings at grouping an artist's panels, including across series.

All embedding sorts are lazy-loaded on first use. They produce greedy nearest-neighbor paths rather than global clusterings — adjacent panels will feel related, but similar panels elsewhere in the collection may not be nearby.

## Similarity graph

From the panel viewer, the graph button opens a force-directed similarity graph centered on the current panel. It computes the nearest neighbors using any of the available distance metrics (SigLIP, DINOv2, VGG-16 Gram, CSD, color palette, or pHash), then positions them with a spring simulation where edge length reflects distance. Edge thickness and opacity encode neighbor rank. Double-clicking a neighbor recenters the graph on that panel, allowing freeform exploration across the collection.

## Visual search

The search box (and the Ctrl/⌘+F palette) has an opt-in second mode, switched with the eye button in the field: instead of matching words in titles, artists and tags, it matches what a panel shows ("a car at night", "a woman crying").

It's SigLIP's text tower running in the browser. The panels' SigLIP image vectors (`embeddings.json`) already sit in the space SigLIP shares between images and text, so a typed phrase embedded by the text half can be compared with them directly. [transformers.js](https://huggingface.co/docs/transformers.js) runs `Xenova/siglip-base-patch16-224`'s q4f16 ONNX export in a Web Worker, on WebGPU where the adapter supports half-precision shaders and WASM otherwise. Nothing runs on a server and the query never leaves the browser.

- **Opt-in.** The first press of the button explains the feature and the ~110 MB download (the 99 MB model plus the ONNX runtime, from the Hugging Face CDN and jsDelivr) and asks. The choice is kept per device in localStorage and isn't in the URL. Files land in the browser's Cache Storage, so it's downloaded once.
- **Matching.** Raw cosines between comic panels and text are small and vary by phrase, so each panel's score is standardised against the whole gallery for that phrase, and a panel matches at 2 standard deviations above the mean (at least the top 3 always come back). It replaces the word search while it's on, so titles, artists and tags aren't matched; until the model has loaded and scored a phrase, the search falls back to words. Starting a search switches the gallery to the **Match** sort, which orders results by that score; it's only the starting point, so any other sort can be picked over the results, and clearing the search puts back the sort it took over from.
- **Fidelity.** The query is lower-cased and stripped of punctuation the way the Python SigLIP tokenizer does (transformers.js doesn't), and padded to 64 tokens as SigLIP was trained. Against the fp32 PyTorch text model on 30 test phrases, the q4f16 vectors kept a mean cosine of 0.994 and 9.3 of each phrase's top 10 panels (the int8 export: 0.967 and 8.5, and larger).

## Development
```bash
bun install
bun run dev
```

The worker has its own setup — see [worker/README.md](worker/README.md).

## Stack

- **Frontend:** React, TypeScript, Tailwind CSS, Vite, Bun
- **Backend:** Cloudflare Worker
- **Scripting:** Python
- **Hosting:** GitHub Pages
- **Storage:** Git (images + JSON committed via GitHub Contents API)