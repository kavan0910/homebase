> Superseded: this was the reference study for the house design. The v2 brief is `REDESIGN.md`.

# Reference study: the Awwwards animation collection

This is the only reference set for the design. No single product site was copied.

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

## The concept: built from the product, not from a site
Homebase is your laptop at home, working while you're away, and you check in from your phone. So Home **is** the house:
| Product fact | In the scene |
|---|---|
| Each Claude session is a room you can walk into | **one window per session**; it keeps its place while the session lives, and tapping it zooms into the session |
| Claude is working | the window glows with warm **lamplight** that flickers gently |
| A session needs your answer | its window pulses coral and the **porch light** turns on: someone's at the door |
| A session finished | soft green window |
| Something is running | **chimney smoke** |
| It's your home, in your timezone | the **sky follows the local clock**: day, dusk, night with moon and stars, dawn |
| Nothing is running | "The house is quiet." with every window dark; no separate empty-state card is needed |

Rows and cards carry the window number (`W3`), and hovering a row lights its window, so the list and the house are one system.

## Which study findings shaped it
| Finding (share of 91 sites) | How Homebase uses it |
|---|---|
| A live illustrated scene instead of stock imagery (canvas/WebGL 62%, video 52%) | the house is HTML/CSS driven by real session state: no WebGL, no video, nothing to download |
| Ambient loops of 2–8s and longer (most common duration band) | lamp flicker 4.8s, porch pulse 1.8s, smoke 5.4s, star twinkle 6s, moon drift 30s |
| Split-text reveals (24%) | the headline rises word by word; the key phrase then gets a hand-drawn underline in its status colour |
| CSS scroll-driven animation (37%) + top progress line (Site of the Day winners) | progress line on Home and on each transcript; the house recedes as you scroll past; rows reveal on entry |
| View Transitions (29%) | shared-element transition: the window you tap grows into the session |
| Mono index labels (Prägen Hätlen, Artemii Lebedev) | `01  Needs you`, window numbers `W1`, mono date |
| Expo-out easing: `0.16,1,0.3,1` and `0.22,1,0.36,1` (top custom curves) | `--enter` and `--settle` |
| Film grain (`grain` loops on several sites) | static grain over the sky only, so it never shimmers over text |
| Display faces: Bricolage Grotesque among the most used | Bricolage Grotesque for display, Geist for UI, Geist Mono for labels |
| opacity/transform-only motion | every animation moves opacity, transform, clip or filter; never layout |

**Left out on purpose:**
- **Smooth-scroll libraries (45%).** They fight terminal and transcript scrolling.
- **Custom cursors (55%).** A precision tool keeps the system pointer.
- **Preloaders (33%).** The main area just stays blank for about 250ms until Home is ready.
- **WebGL and video.** Battery and data on a phone over Tailscale.
- **Scroll-jacking (2%).**
