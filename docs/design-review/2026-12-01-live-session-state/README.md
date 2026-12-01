# Live sessions: a message mid-turn, the agent's state at a glance, Interrupt (01/12/2026)

A live session's agent may sit in a long wait (a loop checking for a sign-in in the browser, for up to 10 minutes). Until now, a message sent then waited in the queue for the end of the turn, and the panel only said "Working". Now:

- **A message reaches the turn going on** at its next safe point, in the same session: the agent stops once the action under way finishes and carries on with the message. A wait it set up (a pause, a loop that sleeps between checks, a call that waits for the owner, the browser waiting) is cut at once; any other action is waited for, at most 2 minutes. The message shows "chegou no meio do trabalho". With Codex, the queue still goes when the turn ends.
- **The state at a glance**: "Trabalhando", "Esperando há N min" (with the agent's last words as the reason) or "Sua vez", and the messages in the queue counted beside it ("1 na fila"), in the session's head, Operations and the project's Live tab.
- **Interrupt** ends the turn at once and keeps the session; the queue goes next. On a phone it is now also beside "Encerrar", at the top (the field's own button is out of view under the conversation).

These captures come from a real Claude Code session (Haiku) in a temporary Chiefmate with made-up data; the folder's path is shown as a made-up one. The interface is in Brazilian Portuguese, as the owner uses it. Measured in that run: the message reached the agent 1.2 s after it was sent, while it was in a 10-minute wait loop; Interrupt ended a 4-minute command at once.

| Moment | Computer | Phone (iPhone) | What to check |
| --- | --- | --- | --- |
| 1. The agent waits for a sign-in | [1-waiting-desktop.png](1-waiting-desktop.png) | [1-waiting-phone.png](1-waiting-phone.png) | "Esperando há 1 min" in amber, the line with the agent's words as the reason, and "esperando…" with the wait's own clock. |
| 2. A message sent during the wait | [2-reached-desktop.png](2-reached-desktop.png) | [2-reached-phone.png](2-reached-phone.png) | The message marked "chegou no meio do trabalho", the agent's answer right after it, "Sua vez" again. |
| 3. A message while a command works | [3-on-its-way-desktop.png](3-on-its-way-desktop.png) | [3-on-its-way-phone.png](3-on-its-way-phone.png) | "Trabalhando" with "1 na fila", "Sua mensagem está a caminho…", the queue's hint; on the phone, "Interromper" beside "Encerrar". |
| 4. After Interrupt | [4-after-interrupt-desktop.png](4-after-interrupt-desktop.png) | [4-after-interrupt-phone.png](4-after-interrupt-phone.png) | "Você interrompeu o agente…", the session still open, the waiting message gone as the next turn. |
