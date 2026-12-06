# Site audience: each project's visits, read in seconds

The owner wants to know, at a glance and from the phone too, how many people visit each project's site, whether that is going up or down, and whether Chiefmate could read the numbers at all. Chiefmate already read each site's audience endpoint every 3 hours and kept a daily history (`src/audience.mjs`, `GET /api/audience`), but the app showed none of it: the numbers lived in files and on the command line.

Now **Audiência** is a section of its own, under **Mais**, and each project with the setting gets a card on its At a glance.

- **Where, and why there.** The section compares the projects (a portfolio view, like Planning or Radar), so it sits with them under **Mais** rather than as an eleventh tab of every project: a project with no site would get an empty tab, and the phone's tab row is already full. Each set-up project's At a glance carries a small **Audiência** card (7-day visits, the trend in words, when it was read, or that the read failed) that opens the section on that project (`#audience/<project>`).
- **The summary first.** Today (still counting), the last 7 days with the trend against the 7 before (an arrow and words: "Subiu 21%", never color alone), the last 14 days with pages per visit, and the newsletter (confirmed, waiting, new in 7 days). Above it, when the numbers were read and the next read.
- **A failed read, plainly.** A red edge, "A última leitura falhou há 20 minutos:" and its short reason ("Tempo esgotado: o endereço demorou demais para responder."), how many failed in a row, the next try, and that the numbers below are from the last good read. The last day read is then "Último dia lido" and "parcial", not "Hoje".
- **The daily chart.** Inline SVG, one axis: the last 7 days in brass, the days before in gray, the day still counting outlined, a bracket over each 7-day window with its total, a tooltip on each day; 28 days, 90 and all of the history, or **Tabela** for the numbers. Beyond 92 days it turns into a line.
- **The projects compared** (two or more set up): each one's 7-day visits, its share of the total as a bar and a percentage, and its trend in words; the projects without the setting named below, with who fills it in.
- **The detail, folded.** Sections, entry pages, where the visits end, traffic sources, countries and the newsletter by source, each a line that says its main point until opened ("Guias: 520 páginas · ↑ Subiu 22%"); the same folds as the rest of the app (`ui/folds.js`).
- **Actions.** **Atualizar agora** reads the project at once; a refusal or a wait is said in place, under the buttons ("Tente de novo em 40 segundos."; in the captures, the test's Chiefmate saying it reads no real site); **Abrir o site** and **Search Console** when the setting has the site's address.
- **No setting.** A calm state: what the section shows and that the manager fills it in the local settings.
- **On a phone.** The same order, two tiles a row, the compare rows stacked, the buttons short ("Atualizar", "Site") and 44 px tall, the tables' headings wrapping over their numbers; nothing scrolls sideways at 360 and 390 px.

Open [before-after.html](before-after.html) for the pairs with numbered marks (dashed red: a problem; green: the change).

Made-up data: three made-up projects (Loja virtual, rising, with a newsletter; Blog de receitas, falling, its last read failed; Manual do cliente, no setting) with 30 days of made-up reads (`seedAudience` in `scripts/phone-keyboard/seed.mjs`), and the projects scene, where no project has the setting. Computer 1366×768 (`laptop`), phones 360×780 (`small`) and 390×844 (`iphone`), the interface in Brazilian Portuguese. No site was read: the test's Chiefmate never fetches one.

Captures: `node scripts/phone-keyboard/run.mjs --screens audience,audience-none --phones laptop,small,iphone --prefix after`; the before with `--app-from` a `git archive` of the branch before the panel (`--prefix before`).

| Where | Before | After |
|---|---|---|
| **Mais** | No place for the sites' visits | **Audiência**, `#audience` and `#audience/<project>` |
| The summary | — | Today, 7 days with the trend in words, 14 days, the newsletter; when it was read and the next read |
| A failed read | — | Said in words with its reason, the failures in a row, the next try and where the numbers come from |
| The daily chart | — | Last 7 days in brass, 7-day totals, tooltips, 28 / 90 / all, a table view |
| The projects compared | — | Share of the visits and trend per project; who has no setting |
| The detail | — | Six folded lines, each saying its main point |
| A project's At a glance | No audience | **Audiência** card, linking to the section |
| No setting | — | A calm state saying the manager fills it in |

Also done in the theme:

- The Search Console link opens the site's Domain property (`sc-domain:<host>`, covering http, https, www and subdomains); a site with a path opens its URL-prefix property instead. No link for an address without a dot or an IP address.
- What the site sends (section names, paths, sources) is text, never markup; a link goes out only to http(s), and the panel's page links are built from the site's address (`npm test` covers both).
- Counts in words with their plural ("1 visita", "2 leituras falhas seguidas"), never "(s)"; shares under 1% say "<1%", not "0%".
- The phone check has the section in its walk (`SCREENS` in `scripts/phone-keyboard/width.mjs`): the shop, the wide scene's service with long names and large numbers and a failed read, and a project without the setting, closed and with every fold open and each range and the table switched.

Checks: nothing scrolls sideways at 360 and 390 px (`node --test scripts/phone-width.test.mjs`); on a touch screen the panel's buttons and range tabs are 44 px tall. Contrast on the panel: text 13.4:1, muted lines 6.0:1 (5.3:1 on the failed read's tint), the brass 7.9:1, the trend arrows 7.3:1 (up) and 8.2:1 (down), the gray bars 3.2:1 against the background; the last 7 days are told from the days before by their place, the bracket and the legend too, not by color alone.
