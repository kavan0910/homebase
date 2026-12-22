# Homebase v2: a quiet remote

Branch `redesign-v2`. Preview with demo data only: `MOCK_PORT=4199 node design/mock.mjs`.
Scenes (set the `scene` cookie): `home`, `split`, `deep`, `phone`, `work`, `term`, `recent`, and new in v2:
`limited` (a session paused at the usage limit, with 2 held messages), `limited-open` (the same session open),
`limited-unknown` (no reset time known), `stress` (long names, long command, every status, a question, 40 steps).

## Soul
Homebase is the remote for the Claude Code sessions on your Mac. You use it away from the desk, mostly on an
iPhone, often one-handed. Before: "is it stuck waiting on me?" After: glance, approve, pocket it.
It stays quiet until a session needs your hand.

- Verbs: answer, watch, start, resume, steer, wait (for a limit).
- World: the terminal and the clock. Commands are shown in mono; work arrives step by step; limits reset at a time.
- Value moment: the request card on Home, with Allow under the thumb.
- Never: glass over a photo, a scene metaphor (the house), greetings, glows on chrome, status by colour alone.

## Direction
1. Product: a remote control for Claude Code running on your Mac.
2. Character: a calm instrument. Warm grey paper and ink, one loud colour.
3. World: the terminal and the clock. Machine words (commands, counts, times, paths) are set in Geist Mono.
4. Moments: the statement and request card on Home; the step trace on every session.
5. Signature: the step trace. Each Claude session is drawn as the tool steps it has taken (look, edit, run,
   agent) as bars on a baseline, newest at the right, the step in progress lit in blue.

## Information architecture
- Home answers one question: what needs me? A statement ("1 needs you") with one sentence, a tally of the other
  states, then Needs you (answer here: Allow / Decline, or tap an answer to a single question), Working, Paused at
  the usage limit, Finished, Idle, and Projects. Phone order follows importance; desktop puts what needs you and
  projects on the left and everything live on the right.
- Projects and History are pages (phone and desktop alike). Search is the ⌘K palette.
- Desktop keeps one sidebar: New session, the four destinations, every running session grouped by status, theme
  and settings. Phone shows the same four destinations as a bottom tab bar.
- A session or terminal opens full screen on the phone (Back returns Home; the Back button carries a count when
  another session needs you) and in the tabs + split panes workspace on desktop. In a split, each pane's
  controls fold behind ⋯.

## Tokens (`public/hb.css`)
- Type: Instrument Sans (words, OFL, self-hosted) and Geist Mono (machine words). Body 15px, labels 14px,
  section labels muted, statement number in mono at clamp(64px, 11vw, 104px).
- Colour, each with one meaning: ink (text, the main action), amber (needs you, the only loud colour),
  blue (working, the step in progress, focus), green (finished), violet (paused at the usage limit),
  red (failed). Every text token passes 4.5:1 on every surface in both themes.
- Status is always glyph + colour + word: diamond-! needs you, ring with a quarter wedge working, two bars
  paused, check finished, x failed, hollow ring idle.
- Radius 8 / 12 / 16 / 22. 4px grid. Targets 44px on touch.
- Motion: one ease-out `cubic-bezier(0.23, 1, 0.32, 1)`. One entrance on Home (statement, request card, live
  lists, projects, 40-60ms apart; new trace steps draw in). The only loop is on what is live (the step in
  progress, "Thinking", recording). The ⌘K palette never animates. Under `prefers-reduced-motion` everything
  is shown finished.

## The usage-limit pause
Server state: `status: 'limited'`, `summary.limitedUntil` (epoch ms or null), `summary.held`, and the
`cw_limit { until, held, resuming }` event.
- Home: a "Paused at the usage limit" section; the row says "Continues at 3:40 PM · in 1 h 12 min" and
  "2 messages waiting to send". The statement leads with it when nothing needs you or is working.
- Sidebar and phone header: "Paused until 3:40 PM" (or "until the limit resets").
- Pane header: violet glyph and "Paused until 3:40 PM".
- Composer: stays usable. A note above it says when Claude continues and that messages go out then, with the
  held count; the placeholder reads "Sends at 3:40 PM"; Send turns violet.
- Transcript: a line when the limit is reached and when it resets ("sending your 2 held messages").
