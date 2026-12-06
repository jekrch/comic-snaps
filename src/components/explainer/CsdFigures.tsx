import { useMemo, useState } from "react";
import type { Panel } from "../../types";
import { panelImageUrl } from "../../utils/imageUrl";
import { formatIssue } from "../../utils/issueFormat";
import { useGuide } from "../guide/guideContext";
import { computeSpecimen, useAllEmbeddings, type EmbeddingMetric } from "../guide/specimen";
import { truncate } from "./explainerConstants";
import { Caption, Wide } from "./explainerPrimitives";

/**
 * The CSD lesson's own figures: what style training does to the arrows
 * (a before-and-after sketch), and the gallery's artist credits as a test
 * of it, run live on the reader's anchor panel.
 */

const INK = "var(--color-ink, #e8e0d8)";
const ACCENT = "var(--color-accent, #e97d62)";
const MUTED = "rgba(255,255,255,0.45)";

interface SketchArrow {
  label: string;
  color: string;
  /** Degrees counter-clockwise from the +x axis, before and after training. */
  before: number;
  after: number;
}

/**
 * Three pictures: two by one artist (a street, a face) and one by another
 * (a street). CLIP, trained on captions, points the two streets together;
 * CSD points the two by artist A together and pushes artist B's away.
 */
const SKETCH: SketchArrow[] = [
  { label: "Artist A · a street", color: INK, before: 68, after: 92 },
  { label: "Artist A · a face", color: ACCENT, before: 150, after: 106 },
  { label: "Artist B · a street", color: MUTED, before: 56, after: 18 },
];

/** Before-and-after sketch of contrastive style training, in two dimensions. */
export function StyleTrainingDiagram() {
  const [after, setAfter] = useState(false);
  const W = 260;
  const H = 120;
  const cx = W / 2;
  const cy = 110;
  const r = 96;

  return (
    <figure className="my-3 mx-0">
      <div className="flex justify-center gap-2 mb-2" role="radiogroup" aria-label="Which model's arrows to show">
        <button type="button" role="radio" className="guide-chip" aria-checked={!after} onClick={() => setAfter(false)}>
          Before: CLIP
        </button>
        <button type="button" role="radio" className="guide-chip" aria-checked={after} onClick={() => setAfter(true)}>
          After: CSD
        </button>
      </div>
      <div className="flex justify-center">
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: "100%", maxWidth: W * 1.4, height: "auto" }}
          role="img"
          aria-label={
            after
              ? "After style training, the two pictures by artist A point nearly the same way and artist B's street points far from them."
              : "Before style training, the two street scenes point nearly the same way and artist A's face points far from both."
          }
        >
          <defs>
            {SKETCH.map((a, i) => (
              <marker key={i} id={`csd-head-${i}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={a.color} />
              </marker>
            ))}
          </defs>
          <line x1={10} y1={cy} x2={W - 10} y2={cy} stroke="rgba(255,255,255,0.12)" />
          <circle cx={cx} cy={cy} r="2.5" fill="rgba(255,255,255,0.3)" />
          {SKETCH.map((a, i) => {
            const rad = ((after ? a.after : a.before) * Math.PI) / 180;
            return (
              <line
                key={a.label}
                x1={cx}
                y1={cy}
                x2={cx + r * Math.cos(rad)}
                y2={cy - r * Math.sin(rad)}
                stroke={a.color}
                strokeWidth={2}
                markerEnd={`url(#csd-head-${i})`}
              />
            );
          })}
        </svg>
      </div>
      <ul className="guide-sketch-legend" aria-hidden="true">
        {SKETCH.map((a) => (
          <li key={a.label}>
            <span className="guide-sketch-swatch" style={{ background: a.color }} />
            {a.label}
          </li>
        ))}
      </ul>
      <Caption className="text-center">
        {after
          ? "After style training: the two pictures by artist A point nearly the same way, whatever they show, and artist B's street is pushed away."
          : "Before: CLIP learned from captions, which describe subjects, so the two street scenes point together and the face points elsewhere."}{" "}
        A sketch in two dimensions; the real arrows have 768.
      </Caption>
    </figure>
  );
}

const SHOW = 5;

interface Row {
  metric: EmbeddingMetric;
  name: string;
  loading: boolean;
  panels: Panel[];
}

function label(p: Panel): string {
  return p.issue !== undefined && p.issue !== null && p.issue !== "" ? `${p.title} ${formatIssue(p.issue)}` : p.title;
}

/**
 * The anchor's five nearest panels by CSD and by SigLIP, with those by the
 * anchor's artist marked. "Other series only" leaves out the anchor's own
 * series, the harder version of the test.
 */
export function ArtistNeighbours({ anchor, pool }: { anchor: Panel; pool: Panel[] }) {
  const maps = useAllEmbeddings(true);
  const { shuffleAnchor } = useGuide();
  const [otherSeries, setOtherSeries] = useState(false);

  const candidates = useMemo(
    () => (otherSeries ? pool.filter((p) => p.id === anchor.id || p.slug !== anchor.slug) : pool),
    [pool, anchor, otherSeries]
  );
  const artist = anchor.artist?.trim() ?? "";
  const siblings = artist ? candidates.filter((p) => p.id !== anchor.id && p.artist === anchor.artist).length : 0;

  const rows = useMemo(
    (): Row[] =>
      (
        [
          { metric: "embedding-csd", name: "CSD" },
          { metric: "embedding-siglip", name: "SigLIP" },
        ] as const
      ).map(({ metric, name }) => {
        const map = maps[metric];
        const s = map ? computeSpecimen(anchor, candidates, metric, map) : null;
        return { metric, name, loading: !map, panels: (s?.all ?? []).slice(0, SHOW).map((n) => n.panel) };
      }),
    [maps, anchor, candidates]
  );

  return (
    <Wide>
      <div className="guide-artist-test">
        <div className="guide-artist-test-head">
          <p className="guide-caption m-0">
            Anchor: <span className="guide-artist-name">{truncate(label(anchor), 34)}</span>
            {artist && (
              <>
                {" "}
                by <span className="guide-artist-name">{artist}</span>
              </>
            )}
          </p>
          <button
            type="button"
            role="switch"
            className="guide-chip"
            aria-checked={otherSeries}
            onClick={() => setOtherSeries((v) => !v)}
          >
            Other series only
          </button>
        </div>
        {siblings === 0 ? (
          <p className="guide-caption">
            {artist
              ? `No other panel ${otherSeries ? "from another series " : ""}is credited to ${artist}, so there's nothing for either model to find.`
              : "This panel has no artist credit, so there's nothing to test."}{" "}
            {shuffleAnchor && (
              <button type="button" className="guide-link" onClick={shuffleAnchor}>
                Try another anchor
              </button>
            )}
          </p>
        ) : (
          rows.map((row) => {
            const hits = row.panels.filter((p) => p.artist === anchor.artist).length;
            return (
              <div key={row.metric} className="guide-artist-row">
                <p className="guide-caption m-0">
                  <span className="guide-label">{row.name}</span>{" "}
                  {row.loading ? "Loading…" : `${hits} of ${row.panels.length} by ${artist}`}
                </p>
                <div className="guide-artist-cards" role="list">
                  {row.panels.map((p) => {
                    const match = p.artist === anchor.artist;
                    return (
                      <figure
                        key={p.id}
                        role="listitem"
                        className={`guide-compare-card${match ? " is-match" : ""}`}
                        aria-label={`${label(p)} by ${p.artist}${match ? ", same artist" : ""}`}
                      >
                        <img src={panelImageUrl(p.image)} alt="" decoding="async" draggable={false} />
                        <figcaption className="guide-caption">{truncate(p.artist || "Uncredited", 22)}</figcaption>
                      </figure>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
        <Caption>
          Each model's five nearest panels to the anchor, nearest first. Outlined cards share the anchor's artist
          credit. {siblings > 0 && `The gallery has ${siblings} other ${siblings === 1 ? "panel" : "panels"} by ${artist}${otherSeries ? " outside this series" : ""}.`}
        </Caption>
      </div>
    </Wide>
  );
}
