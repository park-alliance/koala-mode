# Getting past about 8,000 sets: the plan

**Built Dec 23, 2026.** Joseph said yes. `app.js`, "Lists too
long for one doc". What differs from the plan below:

- **Up to 15 parts** (`logs-2` to `logs-15`), not 9: about 90,000 sets, 21 years at 80 a week.
- **The next part's doc is made ahead of time** (at 800,000 bytes, while online), holding
  only `part`. Sets go there only once the server has it. With no signal, or if the rules
  aren't published yet, they stay in the part before, which still has room for about 1,000
  more. So the switch can't cost anyone a set, whatever order things are published in.
- **Undo** doesn't look for a set's old part: any part is right, since the app reads them all.
- An import makes the parts it needs first, or says it doesn't fit. With no signal, or no
  answer in 15 seconds, it says so and imports nothing.
- The "full" check before saving (step 1) isn't built: the parts make it rare.

**Two releases.** Release 1 (Dec 23, 2026, v127) could use more parts but never started one.
Release 2 (v129) starts them: `startNewParts = true` in `app.js`. It needs every device
opened once on Release 1 or later: an older version doesn't show sets in `logs-2`, though it
can't erase them. No rules change is needed: the live rules (seen Dec 23, 2026) are looser
than `firestore.rules` and let an account write any of its own records. Where the plan below
says to publish first, that no longer applies. To stop it, set
`startNewParts` to false; never go back to a version before Release 1.

**The automatic backup** (Dec 23, 2026, v137; Joseph: nobody should have to export by hand, and the
result is not for users to see, so nothing about it is in Tools > Data). `app.js`, "The automatic backup".

- When a list passes `prepareAt` (about 5,400 sets), every record except `activeSession` is read
  from the server and copied to `backup-<record>` (`backup-logs`, `backup-plans`...). It is made
  again once a day until sets go into `logs-2`, then never again. A shorter list never replaces a longer one.
- `logs-2` is only made once that backup is there. If it can't be made, sets stay in `logs` up to
  `editUpTo` (about 700 more), then `logs-2` starts anyway, also when a backup hangs for over 10 seconds. An import that needs a new record
  makes the backup first.
- After the first sets went into `logs-2`, and once more on the next opening, all parts are read from
  the server and compared with the backup by id (an edited set counts as there), and with what
  this device last saved.
- The result is in the `backup` record: Firebase console > Firestore > users > the account >
  appData > backup > `value.logs.result`, such as "All 6,155 sets are there". Next to it: `checks` (2 = done),
  `total`, `missing`, `doubled` (saved in two records; shown once), `items` (sets in the backup).
- Only when some are missing does the person see anything: a message, then Put them back / I deleted
  them / Not now (asked again on the next opening). Nothing is put back without that tap.
- An account that already has sets in `logs-2` without a backup gets one of all its parts.
- Food works the same, with its own `value.nutrition`.
- It guards against mistakes by the app, not against losing the Firebase project. There is no restore
  button for the other records; their copies are there to be put back by hand.
- Tested: `tests/specs/backup.spec.js`, and at real size: 5,300 to 6,155 sets on two devices, and
  7,000 sets with 2,000 removed on the server and put back. Not tried: a real iPhone, the live project.

**How it was tested** (made-up accounts on the local copy): `tests/specs/parts.spec.js`; 77
rounds of random adds, edits, deletes, Undos, lost signal and reloads on three devices
(about 5,400 steps, in half of them one device on the version before this), checking that no
set was lost, doubled or brought back; 9,000 sets saved for real, splitting at 6,040; 62,000
sets across 11 parts opened in 4.7 s and logged in 0.6 s with the processor slowed 4 times.
One gap from before is still there: a set is lost if the app is killed within about
a tenth of a second of logging it, before the phone has written it down.
Not tried: a real iPhone, or the live Firebase project.

The rest is the plan as written before it was built.

**Joseph, Dec 23:** no "almost full" warning in the app (mocked, turned down). The limit should be fixed before going live instead.

**Summary.** All sets live in one record that can hold 1 MiB. In the local test copy that is 8,961 typical sets, a bit over 2 years at 80 sets a week. At the limit the app is mostly honest: the set disappears within seconds, a message says why, and nothing already saved is harmed. Two things are worse than the notes say. First, sets logged with no signal on a full account vanish without any message if the app was closed before the signal came back. Second, Google's size rules can be read two ways, and under the stricter reading the real limit is about 7,000 typical sets, not 9,000. The to-do list's idea (old sets stay put, new ones go into a second record) is still the best of three designs, but its order of work has a trap: a version that only *reads* the second record would copy those sets back into the first one. So the first release must also know how to save, edit and delete in both. I recommend a small safe step first (settle the size question, add an early warning, end the silent loss), then two releases about two weeks apart. Joseph has one required job in the Firebase console: publishing the new rules before the second release.

## In plain words

### What happens today when it is full (all seen on the local copy, Dec 23)

| You do this on a full account | What happens |
|---|---|
| Log a set | It shows, and can even get the "New PR" message. The server refuses it, the set leaves the screen, and "Not saved. Your workout history has reached its size limit..." shows for 8 seconds. It is gone after a reload |
| Fix a typo in a set (same length) | Saves |
| Add a long note to an old set | Refused, with the same message. The old version of the set stays |
| Delete a set, then Undo | Both work. Deleting makes room straight away |
| Log a weigh-in | Saves. Only the full record is blocked |
| Log offline, keep the app open, signal returns | Sets that don't fit are taken off, with the message. Later saves in the queue still go through |
| **Log offline, close the app, reopen, signal returns** | **All 3 sets disappeared and no message was shown** |
| Two devices, room for 3, one offline with 3 sets, the other logs 2 | The online 2 and 1 offline set were kept, 2 were refused with a message |
| Import more than fits | Refused before anything is saved: "Too many sets" |
| Log food when food is full | Same as sets, but the message says "Your saved data". It doesn't say it's the food list |

The message says to export and get in touch. Exporting does not free any room; only deleting does.

### How long it lasts

| Kind of set | Bytes each | Fit (as measured) | Years at 40 / 80 / 120 a week | If Google counts 32 more bytes per set |
|---|---|---|---|---|
| Plain | 105 | 9,985 | 4.8 / 2.4 / 1.6 | 7,653 |
| With RPE, also the typical mix | 117 | 8,961 | 4.3 / 2.1 / 1.4 | 7,036 (3.4 / 1.7 / 1.1) |
| Long exercise name | 129 | 8,127 | 3.9 / 1.9 / 1.3 | 6,512 |
| Imported | 132 | 7,942 | 3.8 / 1.9 / 1.3 | 6,393 |
| With a short note | 146 | 7,181 | 3.4 / 1.7 / 1.1 | 5,890 |
| Everything at once | 205 | 5,114 | 2.5 / 1.2 / 0.8 | 4,423 |

Only the plain row was filled to the brim (9,985 saved, 9,986 refused). The others are worked out from the same size rule, which matched that result exactly.

Food: 120 bytes with a short name (8,737 fit, and that count was saved in the test), 155 with a long one (6,764). At 5 foods a day, about 4.8 and 3.7 years. Weigh-ins: 51 bytes, 20,500 fit, so never a problem.

### What I recommend, in order

1. **Now, small:** settle the 32-byte question and make a full account refuse a set *before* it looks saved. No change to how data is stored.
2. **Release 1:** the app can read, edit and delete in extra records but never starts one.
3. **About two weeks later, Release 2:** switch on starting a new one.

### What Joseph has to do

- Before Release 2: paste the new rules into Firebase console > Firestore Database > Rules and press Publish. Then test in the Rules Playground on that page: a signed-in "create" at `/users/<same id>/appData/logs-2` should say allowed, and `logs-16` denied.
- Export from Tools > Data just before Release 1, and again before Release 2.
- After each release, open the app once with signal on every device that is signed in (phone Home Screen icon, Safari, computer), closing it fully first.
- Say yes or no to a 5-minute size test on a brand new, empty Firebase project (not Koala Mode's). It needs a Google account to create it.
- Optional: turn off automatic indexing for `value` (see Costs).

---

# Technical section

Line numbers are for master at commit d5fbe6f.

## 1. Measurements

- Measured with made-up accounts on the local copy of Firebase.
- Refusal: `INVALID_ARGUMENT: maximum entity size is 1048576 bytes`. In the browser it is `invalid-argument`, which `saveErrorText()` (app.js:172) handles.
- **Silent loss.** `syncWrite()` shows its message from the promise of `batch.commit()` (app.js:165). After a restart the queued write is still sent, but that promise is gone, so a refusal has no one listening.
- **Traffic.** Each logged set makes the server send the whole record back: about 250 KB at 1,000 sets, 1.3 MB at 5,000, 2.4 MB at 9,500 (emulator, before any compression; the live figure may be lower). Round trip 95 ms at 1,000 and 562 ms at 9,500 on a local network.
- **Import freeze.** Adding 5,000 sets to 3,000 took 14.7 s with one 6.9 s freeze; undoing it took 17.4 s with an 8.7 s freeze (shared 4-core machine). Splitting into records does not fix this on its own.
- In memory, 24,000 sets are fine: comparing on save 50 ms, redrawing an exercise's history 36 ms.
- The import guard refuses from 9,487 plain sets (95%).

### The 32-byte question (settle this first)
Google says a document's size includes "32 additional bytes" and a map's size is "calculated the same way as document size" ([storage size](https://firebase.google.com/docs/firestore/storage-size)). Each set is a map. The docs don't say whether the 32 applies to maps inside an array. The emulator does **not** add it. If the live service does:
- the limit is about 7,000 typical sets;
- `storedBytes()` (app.js:179) reads about 21% too low, so `docIsNearlyFull()` (app.js:188) stays false at the real limit. People would see "Couldn't save that. Reload the app and try again", which is wrong advice, and the import guard would let through imports that then fail.

Test: a throwaway Firebase project, one made-up account, save 7,653 then 9,000 then 9,985 plain sets to one doc. 9,985 accepted means no overhead. Do not run it on the live project or the owner's account. Until it's known, count 32 per item.

## 2. The to-do plan checked against the code

### Every place that touches the stored list

| Where | What it does | Needs changing |
|---|---|---|
| app.js:7 `DATA_KEYS`, :59 `MERGED_LISTS` | one key = one doc | Keep `logs` as one key; add which keys can have parts |
| app.js:90 `takeSynced()` | replaces `cloudData[key]` from one doc | Join the parts; keep each part's texts apart |
| app.js:120 `listChanges()`, :132 `syncWrite()` | compares and writes one doc | Work per part (below) |
| app.js:172, :188 messages and size guard | size of the whole list | Size of the part being written |
| app.js:447 `ensureSeeded()` | checks and creates `logs` | None. Never create parts here |
| app.js:473 `initialLoadAndSync()` | one get and one listener per key | One range listener for `logs`, one for `nutrition` |
| app.js:497-520 missing docs, `LATER_DOCS` | offline open | See below |
| app.js:524 `stopSync()` | clears caches on sign-out | Clear the part maps too, or the next account inherits them |
| app.js:565 `getLogs()`, `saveLogs()` | the only door for sets | None |
| app.js:635 `nextLogId()` | highest id in the list | None, works on the joined list |
| app.js:2915-2929 edit, :3238-3252 log, :3456-3467 cardio, :5225 delete exercise, :3049 delete and undo | change the joined list and save | None if `syncWrite()` is right |
| nutrition.js:526, :529, :554, :568 | same for food | None |
| spreadsheet-import.js:884 guard, :890 save, :919-923 undo, :907 last import | one large save | Fill the current part, then the next; guard on the total room left |
| app.js:7084 export | reads `getLogs()` | None |
| app.js:7043 delete account | lists every doc under `appData` | None: it will find `logs-2` |
| About 25 other `getLogs()` reads in app.js and programs.js | read only | None |

So the plan's step 2 ("no screen changes") is right.

### What the plan gets wrong or misses

1. **Step 4 is unsafe as written.** Reproduced: with 100 sets in `logs` and 50 in `logs-2` joined into `getLogs()`, logging one set the current way took `logs` from 100 to 151. It copied all 50 across. On a full account that would be refused, and so would every save after it (the second half is read from the code). **Release 1 must read, route saves and handle parts fully. Release 2 only turns on creating a part.**
2. **The whole-list fallback.** When two items are identical text, `listChanges()` returns null and `syncWrite()` writes the entire list to one doc with `ref.set({ value })` (app.js:161). With parts that would write everything into `logs`. The fallback must be per part.
3. **"The doc that set is already in" is not enough for edits.** A longer note on a set in a full doc is refused. If the edited part would pass 1,000,000 bytes, remove from the old part and add to the newest in one batch. A batch over two docs is all or nothing (tested: one doc too big, neither changed).
4. **Undo.** A deleted set is in no part, so Undo has no home for it. Remember the last home by id; fall back to the newest part.
5. **`savedVersions` (app.js:70)** removes older versions of an item. Each remembered version needs the name of its part, or the removal goes to the wrong doc and an old copy comes back.
6. **Start the next part well before full.** Offline sets land later, from devices that don't know about each other. Start the next at 900,000 bytes counted with the 32: about 6,040 typical sets, with room for about 1,000 more. A phone still on the old version also keeps saving into `logs` in that room.
7. **Two devices starting `logs-2` at once is safe** if both use `arrayUnion` with `merge: true`. Tested on a stand-in record with one device offline: all 3 items kept. A plain `set()` would lose one side.
8. **Import** can be larger than one part and must be split. Undo removes from several parts in one batch.
9. **Nutrition** needs the same code, so build it for a list of keys, not only `logs`.

### Offline opening
`LATER_DOCS` works for a merged list, but giving each possible part its own key means 8 extra reads and listeners per list and 16 more names in the missing-docs list. Better: one listener on the range of names, `documentId() >= 'logs'` and `<= 'logs-9'`. Checked on the emulator:
- it finds `logs` and `logs-2`, and works offline from the local copy;
- a missing part is not an error, unlike `get()` on a missing doc offline (`unavailable`);
- a batch over two docs arrives as one update, so a set moving between parts never flickers or shows twice on that device;
- `nutrition` to `nutrition-9` does not pick up `nutritionGoals`.

Guard to keep: if the result is from the local copy and `logs` itself isn't in it, stop with today's "can't open" error. An empty result offline is not proof of an empty account.

One case left: a device whose local copy has never seen `logs-2`, opened offline, shows the older sets only. Saving is safe, since it only adds. Deleting an exercise there would leave its unseen sets behind.

### Old versions still open
The service worker asks the network first (sw.js `openPage`), so an old version runs only when the page has been left open since before the release, or opens offline, or the connection takes over 5 s. Today's version with a `logs-2` in place (first two reproduced, the rest read in the code):
- shows only the sets in `logs`;
- **deletes an exercise without asking**, since it sees no sets, and leaves its sets in `logs-2`;
- export leaves out `logs-2`, so a backup is incomplete;
- "last time", PRs and set numbers are out of date, and an import may add duplicates.

It never erases `logs-2`. That is why there are two weeks between releases.

### Rules
`firestore.rules` lets any name be read and deleted but only listed names be created or changed. Reproduced: writing `logs-2` today gives `permission-denied`; reading is allowed. If Release 2 ships before the rules, every new set on a rolled-over account is refused. New condition (not run yet; test 10 covers it):

```
&& (key in [ ...the same list... ] || key.matches('(logs|nutrition)-[2-9]'));
```

Nine records per list is about 54,000 typical sets, 13 years at 80 a week. It raises the most one account can store from about 15 to 31 MiB, against 1 GiB free for the whole project. Add the new names to the check at tests/specs/sync.spec.js:246.

### Costs and limits (official docs, read Dec 23, 2026)

| | Limit | Meaning here |
|---|---|---|
| Document | 1 MiB | The problem |
| Index entries per document | 40,000, and 8 MiB in all | Google makes one per list item. 9,985 sets is fine; size is estimated at 3 MB |
| Changes per document per save | 500 | One `arrayUnion` of many sets is one. Fine |
| One request | 18 MiB | A very large import could need splitting |
| Free per day, whole project | 50,000 reads, 20,000 writes, 20,000 deletes | Shared by everyone who uses the app |
| Free storage / download | 1 GiB / 10 GiB a month | See traffic |

- [Limits](https://firebase.google.com/docs/firestore/quotas), [billing](https://firebase.google.com/docs/firestore/pricing), [indexes](https://docs.cloud.google.com/firestore/native/docs/standard-index-overview).
- A listener that was disconnected for more than 30 minutes is billed as a new query. A query costs at least one read.
- Google advises exempting large lists you don't search by. The app has no `where` or `orderBy` queries, so `value` could be exempted. It saves storage only and is not needed for this work.
- Download may run out before storage: 80 sets a week on a nearly full record is about 0.8 GB a month for one person at the emulator's sizes. A new, smaller record resets that, which is a second benefit. The start-next size could later be lowered for speed alone.

## 3. Three designs

| | A. Extra docs when full (recommended) | B. One doc per year | C. One doc per set |
|---|---|---|---|
| Risk to existing data | Low. Nothing moves | Low if old sets stay in `logs`, higher if they are sorted into years | High. Every set is rewritten, and a half-done move needs care |
| Who is affected | Only accounts past about 6,000 sets | Everyone, from the first new-year set | Everyone |
| Can it still fill up? | Not for 13 years at 80 a week | **Yes.** 120 sets a week with notes and long names is 6,260 sets, 1.28 MB. A big import of one year too | No |
| Reads to open after 30 minutes | 1 per part | 1 per year of training | **1 per set.** 8,000 sets opened 3 times a day is 24,000 reads, half the free amount for everyone |
| Download per logged set | Up to 2.4 MB, small after a new part starts | Similar, resets each year | Under 1 KB |
| Import of 8,000 | A few writes | A few writes | 8,000 writes, 40% of a day for the project |
| Offline | As now | As now, plus which year a backdated set goes in | Good, and two edits of one set can't leave two copies |
| Old versions | See old sets only, large accounts only | Miss new sets for everyone | Miss everything new |
| Code (my estimate) | 120 to 150 lines, mostly in `syncWrite()` | 150 to 180 plus a year rule | 300 or more, plus a migration |

**Recommendation: A.** C is the cleanest on paper and the best on download, but it needs a migration and could use up the free daily reads. B adds a rule and still has a ceiling. Reconsider C only if the app moves to a paid plan with many users.

### How A works

State for each list with parts: `parts[key] = Map(docName -> texts)`.

- **Reading:** join parts in number order into one new array; `cloudData[key]` stays an ordinary list.
- **Saving:** compare the new list with all parts together.
  - Removed item: `arrayRemove` in every part that has that text.
  - Added item whose id was just removed (an edit): same part, unless that part would pass 1,000,000 bytes.
  - Added item with a remembered home (Undo): that part, same size rule.
  - Any other added item: the newest part. If it is past 900,000 bytes **and starting parts is on**, the next number. For a large import, repeat.
  - All in one batch.
- **Starting parts is off** (Release 1): new items go to the newest part that exists.
- **At `logs-9` and full:** the full-account message.
- Old sets may share an id, so homes are found by text first and id second.

## 4. Early warning and the small first step

Count = `storedBytes()` + 32 per item. Limit = 1,048,576.

| Level | Exact threshold | Typical sets | Left at 80 / 120 a week, worst case | Show |
|---|---|---|---|---|
| Heads-up | 838,861 bytes (80%) | 5,630 | 17 / 11 weeks | A line in Tools > Data, and once as a message |
| Nearly full | 943,718 bytes (90%) | 6,333 | 8 / 5 weeks | The line stays on Workout > Log until dealt with |
| Full | The set doesn't fit by the confirmed rule | | | Refuse before saving, keep what was typed |

If the test shows no 32 bytes, drop it from the count: the same percentages become about 7,170 and 8,066 typical sets.

**Can ship first, alone: yes.** It changes no stored data and can be undone by reverting.
- The size count with 32 per item, used by the message and the import guard.
- The warning, for sets and food separately.
- The "full" check before saving. It works offline, because the local copy includes sets still waiting. This ends the silent loss on one device. Two devices filling the last room at once can still lose sets silently; the wide margin in A fixes that.
- Better words: say deleting makes room and exporting doesn't, and name the food list. Mock up the wording for Joseph first.

Until the 32-byte question is settled, the "full" check should use today's smaller count, so it never blocks a set that would have saved.

If Release 2 ships well before anyone reaches 5,600 sets, the warning is only a safety net. Count the owner's sets first (export, count Set and Cardio rows): it decides how urgent this is.

## 5. Test plan, rollout, rollback

### Tests (made-up accounts on the emulator)
1. Fill to 899,000 bytes, log 30 sets: `logs` stops, `logs-2` starts, no set in both, total right after reload.
2. Edit, delete and Undo a set in each part: only that part changes. Same with two sets sharing an id, and two identical sets.
3. A long note on a set in a part near 1,000,000 bytes moves in one step; nothing lost or doubled.
4. **The trap:** with `logs-2` present and starting off, log one set: `logs` must not grow by more than that set.
5. Offline: roll over with no signal, close, reopen, reconnect. Open offline when `logs-2` was never on the device. First-ever open offline still refuses.
6. Two devices roll over at once, one offline; two devices edit the same set.
7. Import larger than one part, then undo; import again to check duplicates are found across parts.
8. Delete an exercise with sets in both parts; export row count; delete account leaves no docs; sign out and into a small account.
9. Today's version against an account with `logs-2`: nothing in `logs-2` is lost.
10. Rules: `logs-2` to `logs-9` and `nutrition-2` to `nutrition-9` allowed, `logs-10`, `logs-1` and `plans-2` refused, another account refused.
11. The same for nutrition (1, 2, 5, 6).
12. Afterwards by hand on an iPhone with a second, non-owner account past 6,100 made-up sets: gym-style offline use, Home Screen app.

### Order
1. Size test on a throwaway project. Count the owner's sets.
2. Small first step (section 4).
3. Joseph publishes the new rules and checks them in the playground. Today's app is not affected, so this can be done early. It must be done before Release 2.
4. Joseph exports. Release 1 ships with starting off. Check on the second account with a hand-made `logs-2`.
5. Two weeks, and every device opened once. Joseph exports again.
6. Release 2: one switch from off to on.
7. Update notes/data.md, notes/todo.md, notes/tools.md and the import message ("about 8,000 sets in all").

### Rollback
- **First step:** revert.
- **Release 1:** revert freely while no real account has a second part.
- **Release 2:** turn the switch off. Existing parts keep working and no new ones start. Never go back past Release 1 once a real `logs-2` exists: sets would be hidden (not lost) until it returns.
- **Rules:** leave the new ones published. The old rules would refuse saves to existing parts.
- Nothing is ever moved out of `logs` in bulk, so the history from before Release 2 stays where every version can read it.

## Not checked
- The live project: plan, published rules, usage, the owner's set count, and the 32-byte question.
- What the live service sends per set after compression, and whether iPhone Safari behaves the same offline (only desktop Chromium at phone size was used).
- What exactly happens on the free plan when a daily amount runs out. The quota page only says more needs billing turned on.
