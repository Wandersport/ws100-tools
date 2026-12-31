# B2C Lead Reactivation & Speed-to-Lead ROI Calculator

Client-side bilingual (`EN` / `ES`, with `?lang=es` URL support) planning calculator built with vanilla HTML, CSS, and JavaScript ES modules. Zero dependencies, zero build step, zero external network requests, and zero personal data collection.

## Files

- `index.html`: Semantic, WCAG AA accessible page shell.
- `styles.css`: Ivory, forest, and copper editorial design system with responsive layouts (`390x844` mobile and `1440x900` desktop) and stacked mobile ledger rows.
- `src/calculator.js`: Pure calculation and validation module (fresh `14/30` proration, monotonic delay exposure model, one-time dormant opt-in pool allocation, post-pilot continuity with zero double counting, optional gross margin basis, break-even thresholds, and status classification).
- `src/i18n.js`: Complete English and Spanish copy plus locale-aware EUR and numeric formatters.
- `src/brief.js`: Bilingual plain-text scope brief generator including inputs, editable assumptions, scenarios, boundaries, consent checklist, and both service links.
- `src/main.js`: Browser DOM controller wiring live updates, `?lang=` state sync with retained inputs, inline validation, CSS comparison bars, preview panel, and Blob download.
- `tests/calculator.test.js`: Node built-in test runner suite (`node --test`).

## Run locally

Serve `./setting-calc/` with any static HTTP server (needed for browser ES modules), for example:

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080/` (English) or `http://localhost:8080/?lang=es` (Spanish).

## Run unit tests

```sh
npm test
```

Requires Node.js 20+.

## Pricing separation & disclaimer

- Direct calculator planning benchmarks use EUR: **€250** 14-day pilot and **€500** monthly plan.
- Fiverr Gig 5 packages are billed separately in USD (`$150 / $350 / $500 USD`) with no currency conversion applied: https://www.fiverr.com/wandersport/provide-bilingual-english-and-spanish-inbound-appointment-setting
- Contra profile and scope inquiries: https://contra.com/daniel_vazquez_oqpny466/work
- All default assumptions are illustrative editable planning values, not cited industry statistics or guarantees of bookings, revenue, or ROI.
