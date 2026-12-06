#!/usr/bin/env python3
"""
Compute image embeddings for gallery panels.

Supports multiple embedding models, each writing to its own output file
with a version tag so that model swaps trigger a full recompute
automatically.

Models
------
siglip  – google/siglip-base-patch16-224 (semantic / conceptual similarity)
dino    – facebook/dinov2-with-registers-small (structural / perceptual similarity)
gram    – VGG-16 Gram matrices (line style / texture similarity)
csd     – CSD ViT-L style descriptors (artistic style similarity)

The gram model extracts Gram matrices from four VGG-16 convolutional
layers spanning shallow-to-mid depth, capturing texture at multiple
scales: fine hatching and stippling from early layers, broader inking
style from deeper ones. VGG sees the whole panel at its own aspect ratio,
short side 448 px (see GRAM_SHORT_SIDE). Each layer's Gram vector is independently
unit-normalized before concatenation so that no single layer dominates.
The raw Gram features are high-dimensional, so PCA reduces them to a
compact embedding. Because PCA is fit on the full corpus each run, gram
embeddings are always fully recomputed (not incremental). Bumping the
version string will also trigger a recompute.

The raw (pre-PCA) Gram features depend only on an image's bytes, so they
are cached on disk keyed by a SHA-256 of the image file (see
GRAM_FEATURE_CACHE). A run then pushes only new or changed images through
VGG and refits PCA on the full matrix exactly as before. CI persists the
cache between runs with actions/cache.

Usage
-----
    python compute_embeddings.py              # compute all
    python compute_embeddings.py siglip       # compute only siglip
    python compute_embeddings.py dino         # compute only dino
    python compute_embeddings.py gram         # compute only gram
    python compute_embeddings.py csd          # compute only csd
    python compute_embeddings.py siglip dino  # explicit subset
"""

import hashlib
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path

# DINOv2 and the gram model both see every panel at its own shape, so
# nearly every forward pass has new input dimensions. oneDNN caches a
# compiled convolution (and its scratch buffers) per shape, 1024 deep by
# default; at gram's 448 px that grew past 3.5 GB over the gallery and got
# the process OOM-killed. A tiny cache keeps memory flat (~1.5 GB) at no
# measurable cost, since shapes rarely repeat anyway. Must be set before
# torch loads oneDNN.
os.environ.setdefault("ONEDNN_PRIMITIVE_CACHE_CAPACITY", "4")

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from sklearn.decomposition import PCA
from torchvision import models, transforms
from transformers import AutoImageProcessor, AutoModel, AutoProcessor

# Honor explicit thread counts from the environment.  PyTorch's own
# default heuristic reads *physical* cores via OpenMP, which is usually
# right; overriding to os.cpu_count() (logical CPUs) can oversubscribe
# hyperthread pairs on shared CI runners and make inference noticeably
# *slower*.  Set TORCH_NUM_THREADS / OMP_NUM_THREADS in the workflow to
# tune for a specific runner.
_env_threads = os.environ.get("TORCH_NUM_THREADS") or os.environ.get("OMP_NUM_THREADS")
if _env_threads:
    try:
        torch.set_num_threads(int(_env_threads))
    except ValueError:
        pass

# Default batch size for incremental (SigLIP / DINO) models.  Tunable via
# env var for memory-constrained environments.
INCREMENTAL_BATCH_SIZE = int(os.environ.get("EMBED_BATCH_SIZE", "8"))


# Paths
# EMBED_GALLERY_PATH lets CI point at a snapshot of gallery.json taken before
# compute-image-metadata.py (which runs alongside this script) rewrites it.
# Only panel ids and image paths are read here, which that script never
# changes.
GALLERY_PATH = Path(os.environ.get("EMBED_GALLERY_PATH") or "public/data/gallery.json")
IMAGE_ROOT = Path("public")

# Raw Gram features cached by image content hash. Lives outside the repo
# by default: it's ~0.7 MB per panel and is never committed.
GRAM_FEATURE_CACHE = Path(
    os.environ.get("GRAM_FEATURE_CACHE")
    or Path.home() / ".cache" / "comic-snaps" / "gram-features.npz"
)


# Model registry

@dataclass(frozen=True)
class ModelSpec:
    """Everything needed to load a model and store its embeddings."""

    key: str  # short name used on the CLI and in the output
    hf_name: str  # Hugging Face model identifier (or torchvision for gram)
    dim: int  # expected embedding dimensionality
    output_path: Path  # where to write the embeddings JSON
    version: str  # bumped when the model or post-processing changes
    incremental: bool = True  # whether incremental updates are supported


MODELS: dict[str, ModelSpec] = {
    "siglip": ModelSpec(
        key="siglip",
        hf_name="google/siglip-base-patch16-224",
        dim=768,
        output_path=Path("public/data/embeddings.json"),
        version="siglip-base-patch16-224-v1",
    ),
    "dino": ModelSpec(
        key="dino",
        hf_name="facebook/dinov2-with-registers-small",
        dim=384,
        output_path=Path("public/data/embeddings-dino.json"),
        version="dinov2-reg-small-native256-cls-patch-v1",
    ),
    "gram": ModelSpec(
        key="gram",
        hf_name="vgg16",
        dim=30,
        output_path=Path("public/data/embeddings-gram.json"),
        version="vgg16-gram-4layer-normed-pca30-native448-v1",
        incremental=False,  # PCA must be fit on the full corpus
    ),
    "csd": ModelSpec(
        key="csd",
        hf_name="tomg-group-umd/CSD-ViT-L",
        dim=768,
        output_path=Path("public/data/embeddings-csd.json"),
        version="csd-vit-l-style-crop224-v1",
    ),
}


# I/O helpers

def load_existing(spec: ModelSpec) -> dict[str, list[float]]:
    """Load cached embeddings, returning {} if stale or missing.

    Staleness is detected by comparing the stored ``model_version``
    against the spec's current version string. A mismatch (from a model
    swap or post-processing change) triggers a full recompute.
    """
    if not spec.output_path.exists():
        return {}

    data = json.loads(spec.output_path.read_text())

    stored_version = data.get("model_version")
    if stored_version != spec.version:
        print(
            f"[{spec.key}] Version mismatch: stored={stored_version!r}, "
            f"expected={spec.version!r}. Recomputing all embeddings."
        )
        return {}

    embeddings = data.get("embeddings", {})

    # Belt-and-suspenders: also check dimensionality
    if embeddings:
        sample = next(iter(embeddings.values()))
        if len(sample) != spec.dim:
            print(
                f"[{spec.key}] Dimension mismatch: stored={len(sample)}, "
                f"expected={spec.dim}. Recomputing all embeddings."
            )
            return {}

    return embeddings


def save_embeddings(spec: ModelSpec, embeddings: dict[str, list[float]]) -> None:
    """Write embeddings JSON with model version metadata."""
    output = {
        "model_version": spec.version,
        "dim": spec.dim,
        "embeddings": embeddings,
    }
    spec.output_path.write_text(json.dumps(output) + "\n")



# Embedding computation – SigLIP

def compute_embedding_siglip(
    img: Image.Image, model, processor
) -> np.ndarray:
    """SigLIP: use get_image_features → unit-normalize."""
    return compute_embeddings_siglip_batch([img], model, processor)[0]


def compute_embeddings_siglip_batch(
    images: list[Image.Image], model, processor
) -> np.ndarray:
    """Batched SigLIP: returns (B, dim) of unit-normalized vectors."""
    inputs = processor(images=images, return_tensors="pt")
    with torch.inference_mode():
        outputs = model.get_image_features(**inputs)
        if hasattr(outputs, "pooler_output"):
            vecs = outputs.pooler_output
        elif isinstance(outputs, torch.Tensor):
            vecs = outputs
        else:
            vecs = outputs[0]
        # Ensure shape (B, dim) even if the model produced extra dims
        if vecs.ndim > 2:
            vecs = vecs.reshape(vecs.shape[0], -1)
        vecs_np = vecs.numpy()
    norms = np.linalg.norm(vecs_np, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return vecs_np / norms



# Embedding computation – DINOv2

def compute_embedding_dino(
    img: Image.Image, model, processor
) -> np.ndarray:
    """DINOv2: average CLS token and mean patch tokens → unit-normalize.

    The CLS token captures a global summary while patch tokens retain
    spatial/structural detail. Averaging both gives a richer
    representation than CLS alone, especially for layout and
    composition similarity.
    """
    return compute_embeddings_dino_batch([img], model, processor)[0]


# DINOv2 sees each panel whole, at its own aspect ratio, rather than through
# the stock processor's resize-to-256-then-centre-crop-224, which dropped a
# third or more of a typical (1.35:1) panel. The short side goes to 256 (the
# stock resize, so linework gets the same pixels as before) and both sides
# snap to whole 14 px patches; DINOv2 interpolates its position embeddings
# to whatever grid that makes. On scripts/embedding-neighbors.py this beat
# the centre crop on series and artist matching (+0.026 / +0.025 mAP) and
# tied it on cross-series artist matching.
DINO_SHORT_SIDE = 256
DINO_MAX_SIDE = 1036  # 74 patches; only a strip longer than ~4:1 is capped
DINO_PATCH = 14


def _dino_snap(n: float) -> int:
    return max(DINO_PATCH, int(round(n / DINO_PATCH)) * DINO_PATCH)


def dino_pixels(img: Image.Image, processor) -> torch.Tensor:
    """Whole panel → (3, H, W) normalized tensor, H and W multiples of 14."""
    w, h = img.size
    scale = min(DINO_SHORT_SIDE / min(w, h), DINO_MAX_SIDE / max(w, h))
    resized = img.resize((_dino_snap(w * scale), _dino_snap(h * scale)), Image.BICUBIC)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    mean = np.asarray(processor.image_mean, dtype=np.float32)
    std = np.asarray(processor.image_std, dtype=np.float32)
    return torch.from_numpy(((arr - mean) / std).transpose(2, 0, 1).copy())


def compute_embeddings_dino_batch(
    images: list[Image.Image], model, processor
) -> np.ndarray:
    """DINOv2 over a list of images: returns (B, dim) of unit-normalized vectors.

    Panels keep their own shapes, so each image is its own forward pass
    (differently-sized grids can't share a batch tensor).

    The with-registers variant puts its register tokens between CLS and
    the patches ([CLS, reg_1..reg_n, patch_1..]). They exist to soak up
    global scratch information that plain DINOv2 dumps into a few
    high-norm patch tokens, so they're left out of the patch mean.
    """
    n_reg = getattr(model.config, "num_register_tokens", 0) or 0
    vecs = []
    with torch.inference_mode():
        for img in images:
            hidden = model(pixel_values=dino_pixels(img, processor).unsqueeze(0)).last_hidden_state[0]
            cls = hidden[0]
            patch_mean = hidden[1 + n_reg:].mean(dim=0)
            vecs.append(((cls + patch_mean) / 2).numpy())
    vecs_np = np.stack(vecs)
    norms = np.linalg.norm(vecs_np, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return vecs_np / norms



# Embedding computation – Gram matrices (VGG-16)

# Layers to extract Gram matrices from. These span shallow → mid depth:
#   relu1_2 (64 channels)  – fine texture: hatching, stippling, line weight
#   relu2_2 (128 channels) – medium patterns: crosshatching, dot screens
#   relu3_3 (256 channels) – broader style: inking approach, tonal treatment
#   relu4_3 (512 channels) – high-level inking: brush vs nib, line confidence
#
# relu5_3 is intentionally excluded — it captures spatial/compositional
# structure (page layout) rather than inking style.
GRAM_LAYER_INDICES = {
    "relu1_2": 3,   # features[3]  = ReLU after conv1_2
    "relu2_2": 8,   # features[8]  = ReLU after conv2_2
    "relu3_3": 15,  # features[15] = ReLU after conv3_3
    "relu4_3": 22,  # features[22] = ReLU after conv4_3
}

# Channel counts for each extracted layer, used to pre-compute
# upper-triangle indices.
GRAM_CHANNEL_COUNTS = [64, 128, 256, 512]

# VGG sees each panel whole, at its own aspect ratio, with the short side at
# 448 px (long side capped at 1024 for strips past ~2.3:1). Convolutions
# take any size, and the Gram matrix is normalized by H*W, so nothing
# downstream changes. On scripts/embedding-neighbors.py this beat the old
# 224×224 squash by +0.045 series / +0.051 artist mAP; keeping the shape
# and doubling the resolution each helped on their own, and 640 px added
# nothing over 448 at twice the cost.
GRAM_SHORT_SIDE = 448
GRAM_MAX_SIDE = 1024

# Standard ImageNet normalization for VGG
GRAM_NORMALIZE = transforms.Compose([
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


def gram_input(img: Image.Image) -> Image.Image:
    """Resize a panel to the size VGG sees (keeps its aspect ratio)."""
    w, h = img.size
    scale = min(GRAM_SHORT_SIDE / min(w, h), GRAM_MAX_SIDE / max(w, h))
    return img.resize((round(w * scale), round(h * scale)), Image.BILINEAR)


# Progress is printed every this many images.
GRAM_PROGRESS_EVERY = 32


class GramExtractor(nn.Module):
    """Extract Gram matrices from specified VGG-16 feature layers.

    A Gram matrix G for a feature map F with shape (C, H*W) is:
        G = F @ F^T / (H * W)
    It captures which feature channels co-activate, encoding texture
    and style independent of spatial layout.

    Each layer's upper-triangle Gram vector is independently
    unit-normalized before being returned, so that no single layer
    (especially deeper ones with many more channels) dominates the
    concatenated representation.

    Supports batched input: given a tensor of shape (B, 3, H, W),
    returns a list of tensors each of shape (B, C*(C+1)/2) — one
    per layer, with normalized upper-triangle Gram values for every
    image in the batch.
    """

    def __init__(self, layer_indices: dict[str, int]):
        super().__init__()
        vgg = models.vgg16(weights=models.VGG16_Weights.IMAGENET1K_V1)
        self.slices = nn.ModuleList()
        self.layer_names = list(layer_indices.keys())

        indices = sorted(layer_indices.values())
        prev = 0
        for idx in indices:
            self.slices.append(
                nn.Sequential(*list(vgg.features.children())[prev : idx + 1])
            )
            prev = idx + 1

        # Pre-compute upper-triangle index pairs for each layer's
        # channel count so they aren't rebuilt on every forward call.
        self._triu_indices = [
            torch.triu_indices(c, c) for c in GRAM_CHANNEL_COUNTS
        ]

    def forward(self, x: torch.Tensor) -> list[torch.Tensor]:
        """Return per-layer-normalized upper-triangle Gram vectors.

        Parameters
        ----------
        x : Tensor of shape (B, 3, H, W); any H, W (convolutions are size-agnostic)

        Returns
        -------
        list[Tensor]
            One tensor per layer, each of shape (B, C*(C+1)/2),
            unit-normalized per image so all layers contribute
            equally to the concatenated vector.
        """
        grams = []
        h = x
        for i, s in enumerate(self.slices):
            h = s(h)
            # h shape: (B, C, H, W)
            b, c, height, width = h.shape
            features = h.view(b, c, height * width)           # (B, C, H*W)
            gram = torch.bmm(features, features.transpose(1, 2))  # (B, C, C)
            gram = gram / (height * width)

            # Extract upper triangle for each image in the batch
            triu = self._triu_indices[i]
            gram_upper = gram[:, triu[0], triu[1]]             # (B, tri)

            # Unit-normalize each layer independently so deeper layers
            # (with many more features) don't dominate the concat
            norm = gram_upper.norm(dim=1, keepdim=True).clamp(min=1e-8)
            gram_upper = gram_upper / norm

            grams.append(gram_upper)
        return grams


def compute_gram_features(
    img: Image.Image, extractor: GramExtractor
) -> np.ndarray:
    """Raw (pre-PCA) Gram feature vector for one RGB image.

    One image per forward pass: panels keep their own shapes, so they
    can't share a batch tensor.

    Returns
    -------
    np.ndarray of shape (total_features,)
        Concatenated per-layer-normalized upper-triangle Gram values.
    """
    x = GRAM_NORMALIZE(gram_input(img)).unsqueeze(0)
    with torch.inference_mode():
        grams = extractor(x)                     # list of (1, tri_i)
    return torch.cat(grams, dim=1)[0].numpy()    # (total_features,)


def file_sha256(path: Path) -> str:
    """Hex SHA-256 of a file's bytes: the Gram feature cache key."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_gram_cache(spec: ModelSpec) -> dict[str, np.ndarray]:
    """Load cached raw Gram features as {image sha256: feature vector}.

    Returns {} when the cache is missing, unreadable, or was written under
    a different model version (layers or normalization may have changed).
    """
    if not GRAM_FEATURE_CACHE.exists():
        print(f"[{spec.key}] No feature cache at {GRAM_FEATURE_CACHE}.")
        return {}
    try:
        with np.load(GRAM_FEATURE_CACHE) as data:
            version = str(data["version"])
            if version != spec.version:
                print(
                    f"[{spec.key}] Feature cache version {version!r} != "
                    f"{spec.version!r}; ignoring it."
                )
                return {}
            hashes = data["hashes"]
            features = data["features"]
    except Exception as e:
        print(f"[{spec.key}] Could not read feature cache ({e}); ignoring it.",
              file=sys.stderr)
        return {}
    return {str(h): features[i] for i, h in enumerate(hashes)}


def save_gram_cache(spec: ModelSpec, cache: dict[str, np.ndarray]) -> None:
    """Write the feature cache atomically (temp file, then rename)."""
    GRAM_FEATURE_CACHE.parent.mkdir(parents=True, exist_ok=True)
    hashes = sorted(cache)
    tmp = GRAM_FEATURE_CACHE.with_name(GRAM_FEATURE_CACHE.name + ".tmp")
    with tmp.open("wb") as f:
        np.savez(
            f,
            version=np.array(spec.version),
            hashes=np.array(hashes),
            features=np.stack([cache[h] for h in hashes]).astype(np.float32),
        )
    os.replace(tmp, GRAM_FEATURE_CACHE)



# Embedding computation – CSD (Contrastive Style Descriptors)
#
# CSD (Somepalli et al. 2024, arXiv:2404.01292) is OpenAI's CLIP ViT-L/14
# image tower fine-tuned so that images in the same artistic style point the
# same way. Its forward pass is the CLIP tower without CLIP's own projection:
# the post-layernorm CLS token (1024 numbers) times a learned 1024 × 768 style
# projection, unit-normalized. The checkpoint also carries a content head,
# trained to soak up subject matter so the style head doesn't have to; it's
# dropped here.
#
# The published checkpoint is a training snapshot: 2.4 GB, half of it
# optimizer state, pickled with numpy scalars and the run's argparse
# Namespace. It's downloaded once, unpickled with only those types allowed
# (never weights_only=False), cut down to the backbone and the style head,
# and written to CSD_WEIGHTS as safetensors, ~1.2 GB. CI caches that file
# rather than the raw snapshot.
CSD_REPO = "tomg-group-umd/CSD-ViT-L"  # the authors' lab; weights CC-BY-4.0
CSD_REVISION = "5bc26a6fb0487f3f00a2a7313135103a005b1b67"
CSD_WEIGHTS = Path(
    os.environ.get("CSD_WEIGHTS")
    or Path.home() / ".cache" / "comic-snaps-models" / "csd-vit-l-style.safetensors"
)

# OpenAI CLIP's preprocessing, which CSD was trained and evaluated with:
# short side to 224 (bicubic), centre 224 square, CLIP's mean and std.
CSD_SIZE = 224
CSD_TRANSFORM = transforms.Compose([
    transforms.Resize(CSD_SIZE, interpolation=transforms.InterpolationMode.BICUBIC),
    transforms.CenterCrop(CSD_SIZE),
    transforms.ToTensor(),
    transforms.Normalize(
        (0.48145466, 0.4578275, 0.40821073),
        (0.26862954, 0.26130258, 0.27577711),
    ),
])


def _slim_csd_checkpoint(dest: Path) -> None:
    """Download the CSD training snapshot and keep only what inference needs."""
    import argparse
    import shutil
    import tempfile

    from huggingface_hub import hf_hub_download
    from safetensors.torch import save_file

    tmp_dir = Path(tempfile.mkdtemp(prefix="csd-"))
    try:
        try:
            # A copy already in the Hugging Face cache (someone who has
            # fetched it before) saves the download.
            raw = hf_hub_download(
                CSD_REPO, "pytorch_model.bin", revision=CSD_REVISION, local_files_only=True
            )
        except Exception:
            # Otherwise fetch into a scratch dir, so the 2.4 GB snapshot isn't
            # left in ~/.cache/huggingface for CI to cache next to the slim file.
            print(f"[csd] Fetching {CSD_REPO}@{CSD_REVISION[:7]} (2.4 GB, once)...")
            raw = hf_hub_download(
                CSD_REPO, "pytorch_model.bin", revision=CSD_REVISION, cache_dir=tmp_dir
            )
        np_core = getattr(np, "_core", None) or np.core
        allowed = [
            (np_core.multiarray.scalar, "numpy.core.multiarray.scalar"),
            np.dtype,
            *(type(np.dtype(t)) for t in ("float64", "float32", "int64")),
            argparse.Namespace,
        ]
        with torch.serialization.safe_globals(allowed):
            snapshot = torch.load(raw, map_location="cpu", weights_only=True)
        state = {
            k.removeprefix("module."): v.contiguous()
            for k, v in snapshot["model_state_dict"].items()
            if not k.startswith("module.last_layer_content")
        }
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_suffix(".part")
        save_file(state, str(part), metadata={"repo": CSD_REPO, "revision": CSD_REVISION})
        os.replace(part, dest)
        print(f"[csd] Wrote {dest} ({dest.stat().st_size / 1e9:.2f} GB)")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def openai_vit_to_hf(
    state: dict[str, torch.Tensor], prefix: str = "backbone.", root: str = "vision_model."
) -> dict[str, torch.Tensor]:
    """Rename an OpenAI CLIP image tower's weights to transformers' CLIPVisionModel.

    The two are the same network; OpenAI packs each block's q, k and v into
    one in_proj matrix, transformers keeps three. `root` is where
    CLIPVisionModel keeps the tower: under `vision_model.` in older
    transformers, at the top level in newer ones.
    """
    out: dict[str, torch.Tensor] = {
        f"{root}embeddings.class_embedding": state[f"{prefix}class_embedding"],
        f"{root}embeddings.position_embedding.weight": state[f"{prefix}positional_embedding"],
        f"{root}embeddings.patch_embedding.weight": state[f"{prefix}conv1.weight"],
    }
    for ours, theirs in (("ln_pre", "pre_layrnorm"), ("ln_post", "post_layernorm")):
        for p in ("weight", "bias"):
            out[f"{root}{theirs}.{p}"] = state[f"{prefix}{ours}.{p}"]
    i = 0
    while f"{prefix}transformer.resblocks.{i}.ln_1.weight" in state:
        src = f"{prefix}transformer.resblocks.{i}."
        dst = f"{root}encoder.layers.{i}."
        for p in ("weight", "bias"):
            q, k, v = state[f"{src}attn.in_proj_{p}"].chunk(3, dim=0)
            out[f"{dst}self_attn.q_proj.{p}"] = q
            out[f"{dst}self_attn.k_proj.{p}"] = k
            out[f"{dst}self_attn.v_proj.{p}"] = v
            out[f"{dst}self_attn.out_proj.{p}"] = state[f"{src}attn.out_proj.{p}"]
            out[f"{dst}layer_norm1.{p}"] = state[f"{src}ln_1.{p}"]
            out[f"{dst}layer_norm2.{p}"] = state[f"{src}ln_2.{p}"]
            out[f"{dst}mlp.fc1.{p}"] = state[f"{src}mlp.c_fc.{p}"]
            out[f"{dst}mlp.fc2.{p}"] = state[f"{src}mlp.c_proj.{p}"]
        i += 1
    return out


class CSDStyle(nn.Module):
    """CLIP ViT-L/14 tower + CSD's style projection → unit style vector."""

    def __init__(self, state: dict[str, torch.Tensor]):
        super().__init__()
        from transformers import CLIPVisionConfig, CLIPVisionModel

        layers = sum(1 for k in state if k.endswith(".ln_1.weight"))
        width = state["backbone.class_embedding"].shape[0]
        self.vision = CLIPVisionModel(CLIPVisionConfig(
            hidden_size=width,
            intermediate_size=4 * width,
            num_hidden_layers=layers,
            num_attention_heads=width // 64,
            patch_size=state["backbone.conv1.weight"].shape[-1],
            image_size=CSD_SIZE,
            hidden_act="quick_gelu",
            layer_norm_eps=1e-5,
        ))
        root = "vision_model." if hasattr(self.vision, "vision_model") else ""
        result = self.vision.load_state_dict(openai_vit_to_hf(state, root=root), strict=False)
        missing = [k for k in result.missing_keys if not k.endswith("position_ids")]
        if missing or result.unexpected_keys:
            raise RuntimeError(
                f"CSD weights don't fit CLIPVisionModel: {len(missing)} unset, e.g. {missing[:3]}; "
                f"{len(result.unexpected_keys)} unused, e.g. {result.unexpected_keys[:3]}"
            )
        self.register_buffer("style_proj", state["last_layer_style"])

    def forward(self, pixel_values: torch.Tensor) -> torch.Tensor:
        feature = self.vision(pixel_values=pixel_values).pooler_output
        return nn.functional.normalize(feature @ self.style_proj, dim=1)


def load_csd() -> CSDStyle:
    from safetensors.torch import load_file

    if not CSD_WEIGHTS.exists():
        _slim_csd_checkpoint(CSD_WEIGHTS)
    model = CSDStyle(load_file(str(CSD_WEIGHTS)))
    model.eval()
    return model


def compute_embeddings_csd_batch(
    images: list[Image.Image], model: CSDStyle, processor=None
) -> np.ndarray:
    """CSD over a list of images: returns (B, 768) unit style vectors."""
    pixels = torch.stack([CSD_TRANSFORM(img) for img in images])
    with torch.inference_mode():
        return model(pixels).numpy()


def compute_embedding_csd(img: Image.Image, model: CSDStyle, processor=None) -> np.ndarray:
    return compute_embeddings_csd_batch([img], model)[0]



# Dispatch table for standard (incremental) models

COMPUTE_FN = {
    "siglip": compute_embedding_siglip,
    "dino": compute_embedding_dino,
    "csd": compute_embedding_csd,
}

BATCH_COMPUTE_FN = {
    "siglip": compute_embeddings_siglip_batch,
    "dino": compute_embeddings_dino_batch,
    "csd": compute_embeddings_csd_batch,
}


def load_model(spec: ModelSpec):
    """Load the model and processor/image-processor from HF."""
    print(f"[{spec.key}] Loading model: {spec.hf_name}")

    if spec.key == "csd":
        return load_csd(), None

    model = AutoModel.from_pretrained(spec.hf_name)
    model.eval()

    if spec.key == "dino":
        processor = AutoImageProcessor.from_pretrained(spec.hf_name)
    else:
        processor = AutoProcessor.from_pretrained(spec.hf_name)

    return model, processor


def embed_image(
    image_path: Path, spec: ModelSpec, model, processor
) -> list[float]:
    """Open an image, compute its embedding, and return as rounded list."""
    img = Image.open(image_path).convert("RGB")
    vec = COMPUTE_FN[spec.key](img, model, processor)
    return [round(float(v), 5) for v in vec]



# Processing pipelines

def process_incremental(spec: ModelSpec, panels: list[dict]) -> None:
    """Run the incremental-compute pipeline for SigLIP / DINO."""
    existing = load_existing(spec)

    to_compute = [p for p in panels if p["id"] not in existing]

    current_ids = {p["id"] for p in panels}
    pruned = {k: v for k, v in existing.items() if k in current_ids}
    pruned_count = len(existing) - len(pruned)
    if pruned_count:
        print(f"[{spec.key}] Pruned {pruned_count} stale embedding(s).")

    if not to_compute:
        if pruned_count:
            save_embeddings(spec, pruned)
            print(f"[{spec.key}] No new embeddings needed. Wrote pruned file.")
        else:
            print(f"[{spec.key}] All panels already have embeddings.")
        return

    print(f"[{spec.key}] Computing embeddings for {len(to_compute)} panel(s)...")
    model, processor = load_model(spec)

    updated = dict(pruned)
    error_count = 0

    # Pre-load images so we can batch through the model.  Skip and
    # account for missing/unreadable files up front.
    ready_panels: list[dict] = []
    ready_images: list[Image.Image] = []
    for panel in to_compute:
        image_path = IMAGE_ROOT / panel["image"]
        if not image_path.exists():
            print(f"  SKIP (file not found): {panel['image']}", file=sys.stderr)
            error_count += 1
            continue
        try:
            ready_images.append(Image.open(image_path).convert("RGB"))
            ready_panels.append(panel)
        except Exception as e:
            print(f"  ERROR loading: {panel['image']} → {e}", file=sys.stderr)
            error_count += 1

    batch_fn = BATCH_COMPUTE_FN[spec.key]
    total = len(ready_panels)
    processed = 0
    for start in range(0, total, INCREMENTAL_BATCH_SIZE):
        end = min(start + INCREMENTAL_BATCH_SIZE, total)
        chunk_panels = ready_panels[start:end]
        chunk_imgs = ready_images[start:end]

        try:
            vecs = batch_fn(chunk_imgs, model, processor)
            for panel, vec in zip(chunk_panels, vecs):
                updated[panel["id"]] = [round(float(v), 5) for v in vec]
                processed += 1
                print(f"  [{processed}/{total}] OK: {panel['image']}")
        except Exception as e:
            # Fall back to one-at-a-time so a single bad image doesn't
            # take out the whole batch.
            print(
                f"  Batch {start}–{end} failed ({e}), "
                f"falling back to single-image mode",
                file=sys.stderr,
            )
            single_fn = COMPUTE_FN[spec.key]
            for panel, img in zip(chunk_panels, chunk_imgs):
                try:
                    vec = single_fn(img, model, processor)
                    updated[panel["id"]] = [round(float(v), 5) for v in vec]
                    processed += 1
                    print(f"  [{processed}/{total}] OK (fallback): {panel['image']}")
                except Exception as e2:
                    print(f"  ERROR: {panel['image']} → {e2}", file=sys.stderr)
                    error_count += 1

    save_embeddings(spec, updated)
    print(
        f"[{spec.key}] Done. {len(to_compute) - error_count} new, "
        f"{error_count} error(s), {len(updated)} total."
    )


def process_gram(spec: ModelSpec, panels: list[dict]) -> None:
    """Compute Gram-matrix style embeddings for all panels.

    Unlike incremental models, this always recomputes everything because
    PCA is fit on the full corpus — adding a single image shifts the
    entire embedding space. If nothing has changed (same panels, same
    version), the existing file is kept as-is.

    Images are processed in batches through VGG-16 to amortize the cost
    of convolutional forward passes. The per-image Gram matrix
    computation (F @ F^T) happens inside the batched forward call via
    torch.bmm.
    """
    existing = load_existing(spec)
    current_ids = {p["id"] for p in panels}

    # Quick exit: if the version matches and panel set is unchanged,
    # there's nothing to do.
    if existing and set(existing.keys()) == current_ids:
        print(f"[{spec.key}] All panels already have embeddings.")
        return

    print(f"[{spec.key}] Gathering Gram features for {len(panels)} panel(s)...")

    # Phase 1: raw Gram features, from the cache where the image bytes are
    # unchanged and through VGG otherwise.
    cache = load_gram_cache(spec)
    error_count = 0

    # (panel_id, image sha256) for every panel whose file exists, in
    # gallery order — PCA rows are assembled in this order below.
    panel_hashes: list[tuple[str, str]] = []
    # Images not yet in the cache, keyed by hash (dedupes shared images).
    to_compute: dict[str, Path] = {}

    for panel in panels:
        image_path = IMAGE_ROOT / panel["image"]
        if not image_path.exists():
            print(f"  SKIP (file not found): {panel['image']}", file=sys.stderr)
            error_count += 1
            continue
        digest = file_sha256(image_path)
        panel_hashes.append((panel["id"], digest))
        if digest not in cache:
            to_compute[digest] = image_path

    print(
        f"[{spec.key}] {len(panel_hashes) - len(to_compute)} cached, "
        f"{len(to_compute)} to compute."
    )

    computed: dict[str, np.ndarray] = {}
    if to_compute:
        print(f"[{spec.key}] Loading model: VGG-16 (torchvision)")
        extractor = GramExtractor(GRAM_LAYER_INDICES)
        extractor.eval()

        # One image at a time: each is decoded, run, and released, so only
        # one full-size photo is in memory at once, and a bad file fails
        # alone.
        total = len(to_compute)
        for n, (digest, image_path) in enumerate(to_compute.items(), start=1):
            try:
                img = Image.open(image_path).convert("RGB")
                computed[digest] = compute_gram_features(img, extractor)
            except Exception as e:
                print(f"  ERROR: image {image_path} → {e}", file=sys.stderr)
                error_count += 1
            if n % GRAM_PROGRESS_EVERY == 0 or n == total:
                print(f"  [{n}/{total}] OK")

    available = {**cache, **computed}
    raw_features: dict[str, np.ndarray] = {
        pid: available[digest]
        for pid, digest in panel_hashes
        if digest in available
    }

    # Persist only the current panels' features, so images that left the
    # gallery (or were replaced by a restoration) drop out of the cache.
    keep = {digest: available[digest]
            for _, digest in panel_hashes if digest in available}
    if computed or keep.keys() != cache.keys():
        save_gram_cache(spec, keep)
        print(f"[{spec.key}] Wrote feature cache ({len(keep)} image(s)).")

    if len(raw_features) < 2:
        print(
            f"[{spec.key}] Need at least 2 panels for PCA. Skipping.",
            file=sys.stderr,
        )
        return

    # Phase 2: PCA to reduce dimensionality, then unit-normalize
    ids = list(raw_features.keys())
    matrix = np.stack([raw_features[pid] for pid in ids])

    n_components = min(spec.dim, len(ids), matrix.shape[1])
    print(
        f"[{spec.key}] Fitting PCA: {matrix.shape[1]} → {n_components} dimensions "
        f"({len(ids)} samples)"
    )
    pca = PCA(n_components=n_components, random_state=42)
    reduced = pca.fit_transform(matrix)

    # Unit-normalize each embedding
    norms = np.linalg.norm(reduced, axis=1, keepdims=True)
    norms[norms == 0] = 1  # guard against zero vectors
    reduced = reduced / norms

    explained = sum(pca.explained_variance_ratio_) * 100
    print(f"[{spec.key}] PCA explains {explained:.1f}% of variance.")

    embeddings = {
        pid: [round(float(v), 5) for v in vec]
        for pid, vec in zip(ids, reduced)
    }

    # When the corpus is smaller than spec.dim, n_components will be
    # smaller than the nominal dim. Store the actual dim used so the
    # frontend knows the vector length.
    save_spec = ModelSpec(
        key=spec.key,
        hf_name=spec.hf_name,
        dim=n_components,
        output_path=spec.output_path,
        version=spec.version,
        incremental=spec.incremental,
    )
    save_embeddings(save_spec, embeddings)
    print(
        f"[{spec.key}] Done. {len(embeddings)} embedding(s), "
        f"{error_count} error(s)."
    )



# Main



def process_model(spec: ModelSpec, panels: list[dict]) -> None:
    """Route to the appropriate pipeline based on model type."""
    print(f"\n{'=' * 60}")
    print(f"  {spec.key}  ({spec.hf_name})")
    print(f"{'=' * 60}")

    if spec.incremental:
        process_incremental(spec, panels)
    else:
        process_gram(spec, panels)


def main():
    if not GALLERY_PATH.exists():
        print(f"gallery.json not found at {GALLERY_PATH}", file=sys.stderr)
        sys.exit(1)

    gallery = json.loads(GALLERY_PATH.read_text())
    panels = gallery.get("panels", [])

    requested = sys.argv[1:] if len(sys.argv) > 1 else list(MODELS.keys())
    for key in requested:
        if key not in MODELS:
            print(
                f"Unknown model key: {key!r}. "
                f"Available: {', '.join(MODELS.keys())}",
                file=sys.stderr,
            )
            sys.exit(1)

    for key in requested:
        process_model(MODELS[key], panels)


if __name__ == "__main__":
    main()