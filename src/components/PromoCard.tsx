import type { Panel } from "../types";

/**
 * The wall's one advert: our top 10 comics of the year, on the tops site.
 * For next year's list, change these and add its three cover images.
 */
const PROMO = {
  href: "https://comics.jacobkrch.com",
  text: "our favs from 2026",
  /** #1, #2 and #3. */
  covers: [1, 2, 3].map((n) => `images/promo/top-10-2026-${n}.webp`),
};

/**
 * Stands in for the advert while the wall is laid out, so it packs into a
 * column like any portrait panel and the hatching beside it picks up its
 * colour. It isn't in gallery.json: search, sorts, counts and the viewer never
 * see it.
 */
export const PROMO_PANEL: Panel = {
  id: "promo",
  title: PROMO.text,
  slug: "promo",
  issue: 0,
  year: 2026,
  artist: "",
  image: PROMO.covers[0],
  notes: null,
  tags: [],
  postedBy: "",
  addedAt: "",
  width: 2,
  height: 3,
  phash: "",
  ahash: "",
  dhash: "",
  dominantColors: [[52, -11, -12]],
  colorfulness: null,
  blur: null,
  blurStart: null,
};

/** The wall's panels with the advert first; an empty wall goes without. */
export function withPromo(panels: Panel[]): Panel[] {
  return panels.length === 0 ? panels : [PROMO_PANEL, ...panels];
}

export default function PromoCard() {
  const [first, second, third] = PROMO.covers;
  return (
    <a
      href={PROMO.href}
      target="_blank"
      rel="noopener noreferrer"
      className="promo-card"
      aria-label={`${PROMO.text}: our top 10 comics, on comics.jacobkrch.com`}
    >
      <span className="promo-text">{PROMO.text}</span>
      <span className="promo-fan" aria-hidden="true">
        {/* Back to front, so #1 lands on top */}
        <img src={`${import.meta.env.BASE_URL}${third}`} alt="" decoding="async" className="promo-cover promo-cover-left" />
        <img src={`${import.meta.env.BASE_URL}${second}`} alt="" decoding="async" className="promo-cover promo-cover-right" />
        <img src={`${import.meta.env.BASE_URL}${first}`} alt="" decoding="async" className="promo-cover" />
      </span>
      <span className="promo-link">comics.jacobkrch.com</span>
    </a>
  );
}
