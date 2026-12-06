# The reader's place in the conversations

[before-after.html](before-after.html) shows the captures side by side, with numbered marks.

## Why

The owner was reading something earlier in the conversation with the manager when something new came in, and the screen jumped. They had to find their place again. These things moved the view:

- In the manager's conversation and in live sessions, whenever the box changed height (the field getting a second line, the queue or Interrupt appearing below it), the view was set back to the same distance from the end. With the messages that had arrived in between, that is a different place. The computer capture jumps 370 px; the 360 px phone, about 830 px.
- In the agent panel, every new message redrew the step's talk at its end.
- Nothing held the place when an image or a card loaded above, or when a list was drawn again. The band at the top and the call bar lost their own scroll each time they were drawn again.

## What changed

- **`ui/follow.js`** keeps the place in every conversation and live feed:
  - the manager's conversation, also in a project's Manager tab;
  - live sessions;
  - the agent panel's talk and its live feed;
  - the run logbooks;
  - the speech history, newest first.

  A feed follows its end only while the reader is there, within 80 px. Scrolled up, the message being read stays where it is on the screen when:
  - messages arrive;
  - a message grows as it streams in;
  - the list is drawn again (the message is found by its id, else by its text, else by its position);
  - an image or a card loads above it;
  - a block above or below the box changes height.

  With the phone's keyboard open, the last line seen stays just above the field.
- **"New messages" / "New activity"** (Mensagens novas / Atividade nova) appears when something arrived while the reader was scrolled up. It goes to the end, and from there the feed follows again. With nothing new, the old **To the end** still shows when the reader is a screen or more away. The button now has a solid background, so the text behind it does not show through.
- Sending a message, opening a session or the agent panel, and showing the live feed all go to the end, as before.
- **The band at the top and the call bar** keep their scroll when they are drawn again (`keepScroll`).
- The browser's own scroll anchoring is off on these boxes (`overflow-anchor: none`). This makes every browser behave the same, Safari included.

## Checks

- `scripts/follow-ui.test.mjs`, part of `npm test`, has 12 tests. They run in headless Edge or Chrome over a page of made-up messages and cover:
  - following at the end and within the slack;
  - the place held when a message arrives;
  - a list drawn again, matched by id, by text, or with older messages added above;
  - a card, an image or a streaming message that grows;
  - the keyboard;
  - a block above or below changing height;
  - a list newest first;
  - sending;
  - a block drawn again.

  Turning the restore off makes 4 or 5 of them fail.
- `node scripts/phone-keyboard/run.mjs --screens follow --phones laptop,small,iphone,android` runs the flow in these captures on a computer, a 360 px phone, an iPhone and an Android phone. `scripts/phone-keyboard.test.mjs` checks the results ("the conversations keep your place").
