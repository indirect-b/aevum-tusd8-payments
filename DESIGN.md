# DESIGN.md — Agent Allowance Wallet (from-scratch rebuild, v3.1; dolly reworked in v3.2; claims + header fixed in v3.3; scroll smoothness fixed in v3.4; ThreeMoves stepper + real scroll-lag fix in v3.5; ThreeMoves scroll REWRITTEN + light mode in v3.5.1)

> Supersedes the previous DESIGN.md (warm paper + teal, and the rejected
> poster/rings hero). v3.1 adds the ch. 3 & 5 techniques (below). **v3.2
> (29 Nov 2026): the dolly is reworked after the user's live feedback
> ("the scroll isn't engaging") — 300vh → 200vh pin, staged beats,
> Permit visible from the start, headline transformation, inversion
> during the dolly. v3.3 (29 Nov 2026, same day): the PermitClaims
> headline overlap is fixed (side-by-side on desktop, Sakharov dim on
> mobile) and the mobile header crowding is fixed — both after the user's
> live screenshots. v3.2 + v3.3 deploy TOGETHER in one combined deploy;
> the tarball already contains both.** This document is the authority for
> the rebuild.
> Method: awwwards (authority). All other skills support it; when they
> disagree with awwwards, awwwards wins. No awwwards script was run; the
> method is the text of SKILL.md and its references.

---

## v3.5.1 — Three moves scroll REWRITTEN + light mode + waves fix (29 Nov 2026)

**Why a rewrite, not a patch.** The user tested v3.5 in his real browser
and sent a screenshot: steps 01 and 02 visible at the same time, their
texts overlapping. His diagnosis was exact: "حالت عادی همه چی درسته ولی
اروم اسکورول میکنی زشت میشه" — at rest everything is fine, but a SLOW
scroll is ugly. The bug lived in the TRANSITION: v3.5's enter/exit
windows overlapped at the segment boundary (the outgoing step was still
fading out while the incoming step was already fading in, in the same
box), so a slow scroll lingered in the zone where both texts were
partially visible and collided. He then escalated: rewrite this section's
scroll from scratch with all the skills so it looks EXCELLENT ("عالی").
Scope: ONLY the Three moves section's scroll — the rest of the site
(hero, PermitClaims, Verify, About, FAQ, footer) is untouched.

**Concept card — "the ledger turns its pages" (awwwards priority).**
The budget card is a fixed ledger; the three moves pass beside it like
entries being written in, one at a time. The card never moves; the story
does. Motion verb: "rise and settle" — a step rises from below, settles,
holds, then rises away. One ease family (the site's --ease-soft),
transform/opacity only. Every static frame is a poster: the card fixed
on the left, one step beside it with its round amber seal and giant
ghost numeral, the caption in sync.

**The scroll choreography (the rewrite).** Sequential handoff, not a
crossfade. Each step owns one third of the 300vh pin and moves through
four beats — ENTER (0.20 of its segment, rising from below, y +48px →
0), HOLD (to 0.50, fully visible, long enough to read the description),
EXIT (0.50–0.80, rising away, y 0 → -48px, opacity 1 → 0), GONE (0.80
onward, opacity 0 + visibility hidden). The NEXT step's enter starts
exactly where the previous step's exit ends (0.80) — so at NO scroll
position, fast or slow, are two steps' texts ever visible at once. The
instant where both are at 0 is the beat between moves — rhythm, not a
dead gap. One driver: the same scroll progress drives the step, the
card's caption and the figure's rows, so they always agree. The caption
is three stacked layers (one per step) crossfaded in sync with the steps
(same opacity curve, half the rise) — the old version swapped the
caption text instantly via React state mid-transition, which is what
looked ugly while scrolling (his second screenshot). Each figure row's
brightness follows its step's opacity (0.45 dim → 1.00 lit), so the
highlight travels with the step instead of flipping. The giant ghost
numeral rides inside its step (same opacity), so only one numeral is
ever visible. The step icons are round seals (circular, amber on
amber-tint, hairline amber ring) — the site's rule is "round seals and
controls only", and the user asked for the icons to be round FIRST.
Reduced motion: a normal static list (first caption static, nothing
hidden).

**Light mode (site-wide, separate addition).** Exactly the same palette,
only black and white swapped: background #EDEDE6 (was #0B0B0C), text
#0B0B0C (was #EDEDE6), accent #E8A33D UNCHANGED. Amber TEXT on light
uses the darker amber #8a5a12 (--accent-foreground) because #E8A33D on
paper is only ~1.9:1 — the same rule the .light-zone already uses.
Dark is the default; light is the added option. Theme toggle in the
header next to the sound toggle (round, icon-only, Sun/Moon), working
on desktop AND mobile, remembered in localStorage (`aaw-theme`).
The dolly's inversion flips with the theme: in light mode the hero
starts on paper and the camera descends INTO the dark vault (the
inversion panel and the arrival field become dark). The switch is a
circular reveal: a small circle starts at the centre of the screen and
grows to cover the viewport — inside the circle is the new theme,
outside is still the old one (View Transitions API, 700ms, the site's
ease-in-out; instant swap without support or under reduced motion).

**Waves during loading (the fix).** The user reported the ocean waves
did not play during loading. Traced, not guessed: the audio module was
correct in structure (enable() on mount, gesture retry armed, gain
following the loader's progress) — but the browser blocks audio before
a user gesture, and the user just watches the loader without clicking,
so the waves' 1.1–2.6s window passed with the context suspended, and
crossfadeToBed() then stopped the wave nodes. The fix: the gesture
listeners are now PERSISTENT until the context is actually running
(the old once-listeners could lose the retry if the first resume
failed), so the waves start the INSTANT the first gesture lands — even
mid-loading, with the gain following the real progress. An explicit mute
now disarms the listeners (a mute must never be undone by a later
gesture). The motif scheduler is guarded against double-scheduling.
Honest limit: no code can play sound before the first gesture — that is
the browser's autoplay policy, not a bug. A debug handle
(`window.__aawAudio()`, dev only) reports the context state and bus
gains so the path is verifiable.

**Audio must start ON LOAD (the follow-up fix, same deploy).** The
user tested and reported NO sound at all — not the waves, not the bed
— even after clicking and scrolling. His diagnostic was exact: the
site opens, he mutes once, plays again, and THEN the sound starts.
Root cause, in `enable()`: the old code awaited `resume()` FIRST and
only then armed the gesture retry and set the gains. If that resume()
promise hung (autoplay blocked), the listeners were NEVER armed — no
click could start the sound — and the master gain stayed 0, so even a
later resume was silent. Only the mute toggle (which calls enable()
synchronously inside a click handler, where resume() succeeds) ever
started it. The fix reorders enable(): (1) set the gains NOW,
regardless of state — they are just numbers and take effect the moment
the context runs; (2) arm the gesture retry (pointerdown / keydown /
touchstart / wheel — scrolling is a first interaction too) AND a
visibility/focus retry FIRST, before any await; (3) attempt resume()
on load (the browser's Media Engagement Index may allow it — do not
assume it is blocked). The sound is ON by default and must play from
the moment the site opens whenever the browser allows it; the mute
button is for turning it OFF, not the only way to turn it ON. The
debug handle is now attached in production too (read-only), so the
start-on-load path is verifiable in the build the user runs.

**Mute button (the follow-up fix, same deploy).** The user reported
the sound now plays on open ("عالییییی") but the mute button does not
work. Traced with a headless diagnostic (real trusted clicks on the
toggle, reading the AudioContext state and gains): pressing mute set
`enabled=false` and the button showed "Off", but the context stayed
`running` and the master gain sat at 0.025 (half volume) — the sound
kept playing. Root cause, a race: a `pointerdown` fires BEFORE the
`click` on the button, so the gesture retry's `tryStart()` was already
awaiting `resume()` when the mute ran; after the resume resolved,
`tryStart()` set the gains back to "on", undoing the mute. The fix
is twofold: (1) `tryStart()` re-checks `enabled` AFTER the resume
await — if the user muted while it was pending, it aborts and sets
nothing, so a stale start can never undo a mute; (2) the audio
functions moved OUT of the `setSoundOn` updater (an updater must be
pure) — the effect on `soundOn` is now the single place that syncs
the audio module to the state (`soundOn` → enable, `!soundOn` →
disable), and the toggle only flips the state. Verified: mute →
context `suspended`, master gain exactly 0, both toggles show "Off";
unmute → context `running`, master gain ramping to 0.05, both show
"On" — header toggle and rail toggle, in sync. Also fixed: the
ThemeToggle button was missing its `theme-toggle` class, so the QA
could not select it (the toggle itself worked; the class is now
present, 36×36px, border-radius 9999px).

## v3.5 — "Three moves." stepper + the REAL scroll-lag fix (29 Nov 2026)

**The user's idea (his exact words).** In the "Three moves." section the
LEFT card ("How a budget moves" — Vault holds 2.00 / Cap 1.00 / Remaining
0.50 / "Cap set: 1.00 tUSD8 / Expires in 1 day") stays FIXED while
scrolling. The 1-2-3 steps (01 Deposit, 02 Grant, 03 Spend) appear IN
ORDER beside the card as you scroll: show 1; scroll → 2 appears and 1
goes UP and HIDES; scroll → 3 appears and 2 goes up and hides. Only ONE
step visible at a time beside the fixed card. Scroll-driven (not autoplay,
not click). Mobile: same behaviour, card sticky on top, steps one at a
time below it.

**Implementation (`ThreeMoves.tsx` + `index.css`, `html.motion` only).**
The section is a 300vh pin with a sticky 100vh stage: the card column is
a sticky left column (fixed inside the stage), the steps are absolutely
positioned in the right column and driven by one rAF scroll handler.
Geometry is cached at mount/resize/load; the handler reads only
`window.scrollY`. Each step has an enter (25%) / hold (50%) / exit (25%)
window with overlap at the boundaries, so the incoming step is already
fading in as the outgoing one slides up and fades out — the exit goes UP
(`translateY(-48px)` + opacity 0), exactly as the user described. The
last step holds to the end of the pin. The active step (most visible)
drives the figure caption under the card. Reduced motion: a normal static
list (no pin, no scroll handler). Smoothness rules: transform/opacity
ONLY, no layout reads in the handler, no backdrop-filter, no animated
text-shadow, no font-width animation, no clip-path animation.

**The REAL scroll-lag fix (v3.4's 6 fixes were not enough — the user
tested in his real browser: "نه نرم تر نشدع").** The v3.4 fixes removed
the PAINT causes, but the bottleneck was the COMPOSITOR: too many large
layers + one missed backdrop-filter, on a weak GPU (Intel HD 5500).
What the code actually showed (not the theory): audio costs nothing
when sound is off (early return + 90ms throttle); there is NO live-data
polling (no `setInterval` — the balance loads once + on demand); the
scroll handlers read only `window.scrollY`. The real costs were:
1. **The side rail still had `backdrop-filter: blur(8px)`** — v3.4 fixed
   the top bar but MISSED the rail. The rail is fixed over the scrolling
   content, so the browser re-blurred everything beneath it on every
   scroll frame. Removed; the rail is now solid `#0b0b0c` (it was already
   0.72 opaque — visually identical).
2. **Headline scale 1→1.7** rasterized the huge headline at ~2.9x the
   pixels on every scroll frame. Now 1→1.3 (~1.7x the pixels). The
   camera still passes the headline — it grows, slides overhead, fades.
3. **Ghost VAULT scale 1→1.6** → 1→1.25 (decorative, 0.07 opacity).
4. **Breath glow (52rem gradient) scaled 0.96→1.04 every breath frame**,
   forcing a re-rasterize of the huge layer for a 4% growth nobody can
   see. Now opacity-only; the glow still breathes through its opacity.
The design is intact: staged beats, the Permit turn, the inversion all
stay. **Honest note:** headless FPS cannot verify this (software
rendering — 7.5 vs 10.6, both terrible). The fixes are well-understood
weak-GPU wins (fewer/cheaper composited layers, no per-frame blur), but
the final verdict is the user's own feeling in his real browser. The
production-build question (dev server vs `vite preview`) is still open:
dev React + unminified modules cost parse time and memory, but after
load the scroll handlers are identical — the compositor fixes above are
the likelier cause. The site still runs on the dev server in this
deploy; switching to the production build is a follow-up decision, not
assumed here.

**The sound — the user's exact spec (replaces the earlier generic
"make the music cooler" note; he called the old bed weak: "این خیلی
داغونه چی بود اینی ک گذاشتی").**
1. **LOADING — ocean waves.** While the site loads, an ocean-wave sound
   (procedural Web Audio, NO external file): filtered white noise through
   a low-pass filter, swelled by a slow 0.1 Hz LFO that drives BOTH the
   gain and the filter frequency (the wave rolls in bright and loud,
   recedes dark and quiet) plus a faint high "spray" band riding the same
   swell. **The volume ramps with the loader's REAL progress** (the
   Loader reports 0–100 on every tick via a new `onProgress` prop;
   `setLoadProgress(p)` sets the wave bus gain): 0% = quiet, 100% = full.
2. **INSIDE — instrumental, matching the look.** Once loaded,
   `crossfadeToBed()` fades the waves out and the ambient bed in over
   ~2s, then stops the wave nodes. The bed is instrumental (NO vocals),
   dark/slow/atmospheric, 100% compatible with near-black + one amber
   accent ("the vault breathes"): deep 55 Hz drone under the 110 Hz
   root, root + fifth + octave shimmer through a breath-driven low-pass
   filter, a slow sparse A-minor pentatonic motif (one note every 5–8s,
   A4–C5–E5–D5–G4, fundamental + quiet octave harmonic), and two-band
   "air" texture (800 Hz + 2.6 kHz shimmer, low band wandering via a
   0.03 Hz LFO). It is there to make the site feel ALIVE.
3. **Sound ON by default, with a mute button.** This REVERSES the old
   "off by default" design. `soundOn` defaults to true; only an explicit
   stored "off" mutes it. The toggle (top bar + rail) is the mute button
   and stays clearly visible. **Autoplay policy:** the audio module
   attempts to start on load and, if the browser blocks it, retries on
   the FIRST user interaction (click/tap/key) — no blocking "click to
   enter" gate, and never silent forever. If the first interaction comes
   after loading, the bed starts directly (no waves — they are over).
4. **Do not hurt the scroll.** Fixed oscillator/noise graph built once;
   `setBreath` throttled to 90ms, `setLoadProgress` to 100ms, both no-op
   when sound is off; the motif runs on ONE `setTimeout`, never a rAF
   loop; when sound is off the AudioContext is suspended (nothing runs);
   wave nodes stop after the crossfade. The lag fix stays the priority.
**Sound-toggle icon fix:** the equaliser mark showed "..." — when OFF
all three bars were the same short height (30%), so they read as three
dots. The bars now have distinct static heights when off (35% / 100% /
60%) and are 3px wide, so it reads as an equaliser; when ON they animate
as before.

---

## Phase 0 — Brief

**Subject.** Agent Allowance Wallet — a contract on the Aevum testnet
(chain 44005) that gives an agent a budget instead of a key. The owner
deposits tUSD8, grants an agent a spending cap with an expiry, the agent
spends inside that cap, the owner can revoke instantly or withdraw.

**Audience.** The judges of the Aevum Builder Challenge #1 (and anyone who
opens the demo link). They judge on a live demo, the code, and the story.
They have seen the other submissions.

**Job.** Present the project, prove it works live (real contract, real
balance, real hashes), and make the judges remember it. The site is the
project's face; the app dashboard is the working tool.

**Constraints (hard).**
- Real data only. Vault balance is live (currently 0.00 tUSD8, no deposit
  yet). Contract `0x25D46883B12b9dA90EB9BADcF3C2baE0249F841a`,
  deploy tx `0x7e9268337f677c92b222b868cf69fe29673ab7de6065efc7038d2fff89f3a6cd`,
  block 4413447, deployed 29 Nov 2026, owner/deployer
  `0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34` (shown, never a perpetual
  "Loading…"). tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals.
  54/54 Foundry tests. Smoke-test rows stay honestly "Awaiting".
- Copy is human: direct, confident, concrete, real numbers and addresses.
  No clichés (revolutionary, seamless, empower, cutting-edge, leverage),
  no mention of how the site was built. No age, no school, no location, no personal
  details on About.
- Dashboard stays fully functional: same features, same contract calls.
  Do not touch `frontend/.env` or contract addresses. No GitHub commit/push.
- Stack: Vite + React + TS + Tailwind v4 + shadcn. No new framework, no new
  packages. Prefer CSS + existing motion. No GSAP/Lenis (not installed).
- The site must be fully usable and impressive with sound OFF. Sound is an
  enhancement, off by default, started only by a user gesture.

**What the user asked for (his words).** Rewrite the whole UI from scratch
with all the skills, especially awwwards, into something that really makes a
person say WOW. Let the skill decide the colors. The site should be ALIVE
and its MUSIC should be alive too.

---

## Phase 1 — Concept Card

### The three concepts

#### A. "The vault breathes" — process metaphor (how it works)

- **Idea.** The site IS a vault that breathes. A vault is a closed, dark,
  heavy room; the only light inside is the breath. Deposit is an inhale
  (the vault fills). The allowance is the breath held (the budget is alive,
  ticking down). Spend is an exhale (the budget leaves a little at a time).
  Revoke is the breath stopping. One slow 8-second cycle — inhale 4s,
  exhale 4s — drives everything: the glow behind the Permit, the width of
  the display type, the ambient tones.
- **Anchor.** The allowance itself is a living budget: it depletes as the
  agent spends, and the remaining amount is the vault's remaining breath.
  The vault balance is the lungs.
- **Decisions it drives.**
  1. Palette: dark ground (the vault interior) + one warm light (amber,
     the light inside) — the breath made visible.
  2. Type: Archivo variable width — the headline literally breathes
     (`wdth` 100 → 118 with the breath cycle).
  3. Motion verb: *breathe* — one 8s cycle driving glow, type width,
     Permit lift, and the audio bed.
  4. Layout: the hero is a poster statement + the Permit as the vault's
     heartbeat (a card that pulses); the three moves are a journey, not
     three equal cards.
  5. Audio: the music IS the breath — a procedural ambient bed whose swell
     follows the same 8s cycle; a soft chord when the Permit reveals; a
     chime when the vault balance updates.
  6. Loader: the vault waking — a slow inhale (counter + breath bar).
  7. Transitions: the curtain is the vault door closing and opening.
- **Signature moment.** The Permit is the vault's heartbeat. Its glow, the
  display type's width, and the music all breathe in the same rhythm. When
  the Permit reveals, a soft chord blooms. The whole page inhales and
  exhales as one.
- **Scores (O / F / Fe / P): 4 / 5 / 4 / 2. Total 11.**

#### B. "The chain is a chain of blocks" — material of the profession

- **Idea.** The site is built from blocks, like the chain. Every section is
  a block; each links to the next; the deploy block (4413447) is the first
  block; hashes are the texture. As you scroll, blocks lock into place with
  a click.
- **Anchor.** The product lives on-chain; every fact is a block (deploy
  block, tx hash, chain 44005).
- **Decisions it drives.** 12-col grid of blocks with visible links; mono
  type as texture; motion verb *lock* (sections click in on scroll);
  signature: the deploy block clicking in with its real hash.
- **Why it loses.** The swap test fails: put any other blockchain product in
  the sentence and it still works. Every crypto site does blocks. It is a
  style, not a concept for this product.
- **Scores (O / F / Fe / P): 2 / 4 / 5 / 4. Total 7.**

#### C. "Aevum time" — name / etymology

- **Idea.** "Aevum" is Latin for the time of angels — between time and
  eternity. The site is aevum: time that does not pass, only counts down.
  The allowance expiry is a countdown in aevum-time. The site is a
  monumental clock; every section is a moment; the expiry is the ticking
  dial.
- **Anchor.** The chain's name (Aevum) + the allowance expiry (the
  product's time-bound rule).
- **Decisions it drives.** Vertical timeline / clock-face layout; huge
  tabular numerals; motion verb *tick*; signature: the expiry as a
  monumental countdown dial.
- **Why it loses.** The countdown is per-allowance, not a single global
  clock, so the metaphor strains when there is no live allowance. A
  countdown is also a timer cliché, and a convincing monumental clock is
  hard in CSS alone.
- **Scores (O / F / Fe / P): 5 / 3 / 3 / 1. Total 10.**

### The pick

**A — "The vault breathes."** Best total (11) and the strongest fit (5):
the product IS a vault plus a living budget, and the breath maps 1:1 to
deposit / grant / spend / revoke. It also carries the user's newest ask
(living music) inside the concept itself, instead of bolting sound on.

**Stolen from C (a detail, never the main structure).** The expiry as a
ticking element: a live "expires in …" readout on the allowance rows and a
small ticking line in the footer ("time on Aevum"). Stolen from B (a
detail): the deploy block number kept as a "block" label in the Run Sheet.

**Genericness test.** A generic model asked for a "dark fintech vault site"
would land on a glowing vault card over a gradient, a hero with three
feature cards, and an acid-green accent. This design does none of those:
the breath is one driver (type width + glow + audio in a single rhythm),
the hero is a poster statement, the moves are a journey, the accent is a
single warm amber that means "alive". If a generic prompt would land here,
the concept fails; it would not.

**The concept survives to the footer.** The background glow breathes on
every page. The Run Sheet's Live dot breathes. The dashboard's vault
balance breathes (tweened number + glow). The loader is an inhale. The
curtain is the vault door. The footer ticks. It is not a hero effect.

---

## Phase 2 — Art direction system

### Palette (from the concept's world: the vault interior + the light inside)

| Role | Value | Meaning |
|---|---|---|
| Ground | `#0B0B0C` | The vault interior. Near-black, neutral — NOT green, NOT blue. |
| Surface | `#141415` | Cards and panels — one step above the ground. |
| Surface 2 | `#1B1B1D` | Inputs, raised elements. |
| Ink | `#EDEDE6` | Off-white, warm — the paper of the Permit. |
| Muted | `#9C9C94` | Secondary text. ~7:1 on ground — passes AA. |
| Line | `rgb(237 237 230 / 0.14)` | Hairlines. |
| Accent | `#E8A33D` | Vault amber — the light inside the vault, the breath made visible. |
| Curtain | `#0B0B0C` | The vault door is the vault. |

**Semantic (functional, not brand):** success `#4ADE80`, danger `#F87171`,
warning = accent amber. Used only for states (Active / Revoked / errors).

**Why this palette.** A vault is dark inside; the only colour is the light
of what is held (amber = the tUSD8, the budget, the breath). One colour
means one thing: amber = "alive / live / the budget". Everything else is
monochrome, so the amber reads. This is NOT PayWarden (no green ground, no
serif, no gold italics), NOT Brake (no cream ledger, no red stamp), NOT
Sakharov (no starfield, no space). The amber is the breath: it pulses with
the 8s cycle, so the palette itself is alive. The previous warm-paper +
teal is retired; the skill chose this from the concept, as the user asked.

### Type

- **Display + text: Archivo variable** (`wght` 100–900, `wdth` 62–125),
  self-hosted woff2 (latin). One family, two personalities: expanded
  (wdth 110–125, weight 800–900) for the poster headline; normal width
  (wdth 100, weight 400–600) for text and UI. Sentence case. Tight
  tracking (-0.03em), line-height 1.02 for display.
  - The headline's width breathes with the cycle (`wdth` 100 → 118) —
    the type itself is the vault inhaling.
  - Fallback: `"Archivo", "Inter Variable", system-ui, sans-serif`
    (Inter is installed and serves as the fallback only).
- **Data / mono: JetBrains Mono Variable** (already installed) — addresses,
  hashes, numbers, labels. Tabular numbers everywhere.
- **Fluid scale:** mega `clamp(3.5rem, 1rem + 12vw, 11rem)` (hero),
  xl `clamp(2.25rem, 1.4rem + 4vw, 4.5rem)` (page titles),
  l `clamp(1.5rem, 1.25rem + 1vw, 2.25rem)` (section titles),
  body `clamp(1rem, 0.95rem + 0.2vw, 1.125rem)`.

### Grid

12 columns, one fluid gutter (`clamp(1rem, 0.6rem + 1.6vw, 2.5rem)`),
max width 72rem (1152px). Layout families vary by content, never three
equal cards:
- Hero: poster (full-width type) over a 12-col grid; Permit in the right
  columns.
- Three moves: a **journey** — a sticky figure on the left (a mini budget
  that fills, caps, then drains as you scroll the steps) + the steps
  scrolling on the right. The moves are a sequence, so they scroll.
- Rules: an **index** list — hairline rows, no cards.
- Run Sheet: the Vault Record — a surface panel with amber Live marker
  and hairline rows.
- Verify: facts as an index list + the Run Sheet.
- How: a numbered journey (four moves) + "What it doesn't do".
- Dashboard: dense working grid — hero (big breathing balance) + stats
  row + panels + activity index. The breathing there is subtle (the
  balance number + the glow), never distracting.

### Shape

**One radius rule: squared surfaces.** Cards, buttons, inputs, panels:
`--radius: 0`. The vault is squared. Two stated exceptions, both labels
not surfaces: status pills stay `rounded-full` (they are seals), and the
Sound toggle is a circle (it is a control). Sharp corners everywhere else.

### Motion language

- **Verb: breathe.** One 8-second cycle (inhale 4s, exhale 4s) drives the
  glow's opacity/scale, the display type's `wdth`, the Permit's lift, and
  the audio bed's swell. One driver module, plain `requestAnimationFrame`
  (no GSAP — not installed), publishing `--breath` (0 → 1), `--scroll`,
  `--px`, `--py` as CSS variables on the root. Transform and opacity only;
  never layout properties. `will-change` only during animation.
- **Choreography, not decoration.** One orchestrated intro per page:
  loader → curtain lifts → masked line reveals → Permit cascade. Hovers
  respond within 100ms (magnetic only on the primary CTA, fine pointers
  only). Transitions: the curtain (vault door) ≤1s each way. Idle state
  keeps the concept breathing (glow, type width, Permit) — alive, not busy.
- **Scroll.** Native scroll (no Lenis — not installed). Parallax is
  scrubbed: the Permit lags, the ghost type drifts. One rAF loop, paused
  off-screen, off entirely under reduced motion.
- **Loader.** Real progress (`document.fonts.ready`), 1.1s floor, 2.6s cap.
  The loader is the vault waking: wordmark + counter + a breath bar. Exit
  = the curtain lifting into the hero lines.
- **Page transitions.** The curtain (ground colour) wipes up over the old
  view, then lifts off the new one. In this SPA (view switching, no
  router): navigate → leave (cover, ≤0.8s) → swap view → enter (uncover)
  + intro.
- **Reduced motion.** Everything still, content fully visible, audio calm
  (same bed, no velocity response), the Sound toggle obvious. The breath
  becomes a static state (mid-inhale), never a hidden state.

### Audio — the music breathes with the site

The user's ask: the site is alive and its music is alive too. The concept
already says the music IS the breath.

- **Engine:** `src/audio/breathAudio.ts` — procedural Web Audio only. No
  audio files, no downloads, no copyright. One `AudioContext`, created
  ONLY on the user's first toggle-on (a user gesture). Master gain 0.05
  (low). No beat, no song — an ambient bed.
- **The bed.** Two detuned sine oscillators (low root ~110 Hz + a fifth
  ~165 Hz) through a low-pass filter, plus a very quiet filtered noise
  ("air"). A slow LFO on the same 8s breath cycle modulates the filter
  cutoff and the master gain: the swell IS the breath. The audio engine
  reads the same driver clock as the visuals — one clock for sight and
  sound.
- **Alive responses (not a static loop).**
  1. When the Permit reveals (hero intro completes): a soft major chord
     blooms (three sine notes, ~1.5s attack, quiet).
  2. When the vault balance updates (live on-chain read changes): a soft
     single-note chime (sine, 660 Hz, 0.8s decay, very quiet).
  3. When a transaction succeeds (dashboard): a warm two-note
     confirmation.
  4. When a transaction fails/reverts: one low, soft, dull tone (not
     alarming).
  5. Scroll velocity subtly quickens the breath (capped, subtle).
- **Controls.** A Sound toggle in the top bar (every view) and in the
  dashboard header. Labelled "Sound" with a visible state (Off/On),
  styled as a round control with a small equaliser mark. OFF by default.
  The choice is remembered (`localStorage`, `aevum-sound` = on/off) and
  respected. The toggle is always reachable. Under reduced motion the
  audio stays calm and the toggle stays obvious.
- **The site is fully usable with sound off.** Sound is an enhancement,
  never a requirement. (Per the awwwards Sound recipe: off by default,
  visible toggle with state, Web Audio with a user gesture, short UI
  sounds, reduced motion respected.)

### Composition plan

- **Frame.** The header holds the wordmark (home), the nav, and Launch app.
  On desktop (≥1024px) a slim left rail carries the wordmark (vertical),
  a scroll-progress line, and the Sound toggle at the bottom (the top bar's
  toggle is mobile-only there). The footer holds the chain, the repo, the
  contract, and the ticking "time on Aevum" line. The curtain is the vault
  door.
  **v3.3 mobile header fix (29 Nov 2026):** QA Pass 1 found the mobile
  header crowded (~100px tall — wordmark wrapping to 3 lines, sound
  toggle to 2 lines, Launch app + hamburger cramped). The header now
  fits one row on a 390px viewport: the wordmark subtitle ("Aevum
  Testnet · tUSD8") hides below `sm`, the wordmark itself is
  `whitespace-nowrap` + `shrink-0`, the Sound toggle is icon-only below
  `sm` (its text returns at `sm`; aria-label always states the state),
  the Launch button reads "Launch" below `sm` ("Launch app" at `sm`+),
  and the bar's padding/gaps tighten on mobile (`px-3`, `gap-2`). The
  header stays `h-16` on mobile. (Same icon-only rule applies to the
  dashboard header's Sound toggle, which shares the component.)
- **Home.** Pinned dolly hero (one scene, 200vh scroll; the visitor walks
  toward the Permit, which is visible from the start and grows, turns
  and ends life-size as the field inverts) → arrival + the story in
  three chapters on the light field → the field band (light, name + two flanking numbers) →
  Permit claims (the Permit pinned full-bleed while cap → expiry →
  revoke pass over it, then the field darkens) → Three moves (journey
  with sticky scroll-drawn budget figure, time-wipe numerals, progress
  line) → Rules (index, fog reveal) → Run Sheet (Vault Record) → Footer.
- **How.** Four moves as a numbered journey + "What it doesn't do".
  (Figure candidate: an isometric explainer of the vault mechanism would
  belong here — the `anatomy` skill is not installed; see the hand-off
  note in the final report.)
- **Verify.** Facts index (success-green accent — the page's own accent
  within the palette) + Run Sheet.
- **About.** Quiet editorial + two cards (team, built with). Public-safe
  only.
- **FAQ.** Accordion (same interaction, restyled).
- **App.** Header (wordmark, account chip, Sound toggle, Home) → hero
  (big breathing balance + contract chip + steps) → stats (cap / spent /
  remaining / status) → Owner / Agent panels → Lookup → Activity →
  footer → TxBanner.

### Sakharov techniques, adapted (inspection notes, 29 Nov 2026)

The inspection found the techniques that make Sakharov Space feel alive.
None of its look is copied (no dark starfield, no Cyrillic serif, no
corridor). Only the techniques, translated into our world — the vault,
the Permit, "Give the agent a budget, not the wallet." (Limitation: the
intro video/WebGL did not play in the inspection browser and the menu
overlay and chapter pages were not opened, so the observations are from
the hero onward in scroll stills.)

1. **Scroll as a camera dolly, not a page turn.** One pinned hero scene
   (200vh scroll, sticky 100vh stage). Scrolling drives a slow forward
   walk toward a SINGLE subject — the Permit, visible from the START
   (small, low below the headline, so the visitor sees what they are
   walking toward). The dolly is staged in BEATS, derived from --dolly
   in CSS, not one flat ramp: 0–0.40 APPROACH (Permit grows 0.45 → 0.75
   while still turned away 32°, headline grows toward the camera);
   0.40–0.70 THE TURN (Permit turns to face the visitor, rotateY → 0,
   and rises to the centre; the bloom chord fires at 0.70);
   0.70–1.00 INVERSION (the field wipes dark → light during the dolly;
   the Permit ends life-size on the light field). The headline does not
   just fade: it scales up dramatically and slides overhead, its amber
   "budget" glowing through the approach, gone by the end of the turn.
   The visitor's own hand drives the approach, so the site feels
   inhabited. The ghost word VAULT recedes (scale 1 → 1.6); the dust is
   brighter in the stage. A minimal "Scroll" label + line marks the
   pace. The dolly progress is a CSS variable (--dolly, 0 → 1) written
   by a scroll handler in HomeHero; all movement is transform/opacity/
   clip-path in CSS. Under reduced motion the pin is removed and the
   scene shows its final state (the Permit flows below the headline,
   the inversion panel is hidden).
2. **Light as the transition.** One field inversion, driven by scroll, not
   a cut. The hero is the dark vault; during the dolly's last beat the
   field wipes dark → light (clip-path, bottom-up) and the arrival
   content + chapters stay on that same light paper field (#F2EFE6, dark
   ink) — no hard cut back to dark before the FieldBand, which re-states
   the name with two flanking numbers — deploy block 4413447 and chain
   44005. Light, not colour or a new image, carries the emotional
   change: dark vault → light proof. The palette itself is unchanged
   (the skill's decision); the light field is a technique, used once.
   On the light field the chapter numerals use a darker amber (#8a5a12)
   for contrast; --primary stays amber for the "Launch app" button.
3. **A living texture layer.** Fine film grain (SVG noise, opacity ~0.05,
   fixed over everything, pointer-events none) + floating dust (a few
   soft, out-of-focus particles drifting slowly in the vault's light
   beam, CSS transform/opacity only) + ONE subject for scale (the
   Permit). The grain stops flat black from feeling like a static poster.
4. **Intro restraint.** The loader opens on a near-black field with a few
   soft particles and ONE centred, slowly revealed line of type — a dark
   room with air in it.
5. **Copy as animation.** The three chapters and the rules reveal line by
   line on scroll: unread lines at low opacity, the current line at full
   strength — text emerging from fog. In the ThreeMoves journey the
   active step is full opacity and the others dim to 0.4.
6. **Colour restraint.** The hero stays near-monochrome; the single amber
   accent is the "gold medal" — it draws the eye and signals value.
7. **Left rail.** A slim persistent vertical rail (desktop only): wordmark
   top, scroll-progress line middle, Sound toggle bottom. Navigation
   stays in the top bar; the rail carries sound and position, so nothing
   competes with the hero.
8. **Pacing.** The pinned sequence is 200vh (v3.2; was 300vh — the
   user's live feedback was that the scroll felt flat/empty: too long a
   pin for too little change, the Permit invisible in the first
   viewport, the headline only fading). Every scroll step must show a
   visible change; the scroll label is minimal — slowing the visitor
   down is itself the technique, but never a wait.

### Chapters 3 & 5 techniques, adapted (inspection notes, 29 Nov 2026)

From the ch. 3 ("Moral Challenges", 1945–1948) and ch. 5 ("Responsibility
of the Scientist", 1958–1963) inspections. Techniques only — the look
(archival photos, the war content) is NOT copied.

1. **Giant numerals as a time wipe (ch. 3).** In `ThreeMoves`, each step
   opens with a giant thin numeral (01/02/03) that slides up and out
   while the next slides in from below — a view-timeline wipe across
   each step's scroll range. The vault's timeline (deploy → deposit →
   grant → spend) is told as numbers wiping, not as a list.
2. **Pin one full-bleed subject, scroll claims over it (ch. 3).** New
   `PermitClaims` section: the Permit card is pinned full-bleed while
   one bold claim at a time passes over it at a different speed — Cap
   ("The cap is the whole story."), Expiry ("It ends on a date."),
   Revoke ("One call takes it back.") — then the field darkens into the
   next section (a sticky darken layer fading in on entry). A cinematic
   beat without video. The claims layer takes no pointer events, so the
   card stays clickable.
   **v3.3 readability fix (29 Nov 2026):** a pinned card with its own
   text must never share pixels with a claim headline — the user's live
   screenshot showed the huge white headline crossing the card's middle
   fields (Deploy date, Deployer wallet, Deploy transaction) and both
   texts unreadable where they crossed; on mobile the "03 — Revoke"
   claim did the same. Two guards, one per layout: on desktop
   (≥1024px) the layout is SIDE-BY-SIDE — the card pins on the right,
   the claims pass in a left column (max-width 34rem), so the two never
   share a pixel and no dim is needed. On mobile the viewport is too
   narrow to separate them, so the card DIMS (Sakharov's rule: the image
   darkens as the text passes) — a scroll handler measures real rect
   intersection between the claim texts and the card and sets
   `data-claims-dim` on the section; while any claim text crosses the
   card, the card fades to 0.16 opacity and shrinks to 0.96; between
   claims the dim lifts so the card's fields stay readable. On desktop
   the rects never intersect, so the dim never fires there. Under
   reduced motion the dim is instant (no fade, no shrink). Do NOT
   reintroduce a centred card with a full-width headline over it — the
   overlap itself was the bug, not the headline size.
3. **Scroll-built data visuals (ch. 5).** The `ThreeMoves` figure is now
   three horizontal bars drawn by scroll (view-timeline, width 0 →
   `var(--w)` as the figure enters). Scale is the cap (1.00 = 100%):
   the vault bar (2.00) is drawn at 200% and cropped by the figure's
   edge — one value so large it is cropped, no legend needed. The cap
   is the hero row: taller bar, huge amber number. The active step's
   row is full strength, the others dim.
4. **Colour cut-out over monochrome (ch. 5).** The Permit itself is the
   cut-out: the single amber-detailed card drifting (pinned, so at a
   different speed from the scrolling claims) over the near-monochrome
   dark field. No vault photograph is used.
5. **A diagram that builds itself (ch. 5).** The steps list carries a
   hairline track down its left edge, filled amber by scroll progress
   (view-timeline, entry → exit) — the flow Deposit → Grant → Spend
   builds itself as the visitor scrolls.
6. **Per-section accent (shared frame).** Each page carries its own
   accent within the palette: the Verify page uses the semantic success
   green for its explorer links and a "Verified on-chain" pill; the
   rest of the site stays amber. No auto-advance between sections (the
   site has a dashboard and a footer — that behaviour is NOT copied),
   and no footer is removed.

### What is preserved (functionality, exactly)

All logic files are carried over unchanged: `App.tsx` (all hooks, reads,
wallet connection, transactions, listeners), `abi.ts`, `constants.ts`
(including `.env` addresses), `types.ts`, `lib/format.ts`, `lib/utils.ts`,
`main.tsx`, `components/ui/*` (logic), and every panel's behaviour
(deposit with approve-first, setAllowance cap + 1h/1d/7d expiry, revoke,
withdraw, spend, lookup, activity with explorer links, tx feedback).
Only the visual layer is rebuilt: `index.css`, the components' JSX and
class names, and the new `src/audio/` + `src/engine/` (driver) modules.
`src/components/site/siteData.ts` (real facts) is unchanged.

### QA (awwwards rubric — Design 40%, Usability 30%, Creativity 20%, Content 10%)

Minimum two full passes. Pass 1: build + serve + read every view
(desktop, mobile width, reduced motion). Pass 2: fresh-eyes re-read after
fixes, re-score. Aim 8+ in every category; SOTD average is 7.2–7.6.
Score from evidence (build output, served page, screenshots where the
laptop's headless Chrome can produce them), never from memory.

**v3.2 QA status.** The scroll fix is written and the local build passes
(see below), but the visual re-verification of the staged dolly (Permit
visible at start, the TURN, the inversion, the light zone) is PENDING —
the laptop went back to sleep before the fix could be deployed, and the
fix must be deployed + screenshotted on the laptop before any new rubric
scores are claimed. Do not carry the v3.1 pass-3 scores (7.7 weighted)
forward as v3.2 scores.

**v3.3 QA status (combined deploy with v3.2).** The PermitClaims
overlap fix and the mobile header fix are written and the local build
passes (`tsc --noEmit` clean, `vite build` in ~2.3s; the new rules are
confirmed in the built CSS). The deploy tarball
`~/workspace/aevum-v3-deploy.tar.gz` (65 entries, 250,093 bytes, NO
`.env`) now contains v3.2 + v3.3 together. Visual verification is
PENDING the laptop waking up: the combined deploy must be followed by
QA Pass 2 screenshots — the mid-dolly states, the PermitClaims section
on desktop (card right, claims left, zero overlap) AND mobile (card
dims while a claim passes, lifts between claims), the mobile header
(one row, no wrapping), the Verify page, and the About page — before
any rubric scores are claimed for v3.2/v3.3.

**v3.4 — scroll smoothness (lag fix, 29 Nov 2026).** User feedback on the
deployed v3.3: "the scroll at the top of the page is great, just a bit
laggy." The design (staged beats, Permit turn, inversion) is UNCHANGED —
only the motion is made smoother. Measured baseline in headless Chrome
on the laptop (software rendering, worst case): ~10.6 FPS during the
dolly, avg frame 93.9ms, 44/45 frames over 33ms, 41 long tasks of
51–114ms. Causes found (all in code, not the design):
1. `.hero-ghost` and `.breath-number` animated `font-variation-settings`
   ("wdth") from the 8s breath rAF — re-rendered huge text every frame.
   Removed (width now fixed); the ghost still scales with the dolly.
2. `.dolly-invert` animated `clip-path: inset(...)` — repainted the whole
   viewport every scroll frame. Replaced with `transform: translateY(...)`
   (the light panel slides up from below the stage; same wipe, composited).
3. `.hero-budget` animated `text-shadow` (blur to 32px) with the approach
   beat — repainted the huge headline every scroll frame. Now a static
   24px glow (painted once into the layer).
4. Sticky top bar used `backdrop-filter: blur(8px)` — re-blurred the
   scrolling content underneath every frame. Removed; the bar is now a
   solid background.
5. The hero scroll handler read `getBoundingClientRect()` +
   `offsetHeight` on every scroll frame (layout thrash). Geometry is now
   cached on mount/resize; the handler reads only `window.scrollY`.
6. The rail progress line animated `height` (layout) — now `transform:
   scaleY(...)` with `transform-origin: top`.
The local build passes (`tsc` + `vite build` in ~2s). The deploy tarball
`~/workspace/aevum-v3-deploy.tar.gz` (65 entries, 250,366 bytes, NO
`.env`) now contains v3.2 + v3.3 + v3.4. Post-deploy, re-measure scroll
FPS with the same headless probe and compare against the 10.6 FPS
baseline. Note: the headless number is a worst case (software rendering);
the real browser on the same laptop will be faster, but the fix removes
the per-frame paint/layout work in both.
