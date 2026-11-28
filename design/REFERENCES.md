# Reference study: animated, well-regarded product sites

All three were opened in a real browser (1440×900) on 2026-11-28. Screenshots are in `design/refs/`, and the measurements come from computed styles.

## 1. Higgsfield (higgsfield.ai)
| What | Measured |
|---|---|
| Canvas | graphite `#0f1113`. Raised levels `#131416` → `#1c1e21` → `#23262a`; white 5% fills, white 10% hairlines |
| Accent | acid lime `#d1fe17` with near-black text `#1a1a1a`, used only for the main action and "new" signals |
| Type | Inter for UI (500/600, 14px). **Space Grotesk 700** for display: uppercase, tight tracking (−0.02 to −0.04em), 36–66px. The first phrase is lime and the rest white ("**MAGI-2.** ONLY ON HIGGSFIELD.") |
| Buttons | 10px radius, 40px tall. *Tactile*: `inset 0 -3px 0 rgba(0,0,0,.32)` bottom lip plus drop shadows; ghost = white 5% fill + 1px white 10% border + soft inner highlight |
| Cards | 8–16px radius; icon top-left, title + one-line description bottom-left; dense **bento** grid |
| Motion | 71 autoplaying video tiles; `keys-shine-run 6s` light sweep; `pulse 2s` live dots; blinking clock colon; hover `0.4s cubic-bezier(.2,.8,.2,1)` on colour/border/shadow; press `transform .12s ease-out` |
| Feel | a studio: media-first, loud accent, dense but ordered |

## 2. Linear (linear.app)
- Canvas `#08090a`, Inter Variable, h1 64px / weight 510 / −0.022em.
- Content **fades and rises in on load** (the hero is blank at first paint); an animated **dot grid** (`grid-dot-*-upDown`) sits behind it.
- Interaction timing is quick: `0.16s cubic-bezier(.25,.46,.45,.94)`, and `0.2s cubic-bezier(.165,.84,.44,1)` for larger moves.

## 3. Raycast (raycast.com)
- Canvas `#07080a`. A large **animated light-beam backdrop** (diagonal blurred gradient bars, grain) behind a centred headline.
- Buttons are light, "keycap" style: `0 0 0 2px #000, 0 0 14px rgba(255,255,255,.19), inset 0 1px .4px #fff, inset 0 -1px .4px rgba(0,0,0,.2)`.
- On-load choreography: `fade-in-up`, `slideIn`, `visualEnter`, a blinking cursor.

## What carries over to Homebase, and what doesn't
Homebase is a tool you use for hours, not a marketing page, so the motion has to serve status, never distract.

**Adopt**
1. Higgsfield's graphite ramp and hairlines as the dark theme; lime as the *one* "act now" colour (Allow, New session, the needs-you count).
2. Space Grotesk display headings with the two-tone phrase: "GOOD MORNING. **1 NEEDS YOU.**"
3. Tactile buttons (bottom lip, press-down 1px) and the keycap look for keyboard hints.
4. A bento Home: live stat tiles (Needs you / Working / Finished / Projects) with count-up numbers; project cards with icon + title + sub.
5. Higgsfield's shine sweep on the Needs-you card (slow, every 6s), and a pulsing dot on live sessions.
6. A Raycast-style ambient beam backdrop and Linear's dot grid on Home only; sessions stay on calm, solid surfaces.
7. Linear's on-load fade-and-rise stagger; quick 160ms hover, 400ms colour easing, 120ms press.
8. A spotlight that follows the cursor on cards (a light, pointer-driven version of Higgsfield's lit tiles).
9. A sliding active indicator in nav and tab bar; View Transitions when opening and leaving a session.

**Leave out**
- Autoplaying video tiles (battery and bandwidth on a phone over Tailscale; Homebase has no media to show).
- Countdown and sale styling, and marquee banners.
- Uppercase display type inside sessions (headings only on Home and list pages).

Everything animated stops under `prefers-reduced-motion`.

---

# Awwwards "animation" collection: 93 sites, measured

Source: awwwards.com/websites/animation (93 entries, 2026-11-28). Each site was opened in Chromium at 1440×900, given 4.5s to settle, mouse-moved, then scrolled twice. Computed styles, loaded scripts and three frames were recorded. **91 of 93 were studied**; believin.ai timed out and EDL's staging server returned an HTTP/2 error.
Raw data: `design/research/awwwards/results.json`, frames `*-0/1/2.jpg`, contact sheets `sheet0–3.png`, Site of the Day strips `sotd.png`. Script: `design/research/awwwards.mjs`.

## What they use
| Technique | Share of 91 | Notes |
|---|---|---|
| Canvas / WebGL scene | 62% | three.js on 27% |
| Custom cursor | 55% | |
| Video | 52% | |
| Smooth scroll (Lenis) | 45% | the most common single library |
| CSS scroll-driven animations | 37% | `animation-timeline: scroll()/view()` |
| Preloader | 33% | |
| View Transitions API | 29% | |
| GSAP | 24% | ScrollTrigger 20%, SplitText-type split 14–24% |
| Webflow / Framer | 14% / 4% | |
| Scroll-jacking | 2% | almost nobody blocks native scroll |

- **Easing.** The most common custom curves are `cubic-bezier(0.22,1,0.36,1)` (21 sites) and `cubic-bezier(0.16,1,0.3,1)` (16), both expo-style "fast out, long settle". Plain `ease` is still the most common overall.
- **What animates.** opacity (71) > transform (68) > color (65) > background (40) > border (28). Almost nobody animates layout properties.
- **Duration bands** (CSS animations): ambient loops of 2–8s (81) and 8s+ (45) dominate. UI responses sit at 0.3–0.8s (42); under 0.3s is rare (19).
- **Type.** Median display size is 72px; tracking −0.03em (p25 −0.04em); 23% use uppercase display. Common faces: Poppins, Inter, General Sans, Jost, **Space Grotesk (12 incl. variable)**, Bricolage Grotesque.
- **Canvas.** 43 light and 32 dark (16 transparent body over a canvas or video).

## Site of the Day winners (5)
- **Prägen Hätlen.** Video scrubbed by scroll; mono bracket nav (`[01] COLLECTION`); a thin progress line at the top.
- **Polpharma Biologics.** GSAP + ScrollTrigger + split text + Lenis + three.js + Barba. Serif lines rise in, the background colour shifts by section, glass spheres render in 3D, and a top progress line runs throughout.
- **Two26 Studio.** Split text where words fill with colour as you scroll; tilted sticker labels on the headline; illustrated characters walk in.
- **La boîte à slides.** Logo preloader, a colour wipe into the page, 3D shards, condensed italic display.
- **Artemii Lebedev.** A panel grid with mono labels and click-and-hold interactions.

## Applied to Homebase
| From the study | In Homebase |
|---|---|
| Expo-out entrances (0.16,1,0.3,1) and settles (0.22,1,0.36,1) | `--enter` / `--settle` tokens; all Home entrances use them |
| Split-text reveals | the headline rises word by word from per-word masks; it doesn't replay on refresh |
| Scroll-driven CSS + top progress line (Prägen, Polpharma) | a lime progress line on Home and on each session pane's transcript; rows and project cards reveal as they scroll into view. Pure CSS, no library |
| Mono index labels (Prägen, Artemii) | numbered sections, `01 — NEEDS YOU` |
| View Transitions | cross-fade and rise when opening or leaving a session |
| Ambient 2–8s / 8s+ loops | light beams (14–21s), dot grid drift (24s), shine sweep (6s), live scan line (2.2s) |
| opacity/transform only | every animation is opacity/transform/clip; nothing animates layout |

**Deliberately left out, for a tool used all day:**
- **Smooth-scroll libraries** (45% use one). They fight the terminal and transcript scrolling and add input lag.
- **Custom cursors** (55%). A precision tool needs the system pointer, so a soft spotlight follows the pointer on cards instead.
- **Preloaders** (33%). Homebase loads in under a second; the main area just stays blank until the right view is chosen, so there's no flash.
- **WebGL scenes and video.** Battery and bandwidth on a phone over Tailscale.
- **Scroll-jacking.** Only 2% do it, and it breaks expectations.
