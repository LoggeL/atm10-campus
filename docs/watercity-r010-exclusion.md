# R0-10: exact five-original safety exclusion

This is a prospective app/controller fence for two replacement houses and their
existing local access. It is **not** a construction or native-readiness grant.

## Scope

Only these exact retired originals are denied:

| Original plan ID | Source package |
|---|---|
| `EREBOR_E25_AUSHUB_AP1040_M9200_X1088_Y64_Z-9152_R5` | E25_008 |
| `EREBOR_E25_AUSHUB_AP1200_M9200_X1120_Y64_Z-9152_R5` | E25_008 |
| `EREBOR_E25_BAU_AP1040_M9200_X1088_Y64_Z-9152_R5` | E25_008 |
| `EREBOR_E25_BAU_AP1200_M9200_X1120_Y64_Z-9152_R5` | E25_008 |
| `EREBOR_E25_BAU_AP1040_M9040_X1088_Y64_Z-9120_R5` | E25_009 |

The source policy binds their original NBT hashes, deterministic upload identities,
origins, sizes and package provenance. Renaming or relabelling known content does
not revive it. There are no replacement aliases, rewritten archives, changed
assignments, fabricated completion receipts or additional retired files.

Four originals intersect the 830 remaining house targets. The fifth intersects
22 access-headroom cells. The publication audit decodes actual writes, ignores
only structure void, distinguishes air clears from solids and traces both house
doors through the existing local floor mask. Completed intersecting plans remain
in the conservative publication overlay; their receipts are retained, never used
as proof of present air. No loaded-world clearance is inferred from that overlay.

## Enforcement and preservation

- Catalogs, cached returns, published resolution, selection admission, Watercity
  allocation, signed mutation transport and real host entrypoints deny the five.
- Context is revalidated after asynchronous checks. Cached host/supply authority
  is reauthorized; an ambiguous response is not native drainage or replay permission.
- Policy 2 appends versioned immutable ledger/audit tables and scoped triggers in
  one `BEGIN IMMEDIATE` transaction, using the exact fresh reviewed proof digest.
  A four-file predecessor requires explicit append-only supersession with its own
  validated proof digest. Missing/changed triggers and source/protection drift
  fail closed.
- Direct SQL reservation/completion attempts for these originals are denied.
  Both original source packages are protected from update/deletion. Existing
  assignments, receipts, unrelated settings and historical downloads are preserved.
- The host installer accepts only complete pinned predecessor states, preserves
  each file's newline convention and unrelated bytes, stores exact backups and
  verifies its writes. Both shipped zipapps carry the same guard/config. Their
  commissioning modes are not the exclusion installer.

## Explicit administrator operations

Use the existing database and separately supplied sealed inputs. Review the fresh
read-only result and make an integrity-checked consistent backup before applying.
Never replace production with a rehearsal database or reuse a stale proof digest.
The private input layout is defined by `input()` in the ledger implementation;
no private fixtures, captures or deployment configuration are shipped here.

```sh
node src/watercity-r010-admin.mjs --db EXISTING_DB --inputs SEALED_INPUT_ROOT --review

# Fresh ledger only:
node src/watercity-r010-admin.mjs --db EXISTING_DB --inputs SEALED_INPUT_ROOT --apply \
  --expected-revision 0 --expected-proof-sha256 EXACT_FRESH_REVIEW_SHA

# Alternatively, explicit validated predecessor supersession:
node src/watercity-r010-admin.mjs --db EXISTING_DB --inputs SEALED_INPUT_ROOT --supersede \
  --expected-revision 1 --expected-proof-sha256 EXACT_FRESH_REVIEW_SHA \
  --expected-previous-proof-sha256 EXACT_PREDECESSOR_SHA

node src/watercity-r010-admin.mjs --db EXISTING_DB --verify

python3 tools/watercity/install-r010-exclusion.py --controller-dir EXISTING_CONTROLLER
python3 tools/watercity/install-r010-exclusion.py --controller-dir EXISTING_CONTROLLER --apply
python3 tools/watercity/install-r010-exclusion.py --controller-dir EXISTING_CONTROLLER --verify
```

The installer makes no service, RCON, ComputerCraft or script-reload calls. Load
reviewed changes only through a scoped controller-only rollout, after checking
that active mutation handlers have drained. Preserve mounts, effective environment
and persisted deployment settings. No Minecraft JVM restart or script reload is
part of this operation.

## Verification boundary

Tests cover actual predecessor supersession, transactional races and rollback,
unchanged retained rows/source packages, disk reopen, CLI readback, all five SQL
identities, authenticated retained-row handlers, packaged guards and exact host
installation states. Private evidence-bearing tests use separately supplied
fixtures; private paths, credentials and account identifiers are excluded from
this repository and its publication history.

This fence does not establish empty ComputerCraft/AP queues, resolved AE futures,
zero Create flights, complete native ticket drainage, installed instrumentation
or current loaded-world protection/support. It does not start a cannon, change a
startup program, load a ticket or authorize a future coordinated Minecraft
startup. Readbacks retain `permission:false`, `nativeReady:false`, `job:null`.
