# Design review: Deliveries, readable in the app (01/12/2026)

The studies, documents and results the crew delivers used to stay inside each project's folders, mixed with code: the owner had to know a file existed, find it in the Files tab and read Markdown tables as raw text. This change puts them in one place and makes them readable on the spot, on the computer and on the phone.

- **Deliveries (Entregas), a new section right after Projects**, with a counter of the new ones. Summary first ("3 nova(s) de 4 entregas" and "Marcar todas como lidas"), the project chips to filter, then one row per delivery, newest first: what it is (document, table, PDF), its title with a "Nova" tag and a brass edge while unread, its one-line summary, then the project, who made it (or "Pasta de estudos" for a file of a study folder no run delivered), the date and the files that came with it.
- **A Deliveries panel on each project's At a glance**: the count line, the newest four and "Ver todas as entregas", which opens the section filtered on that project (`#deliveries/<project>`). It is one container (`#project-deliveries`), so it can move into the project tabs later.
- **Opening a delivery** shows it in the existing file viewer, marks it read (the counters drop at once) and lists the files of the delivery above it ("Arquivos desta entrega"), one tap away.
- **Documents in the viewer**: headings with a clear hierarchy (the title with a brass rule), Markdown tables as real tables (right-aligned numbers, scrolling sideways inside their own box on a phone), images with a relative path shown from the same copy or run branch. An image on the web is never loaded, since nothing may leave the computer: it shows as a dashed link, "Imagem da internet, não carregada". The conversation's messages are drawn as before.
- **Tables as charts**: a CSV, TSV or XLSX with a number column and a date or category column opens as a chart, with a "Gráfico | Tabela" switch. The totals line comes first (the plotted column's total with its currency, the rows and the period), then the column choices ("Valores de", "Agrupar por") and columns in the app's brass, one per month (the empty months at zero, the value over each column when there is room), or bars across by category. Brazilian formats are read: R$ 1.234,56, -R$ 64,30, 12%, dd/mm/aaaa, aaaa-mm-dd, mm/aaaa. Drawn by the app as SVG: no library, nothing from the network.

The data is made up: the projects Loja virtual, Blog de receitas and Manual do cliente, each with an `estudos` study folder; a gains-and-savings record of the store (`ganhos-e-economias.md`, with its table, a made-up chart image and a web image, and `ganhos-e-economias.csv`, twelve made-up entries from January to June). The project's local folder and branch read "D:/projetos/loja" and "main" in the captures (the test clone sits in a scratch folder). The interface is in Brazilian Portuguese, as the owner uses it; "Claude Code não encontrado" is the test scene's. The captures come from `node scripts/phone-keyboard/run.mjs --screens deliveries --phones desktop,iphone` (the "before" ones with `--app-from` the previous version, which had no Deliveries section: there the same files open from the project's Files tab).

## Before and after

| Screen | Computer | iPhone | What to check |
| --- | --- | --- | --- |
| Project page, before | [before-project-desktop.png](before-project-desktop.png) | [before-project-iphone.png](before-project-iphone.png) | Nothing says the project has studies: they are only in the Files tab. |
| Project page, after | [after-project-desktop.png](after-project-desktop.png) | [after-project-iphone.png](after-project-iphone.png) | The "Entregas" panel: "2 nova(s) de 2 entregas", the gains-and-savings study with "Nova", its maker and "+1 arquivo(s) junto"; "Ver todas as entregas". |
| Deliveries, after (new) | [after-list-desktop.png](after-list-desktop.png) | [after-list-iphone.png](after-list-iphone.png) | "Entregas 3" in the side nav (the phone's bottom bar too); the chips "Todas 3", per project; the three new rows with the brass edge, the read one plain. No sideways scroll on the phone. |
| A document, before | [before-doc-desktop.png](before-doc-desktop.png) | [before-doc-iphone.png](before-doc-iphone.png) | Every heading the same size; the table as raw pipes; the image as its Markdown text. |
| A document, after | [after-doc-desktop.png](after-doc-desktop.png) | [after-doc-iphone.png](after-doc-iphone.png) | The title with a brass rule, the sections smaller; "Arquivos desta entrega" with the .md and the .csv. |
| Its table and images, before | [before-doc-table-desktop.png](before-doc-table-desktop.png) | [before-doc-table-iphone.png](before-doc-table-iphone.png) | The pipes, `![Total por mês](grafico-mensal.png)` as text, a broken "!Painel do setor" link. |
| Its table and images, after | [after-doc-table-desktop.png](after-doc-table-desktop.png) | [after-doc-table-iphone.png](after-doc-table-iphone.png) | A real table, totals aligned right; the made-up chart image shown; the web image as a dashed link, not loaded. |
| The CSV, before | [before-chart-desktop.png](before-chart-desktop.png) | [before-chart-iphone.png](before-chart-iphone.png) | Only the raw table. |
| The CSV as a chart, after | [after-chart-desktop.png](after-chart-desktop.png) | [after-chart-iphone.png](after-chart-iphone.png) | "Total de Valor: R$ 11.851,50 · 12 linha(s) · 08/01/2026 a 28/06/2026" first; "Agrupar por Data"; "VALOR POR MÊS", jan to jun, March almost zero (a gain and a cost), values over the columns on the computer. |
| The CSV as a table, after | [after-table-desktop.png](after-table-desktop.png) | [after-table-iphone.png](after-table-iphone.png) | "Tabela" chosen: the same table as before, under the switch. |

On the computer:

| Before | After |
| --- | --- |
| ![Before: the project page with no deliveries](before-project-desktop.png) | ![After: the Entregas panel on the project page](after-project-desktop.png) |
| (no section) | ![After: the Entregas section](after-list-desktop.png) |
| ![Before: the study with raw table and image text](before-doc-table-desktop.png) | ![After: the study with a real table and its image](after-doc-table-desktop.png) |
| ![Before: the CSV as a raw table](before-chart-desktop.png) | ![After: the CSV as a chart with its totals line](after-chart-desktop.png) |

On a phone (iPhone):

| Before | After |
| --- | --- |
| ![Before: the project page](before-project-iphone.png) | ![After: the Entregas panel](after-project-iphone.png) |
| (no section) | ![After: the Entregas section](after-list-iphone.png) |
| ![Before: the study's table as pipes](before-doc-table-iphone.png) | ![After: the study's real table](after-doc-table-iphone.png) |
| ![Before: the CSV as a raw table](before-chart-iphone.png) | ![After: the CSV as a chart](after-chart-iphone.png) |

## Checked

- Labels against `ui/locales/pt-BR.json`: Entregas, Nova, Marcar todas como lidas, Ver todas as entregas, Arquivos desta entrega, Gráfico, Tabela, Agrupar por, Total de, Imagem da internet, não carregada.
- No sideways page scroll at phone width on the project page, the list, the document and the chart (measured by the capture script: 0 px each).
- Contrast: the texts use the app's tokens (strong, text and muted on the dark panels, 4.5:1 or more); the columns are the brass accent on the dark ground, the negative ones the info blue; the "Nova" tag is dark text on brass.
