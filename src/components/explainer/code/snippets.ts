import type { SnippetSpec } from "./extract";

export const REPO_URL = "https://github.com/jekrch/comic-snaps";
export const REPO_BRANCH = "main";

/** The code behind one explainer section. */
export interface CodeRef {
  /** Heading for the code view, usually the section's title. */
  title: string;
  snippets: SnippetSpec[];
  /** Outside references, like a model's page. */
  links?: { label: string; href: string }[];
}

const EMB = "scripts/compute-embeddings.py";
const MAPS = "scripts/compute-patch-maps.py";
const META = "scripts/metadata/image_metadata.py";
const BENCH = "scripts/embedding-neighbors.py";
const SORTING = "src/utils/sorting.ts";
const NEIGHBORS = "src/utils/similarityUtils.ts";
const PATCH_TS = "src/components/explainer/patchMaps.ts";

const SIGLIP_MODEL = { label: "SigLIP on Hugging Face", href: "https://huggingface.co/google/siglip-base-patch16-224" };
const DINO_MODEL = { label: "DINOv2 on Hugging Face", href: "https://huggingface.co/facebook/dinov2-with-registers-small" };
const CSD_MODEL = { label: "CSD-ViT-L on Hugging Face", href: "https://huggingface.co/tomg-group-umd/CSD-ViT-L" };
const CSD_PAPER = { label: "The CSD paper (arXiv)", href: "https://arxiv.org/abs/2404.01292" };
const VGG_DOCS = { label: "VGG-16 in torchvision", href: "https://pytorch.org/vision/stable/models/generated/torchvision.models.vgg16.html" };

type Embedding = "embedding-siglip" | "embedding-dino" | "embedding-gram" | "embedding-csd";

/** Shared by every embedding: ranking the gallery by distance to the anchor. */
const RANK: SnippetSpec = {
  file: NEIGHBORS,
  symbol: "computeNeighbors",
  note: "In the browser: every other panel's distance to the anchor, sorted nearest first.",
};

const COSINE: SnippetSpec = {
  file: SORTING,
  symbol: "cosineDistance",
  note: "In the browser: the dot product of two unit-length arrows, subtracted from 1.",
};

export const EMBEDDING_CODE: Record<Embedding, Record<"prepare" | "patches" | "direction" | "angle" | "distance", CodeRef | null>> = {
  "embedding-siglip": {
    prepare: {
      title: "Prepare the image",
      snippets: [
        {
          file: EMB,
          symbol: "compute_embeddings_siglip_batch",
          note: "SigLIP's own processor does the squash to 224 × 224 and the patching; this hands it the panels and keeps the result.",
        },
      ],
      links: [SIGLIP_MODEL],
    },
    patches: {
      title: "Let the patches compare notes",
      snippets: [
        {
          file: MAPS,
          symbol: "siglip_maps",
          note: "Runs SigLIP on one example panel and keeps every patch's numbers after layers 1, 6 and 12.",
        },
        {
          file: MAPS,
          symbol: "scratch_patches",
          note: "Finds the patches SigLIP has turned into scratch space: their numbers grow many times larger than the rest.",
        },
        {
          file: MAPS,
          symbol: "pack_tokens",
          note: "Shrinks each patch to 16 numbers so the examples stay small, keeping what tells patches apart.",
        },
        {
          file: PATCH_TS,
          symbol: "similarityMap",
          note: "In the browser: how alike the chosen patch is to every other patch, which is what the tint shows.",
        },
      ],
      links: [SIGLIP_MODEL],
    },
    direction: {
      title: "Turn each image into a direction",
      snippets: [
        {
          file: EMB,
          symbol: "compute_embeddings_siglip_batch",
          note: "get_image_features runs the whole model, attention pooling included; the last lines scale each arrow to length 1.",
        },
      ],
      links: [SIGLIP_MODEL],
    },
    angle: { title: "Measure the angle between arrows", snippets: [COSINE] },
    distance: { title: "From similarity to distance", snippets: [COSINE, RANK] },
  },
  "embedding-dino": {
    prepare: {
      title: "Prepare the image",
      snippets: [
        {
          file: EMB,
          symbol: "DINO_SHORT_SIDE",
          through: "dino_pixels",
          note: "Scales the panel so its short side is 256 pixels, snaps both sides to whole 14-pixel patches, and normalizes the colours.",
        },
      ],
      links: [DINO_MODEL],
    },
    patches: {
      title: "Let the patches compare notes",
      snippets: [
        {
          file: MAPS,
          symbol: "dino_maps",
          note: "Runs DINOv2 on one example panel and keeps every patch's numbers after layers 1, 6 and 12, plus how much CLS drew from each patch.",
        },
        {
          file: MAPS,
          symbol: "pack_tokens",
          note: "Shrinks each patch to 16 numbers so the examples stay small, keeping what tells patches apart.",
        },
        {
          file: PATCH_TS,
          symbol: "similarityMap",
          note: "In the browser: how alike the chosen patch is to every other patch, which is what the tint shows.",
        },
      ],
      links: [DINO_MODEL],
    },
    direction: {
      title: "Turn each image into a direction",
      snippets: [
        {
          file: EMB,
          symbol: "compute_embeddings_dino_batch",
          note: "Averages the CLS token with the mean of the patch tokens (skipping the registers), then scales each arrow to length 1.",
        },
      ],
      links: [DINO_MODEL],
    },
    angle: { title: "Measure the angle between arrows", snippets: [COSINE] },
    distance: { title: "From similarity to distance", snippets: [COSINE, RANK] },
  },
  "embedding-gram": {
    prepare: {
      title: "Prepare the image",
      snippets: [
        {
          file: EMB,
          symbol: "GRAM_SHORT_SIDE",
          through: "gram_input",
          note: "Scales the panel so its short side is 448 pixels, keeping its shape.",
        },
      ],
      links: [VGG_DOCS],
    },
    patches: null,
    direction: {
      title: "Turn each image into a direction",
      snippets: [
        {
          file: EMB,
          symbol: "GRAM_LAYER_INDICES",
          note: "The four VGG-16 layers the style is read from, fine marks to broad strokes.",
        },
        {
          file: EMB,
          symbol: "GramExtractor",
          note: "Runs VGG-16 and, at each of those layers, records which filters fire together (the Gram matrix), throwing away where.",
        },
        {
          file: EMB,
          symbol: "process_gram",
          from: "# Phase 2",
          to: "reduced = reduced / norms",
          note: "Compresses the 174,560 raw numbers to the few directions where the gallery's panels differ most (PCA), then scales each arrow to length 1.",
        },
      ],
      links: [VGG_DOCS],
    },
    angle: { title: "Measure the angle between arrows", snippets: [COSINE] },
    distance: { title: "From similarity to distance", snippets: [COSINE, RANK] },
  },
  "embedding-csd": {
    prepare: {
      title: "Prepare the image",
      snippets: [
        {
          file: EMB,
          symbol: "CSD_SIZE",
          through: "CSD_TRANSFORM",
          note: "CLIP's own preprocessing, which CSD was trained with: short side to 224 pixels, then the center 224 × 224 square, then CLIP's color normalization.",
        },
      ],
      links: [CSD_MODEL],
    },
    // The CSD lesson's "style" step: what the published model is made of.
    patches: {
      title: "Teach it style, not subject",
      snippets: [
        {
          file: EMB,
          symbol: "_slim_csd_checkpoint",
          from: "state = {",
          to: "if not k.startswith",
          note: "The published checkpoint holds the fine-tuned CLIP backbone, a style head and a content head. Only the backbone and the style head are kept.",
        },
        {
          file: EMB,
          symbol: "CSDStyle",
          to: 'self.register_buffer("style_proj"',
          note: "Rebuilds CLIP ViT-L/14 (24 layers, 1,024 numbers per patch) from the checkpoint and keeps the style head as a 1,024 × 768 table.",
        },
      ],
      links: [CSD_PAPER, CSD_MODEL],
    },
    direction: {
      title: "Turn each image into a direction",
      snippets: [
        {
          file: EMB,
          symbol: "CSDStyle",
          from: "def forward",
          note: "The CLS token after the last layer, times the style head, scaled to length 1.",
        },
      ],
      links: [CSD_MODEL],
    },
    angle: { title: "Measure the angle between arrows", snippets: [COSINE] },
    distance: { title: "From similarity to distance", snippets: [COSINE, RANK] },
  },
};

/** The CSD lesson's last step: the gallery's artist credits as a test of every model. */
export const ARTIST_TEST_CODE: CodeRef = {
  title: "Check it against the artist credits",
  snippets: [
    {
      file: BENCH,
      symbol: "average_precision",
      note: "One panel's score: how near the top of its ranking the panels sharing its label sit. 1.0 puts every one of them first.",
    },
    {
      file: BENCH,
      symbol: "score",
      note: "Ranks every other panel by cosine similarity for each panel in turn, optionally hiding its own series, and averages the scores.",
    },
  ],
};

export const COLOR_CODE: Record<"lab" | "palette" | "split" | "hue" | "distance", CodeRef> = {
  lab: {
    title: "Why not just use RGB?",
    snippets: [
      {
        file: META,
        symbol: "compute_metadata",
        to: '"colorfulness": compute_colorfulness',
        note: "Shrinks the panel to a 64-pixel thumbnail and converts every pixel from RGB to CIELAB.",
      },
    ],
  },
  palette: {
    title: "The three CIELAB channels",
    snippets: [
      {
        file: META,
        symbol: "extract_dominant_colors",
        note: "Groups the CIELAB pixels into three clusters (k-means) and keeps each cluster's centre and its share of the pixels, biggest first.",
      },
    ],
  },
  split: {
    title: "Color vs. black-and-white",
    snippets: [
      {
        file: META,
        symbol: "remove_paper_cast",
        note: "Takes out the page's own tint first: yellowed paper and warm lamp light, measured at each lightness, and only where it matches the paper's own tint.",
      },
      {
        file: META,
        symbol: "compute_color_features",
        note: "How much of the panel is coloured (chromaShare), and the colour it reads as, taken from the coloured pixels themselves.",
      },
      {
        file: SORTING,
        symbol: "isChromatic",
        note: "In the browser: a panel counts as colour once 4% of its pixels are coloured.",
      },
      {
        file: NEIGHBORS,
        symbol: "computeNeighbors",
        from: 'metric === "color"',
        to: "if (anchorIsChromatic !== candidateIsChromatic) continue;",
        note: "In the browser: a color panel is only ever compared with color panels, and black-and-white with black-and-white.",
      },
    ],
  },
  hue: {
    title: "Lining color panels up by hue angle",
    snippets: [
      {
        file: SORTING,
        symbol: "sortByColor",
        note: "The colour sort: round the hue wheel from its emptiest point in 30° bands, lightness alternating direction band to band, then black-and-white panels light to dark.",
      },
    ],
  },
  distance: {
    title: "Measuring distance between neighbors",
    snippets: [
      {
        file: SORTING,
        symbol: "colorPerceptualWeight",
        note: "How much a colour matters: near-white and near-black count for little.",
      },
      {
        file: SORTING,
        symbol: "matchPalettes",
        note: "Pairs the two palettes colour-for-colour whichever way makes them closest, each colour counted by its importance and its share of the pixels.",
      },
    ],
  },
};

export const PHASH_CODE: Record<"hash" | "distance", CodeRef> = {
  hash: {
    title: "Shrink and simplify",
    snippets: [
      {
        file: META,
        symbol: "HASH_FUNCTIONS",
        note: "The hashes come from the imagehash library; phash is the one the explainer describes.",
      },
      {
        file: META,
        symbol: "compute_metadata",
        from: "# Each hash function",
        note: "Each panel is hashed once, in greyscale, when it's added to the gallery.",
      },
    ],
    links: [{ label: "imagehash's phash", href: "https://github.com/JohannesBuchner/imagehash" }],
  },
  distance: {
    title: "Count the differences",
    snippets: [
      {
        file: SORTING,
        symbol: "hammingDistanceHex",
        note: "In the browser: compares two hashes hex digit by hex digit and counts the bits that differ.",
      },
    ],
  },
};

const SCORING = "src/visualSearch/scoring.ts";
const WORKER = "src/visualSearch/worker.ts";
const FILTERING = "src/utils/filtering.ts";
const TRANSFORMERS_JS = { label: "Transformers.js", href: "https://huggingface.co/docs/transformers.js" };

export const SEARCH_CODE: Record<"typing" | "towers" | "phrase" | "angle" | "cutoff", CodeRef> = {
  typing: {
    title: "Type a description, find panels",
    snippets: [
      {
        file: FILTERING,
        symbol: "passesSearch",
        note: "One search or the other: with the phrase's scores in hand, only the panels it matched pass; without them, the word search.",
      },
      {
        file: SCORING,
        symbol: "orderByVisualScore",
        note: "The Match sort: the matches in order, best first. Starting a search picks it; any other sort can still be picked over the results.",
      },
    ],
  },
  towers: {
    title: "One model, two halves",
    snippets: [
      {
        file: EMB,
        symbol: "compute_embeddings_siglip_batch",
        note: "The image half, run once per panel in CI: every arrow scaled to length 1 and kept in embeddings.json.",
      },
      {
        file: WORKER,
        symbol: "embed",
        note: "The text half, run in the browser for each phrase, into the same 768-number space.",
      },
    ],
    links: [SIGLIP_MODEL],
  },
  phrase: {
    title: "Your phrase becomes an arrow",
    snippets: [
      {
        file: SCORING,
        symbol: "normalizeQuery",
        note: "Lowercase, no punctuation, single spaces: what the Python tokenizer does on its own and transformers.js doesn't.",
      },
      {
        file: WORKER,
        symbol: "embed",
        note: "Pad to all 64 slots, run the text half, and scale the result to length 1.",
      },
      {
        file: WORKER,
        symbol: "pickDevice",
        note: "The graphics card through WebGPU when it can do 16-bit math, the processor through WebAssembly otherwise.",
      },
    ],
    links: [SIGLIP_MODEL, TRANSFORMERS_JS],
  },
  angle: {
    title: "Measure the angle",
    snippets: [
      {
        file: SCORING,
        symbol: "scoreVisualMatches",
        to: "const n = cos.length",
        note: "One dot product per panel: both arrows are length 1, so each is the cosine.",
      },
    ],
  },
  cutoff: {
    title: "Stand out from the gallery",
    snippets: [
      {
        file: SCORING,
        symbol: "MIN_Z",
        through: "MIN_HITS",
        note: "How far above the gallery's average a panel must sit, and how many always come back.",
      },
      {
        file: SCORING,
        symbol: "scoreVisualMatches",
        note: "Every panel's cosine, turned into a z-score against the whole gallery's, and kept from the top down.",
      },
    ],
  },
};

export function githubUrl(file: string, startLine?: number, endLine?: number): string {
  const lines = startLine ? `#L${startLine}${endLine && endLine !== startLine ? `-L${endLine}` : ""}` : "";
  return `${REPO_URL}/blob/${REPO_BRANCH}/${file}${lines}`;
}
