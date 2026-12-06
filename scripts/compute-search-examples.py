#!/usr/bin/env python3
"""
Compute the worked examples for the Guide's visual search lesson.

Visual search runs SigLIP's text half in the browser and compares the
phrase's arrow with every panel's SigLIP arrow (embeddings.json). The
lesson does the same on a fixed set of phrases, live against the gallery
as it stands, so its figures and numbers follow the gallery as it grows.
What it needs from the model is written here once:

  public/data/search-examples.json

  model      the checkpoint, the same one embeddings.json came from
  scale      SigLIP's trained logit scale t (exp of logit_scale)
  bias       its trained logit bias b; t * cos + b is the training logit
  phrases    each example phrase and its unit-length text arrow, the same
             vector the browser's worker would produce for it
  wrapped    "a comic panel of a dog": the prompt wrapping scoring.ts
             tried and dropped, for the lesson to compare
  tokens     a few typed phrases, cleaned as normalizeQuery does, with the
             word pieces and ids the tokenizer gives them
  measured   model-only facts the lesson quotes: how far "a dog" moves
             when padded only to its own length rather than to 64, and
             how close "a dog" and "a puppy" sit

Nothing here depends on the gallery, so it only needs rerunning when the
phrases change or the model does.

Usage
-----
    python scripts/compute-search-examples.py
"""

import json
import re
from pathlib import Path

import numpy as np
import torch
from transformers import AutoTokenizer, SiglipModel

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = REPO_ROOT / "public" / "data" / "search-examples.json"
MODEL = "google/siglip-base-patch16-224"

# The lesson's phrase picker, in order. "a giraffe" names something the
# gallery doesn't show, to make the point that a relative cut-off still
# returns its best few.
PHRASES = [
    "a dog",
    "a woman crying",
    "a car at night",
    "rain",
    "explosion",
    "a city skyline",
    "two men fighting",
    "a cat",
    "a giraffe",
]
WRAPPED = "a comic panel of a dog"
TYPED = ["A Car at Night!", "Two men, fighting.", "a woman crying", "EXPLOSION!!"]

# Python's string.punctuation, as normalizeQuery in src/visualSearch/scoring.ts.
PUNCTUATION = re.compile(r"""[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]""")


def normalize(q: str) -> str:
    return re.sub(r"\s+", " ", PUNCTUATION.sub("", q.lower())).strip()


def main() -> None:
    tokenizer = AutoTokenizer.from_pretrained(MODEL)
    model = SiglipModel.from_pretrained(MODEL).eval()

    def embed(text: str, padding: str | bool = "max_length") -> np.ndarray:
        inputs = tokenizer([text], padding=padding, truncation=True, return_tensors="pt")
        with torch.inference_mode():
            out = model.get_text_features(**inputs)
        v = out if isinstance(out, torch.Tensor) else out.pooler_output
        v = v[0].numpy().astype(np.float64)
        return v / np.linalg.norm(v)

    def rounded(v: np.ndarray) -> list[float]:
        return [round(float(x), 5) for x in v]

    tokens = []
    for raw in TYPED:
        clean = normalize(raw)
        ids = tokenizer([clean], padding="max_length", truncation=True)["input_ids"][0]
        pieces = [p for p in tokenizer.convert_ids_to_tokens(ids) if p != "</s>"]
        tokens.append({"raw": raw, "clean": clean, "pieces": pieces, "ids": ids[: len(pieces)]})

    dog = embed("a dog")
    out = {
        "model": MODEL,
        "scale": round(float(model.logit_scale.detach().exp()), 3),
        "bias": round(float(model.logit_bias.detach()), 3),
        "phrases": [{"q": q, "vector": rounded(embed(q))} for q in PHRASES],
        "wrapped": {"q": WRAPPED, "vector": rounded(embed(WRAPPED))},
        "tokens": tokens,
        "measured": {
            "shortPadding": round(float(dog @ embed("a dog", padding=True)), 3),
            "dogPuppy": round(float(dog @ embed("a puppy")), 3),
        },
    }
    OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"wrote {OUT.relative_to(REPO_ROOT)}: {len(PHRASES)} phrases, scale {out['scale']}, bias {out['bias']}")
    print("measured", out["measured"])


if __name__ == "__main__":
    main()
