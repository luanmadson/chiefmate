# Design review: consulting the crew in a live session

A live session's agent can now ask another member of the project's crew for a view it lacks, and the owner can call a member by starting a message with `@` and its name (`src/consult.mjs`, README's "Live sessions"). The first version showed a consultation as a plain message: the member's name in brass, a gray line "X asked Y: …" glued to the answer, a failure as a centered gray notice and "thinking" only in small type in the corner. This review gives it its look: a card of its own in the conversation, and a list of the crew under the owner's `@`. The drawing is in `ui/consults.js` (pure, tested in `scripts/unit.mjs`), wired in `ui/app.js`.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too, with numbered marks (dashed red: a problem; green: the change).

Made-up data: the shop "Loja virtual", its owner "Ana", a live session "Frete do checkout" with Claude Code, and two agents of the shop's crew, Teresa (finances) and Otto (shop window), beside the general crew. In it: Teresa consulted by the agent and answered; Otto consulted by the owner with a long answer; Teresa failed (Chiefmate restarted); Teresa still thinking about the owner's question.

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), screen `consult` (the session is seeded by `seed.mjs` in the base scenes): a temporary Chiefmate on that data, headless Edge, the interface in Brazilian Portuguese, at 360×780 (small phone) and 1366×768 (laptop). *Before* is the branch before this change (`--app-from` an archive of it); *after* is this branch.

```
node scripts/phone-keyboard/run.mjs --screens consult --phones small,laptop --names small=phone,laptop=desktop --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens consult --phones small,laptop --names small=phone,laptop=desktop --prefix before --app-from <archive> --out <folder>
```

## Before and after

| Scene | Small phone | Laptop | What to check |
|---|---|---|---|
| A consultation answered | [before](before-consult-phone.png) · [after](after-consult-phone.png) | [before](before-consult-desktop.png) · [after](after-consult-desktop.png) | The member's portrait, name and specialty on top; "CLAUDE CODE PERGUNTOU" or "VOCÊ PERGUNTOU" and the question; the answer under a hairline. Set in from the conversation, so it never reads as the session's agent speaking. |
| Failed, going on, the owner's answer waiting | [before](before-consult-end-phone.png) · [after](after-consult-end-phone.png) | [before](before-consult-end-desktop.png) · [after](after-consult-end-desktop.png) | Failed: red edge and line, with the question. Going on: brass edge, the thinking face, the time running, "em geral em um ou dois minutos". The owner's answered question says the agent gets it with their next message. |
| A long answer | [before](before-consult-open-phone.png) · [after, opened](after-consult-open-phone.png) | [before](before-consult-open-desktop.png) · [after, opened](after-consult-open-desktop.png) | Folded to its first lines, the last one fading, its question in one line, **Mostrar tudo** / **Mostrar menos**; opened stays opened while the conversation is read again every 1.5 s. |
| `@` typed, the keyboard open | [after](after-consult-list-phone.png) | [after](after-consult-list-desktop.png) | Above the field: one line saying what it is, then the crew, portrait, name and specialty, the first one marked in brass. As tall as the room above the field, never under the keyboard. |
| A member picked, a question typed | [after](after-consult-ask-phone.png) | [after](after-consult-ask-desktop.png) | The field holds "@Teresa …" and **Enviar** became **Perguntar a Teresa**. |

## Decisions taken

- **A card, not a message.** The consulted member is not the session's agent: its card is set in from the conversation's edge, on the raised ground, with a hairline border and the member's portrait. The edge says its state at a glance: brass while it thinks, red when it failed, a plain line when answered. No icons, square corners, brass the only accent.
- **Summary first.** Who answered and their specialty, who asked, the question, then the answer. A long answer (over 480 characters or 7 lines) shows its first six lines; its question then takes one line, whole on the card's tooltip and once opened. A question over 240 characters folds the card too.
- **The owner's own question says what happens next.** "Claude Code recebe esta resposta junto com a sua próxima mensagem" until the owner writes again, because an `@Name` consultation spends no turn of the agent.
- **`@` only where it works.** The server takes `@Name` only at the very start of a message, so the list opens only there; further on, `@` is plain text. A name nobody has says so ("a mensagem vai para o agente"). With a consultation going on, the list says to wait for it, since one at a time is the rule.
- **The list inserts what the server reads.** It filters by any word of the name as shown (translated for the general crew: "Gene" finds the Generalista), by key and by specialty, and writes the name the server matches ("@Teresa ", or the key when two members share a name). Send reads the message as `mentionOf` does (`mentionTarget`, checked against it in a unit test) and says **Perguntar a {nome}**.
- **Keyboard and touch.** Arrows move, Enter or Tab picks, Escape closes; a tap picks without closing the phone's keyboard (the field keeps the focus). The field is `aria-autocomplete="list"` with `aria-activedescendant` on the listbox's options; every option is 44 px tall.
- **The session's state says who is answering.** The state tag reads "Teresa está respondendo" while a consultation goes on, and the line above the conversation tells the owner they can keep writing to the agent meanwhile.

## What was looked at

- **Small phone (360×780), keyboard open:** the list, the field and Send whole and uncovered (list 43 to 383 px, field 388 to 432, Send 438 to 474, of 480 visible); "te" filtered to Teresa; a tap wrote "@Teresa " with the focus kept and the list closed; Send read "Perguntar a Teresa"; the keyboard closed, everything back in its place; no tap under 44 px; nothing scrolling sideways.
- **Laptop:** the same flow, with the mouse; the list 460 px wide at the field's left.
- **`scripts/phone-keyboard.test.mjs` states** (small, Android 412×915, iPhone 390×844): "a live session, the @ list open", with the keyboard not recognized and zoomed 1.1: the list, the field and Send in sight in all nine.
- **Width check** (`width`, scene `wide`, small and iPhone): the new screens "project, live, its consultations unfolded" and "project, live, the @ list", with long names, specialties, questions, paths and tables: nothing scrolls sideways.
- **Not covered:** a consultation with a real Claude Code (the data is made up); the Codex sessions' conversation looks the same.
