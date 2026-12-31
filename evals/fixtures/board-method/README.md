# Acceptance-replay data that must catch fault-injected variants

**When:** you must ship a query/replay file (ordered calls to one stateful instance) that
(a) passes on the known-good implementation and (b) catches every test version of several
fault classes, where each fault class is described only by a *trigger space* (e.g. "one wrong
static combo", "a switch lost on a specific option+direction", "an X,Y,X switch-back that
lingers for a specific option+departure value").

**Method:**
1. Enumerate the *full trigger space* of each fault class from the spec, not a sample:
   - static-text: every legal combination (here all 3×2×2 = 12 states);
   - lost-switch: every **directed** single-option transition (panel has 6 directions,
     slot 2, lang 2 = 10), each appearing as an *adjacent pair that changes exactly that one
     option*;
   - switch-back residue: every (option, departure-value) pair needs a consecutive
     `X,Y,X` window where `X` and `Y` differ in exactly that one option and `X` carries the
     departure value.
2. Compose one ordered sequence that contains all of those patterns. A panel Euler tour
   `A,B,C,A,C,B,A` inside a fixed context covers all 6 directed panel switches at once;
   repeat tours across contexts to also visit every state. Append explicit `X,Y,X` triples.
3. **Redundancy:** embed each trigger ≥3× with varied middles/contexts. The spec said the
   trigger is deterministic per option/direction/departure-value, but "sometimes/may" wording
   plus a generous record budget makes repetition cheap insurance against an intermittent fault.
4. **Verify with your own fault simulator** (the decisive step): import the good impl and
   assert 0 mismatches; then for *every* fault-class member inject a faulty wrapper
   (static sentinel; return-previous on the directed change; return-`Y`/`X` on the triple) and
   assert ≥1 mismatch. Also assert schema (field count, domains, expect formula, record cap) by
   re-parsing the written file. Treat "≥1 mismatch = caught"; the good impl passing is necessary
   but not sufficient.

**Pitfalls:** expected text must be produced by the *same* formula as the good impl (watch
unicode like `é`); a multi-option adjacent change does NOT trigger a single-option fault, so
coverage pairs must change exactly one option; slot is an integer in JSON but a string inside the
expect text.