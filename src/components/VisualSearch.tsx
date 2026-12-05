import { ScanEye } from "lucide-react";
import { accept, decline, retry, toggle } from "../visualSearch/client";
import { DOWNLOAD_MB } from "../visualSearch/protocol";
import { useVisualSearch } from "../visualSearch/useVisualSearch";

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
  return enabled ? "describe it: a dog in the rain…" : words;
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1e6)} MB`;
}

/**
 * What visual search has to say, under the field: the one-time ask before
 * the download, the download's progress, or why it failed. Nothing once it's
 * running.
 */
export function VisualSearchNote({ className = "" }: { className?: string }) {
  const { asking, enabled, status, progress, error } = useVisualSearch();

  if (asking) {
    return (
      <div className={`visual-search-note ${className}`} role="dialog" aria-label="Turn on visual search">
        <p>
          <strong>Search by what's in the picture.</strong> Type something like <em>a car at night</em> or{" "}
          <em>a woman crying</em> and panels are matched by what they show, using the same model as the SigLIP sort.
        </p>
        <p className="visual-search-note-fine">
          It downloads a model of about {DOWNLOAD_MB} MB to this device, once, and runs it here. Nothing you type
          leaves the browser.
        </p>
        <div className="visual-search-note-actions">
          <button type="button" className="is-primary" onClick={accept}>
            Download and turn on
          </button>
          <button type="button" onClick={decline}>
            Not now
          </button>
        </div>
      </div>
    );
  }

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
