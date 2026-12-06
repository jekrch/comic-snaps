import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X, Github, ChevronDown, ExternalLink, Info, GitGraph, Bird, ScanEye } from "lucide-react";
import type { Panel } from "../types";
import type { MetricKey } from "./graph/similarityConfig";
import { openGuide } from "./guide/useGuideRoute";
import { GUIDE_NAME, lessonForMetric } from "./guide/lessons";
import { hasOverlays } from "./guide/overlayStack";
import { DOWNLOAD_MB } from "../visualSearch/protocol";

// Lazy so the charting library only loads when the Stats tab is opened
const StatsTab = lazy(() => import("./stats/StatsTab"));
import type { StatsFilterPatch, StatsOpenPanel } from "./stats/StatsTab";

// Tab primitives

export type InfoTab = "about" | "sorts" | "stats";

interface TabDef {
  key: InfoTab;
  label: string;
}

const TABS: TabDef[] = [
  { key: "about", label: "About" },
  { key: "sorts", label: "Sort" },
  { key: "stats", label: "Stats" },
];

function TabBar({
  activeTab,
  onSelect,
}: {
  activeTab: InfoTab;
  onSelect: (tab: InfoTab) => void;
}) {
  const activeIndex = TABS.findIndex((t) => t.key === activeTab);
  return (
    <div className="pr-10 border-b border-[var(--color-border,rgba(74,71,69,0.25))]">
      <div className="relative flex" role="tablist">
        {TABS.map(({ key, label }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(key)}
              className="flex-1 bg-transparent border-none cursor-pointer
                         py-3.5 px-5 text-[11px] tracking-[0.08em] uppercase
                         text-left transition-colors duration-200"
              style={{
                fontFamily: "var(--font-display)",
                color: active
                  ? "var(--color-ink)"
                  : "var(--color-ink-muted, rgba(160,155,150,0.6))",
              }}
            >
              {label}
            </button>
          );
        })}
        {/* Underline that slides to the active tab. Tabs are equal-width
            (flex-1), so the indicator is one tab wide and steps by its own
            width — no measuring needed. */}
        <span
          aria-hidden
          className="info-tab-indicator absolute bottom-0 left-0 h-[2px] pointer-events-none"
          style={{
            width: `${100 / TABS.length}%`,
            transform: `translateX(${activeIndex * 100}%)`,
            background: "var(--color-accent, #e97d62)",
          }}
        />
      </div>
    </div>
  );
}

function TabPanel({
  active,
  animate,
  className = "",
  children,
}: {
  active: boolean;
  /** Play the entrance when shown. Off for the tab the modal opens on, which
   *  already rides in with the card. */
  animate: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  // Panels stay mounted (scroll position and the stats tab survive a switch),
  // so the entrance restarts by toggling the class: it's only present while
  // the panel is active.
  return (
    <div
      role="tabpanel"
      className={`absolute inset-0 ${active && animate ? "info-tab-enter" : ""} ${className}`}
      style={{
        visibility: active ? "visible" : "hidden",
        pointerEvents: active ? "auto" : "none",
      }}
    >
      {children}
    </div>
  );
}

// Collapsible sort description

const COLLAPSED_HEIGHT = 175; // ~6 lines at 11px

function SortEntry({
  label,
  body,
  link,
  onExplainerOpen,
}: {
  label: string;
  body: React.ReactNode;
  link?: { text: string; href: string };
  onExplainerOpen?: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [needsExpander, setNeedsExpander] = useState(false);

  useEffect(() => {
    const el = contentRef.current;
    if (el) {
      setNeedsExpander(el.scrollHeight > COLLAPSED_HEIGHT + 4);
    }
  }, [body]);

  return (
    <div>
      <div className="flex items-baseline gap-2 mb-1">
        <h3
          className="text-[12px] tracking-[0.06em] text-ink m-0 shrink-0"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {label}
        </h3>

        {link && (
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[10px] no-underline
                       transition-colors duration-150 min-w-0"
            style={{
              color: "var(--color-accent, #e97d62)",
              opacity: 0.65,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.65")}
          >
            <ExternalLink size={9} className="shrink-0" style={{ marginTop: "1px" }} />
            <span className="truncate">{link.text}</span>
          </a>
        )}
      </div>

      <div
        ref={contentRef}
        style={{
          maxHeight: !needsExpander || expanded ? "none" : `${COLLAPSED_HEIGHT}px`,
          overflow: "hidden",
          position: "relative",
          transition: "max-height 250ms ease",
        }}
      >
        <div
          className="text-[12px] leading-relaxed m-0"
          style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
        >
          {body}
        </div>

        {/* Fade-out mask when collapsed */}
        {needsExpander && !expanded && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 28,
              background:
                "linear-gradient(to bottom, transparent, var(--color-surface-raised, #1a1816))",
              pointerEvents: "none",
            }}
          />
        )}
      </div>

      <div className="flex items-center gap-3 mt-1">
        {needsExpander && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="bg-transparent border-none cursor-pointer p-0
                       inline-flex items-center gap-1 text-[10px]
                       transition-colors duration-150"
            style={{ color: "var(--color-accent, #e97d62)", opacity: 0.75 }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.75")}
          >
            <ChevronDown
              size={12}
              style={{
                transform: expanded ? "rotate(180deg)" : "rotate(0deg)",
                transition: "transform 200ms ease",
              }}
            />
            {expanded ? "less" : "more"}
          </button>
        )}

        {onExplainerOpen && (
          <button
            onClick={onExplainerOpen}
            className="bg-transparent border-none cursor-pointer p-0
                       inline-flex items-center gap-1 text-[10px]
                       transition-colors duration-150"
            style={{ color: "var(--color-accent, #e97d62)", opacity: 0.75 }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.75")}
          >
            <Info size={10} className="shrink-0" />
            how it works
          </button>
        )}
      </div>
    </div>
  );
}

// Sort descriptions — with optional metric key for explainer-eligible entries

const SORT_DESCRIPTIONS: {
  label: string;
  body: React.ReactNode;
  link?: { text: string; href: string };
  metricKey?: MetricKey;
}[] = [
    {
      label: "NEWEST / OLDEST",
      body: (
        <p className="m-0">
          We start with plain old chronological order by date added. Boring, like a good default should be.
        </p>
      ),
    },
    {
      label: "COLOR",
      body: (
        <>
          <p className="m-0">
            This splits panels into color vs black-and-white by how much of each panel is actually
            colored, once the paper's own tint (yellowed newsprint, warm lamp light) is taken out of
            the a* and b* channels, which represent green-red and blue-yellow. Without that split, panels that read as black-and-white to our
            eyes would still land somewhere on the hue spectrum and break up the intuitive flow (since even grayscale pixels can have faint chroma values).
          </p>
          <p className="mt-2 mb-0">
            I thought this was an interesting case of how 'colorfulness' can be more of a human,
            perceptual judgment than an objective property of light. Within each group, panels are
            sorted by the hue of their colored pixels, producing a spectrum from reds
            through oranges into yellows and beyond, with lighter and darker panels of each hue
            kept together. Black-and-white panels follow, light to dark.
          </p>
        </>
      ),
      link: {
        text: "CIELAB color space",
        href: "https://en.wikipedia.org/wiki/CIELAB_color_space",
      },
      metricKey: "color",
    },
    {
      label: "SigLIP",
      body: (
        <p className="m-0">
          OK things get more interesting here, where we're sorting by semantic similarity via a
          vision-language model (one trained to match images with their captions). SigLIP encodes holistic visual meaning: i.e. composition, subject
          matter, mood, and style all blended into one vector. Adjacent panels will be alike in varied
          respects: traffic noise, depictions of sadness, a hammer, etc. The axes of similarity vary
          wildly, but it's fun to guess at the points of connection.
        </p>
      ),
      link: {
        text: "google/siglip-base-patch16-224",
        href: "https://huggingface.co/google/siglip-base-patch16-224",
      },
      metricKey: "embedding-siglip",
    },
    {
      label: "DINOv2",
      body: (
        <p className="m-0">
          This captures structural and perceptual similarity from a self-supervised vision model.
          DINOv2 focuses on spatial layout, shapes, and visual texture without any language grounding.
          It tends to group panels by composition and form rather than narrative content. Unlike
          SigLIP, which squashes every panel into a square, DINOv2 gets each panel whole and at its
          own shape. (Out of the box it would only look at the centre square, which cut off a third
          or more of a typical panel.) This is the "with registers" version, which gives the model a
          few spare slots for its own bookkeeping so that scratch work doesn't get smeared across the
          image itself.
        </p>
      ),
      link: {
        text: "facebook/dinov2-with-registers-small",
        href: "https://huggingface.co/facebook/dinov2-with-registers-small",
      },
      metricKey: "embedding-dino",
    },
    {
      label: "VGG-16 Gram",
      body: (
        <p className="m-0">
          Here we focus on style and texture similarity from Gram-matrix features of a VGG-16
          network. A Gram matrix records which of the network's texture detectors fire together
          across a panel while throwing away where they fire, which is why it reads style rather
          than subject. You might notice connections based on line quality, hatching patterns, and
          tonal rendering. It sees each panel whole at a fairly high resolution, since squashing
          panels into small squares smudged exactly the fine marks it's meant to read. Tested against
          the artist credits, that change made it noticeably better at finding same-artist panels,
          roughly level with SigLIP now. It's still not great at spotting an artist's hand across
          different series, though (none of them are), so treat it as a texture sort more than an
          artist detector.
        </p>
      ),
      link: {
        text: "Gatys et al., A Neural Algorithm of Artistic Style",
        href: "https://arxiv.org/abs/1508.06576",
      },
      metricKey: "embedding-gram",
    },
    {
      label: "CSD",
      body: (
        <p className="m-0">
          This one is built for style. CSD (Contrastive Style Descriptors) starts from CLIP's large
          image model and is trained to put pictures in the same artistic style close together while
          pushing what they depict out of the way, so it groups panels by how they're drawn and
          coloured rather than by what's in them. Tested against the artist credits it's the best of
          the lot at finding same-artist panels, and it nearly doubles the others at the hard version
          of that test: spotting an artist's hand in a different series. Like SigLIP it only looks at
          a square, here the centre of the panel, so a wide panel's edges don't count.
        </p>
      ),
      link: {
        text: "Somepalli et al., Measuring Style Similarity in Diffusion Models",
        href: "https://arxiv.org/abs/2404.01292",
      },
      metricKey: "embedding-csd",
    },
    {
      label: "PHASH",
      body: (
        <p className="m-0">
          This stands for perceptual hash. It's basically a fingerprint of each panel's luminance
          features. Adjacent panels share similar layouts and brightness patterns regardless of color
          or content. This is good for identifying near-duplicate images, but honestly I don't find
          the results with disparate images to be that interesting here.
        </p>
      ),
      link: { text: "pHash.org", href: "https://www.phash.org/" },
      metricKey: "phash",
    },
    {
      label: "MATCH",
      body: (
        <p className="m-0">
          This one only shows up when you run a visual search (below). It orders the results by how
          closely each panel fits what you typed, best match first, and it's picked for you as soon
          as the search starts. You can still switch to any other sort to reorder the matches, and
          clearing the search puts back whatever sort you had before.
        </p>
      ),
    }
  ];

// Modal

interface Props {
  onClose: () => void;
  initialTab?: InfoTab;
  onTabChange?: (tab: InfoTab) => void;
  panels?: Panel[];
  onApplyFilters?: (patch: StatsFilterPatch) => void;
  /** Opens a panel in the viewer, once this modal has finished closing. */
  onOpenPanel?: StatsOpenPanel;
}

export default function InfoModal({ onClose, initialTab = "about", onTabChange, panels, onApplyFilters, onOpenPanel }: Props) {
  const [closing, setClosing] = useState(false);
  const [activeTab, setActiveTab] = useState<InfoTab>(initialTab);
  // Which way the last switch travelled (+1 rightward, -1 leftward), so the
  // incoming tab slides in from the side of the tab it replaced. Null until
  // the first switch.
  const [tabDir, setTabDir] = useState<1 | -1 | null>(null);
  // Mount the stats tab (and its lazy chart bundle) only once it's visited
  const [statsMounted, setStatsMounted] = useState(initialTab === "stats");
  const patternId = useId();
  const maskId = useId();
  const fadeId = useId();

  const { rotation, color } = useMemo(() => {
    const rotations = [45, 135];
    const colors = ["#e97d62", "#7A8B2A"];
    const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
    return { rotation: pick(rotations), color: pick(colors) };
  }, []);

  // Lock scroll with position:fixed (gives solid bg behind Safari toolbar).
  // useLayoutEffect so the body reflow happens before the first paint —
  // otherwise on iOS Safari the post-paint reflow drops the first frames of
  // the entrance animations and the modal "just appears".
  useLayoutEffect(() => {
    const scrollY = window.scrollY;
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.overflow = "hidden";
    const prevBg = document.body.style.backgroundColor;
    document.body.style.backgroundColor = "rgba(0, 0, 0, 0.95)";

    return () => {
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.left = "";
      document.body.style.right = "";
      document.body.style.overflow = "";
      document.body.style.backgroundColor = prevBg;
      window.scrollTo(0, scrollY);
    };
  }, []);

  const handleClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, 300);
  }, [onClose, closing]);

  // A clicked stat bar applies its gallery filter, then closes the modal
  const handleStatsFilter = useCallback((patch: StatsFilterPatch) => {
    onApplyFilters?.(patch);
    handleClose();
  }, [onApplyFilters, handleClose]);

  // A clicked stat panel opens the viewer, but only after the modal is gone:
  // both lock the page scroll, and the modal's unlock would land on top of the
  // viewer's lock if the two overlapped. Same delay as handleClose's, queued
  // after it, so onClose runs first.
  const handleStatsOpen = useCallback<StatsOpenPanel>((panel, group) => {
    if (closing) return;
    handleClose();
    setTimeout(() => onOpenPanel?.(panel, group), 300);
  }, [closing, handleClose, onOpenPanel]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // The Guide (or anything else) open over this takes its own Escape.
      if (hasOverlays()) return;
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleClose]);

  // Decorative hatch ornament — mirrors the backdrop's SVG hatch language

  function HatchDivider() {
    const id = useId();
    const patId = `${id}-pat`;
    const maskId = `${id}-mask`;
    const gradId = `${id}-grad`;

    const { angle, stroke } = useMemo(() => {
      const angles = [45, -45, 135, -135];
      const strokes = ["#e97d62"];
      const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
      return { angle: pick(angles), stroke: pick(strokes) };
    }, []);

    return (
      <div
        className="mx-auto my-5"
        style={{ width: 220, height: 20, opacity: 0.45 }}
        aria-hidden="true"
      >
        <svg
          width="220"
          height="20"
          viewBox="0 0 220 20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id={patId}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform={`rotate(${angle})`}
            >
              <line
                x1="0" y1="0" x2="0" y2="6"
                stroke={stroke}
                strokeWidth="2.5"
              />
            </pattern>

            <linearGradient id={gradId} x1="0" y1="0.5" x2="1" y2="0.5">
              <stop offset="0%" stopColor="white" stopOpacity="0" />
              <stop offset="25%" stopColor="white" stopOpacity="1" />
              <stop offset="75%" stopColor="white" stopOpacity="1" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>

            <mask id={maskId}>
              <rect width="220" height="20" fill={`url(#${gradId})`} />
            </mask>
          </defs>

          <rect
            width="220"
            height="20"
            fill={`url(#${patId})`}
            mask={`url(#${maskId})`}
          />
        </svg>
      </div>
    );
  }

  return (
    <>
      {/* Overlay container */}
      <div
        className="fixed z-50 flex items-center justify-center"
        style={{
          top: "-100px",
          left: 0,
          right: 0,
          bottom: "-100px",
          overscrollBehavior: "none",
          touchAction: "none",
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleClose();
        }}
        onTouchEnd={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleClose();
        }}
        onTouchMove={(e) => e.preventDefault()}
        role="dialog"
        aria-modal="true"
        aria-label="About Comic Snaps"
      >
        {/* Faux-blur scrim */}
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: "rgba(0, 0, 0, 0.80)",
            animation: closing
              ? "scrimOut 280ms ease-out forwards"
              : "scrimIn 250ms ease-out forwards",
          }}
          aria-hidden="true"
        />

        {/* Hatch-pattern backdrop */}
        <div
          className="absolute inset-0 select-none"
          aria-hidden="true"
          style={{
            willChange: "opacity",
            opacity: 0,
            animation: closing
              ? "hatchFadeOut 280ms ease-out forwards"
              : "hatchFadeIn 400ms ease-out forwards, hatchDrift 10s ease-in-out 400ms infinite",
            transform: "rotate(-5deg) scale(1.15) translate(-4%, 3%)",
          }}
        >
          <svg
            width="100%"
            height="100%"
            xmlns="http://www.w3.org/2000/svg"
            preserveAspectRatio="xMidYMid slice"
            style={{ overflow: "visible" }}
          >
            <defs>
              <pattern
                id={patternId}
                width="7"
                height="7"
                patternUnits="userSpaceOnUse"
                patternTransform={`rotate(${rotation})`}
              >
                <line
                  x1="0" y1="0" x2="0" y2="7"
                  stroke={color}
                  strokeWidth="5"
                  strokeOpacity="1"
                />
              </pattern>

              {/* Radial fade: solid centre → transparent edges */}
              <radialGradient id={fadeId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="white" stopOpacity="1" />
                <stop offset="55%" stopColor="white" stopOpacity="0.85" />
                <stop offset="80%" stopColor="white" stopOpacity="0.35" />
                <stop offset="100%" stopColor="white" stopOpacity="0" />
              </radialGradient>

              <mask id={maskId}>
                <rect width="100%" height="100%" fill={`url(#${fadeId})`} />
              </mask>
            </defs>
            <rect
              width="100%"
              height="100%"
              fill={`url(#${patternId})`}
              mask={`url(#${maskId})`}
            />
          </svg>
        </div>

        {/* Modal card */}
        <div
          className="relative w-full max-w-[520px] mx-6 rounded-md
                     border border-[var(--color-border,rgba(74,71,69,0.25))]
                     bg-[var(--color-surface-raised)]"
          style={{
            animation: closing
              ? "modalExit 250ms ease-out forwards"
              : "modalEnter 250ms ease-out forwards",
          }}
          onClick={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          {/* Close */}
          <button
            onClick={handleClose}
            className="absolute top-4 right-4 bg-transparent border-none cursor-pointer
                       transition-colors duration-150 z-10"
            title="Close"
          >
            <X size={16} strokeWidth={1.5} className="stroke-ink-muted hover:stroke-ink-faint" />
          </button>

          <TabBar activeTab={activeTab} onSelect={(tab) => {
            if (tab === activeTab) return;
            const from = TABS.findIndex((t) => t.key === activeTab);
            const to = TABS.findIndex((t) => t.key === tab);
            setTabDir(to > from ? 1 : -1);
            setActiveTab(tab);
            if (tab === "stats") setStatsMounted(true);
            onTabChange?.(tab);
          }} />

          {/* Tab content (fixed height — matches sorts tab) */}
          <div
            style={{
              height: "min(80vh, 620px)",
              ["--tab-dir" as string]: tabDir ?? 0,
            }}
            className="relative overflow-hidden"
          >

            {/* About */}
            <TabPanel active={activeTab === "about"} animate={tabDir !== null} className="flex items-center pb-10 justify-center">
              <div className="px-10 text-center">
                <Bird size={48} strokeWidth={1.5} className="mx-auto mb-4 stroke-accent/70x z-0 stroke-rust bird-hop-quick"  />
                {/* Title */}
                <h2
                  className="tracking-tight text-[18px] text-ink/80"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  C0MIC SNAPS
                </h2>

                <HatchDivider />

                {/* Description */}
                <p
                  className="mt-4 text-[12px] leading-relaxed"
                  style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                >
                  This is just a place for myself and friends to collect panels that we like from comic books and explore the capabilities of different types of neural network based image processing. 
                </p>

                <HatchDivider />
                <button
                  type="button"
                  onClick={() => openGuide({ page: "overview" })}
                  className="bg-transparent border-none cursor-pointer p-0 mt-1
                             text-[11px] tracking-[0.04em]
                             transition-opacity duration-150 opacity-80 hover:opacity-100"
                  style={{ fontFamily: "var(--font-display)", color: "var(--color-accent, #e97d62)" }}
                >
                  How the sorting works →
                </button>

                {/* Links */}
                <div className="mt-8 flex flex-col items-center gap-2">
                  <a
                    href="https://github.com/jekrch/comic-snaps"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-[7px] text-xs
                               text-[var(--color-ink)] hover:text-[var(--color-ink-muted)]
                               no-underline transition-colors duration-150"
                  >
                    <Github size={15} />
                    jekrch/comic-snaps
                  </a>

                  <a
                    href="https://www.jacobkrch.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[var(--color-ink)] hover:text-[var(--color-ink-faint)]
                               no-underline transition-colors duration-150"
                  >
                    jacobkrch.com
                  </a>
                </div>
              </div>
            </TabPanel>

            {/* Sorts */}
            <TabPanel active={activeTab === "sorts"} animate={tabDir !== null} className="overflow-y-auto info-modal-scroll">
              <div className="px-6 pt-5 pb-6">
                <p
                  className="text-[12px] leading-relaxed mb-5"
                  style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                >
                  Each sort type reorders the gallery by a different axis of similarity.
                  I use several neat models for this, which you can read about below.
                  Their embeddings are all computed in advance (whenever a panel is added), so nothing has to run in your sweaty browser.
                </p>
                <button
                  type="button"
                  onClick={() => openGuide({ page: "overview" })}
                  className="bg-transparent border-none cursor-pointer p-0 -mt-2 mb-6
                             inline-flex items-center gap-1.5 text-[11px] tracking-[0.04em]
                             transition-opacity duration-150 opacity-80 hover:opacity-100"
                  style={{ fontFamily: "var(--font-display)", color: "var(--color-accent, #e97d62)" }}
                >
                  Read {GUIDE_NAME.toLowerCase()} to all six →
                </button>

                <div className="flex flex-col gap-6">
                  {SORT_DESCRIPTIONS.map(({ label, body, link, metricKey }) => (
                    <SortEntry
                      key={label}
                      label={label}
                      body={body}
                      link={link}
                      onExplainerOpen={(() => {
                        const lesson = metricKey ? lessonForMetric(metricKey) : null;
                        return lesson && panels && panels.length >= 3
                          ? () => openGuide({ page: lesson })
                          : undefined;
                      })()}
                    />
                  ))}
                </div>

                {/* Similarity graph callout */}
                <div
                  className="mt-7 pt-5 border-t"
                  style={{ borderColor: "var(--color-border, rgba(74,71,69,0.25))" }}
                >
                  <div className="flex items-baseline gap-2 mb-1">
                    <h3
                      className="text-[12px] tracking-[0.06em] text-ink m-0 shrink-0"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      SIMILARITY GRAPH
                    </h3>
                  </div>
                  <p
                    className="text-[12px] leading-relaxed m-0"
                    style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                  >
                    There's also an interactive similarity graph that works a bit differently
                    from the gallery sort. Instead of reordering the whole collection, it takes
                    a single panel as an anchor and maps its nearest neighbors as a
                    force-directed graph, with edge lengths proportional to distance. Double-clicking
                    a neighbor makes it the new anchor.
                  </p>
                  <p
                    className="text-[12px] leading-relaxed mt-2 mb-0"
                    style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                  >
                    Open any panel in the viewer and tap the{" "}
                    <span
                      className="inline-flex items-center justify-center align-middle
                                 rounded-md mx-0.5"
                      style={{
                        width: 22,
                        height: 22,
                        background: "rgba(255,255,255,0.08)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        verticalAlign: "middle",
                      }}
                      aria-label="Similarity graph button"
                    >
                      <GitGraph size={12} strokeWidth={1.5} style={{ color: "rgba(255,255,255,0.6)" }} />
                    </span>{" "}
                    button in the bottom bar to open it.
                  </p>
                </div>

                {/* Visual search callout */}
                <div
                  className="mt-7 pt-5 border-t"
                  style={{ borderColor: "var(--color-border, rgba(74,71,69,0.25))" }}
                >
                  <div className="flex items-baseline gap-2 mb-1">
                    <h3
                      className="text-[12px] tracking-[0.06em] text-ink m-0 shrink-0"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      VISUAL SEARCH
                    </h3>
                  </div>
                  <p
                    className="text-[12px] leading-relaxed m-0"
                    style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                  >
                    SigLIP has a second half that reads text into the same space as the panels, so the search box can
                    also find panels by what they show: type <em>a car at night</em> and get panels of one, tagged or
                    not. It's opt-in, because it downloads the text half (about {DOWNLOAD_MB} MB) and runs it in your browser.
                    Tap the{" "}
                    <span
                      className="inline-flex items-center justify-center align-middle
                                 rounded-md mx-0.5"
                      style={{
                        width: 22,
                        height: 22,
                        background: "rgba(255,255,255,0.08)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        verticalAlign: "middle",
                      }}
                      aria-label="Visual search button"
                    >
                      <ScanEye size={12} strokeWidth={1.5} style={{ color: "rgba(255,255,255,0.6)" }} />
                    </span>{" "}
                    button in the search field to switch it on. The results come in the Match sort, best fit first.
                  </p>
                  <button
                    type="button"
                    onClick={() => openGuide({ page: "search" })}
                    className="bg-transparent border-none cursor-pointer p-0 mt-3
                               inline-flex items-center gap-1.5 text-[11px] tracking-[0.04em]
                               transition-opacity duration-150 opacity-80 hover:opacity-100"
                    style={{ fontFamily: "var(--font-display)", color: "var(--color-accent, #e97d62)" }}
                  >
                    How visual search works →
                  </button>
                </div>
              </div>
            </TabPanel>

            {/* Stats */}
            <TabPanel active={activeTab === "stats"} animate={tabDir !== null} className="overflow-y-auto info-modal-scroll">
              {statsMounted && (
                <Suspense
                  fallback={
                    <p
                      className="px-6 pt-5 text-[12px]"
                      style={{ color: "var(--color-ink-muted, rgba(160,155,150,0.7))" }}
                    >
                      loading…
                    </p>
                  }
                >
                  <StatsTab
                    panels={panels ?? []}
                    onFilter={onApplyFilters ? handleStatsFilter : undefined}
                    onOpenPanel={onOpenPanel ? handleStatsOpen : undefined}
                  />
                </Suspense>
              )}
            </TabPanel>

          </div>
        </div>
      </div>

    </>
  );
}