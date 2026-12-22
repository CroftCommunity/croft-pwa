# Tally wire contract, version 3

**Version 2 was accepted by the owner 2026-11-29; version 3, 2026-12-22.** Until the
receiver's first release, a change was made here together with its cases; since that
release, a change is a new version.

Written by hand from the decisions in
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` (R1–R23), the M0
probes in `spike/tally-m0/`, and for version 3
`plans/2026-12-21-plan-tally-places-and-agents.md`. The cases in
`tests/fixtures/tally/v2/fixtures.json` and `tests/fixtures/tally/v3/fixtures.json` were also
written by hand, never by running client or receiver code, so they are an independent
statement of what is right. `src/tally/judge.ts` is this document as a function, and every
case is run through it (`tests/unit/tally-contract.test.ts`,
`tests/unit/tally-contract-v3.test.ts`); the receiver in croft-stack runs its own copy of
both files.

## What changed from version 2

Version 3 adds five kinds of counter and changes nothing else.

- **Five new kinds** (§ 2): `place`, `browser`, `engine`, `system` and `device`. Each is
  counted the way the region already was: the browser reduces something it knows about
  itself to one word from a short closed list, and that word is counted once per day of use.
- **The report is the same.** Its shape and its `"v": 2` do not change, because nothing
  about a report changed: the new counts are ordinary names in `counts`. A receiver built to
  version 2 answers a version 3 client with 200 and lists the names it does not know under
  `dropped.undeclared`.
- **The registry file is the same shape.** Its `"v": 1` does not change; `type` gains five
  values (§ 3). A receiver refuses to load a registry with a `type` it does not know, so a
  receiver learns version 3 before any registry it holds declares a new kind.
- **The region kind stays**, unchanged, for apps that declare it and for counts already on
  devices.
- **The version 2 cases still hold**, unedited. `tests/fixtures/tally/v3/` adds cases for
  the new kinds (§ 7).
- **The lines about the user-agent are reworded** (§ 1, § 6). The receiver still never
  reads or stores the `User-Agent` header. What is new is that a client may send one word
  that it worked out from the string on the device.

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
| The `User-Agent` and `Accept-Language` headers | Yes, with any web request | The receiver never reads, stores or logs them. A client that counts what the browser is (§ 2) works that out on the device from the string, and sends one word from a closed list for each count. The string is never in a report. |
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
| place | `active_place` | `active_place__<place>`, one of seventeen places |
| browser | `active_browser` | `active_browser__<browser>`, one of five |
| engine | `active_engine` | `active_engine__<engine>`, one of four |
| system | `active_system` | `active_system__<system>`, one of six |
| device | `active_device` | `active_device__<device>`, one of three |

The last six are the **once-a-day kinds**. A receiver knows a kind by the `type` the
registry gives the declared name (§ 3), not by the name; the names above are the ones the
apps use. An app declares at most one name of each once-a-day kind.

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

**Places:** `northern_america`, `central_america`, `caribbean`, `south_america`,
`northern_europe`, `western_europe`, `southern_europe`, `eastern_europe`, `northern_africa`,
`sub_saharan_africa`, `western_asia`, `central_asia`, `southern_asia`, `eastern_asia`,
`south_eastern_asia`, `oceania`, `other`. These are the United Nations sub-regions (the M49
standard), with the four Pacific groups as one `oceania` and the four groups south of the
Sahara as one `sub_saharan_africa`. The client takes the same time zone setting the region
uses and looks the whole name up in a table that ships with the library:

1. The table is generated (`tools/tally-places/generate.mjs`) from files committed beside
   the generator: the zone table (`zone.tab`) and the list of links (`backward`) of one
   named release of the IANA time zone database, and a hand-kept file that gives every
   country one sub-region, with its source and date.
2. A name's country is the zone table's.
3. A link is followed only for a name the zone table does not have. So an old name
   (`Asia/Calcutta`) gives the same place as its new one (`Asia/Kolkata`), and a zone that
   the database now keeps only as a link to another country's zone (`Atlantic/Reykjavik`,
   a link to `Africa/Abidjan`) keeps its own country. Where the links file says, after
   `#=`, what a link's target really is, that target is the one followed: `Iceland` is
   written as a link to `Africa/Abidjan` and marked `#= Atlantic/Reykjavik`.
4. A country's sub-region is the United Nations one, with two decisions of the owner's
   (2026-12-22) where the standard does not speak: Taiwan is `eastern_asia`, and Antarctica
   is `other`. Russia is `eastern_europe` as a whole, as the standard assigns the country,
   so `Asia/Vladivostok` is `eastern_europe`.
5. A name with no country (`UTC`, `Etc/GMT+5`), and anything that is not a zone name
   (`+00:00`, an empty string), is `other`.

The table is `src/tally/place-table.ts`, from release 2026f: 539 names with a place. Of the
464 names the three browser engines report (measured 2026-12-21), 427 have a place and 37
are `other`: ten of Antarctica, 26 fixed offsets and `UTC`.

*Why the whole name and not its first word:* a first word is a continent at best. `America`
covers four of the places, and `Atlantic` and `Indian` are oceans with countries from four.

**Browsers:** `chrome`, `safari`, `firefox`, `edge`, `other`.
**Engines:** `chromium`, `webkit`, `gecko`, `other`.
**Systems:** `android`, `ios`, `windows`, `macos`, `linux`, `other`.
**Devices:** `phone`, `tablet`, `desktop`.

The client works all four out from `navigator.userAgent` (the string) and
`navigator.maxTouchPoints`, and from nothing else. No list holds a version, and none is
read. Each rule below is "the string contains this text", exact in letter case. Within a
kind the rows are tried in order and the first that matches wins. A **touch Macintosh** is
a string that contains `Macintosh` on a device that reports more than one touch point: an
iPad describes itself as a Macintosh.

| Browser: the string contains | Browser |
|---|---|
| `EdgA`, `EdgiOS` or `Edg/` | `edge` |
| `OPR/`, `OPT/`, `SamsungBrowser`, `; wv)`, `FBAN`, `FBAV` or `Instagram` | `other` |
| `FxiOS` or `Firefox/` | `firefox` |
| `CriOS` or `Chrome/` | `chrome` |
| `Safari/` and `Version/` | `safari` |
| anything else | `other` |

| System: the string contains | System |
|---|---|
| `Android` | `android` |
| `iPhone`, `iPad` or `iPod`, or it is a touch Macintosh | `ios` |
| `Windows` | `windows` |
| `Macintosh` | `macos` |
| `CrOS` | `other` |
| `Linux` or `X11` | `linux` |
| anything else | `other` |

| Engine: the string contains | Engine |
|---|---|
| (the system is `ios`) | `webkit` |
| `Gecko/` and `Firefox/` | `gecko` |
| `Chrome/` or `Chromium/` | `chromium` |
| `AppleWebKit/` | `webkit` |
| anything else | `other` |

| Device: the string contains | Device |
|---|---|
| `iPhone` or `iPod`, or `Android` and `Mobile` | `phone` |
| `iPad`, or it is a touch Macintosh, or `Android` without `Mobile` | `tablet` |
| anything else | `desktop` |

*Why the order matters:* most browsers name others in their own string. Edge, Opera and
Samsung Internet all say `Chrome/`, and every one of them says `Safari/`. Chrome and
Firefox on an iPhone are `CriOS` and `FxiOS`, and run on WebKit whatever they are called.
An Android string says `Linux`, and Firefox on Android does not. *Why not the newer
`userAgentData`:* one engine has it, it needs a secure context, and it would make two ways
to answer that can disagree.

**The once-a-day rule.** It is one rule for all six kinds. Each name an app declares of a
once-a-day kind goes up by one, with the value of that moment, the first time the app is
used on a UTC day, and not again that day. "Used" is the first count of any kind. The
client keeps one day stamp for all of them, not one per kind. The stamp is kept on the
device with the counts and removed by clear (§ 5), so a device that clears and is used
again the same day is counted twice that day. A day first counted while sharing was off is
counted once more if sharing is on later that day; the first stays on the device. At a week
or month grain a device's report therefore carries how many days in the period it was used.
An app that declares none of these kinds keeps no stamp.

**Known limits of the once-a-day kinds.**

- The time zone is a setting, not a position. A traveller who does not change it is counted
  at home.
- A place is a country's sub-region, so it follows borders and not geography: all of Russia
  is `eastern_europe`.
- A zone name newer than the table is `other` until the table is generated again from a
  newer release.
- A name the database keeps only as a link is counted where the link leads. For a few that
  is another country: `America/Coral_Harbour` (in Canada; a link to `America/Panama`) is
  `central_america`, `Atlantic/Jan_Mayen` is `western_europe`, `Antarctica/South_Pole` is
  `oceania`, and the abbreviations `EST`, `MST`, `HST`, `CET`, `MET`, `EET` and `WET` are
  counted with the one country each now links to. Of these the engines report only the
  first (Chromium, for a device set to Atikokan). `Antarctica/Macquarie` is `oceania`
  because its country is Australia.
- A browser is counted as what it calls itself. One that copies another's string (Brave,
  Vivaldi and Arc copy Chrome's) is counted as that other. Opera, Samsung Internet and
  browsers inside other apps are `other`; the engine count says what is underneath. The
  first Edge, which had its own engine, says `Chrome/` and `Edge/` and is counted as
  `chrome` on `chromium`.
- ChromeOS is system `other`.
- An iPad is told from a Mac only by its touch points.
- A phone that asks for the desktop site says it is a desktop and is counted as one. A
  device that is none of the three (a television, a console) is a `desktop`.
- The iPhone and iPad rows are written from the vendors' published strings and have not
  been observed on a device.
- **The counts of one device can be read together.** A device's first report of a day
  carries all of its once-a-day counts. When only a handful of devices use an app in a day,
  that day's totals that are not zero can describe one device: its place, browser, engine,
  system and device type. The owner accepted this (2026-12-21): these are still counts and
  not records of a person. No sentence may say the counts cannot be related to each other.
- On the day an app starts declaring a new kind, a device already stamped that day counts
  nothing for it until the next day: one day's undercount, never a double count.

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
`tests/fixtures/tally/v2/registry.example.json`, and
`tests/fixtures/tally/v3/registry.example.json` for one that declares the new kinds). It is
the public statement of what the app counts, and the receiver holds a pinned copy.

| Field | Rule |
|---|---|
| `v` | 1 |
| `app` | The short name. |
| `origins` | The exact origins the app is served from. |
| `grain` | `day` (default), `week` or `month`. |
| `metrics` | Declared name → `{ type, expires (YYYY-MM-DD), disclosure }`. |

`type` is one of `page`, `feature`, `timing`, `move`, `region`, `place`, `browser`,
`engine`, `system`, `device`, in lower case. A receiver refuses to load a registry with any
other `type`, or with none: it cannot know what names such a counter would send.

An app may declare at most **512 wire names** after expanding timings (×7), region (×6),
place (×17), browser (×5), engine (×4), system (×6) and device (×3). The five kinds
version 3 adds are 17 + 5 + 4 + 6 + 3 = **35 names** together; an app that also keeps the
region carries 41 for the once-a-day kinds.
*Why 512:* the largest planned registry is fun's — about twenty games at three features and
one timing each, plus the common timings and region, roughly 230 names, and 265 with the
five new kinds — so 512 leaves room to nearly double while keeping one app's totals to 512
rows per period and making "declare every possible move" (ten pages allow ninety)
impossible to do by accident.

Every name on the wire must fit the 64 characters of § 2 with its value attached, so a
declared name is shorter than that by two underscores and its longest value. The longest
place is 18 characters (`south_eastern_asia`, `sub_saharan_africa`): a place's declared
name is at most 44. `registryProblem` in `src/tally/contract.ts` checks the three things
above: the `type`, each name with its values, and the total.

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
  answer, the local event list, the day stamp of the once-a-day kinds, and this tab's
  remembered page), except the sharing choice. Another open tab keeps its own remembered
  page until it closes: a tab's storage cannot be reached from outside it. Removing only the unconfirmed
  counts is not possible without also forgetting what was confirmed: what is waiting is
  the difference between the two.
- **The sharing choice** is stored as `on` or `off` under `tally:<app>:sharing`; the
  counts and sends under `tally:<app>:counts` and `tally:<app>:sends`; the day stamp of the
  once-a-day kinds under `tally:<app>:day`; and, in the tab's own storage, the remembered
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
anywhere: a report, an address, the `User-Agent` header or the string it carries, a time
zone, or the time a report arrived. What it keeps about a browser is the counts of § 2: how
many times each word arrived.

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

`tests/fixtures/tally/v2/fixtures.json` and `tests/fixtures/tally/v3/fixtures.json` are
read by this repo's tests, and the receiver's tests read its own copy of each. The two files
have the same shape; version 3's holds the cases for the new kinds and adds one field,
`registry_cases`. A program needs no sentence in either to run a case.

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
| `registry_cases` | Version 3 only. Each has an `id`, a `registry` (`{ "file": … }` beside the cases, or `{ "value": … }` holding the registry itself), and `expect`: `{ "ok": true, "names": […] }` with every name the registry allows on the wire, sorted by code unit; or `{ "ok": false, "problem": "type" or "name", "metric": <the declared name at fault> }` for a registry a receiver refuses to load. |

`dropped.undeclared` and `dropped.expired` are sorted by code unit, so replies compare
exactly.
