/**
 * The source files the explainer's code views quote, bundled as text.
 * Only CodeViewer imports this, and CodeViewer is loaded lazily, so the
 * text stays out of the main bundle until someone opens a code view.
 */
import computeEmbeddings from "../../../../scripts/compute-embeddings.py?raw";
import computePatchMaps from "../../../../scripts/compute-patch-maps.py?raw";
import embeddingNeighbors from "../../../../scripts/embedding-neighbors.py?raw";
import imageMetadata from "../../../../scripts/metadata/image_metadata.py?raw";
import sorting from "../../../utils/sorting.ts?raw";
import similarityUtils from "../../../utils/similarityUtils.ts?raw";
import patchMaps from "../patchMaps.ts?raw";
import filtering from "../../../utils/filtering.ts?raw";
import scoring from "../../../visualSearch/scoring.ts?raw";
import searchWorker from "../../../visualSearch/worker.ts?raw";

export const SOURCES: Record<string, string> = {
  "src/utils/filtering.ts": filtering,
  "src/visualSearch/scoring.ts": scoring,
  "src/visualSearch/worker.ts": searchWorker,
  "scripts/compute-embeddings.py": computeEmbeddings,
  "scripts/compute-patch-maps.py": computePatchMaps,
  "scripts/embedding-neighbors.py": embeddingNeighbors,
  "scripts/metadata/image_metadata.py": imageMetadata,
  "src/utils/sorting.ts": sorting,
  "src/utils/similarityUtils.ts": similarityUtils,
  "src/components/explainer/patchMaps.ts": patchMaps,
};
