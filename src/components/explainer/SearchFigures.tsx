import { useMemo, useState } from "react";
import { panelImageUrl } from "../../utils/imageUrl";
import { formatIssue } from "../../utils/issueFormat";
import { MIN_Z } from "../../visualSearch/scoring";
import { Caption, Wide } from "./explainerPrimitives";
import { keptCount, pairProbability, type SearchExamples, type SearchStats } from "./searchExamples";

/**
 * The visual search lesson's figures: the two halves of SigLIP, the
 * training grid, a phrase cut into word pieces, the gap between phrase and
 * panel arrows, and the cut-off, the last two drawn from the gallery's own
 * SigLIP arrows.
 */

const INK = "var(--color-ink, #e8e0d8)";
const ACCENT = "var(--color-accent, #e97d62)";
const MUTED = "rgba(255,255,255,0.45)";
const FAINT = "rgba(255,255,255,0.14)";
const SVG_TEXT: React.CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: 11,
  fill: MUTED,
};
const SVG_LABEL: React.CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  fill: INK,
  fontWeight: 600,
};

/** SigLIP's trained scale and bias, for before the examples file arrives. */
const SCALE = 117.33;
const BIAS = -12.93;

const fmt = (x: number, d = 3) => (x < 0 ? "−" : "") + Math.abs(x).toFixed(d);

export function SearchFigureNotice({ stats }: { stats: SearchStats | null | undefined }) {
  return (
    <p className="guide-caption my-3 text-center">
      {stats === undefined ? "Loading the gallery's SigLIP arrows…" : "The examples couldn't be loaded."}
    </p>
  );
}

function Chips<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex justify-center flex-wrap gap-1.5 mb-3" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          className="guide-chip"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A strip of cells standing in for an arrow's 768 numbers. */
function Strip({ x, y, seed, w }: { x: number; y: number; seed: number; w: number }) {
  const cells = 20;
  const cw = w / cells;
  return (
    <g>
      {Array.from({ length: cells }, (_, i) => {
        const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
        return (
          <rect
            key={i}
            x={x + i * cw}
            y={y}
            width={cw - 1}
            height={12}
            rx={1.5}
            fill={ACCENT}
            opacity={0.15 + 0.75 * (v - Math.floor(v))}
          />
        );
      })}
    </g>
  );
}

// --- The two halves -----------------------------------------------------------------

export function TwoTowersDiagram() {
  const box = (x: number, y: number, label: string, sub: string) => (
    <g>
      <rect x={x} y={y} width={168} height={44} rx={6} fill="rgba(255,255,255,0.04)" stroke={FAINT} />
      <text x={x + 84} y={y + 19} textAnchor="middle" style={SVG_LABEL}>
        {label}
      </text>
      <text x={x + 84} y={y + 34} textAnchor="middle" style={SVG_TEXT}>
        {sub}
      </text>
    </g>
  );
  const arrow = (x1: number, y: number, x2: number) => (
    <line x1={x1} y1={y} x2={x2} y2={y} stroke={MUTED} strokeWidth={1.5} markerEnd="url(#search-head)" />
  );
  const cx = 556;
  const cy = 98;
  const r = 60;
  const a1 = -0.42;
  const a2 = -0.18;
  return (
    <figure className="guide-figure">
      <svg
        viewBox="0 0 640 200"
        style={{
          width: "100%",
          maxWidth: 640,
          height: "auto",
          display: "block",
          margin: "0 auto",
        }}
        role="img"
        aria-label="A panel and a phrase each pass through their own half of SigLIP and come out as arrows in one shared space"
      >
        <defs>
          <marker id="search-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill={MUTED} />
          </marker>
          <marker
            id="search-head-acc"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" fill={ACCENT} />
          </marker>
        </defs>
        <rect x={8} y={20} width={64} height={48} rx={3} fill="none" stroke={MUTED} strokeDasharray="3 3" />
        <text x={40} y={48} textAnchor="middle" style={SVG_TEXT}>
          panel
        </text>
        {arrow(74, 44, 96)}
        {box(98, 22, "Image half", "once per panel, ahead")}
        {arrow(268, 44, 284)}
        <Strip x={286} y={38} seed={3} w={124} />
        <text x={348} y={28} textAnchor="middle" style={SVG_TEXT}>
          768 numbers
        </text>

        <text x={40} y={158} textAnchor="middle" style={SVG_LABEL}>
          “a dog”
        </text>
        {arrow(74, 154, 96)}
        {box(98, 132, "Text half", "per search, in browser")}
        {arrow(268, 154, 284)}
        <Strip x={286} y={148} seed={7} w={124} />
        <text x={348} y={180} textAnchor="middle" style={SVG_TEXT}>
          768 numbers
        </text>

        <path d={`M414,44 C450,44 450,${cy} ${cx - r - 6},${cy}`} fill="none" stroke={FAINT} strokeWidth={1.5} />
        <path d={`M414,154 C450,154 450,${cy} ${cx - r - 6},${cy}`} fill="none" stroke={FAINT} strokeWidth={1.5} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={FAINT} strokeDasharray="2 4" />
        <line
          x1={cx}
          y1={cy}
          x2={cx + r * Math.cos(a1)}
          y2={cy + r * Math.sin(a1)}
          stroke={MUTED}
          strokeWidth={2}
          markerEnd="url(#search-head)"
        />
        <line
          x1={cx}
          y1={cy}
          x2={cx + r * Math.cos(a2)}
          y2={cy + r * Math.sin(a2)}
          stroke={ACCENT}
          strokeWidth={2}
          markerEnd="url(#search-head-acc)"
        />
        <path
          d={`M${cx + 30 * Math.cos(a1)},${cy + 30 * Math.sin(a1)} A30,30 0 0 1 ${cx + 30 * Math.cos(a2)},${cy + 30 * Math.sin(a2)}`}
          fill="none"
          stroke={ACCENT}
        />
        <text x={cx} y={cy + r + 20} textAnchor="middle" style={SVG_TEXT}>
          angle = score
        </text>
      </svg>
      <Caption className="text-center">
        The halves never see each other's input. They meet only at the end, as two arrows of the same length in the same
        space.
      </Caption>
    </figure>
  );
}

// --- The training grid ----------------------------------------------------------------

const PICTURES = ["dog asleep", "puppy, ball", "street, night", "rainy window"];
const CAPTIONS = ["a dog asleep on a porch", "a puppy chasing a ball", "a city street at night", "rain on a window"];
/** Illustrative cosines: the diagonal is the true pairs, and the dog and puppy are easy to confuse. */
const GRID = [
  [0.14, 0.1, 0.02, 0.03],
  [0.11, 0.13, 0.01, 0.02],
  [0.03, 0.02, 0.12, 0.08],
  [0.02, 0.03, 0.07, 0.11],
];

export function PairGridFigure({ data }: { data: SearchExamples | null | undefined }) {
  const [mode, setMode] = useState<"sigmoid" | "softmax">("sigmoid");
  const scale = data?.scale ?? SCALE;
  const bias = data?.bias ?? BIAS;
  const probs = useMemo(() => {
    if (mode === "sigmoid") return GRID.map((row) => row.map((c) => pairProbability(c, scale, bias)));
    return GRID.map((row) => {
      const e = row.map((c) => Math.exp(scale * c));
      const s = e.reduce((a, b) => a + b, 0);
      return e.map((x) => x / s);
    });
  }, [mode, scale, bias]);

  return (
    <figure className="guide-figure">
      <Chips
        label="How each square is scored"
        value={mode}
        onChange={setMode}
        options={[
          { value: "sigmoid", label: "SigLIP: each square alone" },
          { value: "softmax", label: "CLIP: each row shares" },
        ]}
      />
      <div role="table" aria-label="Pictures against captions" style={{ display: "grid", gap: 3, fontSize: 11 }}>
        <div
          role="row"
          style={{
            display: "grid",
            gridTemplateColumns: "5.5rem repeat(4, minmax(0, 1fr))",
            gap: 3,
          }}
        >
          <div />
          {CAPTIONS.map((c) => (
            <div
              key={c}
              role="columnheader"
              className="guide-caption"
              style={{ textAlign: "center", alignSelf: "end", margin: 0 }}
            >
              {c}
            </div>
          ))}
        </div>
        {PICTURES.map((p, i) => (
          <div
            key={p}
            role="row"
            style={{
              display: "grid",
              gridTemplateColumns: "5.5rem repeat(4, minmax(0, 1fr))",
              gap: 3,
            }}
          >
            <div
              role="rowheader"
              className="guide-caption"
              style={{ alignSelf: "center", fontStyle: "italic", margin: 0 }}
            >
              {p}
            </div>
            {probs[i].map((pr, j) => (
              <div
                key={j}
                role="cell"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 48,
                  borderRadius: 4,
                  border: `1px solid ${FAINT}`,
                  outline: i === j ? `2px solid ${INK}` : undefined,
                  outlineOffset: -2,
                  background: `color-mix(in srgb, ${ACCENT} ${Math.round(pr * 85)}%, transparent)`,
                  transition: "background 250ms ease",
                }}
              >
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontWeight: 600,
                    color: INK,
                  }}
                >
                  {pr < 0.005 ? "0.00" : pr.toFixed(2)}
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: 10,
                    color: MUTED,
                  }}
                >
                  cos {GRID[i][j].toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <Caption>
        {mode === "sigmoid"
          ? `Each square is its own yes-or-no guess, σ(${scale.toFixed(1)} × cosine − ${Math.abs(bias).toFixed(1)}), with SigLIP's trained scale and bias. Squares don't affect each other, so the dog row can say "maybe" to the puppy caption without lowering its own match.`
          : "Each row is one guess spread across the captions, and the row sums to 1. Raising one square lowers the others, so every square's loss depends on the whole row."}{" "}
        The cosines are made up for the sketch; the outlined squares are the true pairs.
      </Caption>
    </figure>
  );
}

// --- Word pieces --------------------------------------------------------------------------

export function TokensFigure({ data }: { data: SearchExamples | null | undefined }) {
  const [i, setI] = useState(0);
  if (!data) return <SearchFigureNotice stats={data === undefined ? undefined : null} />;
  const t = data.tokens[i];
  const pad = 64 - t.pieces.length;
  return (
    <figure className="guide-figure">
      <Chips
        label="Phrase"
        value={i}
        onChange={setI}
        options={data.tokens.map((tk, k) => ({ value: k, label: tk.raw }))}
      />
      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "4.5rem minmax(0, 1fr)",
          gap: "6px 12px",
          alignItems: "center",
          margin: "0 0 12px",
        }}
      >
        <dt className="guide-caption" style={{ margin: 0 }}>
          typed
        </dt>
        <dd style={{ margin: 0 }}>
          <code className="guide-mono">{t.raw}</code>
        </dd>
        <dt className="guide-caption" style={{ margin: 0 }}>
          cleaned
        </dt>
        <dd style={{ margin: 0 }}>
          <code className="guide-mono">{t.clean}</code>
        </dd>
        <dt className="guide-caption" style={{ margin: 0 }}>
          pieces
        </dt>
        <dd style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {t.pieces.map((p, k) => (
            <span
              key={k}
              style={{
                display: "inline-flex",
                flexDirection: "column",
                alignItems: "center",
                padding: "2px 8px",
                border: `1px solid ${ACCENT}`,
                borderRadius: 4,
                fontFamily: "var(--font-mono)",
                color: INK,
              }}
            >
              {p}
              <span style={{ fontSize: 10, color: MUTED }}>{t.ids[k]}</span>
            </span>
          ))}
        </dd>
      </dl>
      <div
        aria-label={`${t.pieces.length} pieces and ${pad} end markers fill the 64 slots`}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(32, minmax(0, 1fr))",
          gap: 2,
        }}
      >
        {Array.from({ length: 64 }, (_, k) => (
          <span
            key={k}
            title={k < t.pieces.length ? t.pieces[k] : "</s>"}
            style={{
              height: 12,
              borderRadius: 2,
              background: k < t.pieces.length ? ACCENT : FAINT,
              outline: k === 63 ? `2px solid ${ACCENT}` : undefined,
              outlineOffset: -2,
            }}
          />
        ))}
      </div>
      <Caption>
        {t.pieces.length} pieces, then {pad} end markers (<code>&lt;/s&gt;</code>) to fill the 64 slots. The text half
        reads its summary from the last slot, outlined.
      </Caption>
    </figure>
  );
}

// --- The gap ----------------------------------------------------------------------------------

export function GapFigure({ stats }: { stats: SearchStats | null | undefined }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!stats) return <SearchFigureNotice stats={stats} />;
  const { panels, phrases } = stats.map;
  const all = [...panels, ...phrases];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const W = 640;
  const H = 300;
  const pad = 30;
  const k = Math.min((W - 2 * pad) / (x1 - x0 || 1), (H - 2 * pad) / (y1 - y0 || 1));
  const ox = (W - (x1 - x0) * k) / 2;
  const oy = (H - (y1 - y0) * k) / 2;
  const sx = (x: number) => ox + (x - x0) * k;
  const sy = (y: number) => H - oy - (y - y0) * k;
  const panelX = panels.map((p) => sx(p[0]));
  const panelBottom = Math.max(...panels.map((p) => sy(p[1])));
  const phraseX = phrases.map((p) => sx(p[0]));
  const phraseTop = Math.min(...phrases.map((p) => sy(p[1])));
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;

  return (
    <Wide>
      <figure className="guide-figure">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: "100%", height: "auto", display: "block" }}
          role="img"
          aria-label="The panels form one cloud; the phrases form a separate cluster far from it"
        >
          {panels.map(([x, y], i) => (
            <circle key={i} cx={sx(x)} cy={sy(y)} r={2.6} fill={MUTED} opacity={0.6} />
          ))}
          {phrases.map(([x, y], i) => (
            <circle
              key={i}
              cx={sx(x)}
              cy={sy(y)}
              r={hover === i ? 7 : 5}
              fill={ACCENT}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => setHover(hover === i ? null : i)}
            />
          ))}
          <text x={mid(panelX)} y={Math.min(H - 6, panelBottom + 18)} textAnchor="middle" style={SVG_TEXT}>
            {panels.length} panels
          </text>
          <text
            x={mid(phraseX)}
            y={Math.max(14, phraseTop - 14)}
            textAnchor="middle"
            style={{ ...SVG_LABEL, fill: ACCENT }}
          >
            {hover === null ? `${phrases.length} phrases` : `“${stats.phrases[hover].q}”`}
          </text>
        </svg>
        <Caption className="text-center">
          Every arrow flattened from 768 dimensions to the two along which these points vary most. Point at a phrase to
          name it. Two panels typically sit at a cosine of {fmt(stats.panelPanel, 2)}; a phrase and a panel never got
          past {fmt(stats.phrasePanel[1], 2)}.
        </Caption>
      </figure>
    </Wide>
  );
}

// --- The cut-off --------------------------------------------------------------------------

const THUMBS = 12;

export function CutoffFigure({ stats }: { stats: SearchStats | null | undefined }) {
  const [qi, setQi] = useState(0);
  const [z, setZ] = useState(MIN_Z);
  if (!stats) return <SearchFigureNotice stats={stats} />;
  const p = stats.phrases[qi];
  const cut = p.mean + z * p.sd;
  const kept = keptCount(p.cos, p.mean, p.sd, z);
  const floor = p.cos[p.order[kept - 1]];

  const lo = Math.min(-0.1, stats.phrasePanel[0]);
  const hi = Math.max(0.1, stats.phrasePanel[1]);
  const bins = 40;
  const bw = (hi - lo) / bins;
  const counts = Array.from({ length: bins }, () => ({ in: 0, out: 0 }));
  for (const c of p.cos) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor((c - lo) / bw)));
    if (c >= floor) counts[b].in++;
    else counts[b].out++;
  }
  const max = Math.max(...counts.map((c) => c.in + c.out));
  const W = 640;
  const H = 180;
  const base = H - 24;
  const sx = (c: number) => ((c - lo) / (hi - lo)) * W;
  const sh = (n: number) => (n / max) * (base - 12);
  const matches = p.order.slice(0, Math.min(kept, THUMBS)).map((i) => ({
    panel: stats.panels.get(p.ids[i]),
    cos: p.cos[i],
    z: (p.cos[i] - p.mean) / p.sd,
  }));

  return (
    <Wide>
      <figure className="guide-figure">
        <Chips
          label="Phrase"
          value={qi}
          onChange={setQi}
          options={stats.phrases.map((ph, i) => ({ value: i, label: ph.q }))}
        />
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: "100%", height: "auto", display: "block" }}
          role="img"
          aria-label={`Every panel's score for "${p.q}", with the cut-off ${z.toFixed(1)} spreads above the average`}
        >
          {counts.map((c, i) => {
            const x = sx(lo + i * bw);
            const w = sx(lo + (i + 1) * bw) - x - 1;
            return (
              <g key={i}>
                <rect x={x} y={base - sh(c.out)} width={w} height={sh(c.out)} fill={MUTED} opacity={0.5} />
                <rect x={x} y={base - sh(c.out) - sh(c.in)} width={w} height={sh(c.in)} fill={ACCENT} />
              </g>
            );
          })}
          <line x1={0} x2={W} y1={base} y2={base} stroke={FAINT} />
          <line x1={sx(p.mean)} x2={sx(p.mean)} y1={8} y2={base} stroke={MUTED} strokeDasharray="3 3" />
          <text x={sx(p.mean)} y={H - 6} textAnchor="middle" style={SVG_TEXT}>
            average {fmt(p.mean)}
          </text>
          <line x1={sx(cut)} x2={sx(cut)} y1={8} y2={base} stroke={ACCENT} strokeWidth={2} />
          <text x={Math.min(sx(cut) + 5, W - 110)} y={18} style={{ ...SVG_TEXT, fill: ACCENT }}>
            cut-off {fmt(cut)}
          </text>
        </svg>
        <label className="flex flex-wrap items-center gap-3 mt-2 guide-caption">
          <span>
            Spreads above average: <strong style={{ color: INK }}>{z.toFixed(1)}</strong>
          </span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.1}
            value={z}
            onChange={(e) => setZ(Number(e.target.value))}
            style={{ flex: 1, minWidth: 140, accentColor: ACCENT }}
          />
        </label>
        <p className="guide-caption" style={{ margin: "6px 0 10px" }}>
          Spread {fmt(p.sd)}. <strong style={{ color: INK }}>{kept}</strong> of {p.cos.length} panels come back
          {kept > p.cos.filter((c) => c >= cut).length ? ", the best three even though fewer cleared the line" : ""}.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {matches.map(({ panel, cos, z: mz }, i) =>
            panel ? (
              <div
                key={panel.id}
                style={{ width: 92 }}
                title={`${panel.title} ${formatIssue(panel.issue)} · ${panel.artist}`}
              >
                <img
                  src={panelImageUrl(panel.image)}
                  alt={`${panel.title} ${formatIssue(panel.issue)}`}
                  loading="lazy"
                  style={{
                    width: 92,
                    height: 64,
                    objectFit: "cover",
                    borderRadius: 3,
                    display: "block",
                    border: `1px solid ${FAINT}`,
                  }}
                />
                <span className="guide-caption block" style={{ margin: "2px 0 0", fontSize: 10, lineHeight: 1.3 }}>
                  {i + 1}. {fmt(cos)} · {mz.toFixed(1)}σ
                </span>
              </div>
            ) : null,
          )}
          {kept > matches.length && (
            <span className="guide-caption" style={{ alignSelf: "center", margin: 0 }}>
              and {kept - matches.length} more
            </span>
          )}
        </div>
        <Caption>
          Every panel's score for one phrase. Panels right of the line are the matches; drag the slider to see the count
          move. Visual search uses {MIN_Z}.
        </Caption>
      </figure>
    </Wide>
  );
}
