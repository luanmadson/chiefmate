# The audience format, version 1

What a project's site must serve for Chiefmate to read its audience numbers (visits, pages, sections, entry pages, exits, sources, countries, newsletter), and what Chiefmate does with them. It is written to be implemented alone: a project that serves exactly this can be added to Chiefmate with one setting and no change to Chiefmate.

Chiefmate fetches the endpoint, keeps the last good answer and a local daily history of the aggregates (`data/audience/`), and shows and exports them (see "Audience" in the README). It only ever sends one `GET`.

## The endpoint

```
GET <base address>/<key>
```

- **The key is the last segment of the path**, not a header nor a parameter: `GET https://example.org/api/stats/3f9c…` (64 random characters, for example 32 random bytes in hexadecimal). It is the only secret. Chiefmate keeps it apart from the address (`audience.token` in its settings) and never writes it in a log, an error, a status or a file of its history.
- **A wrong or missing key answers `404` with an empty body**, the same as any address that does not exist, so the route cannot be told from a missing one. Compare the key in constant time.
- **A good answer is `200`, `Content-Type: application/json`, and `Cache-Control: private, no-store`.** UTF-8, one JSON object.
- **Only `GET`.** The endpoint reads; nothing Chiefmate sends changes anything on the site.
- **Chiefmate's limits:** it follows redirects, sends no cookie, waits at most 15 seconds, and refuses an answer larger than 2 MiB. It asks about every 3 hours, and when the owner presses "refresh" (once a minute at most). After a failure it waits 30 minutes, doubling up to 12 hours.
- **Cost:** answer from the project's own aggregates (a daily table, a query of a few hundred rows). It should not read raw visit logs on every call.
- **Failures Chiefmate tells apart** (the status it shows): `404` ("key refused or wrong address"), another `4xx`/`5xx`, a timeout, an unreachable address, an answer that is too large, an answer that is not JSON, JSON without `formato`, and a `formato` other than `1` ("a version of the format Chiefmate does not read").

## What it must never carry

**Aggregates only. Nothing about a person:** no e-mail address (not even of newsletter subscribers), no IP address, no visitor, session or user id, no user agent, no full address with a query. Chiefmate drops any text label that looks like an e-mail address or an IP address, cuts the query (`?…`) and the fragment (`#…`) off page paths, and keeps an outbound address's site and path only (http and https only; a `mailto:` is dropped). The serving project is still the one that must not send them: do not rely on Chiefmate to clean the data.

## The shape

Field names are in Portuguese, as the first project that served this format named them, and are kept so that every project's answer reads the same. Everything below is **optional except `formato`**; read "Reading rules" for what a missing block means. The days and dates are in the time zone of `fuso`.

| Field | Type | Meaning |
|---|---|---|
| `formato` | integer, **required** | The version of this format: `1`. Any other value (or none) is refused. |
| `geradoEm` | ISO 8601 UTC string | When the answer was made, such as `"2026-12-05T21:00:00.000Z"`. |
| `fuso` | string | The IANA time zone the days are counted in, such as `"America/Sao_Paulo"`. |
| `hoje` | `YYYY-MM-DD` | The current day in that time zone: the last day of `dias`. Chiefmate keys its daily snapshot by it, so it must be the site's own day, not the server's in UTC. |
| `contandoDesde` | `YYYY-MM-DD` or null | The first day with visits counted. |
| `origemDesde` | `YYYY-MM-DD` or null | The first day whose visits have a source (`origens`). |
| `saidasDesde` | `YYYY-MM-DD` or null | The first day whose exits are known (`saidas`, and `saidas` in the pages). |
| `paisesDesde` | `YYYY-MM-DD` or null | The first day whose visits have a country (`paises`). |
| `conferencia` | `"pagina"` or `"formato"` | An optional label the serving project may use for how its counts were checked. Chiefmate keeps it and does not act on it; leave it out when it means nothing to you. |
| `dias` | list | The daily series, below. |
| `totais` | object | The windows `hoje`, `ultimos7`, `ultimos14`, `ultimos30`, below. |
| `periodo` | object | The whole period counted, below. |
| `secoes` | list | The sections of the site, below. |
| `paginas` | list | The most viewed pages, below. |
| `entradas` | list | The pages where visits start, below (same row shape as `paginas`). |
| `saidas` | object | Where visitors left to, below. |
| `origens` | object | Where visits came from, below. |
| `paises` | object | Where visits came from by country, below. |
| `newsletter` | object | The newsletter's counts, below. |

### `dias`: the daily series

At most 60 rows are read; **serve the last 14 days, one row per day, oldest first, with the days without a visit as `0`** (a day left out is a *missing day* in Chiefmate's coverage, not a zero). Each fetch refreshes the days it carries in Chiefmate's history, so a fetch missed for a few days is filled in at the next one.

| Field | Type | Meaning |
|---|---|---|
| `dia` | `YYYY-MM-DD` | The day. |
| `visitas` | integer ≥ 0 | Visits that day: one per visit, never per person. |
| `paginas` | integer ≥ 0 | Pages viewed that day. |
| `paginasPorVisita` | number or null | `paginas / visitas`, two decimals; null when there was no visit. |

The last day (`hoje`) is still going on when the answer is made: it is partial.

### `totais`: the windows

`hoje`, `ultimos7`, `ultimos14` and `ultimos30` are each `{ de, ate, visitas, paginas, paginasPorVisita }`: the visits and pages from day `de` to day `ate`, both included. They end on `hoje` and cover 1, 7, 14 and 30 days, so `ultimos7` equals the sum of the last 7 rows of `dias`. Chiefmate shows `ultimos7` and `ultimos14`, and reads the 7 days before as `ultimos14 − ultimos7`, the base of the week-over-week trend.

### `periodo`

`{ de, ate, visitas, paginas, enderecos }`: everything counted so far (from `contandoDesde` to `hoje`), and `enderecos`, how many different page addresses were seen.

### `secoes`: the sections

At most 40 rows. A section is a first-level group of pages of the site (the pages under `/guides/`, for example). Each row:

| Field | Type | Meaning |
|---|---|---|
| `secao` | string | The section's stable id (a short slug). It identifies the section in Chiefmate's history, so do not rename it. |
| `nome` | string | The name to show. |
| `revisao` | string | An optional label of the section's content revision (a number or a date), kept as is. |
| `ultimos7` | object | `{ paginas, entradas, saidas }` for the last 7 days (ending on `hoje`). |
| `anteriores7` | object | The same for the 7 days before. |

In the window objects, `paginas` is the pages viewed in the section, `entradas` the visits that started in it, and `saidas` the visits that ended in it (null when exits are not measured). The two windows give Chiefmate the section's 7-day change.

### `paginas` and `entradas`

At most 50 rows each, for the last 7 days: `paginas` the most viewed pages (most first), `entradas` the pages where most visits started (most first). Each row:

| Field | Type | Meaning |
|---|---|---|
| `caminho` | string | The page's path, starting with `/`, without query nor fragment. |
| `paginas` | integer | Times the page was viewed. |
| `entradas` | integer | Visits that started on it. |
| `saidas` | integer or null | Visits that ended on it; null when not measured. |
| `paginasMedidas` | integer | The views in which the exit could be measured (the base of the rate). |
| `taxaDeSaida` | number or null | `saidas / paginasMedidas`, from 0 to 1, two decimals; null when not measured. |

### `saidas`: where visitors went

`{ de, visitas, total, lista }`: `de` the first day of the window (the last 7 days), `visitas` the visits measured, `total` how many outbound clicks were counted, and `lista` at most 50 addresses (`https://…`) the visitors left to, most frequent first. Pages of other sites, not people.

### `origens`: the sources

`{ de, visitas, comOrigem, lista }`: `de` the first day of the window (the last 7 days), `visitas` the visits in it, `comOrigem` how many of them have a known source, and `lista` at most 50 rows `{ origem, visitas }`, most visits first. `origem` is a short label: the referring site's domain, or a name of your own such as `direct`, `newsletter`, `google`. The difference `visitas − comOrigem` is the unknown.

### `paises`: the countries

`{ de, visitas, comPais, lista, semanas }`: the same kind of window (last 7 days). `lista` has at most 60 rows `{ pais, visitas }` (a country code such as `BR`, or its name), most visits first. `semanas` (at most 20) is the weekly share of visits from outside the site's home country, each `{ de, ate, parcial, conhecidas, foraDoBrasil, fracao }`: the week's first and last day, `parcial` true for the week still going on, `conhecidas` the visits with a known country, `foraDoBrasil` those from abroad (the name is kept as the first project spelled it: for a project in another country, count what is outside *its* home country), and `fracao` their share, from 0 to 1.

### `newsletter`

Counts only, **never addresses**:

| Field | Type | Meaning |
|---|---|---|
| `confirmados` | integer | Subscribers who confirmed. |
| `esperandoConfirmacao` | integer | Subscribers who have not confirmed yet. |
| `novosConfirmados7` | integer | Confirmed in the last 7 days. |
| `novosConfirmados14` | integer | Confirmed in the last 14 days. |
| `porOrigem` | list (at most 20) | By where the person subscribed: `{ origem, nome, confirmados, esperandoConfirmacao, novosConfirmados7, novosConfirmados7Antes }` (`origem` the form's id, `nome` its name, the last also for the 7 days before). |

A project without a newsletter leaves the block out (or sends `null`).

### Optional game and PDF activity

For a site that counts games and PDF downloads, `dias` rows can supply `comecos` (games started), `terminos` (games finished) and `downloads`. Each seven-day count requires all seven days through `hoje`. A reported `totais.ultimos7.downloads` takes precedence. The optional `downloadsForaDoSite` counts downloads without a referring page on the site in those seven days. Counts are non-negative integers. Missing data stays unknown.

The optional `jogosPorTipo` array reports `tipo`, `comecos` and `terminos` over 30 days. A `paginas` row can report `downloads` over seven days. Only aggregate counts, short labels and page paths without queries or fragments are kept. Omit these fields when the site does not measure them.

## Reading rules

- **A missing or `null` block is "not available", never an error.** A project with no newsletter, no exit tracking or no country data simply omits those blocks; Chiefmate shows what is there.
- **Numbers** are finite and zero or more; anything else (a string, a negative, `NaN`) is read as null. **Dates** must be exactly `YYYY-MM-DD`; a row with another date is dropped.
- **Unknown fields are ignored**, so a project may add its own. A change that only adds fields stays version 1. A change in the meaning or the name of a field, or a removal, is a new version: Chiefmate refuses what it does not know instead of guessing.
- **Lists are capped** (the caps are above); the rest is ignored. Serve the most relevant rows first.
- **What Chiefmate keeps, per project, in `data/audience/` (on the owner's computer only):** each day of `dias` (upserted by date, so repeating a fetch changes nothing), and one snapshot per day with `totais`, `secoes` (both windows), the top 20 `entradas`, `origens`, `paises` and `newsletter`.

## An example

All the names and numbers are made up.

```json
{
  "formato": 1,
  "geradoEm": "2026-12-05T21:00:00.000Z",
  "fuso": "America/Sao_Paulo",
  "hoje": "2026-12-05",
  "contandoDesde": "2026-09-01",
  "origemDesde": "2026-10-01",
  "saidasDesde": "2026-10-15",
  "paisesDesde": "2026-11-01",
  "conferencia": "pagina",
  "dias": [
    { "dia": "2026-11-22", "visitas": 34, "paginas": 96, "paginasPorVisita": 2.82 },
    { "dia": "2026-11-23", "visitas": 55, "paginas": 157, "paginasPorVisita": 2.85 },
    { "dia": "2026-11-24", "visitas": 53, "paginas": 145, "paginasPorVisita": 2.74 },
    { "dia": "2026-11-25", "visitas": 52, "paginas": 137, "paginasPorVisita": 2.63 },
    { "dia": "2026-11-26", "visitas": 51, "paginas": 129, "paginasPorVisita": 2.53 },
    { "dia": "2026-11-27", "visitas": 50, "paginas": 121, "paginasPorVisita": 2.42 },
    { "dia": "2026-11-28", "visitas": 37, "paginas": 109, "paginasPorVisita": 2.95 },
    { "dia": "2026-11-29", "visitas": 31, "paginas": 72, "paginasPorVisita": 2.32 },
    { "dia": "2026-11-30", "visitas": 55, "paginas": 146, "paginasPorVisita": 2.65 },
    { "dia": "2026-12-01", "visitas": 48, "paginas": 107, "paginasPorVisita": 2.23 },
    { "dia": "2026-12-02", "visitas": 57, "paginas": 157, "paginasPorVisita": 2.75 },
    { "dia": "2026-12-03", "visitas": 56, "paginas": 148, "paginasPorVisita": 2.64 },
    { "dia": "2026-12-04", "visitas": 53, "paginas": 131, "paginasPorVisita": 2.47 },
    { "dia": "2026-12-05", "visitas": 41, "paginas": 125, "paginasPorVisita": 3.05 }
  ],
  "totais": {
    "hoje": { "de": "2026-12-05", "ate": "2026-12-05", "visitas": 41, "paginas": 125, "paginasPorVisita": 3.05 },
    "ultimos7": { "de": "2026-11-29", "ate": "2026-12-05", "visitas": 341, "paginas": 886, "paginasPorVisita": 2.6 },
    "ultimos14": { "de": "2026-11-22", "ate": "2026-12-05", "visitas": 673, "paginas": 1780, "paginasPorVisita": 2.64 },
    "ultimos30": { "de": "2026-11-06", "ate": "2026-12-05", "visitas": 1353, "paginas": 3592, "paginasPorVisita": 2.65 }
  },
  "periodo": { "de": "2026-09-01", "ate": "2026-12-05", "visitas": 4433, "paginas": 10571, "enderecos": 42 },
  "secoes": [
    { "secao": "guides", "nome": "Guides", "revisao": "3", "ultimos7": { "paginas": 375, "entradas": 136, "saidas": 102 }, "anteriores7": { "paginas": 307, "entradas": 119, "saidas": 85 } },
    { "secao": "tools", "nome": "Tools", "revisao": "1", "ultimos7": { "paginas": 239, "entradas": 102, "saidas": 68 }, "anteriores7": { "paginas": 273, "entradas": 102, "saidas": null } },
    { "secao": "news", "nome": "News", "revisao": "2", "ultimos7": { "paginas": 136, "entradas": 68, "saidas": null }, "anteriores7": { "paginas": 136, "entradas": 68, "saidas": null } },
    { "secao": "about", "nome": "About", "revisao": "1", "ultimos7": { "paginas": 34, "entradas": 3, "saidas": 2 }, "anteriores7": { "paginas": 41, "entradas": 4, "saidas": 2 } }
  ],
  "paginas": [
    { "caminho": "/", "paginas": 307, "entradas": 136, "saidas": 51, "paginasMedidas": 307, "taxaDeSaida": 0.17 },
    { "caminho": "/guides/first-steps", "paginas": 171, "entradas": 68, "saidas": 34, "paginasMedidas": 171, "taxaDeSaida": 0.2 },
    { "caminho": "/tools/calculator", "paginas": 102, "entradas": 34, "saidas": 27, "paginasMedidas": 102, "taxaDeSaida": 0.26 }
  ],
  "entradas": [
    { "caminho": "/", "paginas": 307, "entradas": 136, "saidas": 51, "paginasMedidas": 307, "taxaDeSaida": 0.17 },
    { "caminho": "/guides/first-steps", "paginas": 171, "entradas": 68, "saidas": 34, "paginasMedidas": 171, "taxaDeSaida": 0.2 },
    { "caminho": "/news/december", "paginas": 68, "entradas": 41, "saidas": null, "paginasMedidas": 68, "taxaDeSaida": 0 }
  ],
  "saidas": {
    "de": "2026-11-29",
    "visitas": 341,
    "total": 37,
    "lista": [
      "https://example.org/partner",
      "https://example.net/shop"
    ]
  },
  "origens": {
    "de": "2026-11-29",
    "visitas": 341,
    "comOrigem": 341,
    "lista": [
      { "origem": "google", "visitas": 164 },
      { "origem": "direct", "visitas": 92 },
      { "origem": "newsletter", "visitas": 51 },
      { "origem": "instagram.com", "visitas": 34 }
    ]
  },
  "paises": {
    "de": "2026-11-29",
    "visitas": 341,
    "comPais": 337,
    "lista": [
      { "pais": "BR", "visitas": 321 },
      { "pais": "PT", "visitas": 10 },
      { "pais": "US", "visitas": 6 }
    ],
    "semanas": [
      { "de": "2026-11-22", "ate": "2026-11-28", "parcial": false, "conhecidas": 336, "foraDoBrasil": 14, "fracao": 0.13 },
      { "de": "2026-11-29", "ate": "2026-12-05", "parcial": true, "conhecidas": 337, "foraDoBrasil": 16, "fracao": 0.15 }
    ]
  },
  "newsletter": {
    "confirmados": 131,
    "esperandoConfirmacao": 4,
    "novosConfirmados7": 6,
    "novosConfirmados14": 11,
    "porOrigem": [
      { "origem": "footer", "nome": "Footer", "confirmados": 90, "esperandoConfirmacao": 3, "novosConfirmados7": 4, "novosConfirmados7Antes": 3 },
      { "origem": "guide", "nome": "End of a guide", "confirmados": 41, "esperandoConfirmacao": 1, "novosConfirmados7": 2, "novosConfirmados7Antes": 2 }
    ]
  }
}
```

The smallest answer worth serving is `formato`, `hoje`, `dias` and `totais`: Chiefmate then has the series, the 7- and 14-day windows and the trend, and the blocks it lacks stay empty.

## Implementing it

1. Count visits and page views per day in your own store, in the site's time zone, with no personal data.
2. Keep (or compute) the same counts per section, page, source, country and newsletter origin for the last 7 days and the 7 before.
3. Serve `GET <base>/<key>` with the answer above; generate the key once (32 random bytes in hexadecimal), keep it in the project's secrets, and compare it in constant time. Anything else on the path or a wrong key: `404`, empty body. Send `Cache-Control: private, no-store`.
4. Give the owner the base address (without the key) and the key, to set in Chiefmate: `"audience": { "url": "<base address>", "token": "<key>" }` on the project.
5. Check it: `curl -s -H 'accept: application/json' <base>/<key> | head -c 400`, then `node src/cli.mjs audience refresh <project>` and `node src/cli.mjs audience show <project>` in Chiefmate. The status says what went wrong in words (key refused, timeout, not the expected format).
