import type { Panel } from "../../../types";
import { formatIssue } from "../../../utils/issueFormat";
import { DOWNLOAD_MB } from "../../../visualSearch/protocol";
import { MIN_HITS, MIN_Z } from "../../../visualSearch/scoring";
import { Term } from "../../guide/Term";
import { Recap } from "../../guide/GuideLink";
import { SEARCH_CODE } from "../code/snippets";
import { CodeBlock, Layer, Mono, Section } from "../explainerPrimitives";
import { CutoffFigure, GapFigure, PairGridFigure, TokensFigure, TwoTowersDiagram } from "../SearchFigures";
import { pairProbability, phrase, useSearchStats, type SearchStats } from "../searchExamples";

/**
 * The visual search lesson: how a typed phrase becomes a list of panels.
 * It brings its own worked example, a fixed set of phrases scored live
 * against the gallery's SigLIP arrows, so the page opts out of the anchor
 * strip (`ownExample` in lessons.ts). Until those load, the numbers it
 * quotes are the ones measured when it was written.
 */

/** Panels the lesson describes in words, when they're still the ones a phrase ranks first. */
const DESCRIBED: Record<string, string> = {
  "battle-beast-10-1782155326": "a close-up of a furry beast's face",
  "the-dogsitter-3-1790448033": "a woman at a bar cart beside an Akita",
  "minor-arcana-18-1788736869": "a wide-eyed woman underwater, ringed by bubbles: distress and water, but no tears",
};

interface Named {
  id: string;
  name: string;
}

interface Numbers {
  panels: number;
  scale: number;
  bias: number;
  shortPadding: number;
  dogPuppy: number;
  dog: {
    best: number;
    mean: number;
    sd: number;
    kept: number;
    top: Named[];
    topZ: number[];
  };
  crying: { best: number; top: Named | null };
  explosion: { mean: number; fixed: number; kept: number };
  car: { mean: number; fixed: number; kept: number };
  giraffe: { kept: number; best: number; lowestOtherBest: number };
  rain: { topZ: number };
  kept: [number, number];
  panelPanel: number;
  phrasePanel: [number, number];
  phrasePhrase: [number, number];
  wrapped: { mean: number; sd: number; replaced: number };
}

/** As measured on 2026-12-05, with 374 panels: what shows until the gallery's numbers arrive. */
const SNAPSHOT: Numbers = {
  panels: 374,
  scale: 117.33,
  bias: -12.93,
  shortPadding: 0.63,
  dogPuppy: 0.965,
  dog: {
    best: 0.066,
    mean: 0.005,
    sd: 0.017,
    kept: 13,
    top: [
      { id: "battle-beast-10-1782155326", name: "Battle Beast #10" },
      { id: "the-dogsitter-3-1790448033", name: "The Dogsitter #3" },
    ],
    topZ: [3.65, 3.38],
  },
  crying: {
    best: 0.097,
    top: { id: "minor-arcana-18-1788736869", name: "Minor Arcana #18" },
  },
  explosion: { mean: 0.03, fixed: 49, kept: 9 },
  car: { mean: -0.022, fixed: 4, kept: 18 },
  giraffe: { kept: 8, best: 0.045, lowestOtherBest: 0.066 },
  rain: { topZ: 4.4 },
  kept: [7, 18],
  panelPanel: 0.62,
  phrasePanel: [-0.087, 0.097],
  phrasePhrase: [0.62, 0.93],
  wrapped: { mean: 0.04, sd: 0.032, replaced: 4 },
};

const FIXED_CUT = 0.05;

function measure(s: SearchStats): Numbers | null {
  const get = (q: string) => phrase(s, q);
  const dog = get("a dog");
  const crying = get("a woman crying");
  const explosion = get("explosion");
  const car = get("a car at night");
  const giraffe = get("a giraffe");
  const rain = get("rain");
  if (!dog || !crying || !explosion || !car || !giraffe || !rain) return null;
  const name = (id: string): Named => {
    const p = s.panels.get(id);
    return { id, name: p ? `${p.title} ${formatIssue(p.issue)}` : id };
  };
  const best = (p: typeof dog) => p.cos[p.order[0]];
  const z = (p: typeof dog, rank: number) => (p.cos[p.order[rank]] - p.mean) / p.sd;
  const present = s.phrases.filter((p) => p.q !== "a giraffe");
  const dogTop5 = new Set(dog.order.slice(0, 5).map((i) => dog.ids[i]));
  return {
    panels: dog.ids.length,
    scale: s.data.scale,
    bias: s.data.bias,
    shortPadding: s.data.measured.shortPadding,
    dogPuppy: s.data.measured.dogPuppy,
    dog: {
      best: best(dog),
      mean: dog.mean,
      sd: dog.sd,
      kept: dog.kept,
      top: dog.order.slice(0, 2).map((i) => name(dog.ids[i])),
      topZ: [z(dog, 0), z(dog, 1)],
    },
    crying: { best: best(crying), top: name(crying.ids[crying.order[0]]) },
    explosion: {
      mean: explosion.mean,
      fixed: explosion.cos.filter((c) => c >= FIXED_CUT).length,
      kept: explosion.kept,
    },
    car: {
      mean: car.mean,
      fixed: car.cos.filter((c) => c >= FIXED_CUT).length,
      kept: car.kept,
    },
    giraffe: {
      kept: giraffe.kept,
      best: best(giraffe),
      lowestOtherBest: Math.min(...present.map(best)),
    },
    rain: { topZ: z(rain, 0) },
    kept: [Math.min(...present.map((p) => p.kept)), Math.max(...present.map((p) => p.kept))],
    panelPanel: s.panelPanel,
    phrasePanel: s.phrasePanel,
    phrasePhrase: s.phrasePhrase,
    wrapped: {
      mean: s.wrapped.mean,
      sd: s.wrapped.sd,
      replaced: s.wrapped.order.slice(0, 5).filter((i) => !dogTop5.has(s.wrapped.ids[i])).length,
    },
  };
}

const f = (x: number, d = 3) => (x < 0 ? "−" : "") + Math.abs(x).toFixed(d);
const PROB = (p: number) => (p < 0.01 ? p.toFixed(3) : p.toFixed(2));

function Panel({ n }: { n: Named }) {
  return <em>{n.name}</em>;
}

export function SearchExplanation({ panels }: { panels: Panel[] }) {
  const stats = useSearchStats(panels);
  const n = (stats && measure(stats)) || SNAPSHOT;
  const dogCut = n.dog.mean + MIN_Z * n.dog.sd;
  const dogProb = pairProbability(n.dog.best, n.scale, n.bias);
  const cryingProb = pairProbability(n.crying.best, n.scale, n.bias);
  const evenOdds = -n.bias / n.scale;
  const cryingDesc = n.crying.top ? DESCRIBED[n.crying.top.id] : undefined;
  const bellShare = 0.02275;

  return (
    <>
      <Section step="typing" code={SEARCH_CODE.typing}>
        <Layer>
          <p>
            Turn on visual search, type <em>a dog</em>, and the gallery shows panels with dogs in them, whether or not
            anyone tagged them. SigLIP, the <Term id="vision-language">vision-language</Term> model behind the SigLIP
            sort, reads your words and every panel's picture, and decides which panels fit what you described. While
            it's on, it replaces the word search. It runs in your own browser, and nothing you type leaves it.
          </p>
        </Layer>
        <Layer>
          <p>
            Visual search is off until you switch it on, because switching it on downloads about {DOWNLOAD_MB} MB: the
            half of SigLIP that reads text, plus the runtime that executes it. The browser caches both, so the download
            happens once per device.
          </p>
          <p>
            While it's on, it replaces the word search instead of adding to it. A panel comes back only if it shows what
            you described, and its title, artist and tags don't count. The results come in the Match sort, best match
            first. Starting a search picks that sort for you, any other sort can reorder the results, and clearing the
            search puts back the sort you had. Switch visual search off to search by words again. If the model is still loading, or can't score a phrase, the search falls back to words until it
            can.
          </p>
          <p>
            Matching meaning finds what nobody wrote down: the model places <em>a dog</em> and <em>a puppy</em> at a
            cosine of {n.dogPuppy.toFixed(3)}, so either finds much the same panels. It runs in the browser because the
            gallery is served as static files from GitHub Pages, with no server running a model behind it, and so the
            phrase is never sent anywhere.
          </p>
        </Layer>
      </Section>

      <Section step="towers" code={SEARCH_CODE.towers}>
        <Layer>
          <p>
            SigLIP has two halves. The image half turns a picture into a list of 768 numbers, read as an{" "}
            <Term id="vector">arrow</Term>. The text half does the same for a phrase. Training made the halves agree, so
            a picture and a phrase describing it get arrows pointing nearly the same way.
          </p>
          <TwoTowersDiagram />
        </Layer>
        <Layer>
          <Recap to="siglip" label="The SigLIP lesson">
            The image half is the model the SigLIP sort uses: a <Term id="transformer">transformer</Term> that reads a
            panel squashed to 224 × 224 pixels as a grid of 16-pixel <Term id="patch">patches</Term>, and{" "}
            <Term id="pooling">pools</Term> them into one arrow of 768 numbers.
          </Recap>
          <p>
            The text half is a transformer of the same size: twelve <Term id="layer">layers</Term>, 768 numbers wide. It
            reads up to 64 pieces of a phrase and takes its summary from the last of its 64 slots, which a final step
            maps to 768 numbers, the same length as a picture's arrow.
          </p>
          <TwoTowersDiagram />
          <p>
            The two halves run at different times and places. When a panel is added, a GitHub Actions job runs the image
            half on it and writes the arrow to <Mono>embeddings.json</Mono>, which now holds {n.panels} panels. The
            SigLIP sort and the similarity graph already use that file, and visual search reuses it, so the browser only
            ever runs the text half.
          </p>
          <p>
            The halves never look at each other until the very end, when their arrows are compared. A model built this
            way is a{" "}
            <Term id="dual-encoder" first>
              dual encoder
            </Term>
            , and the separation is what lets the work be split: panel arrows are computed once, ahead of time, and a
            phrase's arrow is computed alone, with no picture present. The split also fits how often each side
            changes: panel arrows only when a panel is added, a phrase's arrow with every pause in typing.
          </p>
          <p>
            The alternative reads a picture and a phrase together and outputs one score for the pair. It can weigh the
            words against particular parts of the picture and usually ranks better, but it has to run once per panel
            for every search: {n.panels} full runs instead of one. A dual encoder pays nothing per panel at search time
            beyond comparing two lists of numbers.
          </p>
        </Layer>
      </Section>

      <Section step="training">
        <Layer>
          <p>
            Google trained SigLIP on billions of web images, each paired with the short text a web page gave it. Shown a
            batch of pictures and their captions, the model checked every picture against every caption, and was nudged
            so true pairs pointed closer and wrong pairings further apart. Nobody labeled anything by hand.
          </p>
          <PairGridFigure data={stats?.data} />
        </Layer>
        <Layer>
          <p>
            Training works on a batch of pairs at a time, tens of thousands of pictures and their captions. Both halves
            turn their inputs into arrows, and every picture's arrow is compared with every caption's, which fills a
            grid like the one below with <Term id="cosine">cosines</Term>. Pulling true pairs together and pushing the
            rest apart is <Term id="contrastive">contrastive learning</Term>.
          </p>
          <p>
            Each square is turned into a yes-or-no guess. The cosine is multiplied by a scale <Mono>t</Mono>, a bias{" "}
            <Mono>b</Mono> is added, and the{" "}
            <Term id="sigmoid" first>
              sigmoid
            </Term>{" "}
            squeezes the result into a probability: the model's guess that this picture and this caption belong
            together. The answer is yes on the diagonal and no everywhere else, and each wrong guess adjusts both halves
            a little. Over billions of pairs, the arrows for pictures of dogs and for captions about dogs end up
            pointing the same way. <Mono>t</Mono> and <Mono>b</Mono> are learned with everything else; the checkpoint
            the gallery uses ended at <Mono>t</Mono> = {n.scale.toFixed(2)} and <Mono>b</Mono> = {f(n.bias, 2)}.
          </p>
          <CodeBlock>{`P(match) = sigmoid(t × cosine + b)`}</CodeBlock>
          <PairGridFigure data={stats?.data} />
          <p>
            <Term id="clip">CLIP</Term>, the model SigLIP refines, asks a different question of the same grid. For each
            picture it asks which one of the batch's captions is its own: one guess spread across the row, adding up to
            1. It asks the same down each column. Every square's loss then depends on the rest of its row, so the whole grid has to
            be gathered in one place. SigLIP's squares each stand alone, so a batch can be split across many chips
            without gathering it. The SigLIP paper found the sigmoid clearly better at smaller batches and level with
            CLIP's way at large ones, with gains flattening out around 32,000 pairs a batch.
          </p>
          <p>
            The bias matters because almost every square is a no: in a batch of n pairs, n − 1 of each row's n squares
            are wrong pairings. Training started <Mono>b</Mono> at −10, so the first guess everywhere was already no and
            the early updates weren't a flood of corrections toward it.
          </p>
        </Layer>
      </Section>

      <Section step="phrase" code={SEARCH_CODE.phrase}>
        <Layer>
          <p>
            When you search, the browser lowercases your phrase, strips punctuation and cuts it into{" "}
            <Term id="word-piece">word pieces</Term> the text half knows. The text half reads those pieces and returns
            768 numbers, <Term id="normalization">scaled</Term> so the arrow has length 1 like every panel's, which
            leaves only its direction to compare.
          </p>
          <TokensFigure data={stats?.data} />
        </Layer>
        <Layer>
          <p>
            The cleanup is <Mono>normalizeQuery</Mono>: lowercase, remove punctuation, collapse runs of spaces. The
            tokenizer then splits the result into{" "}
            <Term id="word-piece" first>
              word pieces
            </Term>{" "}
            from a vocabulary of 32,000. Common words are single pieces, and a leading ▁ marks a piece that starts a new
            word. An end marker, <Mono>&lt;/s&gt;</Mono>, fills the slots after the last piece, up to 64.
          </p>
          <TokensFigure data={stats?.data} />
          <p>
            The cleanup copies something the original Python tokenizer does on its own. SigLIP was trained on text
            lowercased and stripped of punctuation, and the Python tokenizer does both before splitting;
            transformers.js, which runs the model in the browser, does neither. Without <Mono>normalizeQuery</Mono>,{" "}
            <em>A Dog</em> and <em>a dog</em> would become different pieces and land in different places. With it, they
            give the same pieces and the same arrow.
          </p>
          <p>
            Filling all 64 slots matters because the text half takes its summary from the last one. In training every
            phrase was padded to 64, so that slot always held an end marker that had taken in the whole phrase through
            the twelve layers. Padding a phrase only to its own length moves the summary to a different slot, and the
            model returns something else: the arrow for <em>a dog</em> padded short sits at a cosine of{" "}
            {n.shortPadding.toFixed(2)} to the right one, far enough to reshuffle the results.
          </p>
          <p>
            All of this runs in a Web Worker, a background thread, so typing never stalls. The model runs on the
            graphics card through WebGPU when the card supports 16-bit math, taking tens of milliseconds a phrase, and
            otherwise on the processor through WebAssembly, taking a few hundred. The 768 numbers that come out are
            divided by the arrow's length, so it has length exactly 1. Right after loading, the worker runs one
            throwaway phrase, so the first real search doesn't pay the setup cost.
          </p>
          <p>
            The version in the browser stores its weights in 4 bits and computes in 16-bit numbers, a{" "}
            <Term id="quantization" first>
              quantized
            </Term>{" "}
            export called q4f16 that brings the model to 99 MB. On 30 test phrases its arrows kept a mean cosine of
            0.994 with the full-precision model's, and 9.3 of each phrase's top ten panels. The 8-bit export was bigger,
            111 MB, and did worse, 0.967 and 8.5 of ten.
          </p>
        </Layer>
      </Section>

      <Section step="angle" code={SEARCH_CODE.angle}>
        <Layer>
          <p>
            Each panel's score is the <Term id="cosine">cosine</Term> of the angle between its arrow and your phrase's:
            1 when they point the same way, 0 at right angles. With both arrows at length 1, that's the{" "}
            <Term id="dot-product">dot product</Term>, the two lists multiplied number by number and added up, which
            takes a fraction of a millisecond for the whole gallery.
          </p>
        </Layer>
        <Layer>
          <Recap to="vectors" step="dot" label="The Vectors lesson">
            The dot product of two arrows equals their lengths multiplied together, times the cosine of the angle
            between them. With both lengths at 1, the dot product is the cosine.
          </Recap>
          <p>
            For one search that's {n.panels} panels × 768 numbers, about {Math.round((n.panels * 768) / 1000)},000
            multiplications and additions, done in plain JavaScript on the page. The panels' arrows come from the same{" "}
            <Mono>embeddings.json</Mono> the SigLIP sort loads, so a page that has already sorted by SigLIP doesn't
            fetch it again.
          </p>
          <p>
            Only direction counts because only direction was trained: SigLIP scales both arrows to length 1 before
            comparing them in training, so length carries nothing it was asked to learn. For arrows of length 1, the
            straight-line distance between their tips and their cosine always agree on the order, since the squared
            distance is 2 − 2 × cosine. Ranking by closest and by most aligned give the same list, and the cosine is the
            cheaper of the two.
          </p>
        </Layer>
      </Section>

      <Section step="gap">
        <Layer>
          <p>
            The scores come out surprisingly small. For <em>a dog</em>, the best panel scores {f(n.dog.best)} and the
            gallery's average is {f(n.dog.mean)}. Picture arrows and phrase arrows sit in two separate regions, so no
            phrase points close to any panel. What survives is the order: panels that show a dog still score a little
            higher than the rest.
          </p>
          <GapFigure stats={stats} />
        </Layer>
        <Layer>
          <p>
            For <em>a dog</em>, the best panel scores {f(n.dog.best)} and the gallery's average is {f(n.dog.mean)}. Two
            panels typically sit at a cosine of {n.panelPanel.toFixed(2)} to each other, and pairs of example phrases
            between {n.phrasePhrase[0].toFixed(2)} and {n.phrasePhrase[1].toFixed(2)}. Between a phrase and a panel,
            across every example phrase and every panel, the cosine stays between {f(n.phrasePanel[0], 2)} and{" "}
            {f(n.phrasePanel[1], 2)}. Each half packs its own arrows close together, and the two packs point different
            ways.
          </p>
          <GapFigure stats={stats} />
          <p>
            The model's own yes-or-no answer agrees that nothing here is a confident match. The training formula turns
            the best <em>a dog</em> score into a probability of {PROB(dogProb)}, and the best <em>a woman crying</em>{" "}
            score, {f(n.crying.best)}, into {PROB(cryingProb)}. Even odds would take a cosine of{" "}
            {n.bias < 0 ? `${Math.abs(n.bias).toFixed(2)} ÷ ${n.scale.toFixed(2)}` : "−b ÷ t"} ≈ {evenOdds.toFixed(2)}.
            Neither the raw cosine nor the probability makes a usable cut-off; the order of panels for a phrase is what
            carries the meaning.
          </p>
          <p>
            The separation is called the{" "}
            <Term id="modality-gap" first>
              modality gap
            </Term>
            . A freshly started network already squeezes all its outputs into a narrow cone, and the image half's cone
            and the text half's point different ways. Training mostly rotates arrows within those cones and leaves the
            gap in place, because closing it isn't needed to get the yes-or-no questions right. The scale shows why:{" "}
            {n.scale.toFixed(0)} × 0.06 ≈ {(n.scale * 0.06).toFixed(0)}, so a difference of 0.06 in cosine is enough to
            move a probability from about 0.001 to about 0.5 (the sigmoid of −{(n.scale * 0.06).toFixed(0)} is about
            0.001, and of 0 exactly 0.5). The model learned to tell matches from mismatches by hundredths of cosine, all
            inside the gap. Comics may widen it: SigLIP learned mostly from photographs, so a drawn panel likely sits
            further from any caption than a photo would.
          </p>
        </Layer>
      </Section>

      <Section step="cutoff" code={SEARCH_CODE.cutoff}>
        <Layer>
          <p>
            So each search compares every panel with the rest. It finds the gallery's average score for your phrase and
            the usual <Term id="standard-deviation">spread</Term> around it, then keeps panels at least{" "}
            {MIN_Z === 2 ? "two" : MIN_Z} spreads above. The best {MIN_HITS === 3 ? "three" : MIN_HITS} always come
            back. On this gallery that keeps {n.kept[0]} to {n.kept[1]} panels for the example phrases, best first.
          </p>
          <CutoffFigure stats={stats} />
        </Layer>
        <Layer>
          <p>
            For each panel, the search subtracts the phrase's average score and divides by the{" "}
            <Term id="standard-deviation" first>
              standard deviation
            </Term>
            , the usual spread around that average. The result is a{" "}
            <Term id="z-score" first>
              z-score
            </Term>
            : how many spreads above average the panel sits. For <em>a dog</em>, the average is {f(n.dog.mean)} and the
            spread {f(n.dog.sd)}, so {MIN_Z} spreads up is a cosine of {f(dogCut)}, and {n.dog.kept} panels clear it.
            The first is <Panel n={n.dog.top[0]} />
            {DESCRIBED[n.dog.top[0].id] ? `, ${DESCRIBED[n.dog.top[0].id]}` : ""}, at {n.dog.topZ[0].toFixed(1)}{" "}
            spreads. The second is <Panel n={n.dog.top[1]} />
            {DESCRIBED[n.dog.top[1].id] ? `, ${DESCRIBED[n.dog.top[1].id]}` : ""}, at {n.dog.topZ[1].toFixed(1)}.
          </p>
          <CutoffFigure stats={stats} />
          <p>
            Every phrase gets its own cut-off this way. <em>Explosion</em> averages {f(n.explosion.mean)} across the
            gallery and <em>a car at night</em> averages {f(n.car.mean)}, so one fixed cut-off of {FIXED_CUT} would keep{" "}
            {n.explosion.fixed} panels for the first and {n.car.fixed} for the second. The z-score cut-off keeps{" "}
            {n.explosion.kept} and {n.car.kept}. Matches are listed by z-score, highest first, and <Mono>MIN_Z</Mono>{" "}
            and <Mono>MIN_HITS</Mono> in <Mono>scoring.ts</Mono> set the cut-off and the guaranteed minimum.
          </p>
          <p>
            Wrapping the phrase as <em>a comic panel of a dog</em> was tried and dropped. Every panel matches the
            &ldquo;comic panel&rdquo; part, which lifts the phrase's average from {f(n.dog.mean)} to {f(n.wrapped.mean)}
            , widens the spread from {f(n.dog.sd)} to {f(n.wrapped.sd)}, and changes {n.wrapped.replaced} of the top
            five panels.
          </p>
          <p>
            The z-score removes the two things that vary from phrase to phrase and mean nothing: where the phrase's
            arrow happens to sit relative to the cloud of panels, which shifts every score together, and how widely the
            panels spread around it. If a phrase's scores formed a bell curve, about 2.3% of panels would sit {MIN_Z} or
            more spreads up, {(n.panels * bellShare).toFixed(1)} of {n.panels}. Real phrases add bumps: one that fits a
            whole series, like <em>rain</em> and Jeff Lemire's watercolors, has a longer top end, its best panel{" "}
            {n.rain.topZ.toFixed(1)} spreads up.
          </p>
          <p>
            The cost is that the cut-off is relative. Something the gallery doesn't show still has a top 2%:{" "}
            <em>a giraffe</em> returns {n.giraffe.kept} panels, though its best score, {f(n.giraffe.best)}, is below the
            best of every other example phrase (the lowest of those is {f(n.giraffe.lowestOtherBest)}). The search has
            no way to say that nothing matches.
          </p>
        </Layer>
      </Section>

      <Section step="limits">
        <Layer>
          <p>
            SigLIP learned mostly from photos and their captions, looking at each as a 224-pixel square. It's good at subjects,
            settings and moods, and weak at small details, lettering and anything captions rarely name.
            {cryingDesc ? (
              <>
                {" "}
                For <em>a woman crying</em>, its first pick is {cryingDesc}.
              </>
            ) : (
              " Its first picks are often near misses that share a phrase's mood more than its details."
            )}{" "}
            Its results are suggestions ranked by resemblance.
          </p>
        </Layer>
        <Layer>
          <p>
            Several limits come straight from the steps above. Every panel is squashed into a 224-pixel square before
            the image half sees it, so a wide panel 1,280 pixels across loses most of its linework and is stretched out
            of shape. Phrases longer than 64 word pieces, about 50 words, are cut off at the end. The model was trained
            on English captions. A panel added since the arrows were last computed has none yet, and can't match until
            the next run.
          </p>
          <p>
            Its mistakes tend to be near misses. For <em>a dog</em>, the first pick is <Panel n={n.dog.top[0]} />
            {DESCRIBED[n.dog.top[0].id] ? `, ${DESCRIBED[n.dog.top[0].id]}` : ""}.
            {cryingDesc && n.crying.top ? (
              <>
                {" "}
                For <em>a woman crying</em> it's <Panel n={n.crying.top} />, {cryingDesc}.
              </>
            ) : null}{" "}
            Each gets the broad strokes of the phrase and misses the detail that decides it.
          </p>
          <p>
            A dual encoder squeezes a whole picture into one arrow before it knows what will be asked, so the arrow
            keeps what web captions tended to mention: the main subject, the setting, the mood, the colors. Details no
            caption names, a particular character or a small object in a corner, leave little trace. Comics are also
            outside what SigLIP saw most. Its sense of <em>crying</em> or <em>rain</em> comes mostly from how those
            look in photos, so ink, flat color and exaggerated faces are matched by resemblance to photographs. That works for a
            dog or a city skyline and wobbles for anything comics draw in their own shorthand.
          </p>
        </Layer>
      </Section>
    </>
  );
}
