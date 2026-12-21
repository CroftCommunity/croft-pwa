# Tally wire contract, version 2

**Accepted by the owner 2026-11-29.** Until the receiver's first release, a change is made
here together with its cases; after that release, a change is a new version beside this one.

Written by hand from the decisions in
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` (R1–R23) and the M0
probes in `spike/tally-m0/`. The cases in `tests/fixtures/tally/v2/fixtures.json` were also
written by hand, never by running client or receiver code, so they are an independent
statement of what is right. `src/tally/judge.ts` is this document as a function, and every
case is run through it (`tests/unit/tally-contract.test.ts`); the receiver in croft-stack
runs the same file.

## The story

Alice opens a recipe. Her browser adds one to `page_recipe` for today (a UTC day) in its own
storage. Next time a page of the app is open, the app posts what it has not yet had
confirmed. The receiver adds those numbers into its totals and answers "added". Only then
does the app mark them sent. If no answer comes, the app keeps the same report, with the
same ticket, and tries again later; the receiver recognises the ticket and does not add it
twice.

## 1. The report

One HTTP request per period:

```
POST https://<receiver>/v1/report
Content-Type: text/plain
(no cookies, no Referer)

{"v":2,"app":"arecipe","period":"2026-11-29","ticket":"q3Zt0yR7mVQe1hX2a9KfLw","counts":{"page_recipe":3,"time_fcp__le_1000":2}}
```

| Field | Rule |
|---|---|
| `v` | The number 2. |
| `app` | The app's short name, as in its registry. `^[a-z][a-z0-9-]{1,31}$`. |
| `period` | One UTC period: a day `YYYY-MM-DD`, an ISO week `YYYY-Www`, or a month `YYYY-MM`, in ASCII digits at exactly those lengths (no sign, no spaces, no other digits). A real calendar value in any year 0000–9999; year 0050 is real, and merely too old. |
| `ticket` | 16 random bytes, base64url without padding: `^[A-Za-z0-9_-]{22}$`. Made fresh for each new report; reused unchanged when that same report is retried. Never derived from anything about the device. |
| `counts` | An object of name → whole number from 1 to 1000. At least one entry. These are counts **not yet confirmed**, never running totals. |

A sender writes whole numbers without a fraction or exponent (`3`, never `3.0`). What a
receiver does with `3.0`, `1e2` or a `v` of `2.0` is not specified, and a receiver may refuse
it: the Rust receiver does, and a JavaScript one cannot tell `3.0` from `3`.

**The body is UTF-8 JSON text and nothing else.** A byte-order mark before it, anything but
whitespace after it, or bytes that are not UTF-8 make it malformed. A sender never repeats a
key; if one is repeated, the last value counts, as it does in every JSON reader in use — so
a repeated key cannot smuggle a second value past a check, it can only replace the first.
A body of exactly 65,536 bytes is allowed; one byte more is too large.

No other field is allowed. A report with an extra field is refused, so nothing can ride
along unseen.

**Why `text/plain`:** measured in M0 (D2, Chromium 149, WebKit 26.5, Firefox 151): a
cross-site POST with a `text/plain` body is sent without a preflight request and its reply
is readable when the receiver answers with `Access-Control-Allow-Origin`. With
`application/json` every report costs a second (OPTIONS) request.

**What else travels with any web request**, and what is done about each (D2 measured the
first three):

| Item | Sent? | Handling |
|---|---|---|
| `Origin` header | Always | Checked against the app's registered origins as tidiness, never stored. |
| `Referer` header (the page's address) | By default **yes** | The client sets `referrerPolicy: 'no-referrer'`; measured: the header is then absent. |
| Cookies | No (none exist; `credentials: 'omit'` set anyway) | — |
| `User-Agent`, `Accept-Language` | Yes | Never read, stored or logged. |
| The connection's address | Yes, to any server | Used in memory for the rate limit, never written or logged (R2). |

The app's usage page lists these in plain words beside the report preview: they are not in
the report, the app cannot stop a browser sending them, and the receiver does not keep them.

## 2. Names

A name matches `^[a-z][a-z0-9]*(_[a-z0-9]+)*(__[a-z0-9]+(_[a-z0-9]+)*)*$` and is at most 64
characters. A double underscore separates parts.

| Kind | Declared in the registry as | Names on the wire |
|---|---|---|
| page | `page_<id>` | the same |
| feature | `feature_<id>` | the same |
| timing | `time_<id>` | `time_<id>__<bucket>`, one of seven buckets |
| move | `nav_<from>__to__<to>` | the same |
| region | `active_day` | `active_day__<region>`, one of six regions |

**Timing buckets** (milliseconds; a value belongs to the first bucket it does not exceed):
`le_250`, `le_500`, `le_1000`, `le_2000`, `le_4000`, `le_8000`, `gt_8000`. So 1000 →
`le_1000`, 1001 → `le_2000`, 8000 → `le_8000`, 8001 → `gt_8000`. *Why these edges:* doubling
gives even resolution on a log scale with seven names per timing, and puts edges at the one-,
two- and four-second marks people already reason in. The edges never change; a new set would
be a new contract version.

**Common timings every app may turn on** (D7: all three engines expose each):
`time_load` (navigation `loadEventEnd`), `time_fcp` (first contentful paint), `time_lcp`
(largest contentful paint, final value when the page is first hidden or 10 s after load,
whichever is first). `first-paint` is Chromium-only and is not used. A browser that does not
expose an entry records nothing for it. A page that starts in the background records none of
the three: its paint waits for the visitor to bring the tab forward, not for the app. A value
that is not a duration (negative, infinite, not a number) is not counted in any bucket.

**Regions:** `africa`, `americas`, `asia`, `europe`, `pacific`, `other`. The client takes
`Intl.DateTimeFormat().resolvedOptions().timeZone`, and if it has the form `<word>/<rest>`
looks `<word>` up in this closed table; anything else is `other`:

| First word | Region |
|---|---|
| `Africa` | `africa` |
| `America` | `americas` |
| `Asia` | `asia` |
| `Europe` | `europe` |
| `Australia`, `Pacific` | `pacific` |
| `Antarctica`, `Arctic`, `Atlantic`, `Indian`, and every other value | `other` |

*Why a table:* D5/D7 measured ten first words across 418 zones; `Arctic` is one town;
Chromium reports `+00:00` for a `GMT` setting and both engines report a bare `UTC`.
`active_day__<region>` goes up by one the first time the app is used on a UTC day, and not
again that day. "Used" is the first count of any kind. The day is kept on the device with
the counts and removed by clear (§ 5), so a device that clears and is used again the same
day is counted twice that day. A day first counted while sharing was off is counted once
more if sharing is on later that day; the first stays on the device. At a week or month
grain a device's report therefore carries how many days in the period it was used.

**When a move counts.** The client remembers, in the tab's own storage, the last page of the
app shown in that tab; it is shown to the user and never sent. Arriving at a page counts
`nav_<previous>__to__<this>` when that name is declared, with these rules:

| Arrival | Counts |
|---|---|
| A fresh navigation from one of the app's own pages | the move |
| A fresh navigation that did not come from one of the app's own pages | nothing |
| A reload | nothing |
| A back or forward step, whether the page is loaded again or restored | nothing |
| The page already remembered | nothing |

*Why a back or forward step counts nothing:* the browser's history can hold another site
between the remembered page and this one (guide, another site, home by its address, back
twice), and the client cannot tell. A move is counted only when it is known. The remembered
page is still updated, so the next link from there counts. A page that is not counted (an
expired one) is remembered too, so a move is never paired across it.

A page restored from the back/forward cache runs no script; the client counts the page view
when it is shown. An app on an origin it shares with other sites tells the client which
directory is its own, so a visit from a neighbour is not a move. A link opened in a new tab
starts with nothing remembered and counts no move. If the tab's storage cannot be written,
no move is counted.

## 3. The registry an app publishes

Each app serves `tally-registry.json` at its own origin (see
`tests/fixtures/tally/v2/registry.example.json`). It is
the public statement of what the app counts, and the receiver holds a pinned copy.

| Field | Rule |
|---|---|
| `v` | 1 |
| `app` | The short name. |
| `origins` | The exact origins the app is served from. |
| `grain` | `day` (default), `week` or `month`. |
| `metrics` | Declared name → `{ type, expires (YYYY-MM-DD), disclosure }`. |

An app may declare at most **512 wire names** after expanding timings (×7) and region (×6).
*Why 512:* the largest planned registry is fun's — about twenty games at three features and
one timing each, plus the common timings and region, roughly 230 names — so 512 leaves room
to double while keeping one app's totals to 512 rows per period and making "declare every
possible move" (ten pages allow ninety) impossible to do by accident.

**Deploy order:** the receiver's pinned copy is updated before the app ships a new name.

## 4. What the receiver does with a report

In this order. "Refuse" means nothing is added.

| # | Check | Outcome | Status | `reason` |
|---|---|---|---|---|
| 1 | Body larger than 65,536 bytes | refuse | 413 | `too_large` |
| 2 | More than 30 reports in the last hour from this address (bucket of 30, refilled one per two minutes) | refuse, client retries later | 429 | `rate` |
| 3 | Not JSON, not an object, a missing field, an extra field, a field of the wrong JSON type (`v` a number, `app` `period` `ticket` strings, `counts` an object and not an array), `v` not 2 | refuse | 400 | `malformed` |
| 4 | `app` not known: no registry is held under exactly that name | refuse | 400 | `unknown_app` |
| 5 | `Origin` present and not one of the app's origins | refuse | 403 | `origin` |
| 6 | The app's `accept` switch is off | answer and discard | 200 | — (`discarded: true`) |
| 7 | `ticket` wrong shape | refuse | 400 | `ticket` |
| 8 | `period` wrong shape or not a real date | refuse | 400 | `period` |
| 9 | Period's last day is more than 35 days before today (UTC) | refuse for good | 410 | `too_old` |
| 10 | Period's first day is after tomorrow (UTC) | refuse | 400 | `future` |
| 11 | `counts` empty, or more than 512 names | refuse | 400 | `names` |
| 12 | Any name fails the grammar, or any count is not a whole number from 1 to 1000 (a string, `null`, `true`, a list and an object are not) | refuse | 400 | `count_or_name` |
| 13 | `ticket` already added, under this period or any other | answer, add nothing | 200 | — (`repeat: true`) |
| 14 | A name is not declared for this app | drop that name, keep the rest | 200 | listed under `dropped.undeclared` |
| 15 | A name's `expires` is before today (UTC) | drop that name, keep the rest | 200 | listed under `dropped.expired` |
| 16 | Period is a day and the app's declared grain is week or month | fold the day into its ISO week or its month | 200 | `stored_as` gives the period used |
| 17 | Otherwise | add each remaining count to `(app, period, name)`; remember the ticket | 200 | — |

A week or a month is always stored as sent, whatever the app's grain: a month cannot be
split into days, and a week can straddle two months so it is never folded into one. When two
checks would both fail, the earlier one in the table names the reason.

The reply is `text/plain` JSON, and **every reply, accepted or refused, carries
`Access-Control-Allow-Origin: *`**. *Why every reply:* a browser hides a reply that lacks the
header, and the client would then see "no readable reply" and retry for 35 days a report the
receiver has refused for good (a malformed one, or one from an origin the app did not
register). The reply holds nothing private — it echoes names the sender just sent — and the
request carries no cookies, so letting any page read it gives nothing away. The origin check
in step 5 is unchanged.

```
{"ok":true,"added":2,"stored_as":"2026-11-29","dropped":{"undeclared":[],"expired":[]}}
{"ok":false,"reason":"too_old"}
```

**What the client does with each reply:**

| Reply | Client |
|---|---|
| 200 (added, repeat or discarded) | never retries that report; forgets the ticket. Names the reply lists under `dropped`, and a discarded report, are shown on the usage page as not added, with the reason; the rest are shown as sent |
| 400, 403, 410, 413 | drops that report for good and shows the reason on the usage page; retrying cannot help |
| 429, 5xx, any other status, no reply, unreadable reply | keeps the report and its ticket unchanged; tries again later |

A reply is a verdict only when it is the receiver's own JSON and agrees with its status:
`ok: true` with 200, `ok: false` and a `reason` with 400, 403, 410 or 413. Anything else is an
unreadable reply. *Why:* a hotel or café network answers every request with its own sign-in
page, often as 200 or 403; that must neither mark a report sent nor destroy it.

**The numbers, with reasons:**

| Number | Value | Why |
|---|---|---|
| Look-back | 35 days | Covers someone who returns once a month (31 days) with a few days' slack. It also bounds how long a finished day can still change and how long tickets are remembered. |
| Names per app | 512 | See § 3. |
| Names per report | 512 | The app's own cap; a report can never legitimately carry more. |
| Count per name per report | 1 to 1000 | One device's use of one thing in one period. A thousand page views in a day by one device is already implausible; a larger number is a bug or abuse. |
| Body | 65,536 bytes | 512 names of 64 characters with their counts is about 40 KiB; the cap is the next round size above that. |
| Rate | 30 reports an hour per address | The client sends at most once every five minutes (twelve an hour) plus one per older unconfirmed period, so 30 leaves room for a few devices behind one address. A larger shared network sees `429` and retries later; nothing is lost. |
| Clock slack | +1 day | A device clock or time zone that is ahead must not have its reports refused. |

**The abuse bound, as arithmetic (R22):** one address can add at most 30 × 24 = 720 reports a
day, each raising one name by at most 1000, so **720,000 per name per day per address**. That
is far above any honest total these apps will see, and it is stated so nobody mistakes the
rate limit for protection against inflation: it bounds the receiver's work, not the
credibility of a number. Inflation is caught by a person reading `show` (a counter that jumps
by orders of magnitude, a spike in reports from nowhere) and removed with `forget` (R20).

## 5. Client rules that make the contract hold

- **Time:** days, weeks and months are UTC. The period of a count is decided when it is
  recorded, not when the page loaded.
- **When to send:** while a page is open — on load and on return to view — if sharing is in
  force and at least five minutes have passed since the last confirmed send, or an older
  period has unconfirmed counts. Never as the page is put away. A send the user asks for by hand
  (a button on the usage page) is not held to the five minutes; the receiver's rate limit
  bounds it.
- **How:** `fetch` with `method: 'POST'`, `Content-Type: text/plain`,
  `referrerPolicy: 'no-referrer'`, `credentials: 'omit'`, `cache: 'no-store'`.
- **Ledger:** per `(app, period)`: what has been recorded, what is confirmed, and at most one
  report in flight with its ticket and exact counts. Storage is re-read before every record
  and every send. A report in flight is never changed; new counts wait for the next report.
- **Old periods:** a period more than 35 days old is dropped unsent, and the usage page says
  how many counts were dropped.
- **Sharing off:** everything recorded so far is marked not-to-be-sent, whatever turned
  sharing off (the visitor, the privacy signal, another tab). **Clear:** everything the
  client stored for the app is removed (counts, what was confirmed, a report awaiting its
  answer, the local event list, the day the region was last counted, and this tab's
  remembered page), except the sharing choice. Another open tab keeps its own remembered
  page until it closes: a tab's storage cannot be reached from outside it. Removing only the unconfirmed
  counts is not possible without also forgetting what was confirmed: what is waiting is
  the difference between the two.
- **The sharing choice** is stored as `on` or `off` under `tally:<app>:sharing`; the
  counts and sends under `tally:<app>:counts` and `tally:<app>:sends`; the day the region
  was last counted under `tally:<app>:day`; and, in the tab's own storage, the remembered
  page under `tally:<app>:previous`. A build given a **storage name** keeps all five, and
  its lock, under `tally:<app>:<name>:…` instead (1 to 32 lower-case letters, digits or
  hyphens). It is for a second build of an app on the same origin, such as a PR preview
  beside the published site: the two never read each other's counts, choice or remembered
  page. A build with a receiver address should have no name, so its keys never change.
- **Privacy signal:** `navigator.globalPrivacyControl === true` sets the default to off when
  the user has made no choice. D7: the property is absent in Chromium 149 and present in
  WebKit 26.5 and Firefox 151, so tests set it explicitly.

## 6. What the receiver keeps

On disk: `(app, period, name) → count`, and counters of what it added, dropped, refused and
saw repeated — per app where an app is known, and without one otherwise (a rate-limited
report is refused before its body is read, so it has no app). In memory only: tickets for
periods still inside the look-back, and the rate limiter's per-address buckets. Never,
anywhere: a report, an address, a user-agent, or the time a report arrived.

**So the receiver writes no log line per report.** Every line a service writes is given a
time by its logger and again by the system journal; "added, app arecipe" on such a line is
an arrival-time record. What an operator needs is in the counters, which have no time.

A receiver that cannot store a report (its store is busy, or its ticket memory is full)
answers 503 and remembers nothing; the client keeps the report.

**Who can read the totals.** Reading is outside this contract, which is about what an app
sends and what is kept. For the record, the receiver that implements it (croft-stack
`croft-tally`) offers three reads of the same `(app, period, name) → count` rows and
nothing more: a public file per app, written daily, of finished periods with every count
under a floor shown as "fewer than N"; the operator's own command on the host; and, since
its 0.2.0 (2026-12-21), one route that returns exact counts to a signed-in account on a
short list, behind a page at `/overview/`. None of them can show what § 6 says is never
kept, because it is not there to show. The route that takes reports still cannot read.

## 7. The cases file

`tests/fixtures/tally/v2/fixtures.json` is read by this repo's tests and by the receiver's.
A program needs no sentence in it to run a case.

| Field | Meaning |
|---|---|
| `registries` | Name → `{ "file": … }` (a registry file beside it) or `{ "base": <name>, "app", "origins", "grain" }` (the base registry with those three fields replaced). |
| `cases[].today` | The receiver's UTC date for this case. |
| `cases[].origin` | The `Origin` header, or `null` for none. |
| `cases[].body` | The request body as a JSON value, sent as its JSON text. |
| `cases[].raw` | Instead of `body`: the request body as a literal string. |
| `cases[].raw_bytes` | Instead of `body`: a body of that many filler bytes (the letter `x`). |
| `cases[].counts_generated` | With `body`: replace `counts` with `<prefix>1` … `<prefix><count>`, each 1. |
| `cases[].pad_to_bytes` | With `body`: the JSON text followed by spaces up to exactly that many bytes. |
| `cases[].state` | The receiver's situation when it differs from the default: `seen_tickets` (tickets already added), `accept` (`false` = the app's switch is off), `rate_limited` (`true` = this address is over its limit). Default: no ticket seen, accept on, under the limit. |
| `cases[].given`, `expect.why` | For people. Never needed to run the case. |
| `expect.status`, `expect.reply` | The exact status and reply JSON. |
| `expect.reply_includes` | Instead of `reply`: fields the reply must contain, used where the full reply would be a long generated list. With it, `dropped_undeclared_count` gives the length of `dropped.undeclared`. |
| `expect.totals` | Every `[app, period, name, n]` added, in any order; `[]` when nothing is. |
| `client_cases` | Tables for pure functions in the library: input, then expected output. |

`dropped.undeclared` and `dropped.expired` are sorted by code unit, so replies compare
exactly.
