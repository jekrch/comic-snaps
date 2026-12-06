import { ScanEye } from "lucide-react";
import { accept, decline, retry, toggle } from "../visualSearch/client";
import { DOWNLOAD_MB } from "../visualSearch/protocol";
import { useVisualSearch } from "../visualSearch/useVisualSearch";
import { openGuide } from "./guide/useGuideRoute";
import WallModal from "./WallModal";

/**
 * The switch between searching words (titles, artists, tags) and searching
 * what's in the picture. Sits in the search field; lit while on.
 */
export function VisualSearchToggle({ size = 13, className = "" }: { size?: number; className?: string }) {
  const { enabled, status } = useVisualSearch();
  const label = enabled ? "Visual search is on: switch to word search" : "Search by what's in the picture";
  return (
    <button
      type="button"
      aria-pressed={enabled}
      aria-label={label}
      title={label}
      onClick={toggle}
      className={`visual-search-toggle${enabled ? " is-on" : ""}${status === "loading" ? " is-loading" : ""} ${className}`}
    >
      <ScanEye size={size} strokeWidth={1.6} />
    </button>
  );
}

/** The field's placeholder for whichever kind of search is on. */
export function useSearchPlaceholder(words: string): string {
  const { enabled } = useVisualSearch();
  return enabled ? "describe…" : words;
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1e6)} MB`;
}

/**
 * The one-time ask before the download, as a dialog of its own rather than
 * a note squeezed into whichever search box was pressed. Mounted once, at the
 * app's root: both search boxes stay mounted (the filter card only collapses),
 * so a note in each would ask twice.
 *
 * Closing it any other way (scrim, Escape, the X) is "Not now".
 */
export function VisualSearchConsent() {
  const { asking } = useVisualSearch();
  if (!asking) return null;
  return (
    <WallModal
      eyebrow="Visual search"
      title="Search by what's in the picture"
      label="Turn on visual search"
      onClose={decline}
      footer={(close) => (
        <div className="visual-search-note-actions" style={{ marginTop: 0 }}>
          {/* `close` runs onClose (decline) first, which only clears the ask, then accepts. */}
          <button type="button" className="is-primary" onClick={() => close(accept)}>
            Download and turn on
          </button>
          <button type="button" onClick={() => close()}>
            Not now
          </button>
        </div>
      )}
    >
      {(close) => (
        <>
          <p className="m-0 text-[13px] leading-relaxed text-ink-muted">
            Type something like <em className="text-ink">a car at night</em> or{" "}
            <em className="text-ink">a woman crying</em> and panels are matched by what they show, using the same model
            as the SigLIP sort, and sorted best match first. While it's on, titles, artists and tags aren't searched;
            switch it off to search by words.
          </p>
          <p className="m-0 mt-3 text-[12px] leading-relaxed text-ink-faint">
            It downloads a model of about {DOWNLOAD_MB} MB to this device, once, and runs it here. Nothing you type
            leaves the browser.
          </p>
          {/* Closing is "Not now", so the ask comes back when the reader returns from the lesson. */}
          <button
            type="button"
            onClick={() => close(() => openGuide({ page: "search" }))}
            className="bg-transparent border-none cursor-pointer p-0 mt-3 text-[11px] tracking-[0.04em]
                       transition-opacity duration-150 opacity-80 hover:opacity-100"
            style={{ fontFamily: "var(--font-display)", color: "var(--color-accent, #e97d62)" }}
          >
            How it works →
          </button>
        </>
      )}
    </WallModal>
  );
}

/**
 * What visual search has to say, under the field: the download's progress,
 * or why it failed. Nothing once it's running.
 */
export function VisualSearchNote({ className = "" }: { className?: string }) {
  const { enabled, status, progress, error } = useVisualSearch();

  if (!enabled) return null;

  if (status === "loading") {
    const fraction = progress && progress.total > 0 ? progress.loaded / progress.total : null;
    return (
      <div className={`visual-search-note ${className}`} role="status">
        <p>
          {fraction === null
            ? "Starting visual search…"
            : fraction < 1
              ? `Downloading the model: ${megabytes(progress!.loaded)} of ${megabytes(progress!.total)}`
              : "Starting visual search…"}
        </p>
        <div className="visual-search-progress" aria-hidden="true">
          {/* Separate keys, so the bar doesn't animate in from the sweep's full width. */}
          {fraction === null ? (
            <div key="sweep" className="is-indeterminate" />
          ) : (
            <div key="bar" style={{ transform: `scaleX(${Math.min(fraction, 1)})` }} />
          )}
        </div>
        <p className="visual-search-note-fine">Until it's ready, the search matches words.</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className={`visual-search-note ${className}`} role="alert">
        <p>Visual search couldn't load{error ? ` (${error})` : ""}. The search is matching words for now.</p>
        <div className="visual-search-note-actions">
          <button type="button" className="is-primary" onClick={retry}>
            Try again
          </button>
          <button type="button" onClick={toggle}>
            Turn off
          </button>
        </div>
      </div>
    );
  }

  return null;
}

/**
 * Why the Match sort is greyed out, from the "?" beside it: it ranks a
 * visual search's results, so it needs one running.
 */
export function MatchSortHelp({ onClose }: { onClose: () => void }) {
  return (
    <WallModal eyebrow="Sort" title="Sort by match" label="About the Match sort" onClose={onClose}>
      {(close) => (
        <>
          <p className="m-0 text-[13px] leading-relaxed text-ink-muted">
            Match puts a visual search's results in order of how closely each panel fits what you typed, best match
            first. It's only available while a visual search is running.
          </p>
          <p className="m-0 mt-3 text-[13px] leading-relaxed text-ink-muted">
            Switch on visual search with the{" "}
            <ScanEye size={12} strokeWidth={1.6} className="inline align-[-2px] text-ink" aria-label="eye" /> button in
            the search field, then describe what's in the picture: <em className="text-ink">a dog in the rain</em>,{" "}
            <em className="text-ink">a woman crying</em>. The results come sorted by match, and any other sort still
            works on them.
          </p>
          <button
            type="button"
            onClick={() => close(() => openGuide({ page: "search" }))}
            className="bg-transparent border-none cursor-pointer p-0 mt-3 text-[11px] tracking-[0.04em]
                       transition-opacity duration-150 opacity-80 hover:opacity-100"
            style={{ fontFamily: "var(--font-display)", color: "var(--color-accent, #e97d62)" }}
          >
            How visual search works →
          </button>
        </>
      )}
    </WallModal>
  );
}
