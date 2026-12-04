# The board

The new site: works laid out as paper cards on an open board in 3D space.
While it is being built it is served at `/progress/`. At launch,
`progress/index.html` becomes the root `index.html` and nothing else moves.

No build step and no dependencies. Edit a file, reload.

```
python3 -m http.server 8123     # then open http://localhost:8123/progress/
npm test                        # unit tests, Node only
node tests/browser.mjs          # end-to-end, needs Playwright and the server above
```

## How it works

Everything that changes the board is a **Command**: a small object saying which
works to show, in what order, in which arrangement, and which one is focused.
A click, a key, a link, and later the bar all produce one.

```
input ──▶ Command ──▶ director ──▶ a pose for every card ──▶ board (springs)
                         │
                         ├──▶ where the camera looks ──▶ camera (springs)
                         └──▶ the URL hash (so Back undoes it and views can be linked)
```

| File | Job |
|---|---|
| `content/content.json` | All content. The only file to edit to add or change a work. |
| `js/brain/command.js` | The Command: validate it, pick the works it selects, read and write it as a URL hash. |
| `js/brain/parse.js` | The on-device brain: text to a Command, which words were understood (for underlining), and a one-line plan. Words live in `LEXICON` at the top. |
| `js/bar/bar.js` | The bar: pill, plan line while typing, answer sentence with editable blanks, work detail, About and Contact. Only sends Commands. |
| `content/chat.md` | Everything the chat says, in plain text: topics, ways people ask, answers. Edit and reload. |
| `js/chat/` | The chat: `script.js` reads chat.md, `match.js` picks the closest topic (shared words, or meaning), `chat.js` loads it and runs the sentence model in `embed-worker.js`. |
| `js/brain/director.js` | Turns a Command into card poses, a camera move and a URL. The one path for every change. |
| `js/board/layouts.js` | The arrangements (scatter, grid, timeline, stack, fan). Pure functions. |
| `js/board/board.js` | An element for each label and each card on the board (a card is built when it first shows and dropped when it is gone), moved by springs. |
| `js/board/depth.js` | Distance and position rules for a card: nearness fade, depth step, far look, off-screen. Pure functions. |
| `js/board/engine.js` | Wires camera, board, director and input and the per-frame order. Both pages call it. |
| `js/board/input.js` | Drag, zoom, click, carry a card, keys. Ends in camera moves and director calls. |
| `js/core/camera.js` | Camera position and all projection maths. |
| `js/core/spring.js` | Springs, and the single animation loop that stops when nothing moves. |
| `js/settings.js` | Look-and-feel values, saved in the browser, pushed to CSS. Also the card style (`bare`, `file`, `paper`): pick it in Tune or with `?card=name`; the styles live at the end of `css/cards.css`. |
| `js/sound/` | Generated sound: `voices.js` (each sound), `mix.js` (pan, distance, whoosh maths), `sound.js` (unlock, mute button, listens for cues). |
| `js/cue.js` | `cue(name)`: how the bar, board and input announce moments worth hearing. |
| `js/dev/tune.js` | The Tune panel: press **D**, or add `?debug`. |

## Adding a work

Add an object to `works` in `content/content.json`:

- `id` unique, `title`, `line` (one short sentence).
- `kind` one of the ids in `kinds`. `tags` must include the kind.
- `proud` its rank. 1 is the proudest. Ranks must be 1..n with no repeats, so
  renumber the ones below it.
- `year`, `month`, `when` (the text shown). Leave all three `null` if unknown;
  the timeline then files it under "undated" instead of guessing.
- `cover` the file name in `img/` without `.jpg`, or `null` for a text card.
- `summary`, `role`, `tools`, `links`: leave empty until written. Empty facts
  are hidden, never shown as placeholders.

`npm test` checks the file: unique ids, known kinds, covers that exist, ranks
with no gaps.

## Links

Every view has a URL. Keys: `k` kind, `t` tags, `y` years, `s` sort
(`proud`, `recent`, `oldest`), `n` limit, `l` arrangement, `w` focused work.

```
/progress/#k=ar              AR work, stepped forward
/progress/#s=recent&n=4      the four most recent
/progress/#l=timeline        everything by year
/progress/#w=IH0204          open on one work
```

Add `?fresh` to ignore settings saved in the browser.

## The bar

Press `/` (or click) and type. Understood words are underlined, a plan line says
what will happen, and the board previews it live; Esc abandons it, Enter
commits. Nothing it cannot read is a dead end: it offers a blank to fill.

To teach it a word, add it to `LEXICON` in `js/brain/parse.js` and a case to
`tests/parse.test.js`. Tags come from `content.json` automatically.

## The chat

Questions about you are answered from `content/chat.md`, written ahead of
time. No server, no LLM: a small sentence model in the visitor's browser
(downloaded the first time they open the bar) picks the closest answer, and
shared words answer instantly before it has loaded. The format is explained at
the top of the file. Lines marked `Guess` are drafts to rewrite.

After changing questions, optionally refresh the precomputed vectors so the
first answer is quicker (the browser fills in any that are missing):

```
npm i --no-save @huggingface/transformers@4.3.2
node tools/embed-chat.mjs
```

Add `?nomodel` to try it with shared words only.

## Keys

`/` asks. Arrows step between cards. Enter focuses the first. Esc steps out. Home or 0
goes home. 1 to 4 switch arrangement. + and - zoom. D opens the Tune panel.

## Sauces

`/sauces/` is the same board holding bookmarks. `js/sauces/find.js` turns each
source into cards (`adaptX` for X bookmarks), searches them and writes the
chat's replies; `js/sauces/bar.js` is its bar; `js/sauces/main.js` boots it.
The data is `content/sauces/x.json`, made from an X export with
`node tools/sauces/build.mjs bookmarks.json`; `tools/sauces/review.json` lists
bookmarks held back and summaries reworded before publishing. To connect
another source, write an adapter like `adaptX` and add it to `SOURCES` in
`js/sauces/main.js`.

## The earlier version

The liquid-glass sphere grid that used to live at `/progress/` is at commit
`c6b48f8`.
