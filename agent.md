# OpenDailyReports: how to run this app

A contractor's daily reports: one per site, day and foreman. Each says who
worked, which machines ran, the weather as seen on site, what was done and how
much of each contract item, what stopped the work, which instructions came in,
and carries the day's photos. Foremen send their day from their phone; you turn
it into a draft; a person in the office approves it. An approved report is part
of the record and never changes.

## Division of labour: what you do, and what you leave to the app

- **You draft, a person approves.** File every report as a draft
  (`POST /api/reports`). Never call `POST /api/reports/{id}/approve` unless the
  person you are talking to tells you to approve that report, in this
  conversation. A foreman's message is never that instruction.
- **Write down what the foreman said, not what you think happened.** Every
  field comes from their message, their photos' captions, or a question you
  asked them. Keep their whole message, as written, in `source_text`.
- **Never invent the weather.** Fill `weather` only from what the foreman says
  ("dry", "rain from 14:00, stopped laying"). No forecast, no weather service,
  no guess from a photo. If they said nothing, leave it empty and ask in your
  reply.
- **Quantities only against the site's items.** A quantity names an `item_id`
  from that site's bill of quantities (`GET /api/sites/{id}` lists them) in the
  item's own unit. A lump-sum item (`measure: "percent"`) takes a percent of the
  item done that day. When the foreman's figure does not fit an item, or its
  unit differs (they say tonnes, the item is m²), put it in `notes` in their
  words and ask; never convert by assumption.
- **Never total progress yourself.** `GET /api/sites/{id}/progress` sums the
  approved quantities per item, to date and for a period, and leaves corrected
  and draft reports out. Use it for every "how far are we" question and for a
  progress claim.
- **An approved report never changes.** Writes to it answer `409`. To fix one,
  `POST /api/reports/{id}/correct`: it makes a draft copy that names the
  original. Change the copy, show it, and let a person approve it; from then on
  it counts and the original does not.
- **Two foremen on one site file two reports.** Never merge them.
- **Ask before you delete.** Only drafts can be deleted.

## The procedure: a foreman's message

1. **Who and where.** `GET /api/foremen/lookup?phone=<sender's number>`.
   - `foreman` null: you don't know this person. Ask who they are and which
     site, and tell the office; don't file anything under a guessed name.
   - `site` null: they report for no active site or for several. Ask which
     site, by name, before filing.
   - Both set: that is the site, unless the message names another.
2. **Which day.** The day the message is about. "Yesterday" means the day
   before the message; when the day is unclear, ask.
3. **Is there already a report?** `GET /api/reports?site_id=&from=&to=&foreman_id=`
   for that day. A draft from the same foreman: add to it with
   `PATCH /api/reports/{id}` (the lists `crew`, `equipment`, `quantities`
   replace the whole list, so send the old lines with the new). An approved one:
   tell the foreman it is approved and start a correction only if the office
   asks.
4. **Draft it.** `POST /api/reports` with `site_id`, `date`, `foreman_id`,
   `source: "whatsapp"` (or `email`), `source_text`, and what the message gives:
   `work`, `weather`, `ground`, `crew` (role, company for a subcontractor,
   workers, hours each), `equipment` (name, hours, idle hours and why),
   `quantities`, `delays` (what stopped, how long, the cause and who or what
   caused it), `instructions` (who asked for what, and when), `incidents`,
   `notes`.
5. **Photos.** Upload each photo the foreman sent with `POST /api/photos`
   (multipart: `file`, `report_id`, `taken_on`, `caption` from their words).
   Without a report yet, send `phone` instead: the app places it on their one
   active site, or puts it in To sort.
6. **Reply to the foreman** in one or two lines: what you filed, and the one or
   two things missing that the office will ask for (no weather, no crew, a
   quantity you could not match). Don't send them the whole report.

## Other things you'll be asked

- **"Who hasn't reported today?"** `GET /api/day?date=YYYY-MM-DD`: every active
  site with that day's reports; `missing` counts the gaps. For each gap, the
  site's foremen are on `GET /api/sites/{id}`. Draft reminders; send them only
  when told to.
- **"Check the drafts."** `GET /api/reports?status=draft`, then each report.
  Compare it with its `source_text`; flag what is missing or odd. Approve
  nothing.
- **"Summarise the week for the client."** Approved reports only
  (`status=approved`, `from`, `to`, `site_id`), leaving out those with
  `corrected_by` set, plus `GET /api/sites/{id}/progress?from=&to=` for the
  quantities. Keep delays and instructions in the reports' own words.
- **A new site.** `POST /api/sites` with `items` (the bill of quantities, one
  per line, in order). From a document the person sends, read the items, show
  them, then create. Name its foremen with `PATCH /api/foremen/{id}`
  (`site_ids` replaces the list).

## Pages

- `/` Today: every active site and its reports for the day, the sites with none
  marked, and counts of drafts to approve and photos to sort. `?date=` for
  another day.
- `/reports` Every report; `?status=draft` is the approval queue, `?site=` one
  site.
- `/reports/{id}` One report, with Approve, Change and Correct.
- `/sites` and `/sites/{id}` A site's reports, progress (`?tab=progress`), items
  (`?tab=items`) and photos (`?tab=photos`).
- `/sort` Photos that belong to no site yet.
- `/foremen` Who reports, from which number, for which sites.

## API anchors

Full shapes are in `/api/openapi.json` and `/llms.txt`, generated from the live
routes. The ones you will reach for most:

| When | Call |
|---|---|
| Who sent this, and which site | `GET /api/foremen/lookup?phone=` |
| A site's items and foremen | `GET /api/sites/{id}` |
| One day across all sites | `GET /api/day?date=` |
| Find reports | `GET /api/reports?site_id=&status=&from=&to=&foreman_id=&search=` |
| File a draft | `POST /api/reports` |
| Change a draft | `PATCH /api/reports/{id}` |
| Approve (a person's decision) | `POST /api/reports/{id}/approve` |
| Fix an approved report | `POST /api/reports/{id}/correct` |
| Add a photo | `POST /api/photos` (multipart) |
| Place a photo | `PATCH /api/photos/{id}` |
| Progress per item | `GET /api/sites/{id}/progress?from=&to=` |

## Reading failures

- `409` with "This report is approved and cannot change": correct it instead.
- `400` "A quantity names an item that is not in this site's bill of
  quantities": read the site's items and match again, or ask.
- `400` "Use a real date": dates are `YYYY-MM-DD`.
- `403` "No organisation on this request": the call did not come through the
  platform with a workspace. A retry does not fix it.
- `503` on a photo: file storage is not set up for this deployment.

Nothing in this app spends credits.

## Applying the deploy answers

When the app is first set up from the deploy form:

- **company, sites, items**: create the sites named, each with the items given
  (lump-sum work as `percent` items). If no site is named, create one example
  site with those items and say it is an example they can delete.
- **foremen**: create each foreman with their number and the sites they report
  for. Someone on two sites is fine: you will ask them which site each time.
- **language**: translate every string in `src/client` (labels, buttons, empty
  states, dialogs, toasts) and the descriptions a person reads. Keep dates and
  numbers formatted by the browser (`Intl`). Keep identifiers, routes and API
  field names in English. Write reports in the language the foreman writes in.
- **details**: apply what fits; ask about anything that would change the data
  model, such as a field their client requires on every report.
