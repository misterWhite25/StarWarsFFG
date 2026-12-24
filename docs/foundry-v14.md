# Foundry VTT 14 migration

## Target and status

- Branch: `misterWhite-foundry-v14`.
- Starting commit: `a0a0b546e6171551bf37c55e2420eaafc0a04e56`.
- Target runtime: Foundry VTT 14.367 (stable), checked 2026-09-09.
- Existing Windows runtime: Foundry VTT 13.351, serving the live `Star Wars` world on port 30000.
- Current status: **33/33 v14 integration tests pass against the installed development archive**, **40/40 isolated compatibility tests pass**, and **5/5 targeted browser tests pass on v13**. The representative v13 backup completed core migration to 14.367 and now opens in the GM client. Acceptance checks on existing documents remain in progress; full compatibility is **not yet verified**.
- Manifest: minimum 13, verified 13, maximum 14. Maximum permits development testing; it is not a verification claim.

## Changes prepared

Chat creation uses `author` and `style`. Chat rendering listens for `renderChatMessageHTML` and adapts its HTMLElement to the existing jQuery handlers. The dice audio call uses the namespaced AudioHelper.

The roll boundary selects the correct core setting and API for v13/v14, accepts older macro roll-mode arguments, and returns plain document data for `create: false`. In v14 `public` is the public mode; the legacy `roll` sentinel uses the saved mode. Initiative hides otherwise-public rolls for hidden combatants. The group manager uses the current private roll option for obligation/duty triggers. The chat dice button now sits beside the v14 message-mode controls.

Active Effect creation uses string change types on v14 and numeric modes on v13. Rank updates retain a change's type, phase and priority. The Actor override forwards the application phase and prepares Force bonuses only during the initial phase, excluding inactive effects. The sheet builds plain display data from v14's system.changes and prepared duration label, avoiding core compatibility setters. The combat tracker reads actor effects rather than removed token fields.

The v14 base Active Effect data model retains FFG's `system.duration` field, so once-per-roll and combat effects survive saving and expire through the existing system handlers.

Item-sheet cleanup traverses item system data, avoiding circular Document references in the v14 sheet context. Item drops retain adjusted item values while copying effects from source data: prepared permanent durations contain Infinity and cannot be persisted.

Item sheets enrich a plain copy of the Item rather than its live data. New species build missing inherent effect changes on their first edit. Equipment effects synchronize after item creation and accessory drops; installed vehicle components remain active without a character equip toggle.

Item preparation is synchronous, as required by Foundry's document lifecycle. The previous asynchronous override allowed sheet snapshots to run before talent-tree visibility and calculated item values were ready.

The public Karlinator fork was examined as a reference. Its changes are not merged: its manifest claim does not establish coverage of dice, message privacy or effects for this newer upstream checkout.

Selected improvements from salohcin714's upstream PR #2280 were adapted in a follow-up: shared effect adapters, persisted effect migration with retries, modern macro APIs, and broader tests. See [implementation details and attribution](upstream-v14-integration.md).

## Validation performed

`npm run compile` succeeds on the starting checkout. Its generated CSS differs from the checked-in file; that unrelated output was not included in this migration.

Initial ESLint baseline: **119 errors and 466 warnings**. The first compatibility pass introduces no additional error messages. Existing errors remain and are not evidence of v14 compatibility.

Current ESLint result: **110 errors and 464 warnings**, with no new error messages compared with that baseline and no rule-severity changes. Sass compilation succeeds in an isolated build directory, without changing the repository's pre-existing generated CSS.

Run the isolated document-boundary tests with:

```bash
npm test
```

This checks the syntax of 93 module files and runs 40 tests against the actual system helpers with stubbed Foundry interfaces. They cover message modes and privacy data, deferred messages, effect source/prepared boundaries, native and legacy updates, migration traversal and retries, duration metadata and generated macros. They **do not** establish actual client permissions, rendering, serialization or core data migrations. Those require the runtime checks below.

## Isolated Foundry environment

Use a separate Foundry 14 installation and a separate User Data folder. Do not launch this development system against the live Windows User Data folder. The tests create and delete documents.

The official `FoundryVTT-Node-14.367.zip` was installed and activated. Node 24.15.0 satisfies its declared requirement of `>=24.13.1 <25.0.0`.

Installed WSL locations:

```text
/home/tonio2581/foundry-v14/          Application files
/home/tonio2581/foundry-v14-data/     Migrated campaign copy for manual acceptance
/home/tonio2581/foundry-v14-pr2280/data/  Disposable v14 browser-test data
/home/tonio2581/foundry-v14-pr2280/v13/data/  Disposable v13 browser-test data
```

The manual acceptance instance uses port 30001, with UPnP disabled. Its `Data/systems/starwarsffg` links to this repository. The follow-up browser tests use a separate instance on port 30002, whose system link points to the extracted development archive. Its disposable world is:

```text
ID:    starwarsffg-v14-test
Title: Star Wars FFG v14 Test
MJ:    Gamemaster
```

The separate `Player2` account is used for permission checks. There are no add-on modules. Do not open the test Gamemaster account in another browser while running Playwright: Foundry does not permit a second session to select an already-connected user.

To start the v14 browser-test installation from an Ubuntu terminal when it is stopped:

```bash
/home/tonio2581/.nvm/versions/node/v24.15.0/bin/node \
  /home/tonio2581/foundry-v14/main.js \
  --dataPath=/home/tonio2581/foundry-v14-pr2280/data --port=30002 --upnp=false \
  --world=starwarsffg-v14-test
```

Open `http://localhost:30002` in the Windows browser. Stop a foreground server with Ctrl+C. Keep Node 24 selected when running npm commands; the machine's default Node 20 cannot run this Foundry release.

Copy `.env.example` to `.env` and set the actual test server URL. Browser setup checks the title/version before joining and checks the world ID, system and generation after joining. The title/version check is deliberately before GM login because login can itself trigger system migration.

After preparing the browser runtime and launching the disposable world:

```bash
npm run test:e2e -- --trace on
```

To check all eight guided creation steps in French, enable Babele and Steelers Core Rule in the disposable world and run

```bash
npm run test:e2e:creation
```

The scenario checks species choices, career and specialization ranks, XP, motivations, and the saved character and token names. When the Steelers Equipment pack is available, it also buys a weapon and checks the credit balance and final inventory.

Run the two-player stock and advancement scenarios on their own with:

\`\`\`bash
npm run test:e2e:multiclient
\`\`\`

This suite signs in as Gamemaster and creates two temporary player accounts with independent browser sessions. It checks the last unit of a shared armour or vehicle kit and the XP balance after purchases made from a character sheet and a specialization tree. It also checks manual XP adjustments and the rollback and retry of a Force upgrade when Foundry vetoes the XP write. The test removes its fixture documents and accounts from the configured disposable world.

The login locators now support v13's select and v14's user picker. The player test explicitly starts with empty storage state, so it does not reuse the Gamemaster's server session.

The suite contains 16 effect scenarios, 11 runtime compatibility scenarios in `e2e/runtimeCompatibility.spec.js`, and 6 additional scenarios in `e2e/compatibilityCoverage.spec.js`. Playwright is aligned to 1.62.1; its Chromium 151 satisfies Foundry 14's minimum Chromium 146. The previous pinned test runner downloaded Chromium 141, which is unsupported. Software WebGL is configured for WSL/CI. Tests run serially against the shared disposable world, using separate session files for each Foundry generation.

The integration scenarios cover all seven narrative dice, standard and mixed pools, automatic symbols and cancellation, serialization, deferred messages, and actual public/GM/blind/self visibility in separate player and GM sessions, including reloads. They also exercise the five actor types, item sheets and talent trees, Force effect phases and persistence, once-per-roll and combat effect expiration, hidden initiative, combat slot claims and turn progression, and destiny rolls and pool synchronization across two clients.

The complete integration suite passed **33/33 in 6.3 minutes** against the installed development archive on 2026-09-09. The archive contains 435 distributable files and was extracted into a separate package directory; the test server loaded that directory instead of the checkout during this run. Its SHA-256 is `7c4792738557a216920221fe08d2d7832edbf1eb71f122b515b7019314f7dc44`.

Five targeted browser scenarios also passed on Foundry 13.351, using Node 22.23.2 and a separate data folder on port 30003. They cover actual weapon/skill macro rolls, importer window initialization, all Actor/Item subtypes, registered sheets, and form persistence. The full effect/privacy suite was not rerun on v13. Neither opening an importer window nor these tests establish successful full dataset imports or optional-module compatibility.

The browser fixtures now complete the purchase/grant dialog and close the specific software-rendering warning that otherwise covers sheet controls. Stat checks assert saved-looking field values rather than accidentally filling them; accessory tests require equipping a character's item before its bonuses apply. Failures attach test document data to the Playwright trace for diagnosis.

## Cold opening of the market and kit catalogue

On 2026-12-11, the disposable world ran Foundry 14.370 in WSL with the six installed Steelers compendiums at version 0.0.5. Each sample opened a fresh Chromium context on a local server that was already running. The timer started after Foundry was ready and ended when a search field and results were available. The market ran in local window mode. The test vehicle and armour had six and three attachment slots respectively.

| Window | Median in 10 openings | Slowest opening |
| --- | ---: | ---: |
| Intergalactic Market | 144 ms | 195 ms |
| Armour kits | 228 ms | 263 ms |
| Vehicle kits | 257 ms | 320 ms |

The market listed 2,181 articles. In a separate series of eight openings, its planet field became usable in a median of 275 ms, with a slowest time of 314 ms. The Equipment pack contained 1,994 records and its live index request accounted for most of the kit delay. Median index request duration in the first series was 182 ms for armour and 211 ms for vehicles.

The kit workshop now requests a live projection of the Equipment pack by item type. The full Foundry pack index stays available to compendium browsing. Reopening the workshop reuses the filtered result until Foundry reports a change to the pack.

An alternating before-and-after run on the same server opened each variant in ten fresh Chromium contexts per sheet type. The timer ended when the search field and the first results were usable.

| Workshop | Median before | Median after | Gain | Equipment rows before / after |
| --- | ---: | ---: | ---: | ---: |
| Armour | 218 ms | 165.5 ms | 24% | 1,994 / 219 |
| Vehicle | 249 ms | 163.5 ms | 34% | 1,994 / 202 |

The median Equipment request fell from 152 to 112.5 ms for armour and from 175 to 120.5 ms for vehicles.

## Representative v13 world copy

An existing Foundry backup dated 2026-06-11 was restored into the isolated v14 data directory. Its metadata identifies core 13.351 and system 2.0.3. The copied world keeps ID `star-wars` for its asset references, with title **Star Wars v13 Migration Test**. The original Windows world and backup were not modified.

On 2026-09-09, Foundry created an additional backup of the isolated copy and completed its core migration. The copied manifest now records 14.367. The server logged 1,457 migrated Actor records (including the adversary compendium), 91 ChatMessages, 5 FogExplorations and 14 Scenes across five migrated databases, without warnings or errors during that migration. Foundry automatically disabled modules and active scenes as part of the generation upgrade.

The user signed in with the GM account and the migrated client initializes, displaying existing actors, scenes and historical chat rolls. The first view showed missing portraits, tokens and scene backgrounds because media outside the world backup had not been copied. The `assets/Star Wars`, `assets/Misc` and `worlds/star-wars/assets` media directories were copied from the Windows installation into the isolated data directory: 903 files (442,367,180 bytes) were added and verified by SHA-256, while 13 existing files were retained. The Windows source files were not modified. A fresh client view now renders the Mos Zandari background correctly.

The world database remains the 2026-06-11 backup; copying current media does not update it to the latest live campaign state. The existing Dodge character sheet opens with its portrait, characteristics, skills, species, career and specializations. Broader existing-document checks and persistence of subsequent edits remain outstanding. Optional modules and importers require separate checks.

## Runtime acceptance checklist

- [x] Server starts as 14.367 and loads this checkout's system.
- [x] A fresh world initializes without blocking console/server errors.
- [x] Character, minion and vehicle creation, editing, item drops and persistence work.
- [x] All seven narrative dice, standard dice, mixed pools, automatic symbols, cancellation and serialization work.
- [x] Public, GM, blind and self rolls have the correct visibility in separate MJ/player sessions, including after reload.
- [x] Initiative for hidden combatants stays private; combat creation, slot claims and turn progression work.
- [x] Destiny point rolls, spending and synchronization work across clients.
- [x] Effects on actors/items apply correctly, preserve phases/priorities, display durations and expire as expected.
- [x] Existing Playwright effect tests pass in the disposable world.
- [x] A representative v13 backup completes core migration and persists the migrated databases; source world remains untouched.
- [x] The migrated world initializes in the GM client and an existing character sheet opens with its data and portrait.
- [ ] Broader existing-document checks and persistence of subsequent edits pass in the migrated world.
- [ ] Importers and supported optional module integrations are checked separately.
- [x] A packaged archive installs and reproduces the verified behavior.

Update `compatibility.verified`, the release version and the fork's download URLs only after runtime acceptance. No release has been published.

## Primary references

- [Foundry 14.367](https://foundryvtt.com/releases/14.367)
- [v14 removals](https://github.com/foundryvtt/foundryvtt/issues/13436)
- [ChatMessage API](https://foundryvtt.com/api/v14/classes/foundry.documents.ChatMessage.html)
- [Roll API](https://foundryvtt.com/api/v14/classes/foundry.dice.Roll.html)
- [Active Effect change types](https://foundryvtt.com/api/v14/variables/CONST.ACTIVE_EFFECT_CHANGE_TYPES.html)
- [Actor effect phases](https://foundryvtt.com/api/v14/classes/foundry.documents.Actor.html#applyActiveEffects)
