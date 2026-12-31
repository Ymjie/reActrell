# Repetition floor when the trigger space exceeds the record budget

Refines `replay-acceptance-coverage@1` (its step 3, "embed each trigger ≥3×").

**When:** an acceptance replay must cover a large trigger space under a hard
length cap, and the guide's ≥3× redundancy no longer fits.

**Rule:** compute the floor first: `windows = cap - 2`, `needed = |trigger space| × 3`.
If `needed > windows`, ≥3× is impossible — say so explicitly rather than silently
dropping redundancy. Then check the spec's fault wording: if every occurrence of a
trigger deterministically produces a wrong display ("只要出现该记录…"), coverage ≥1×
per trigger is sufficient for detection; repetition is only insurance against
intermittent wording ("偶尔/可能").

**Near-optimal construction for ordered-triple trigger spaces** (kiosk case: legal
3-screen records): model screens as graph nodes, single presses as directed edges;
valid triples = length-2 paths = arcs of the line digraph L(G). L(G) is balanced
after duplicating a matching between its excess-in and excess-out nodes
(duplicate arc direction: excessIn → excessOut; getting this backwards makes the
Euler tour invalid). Euler tour of L(G) covers every triple with one window each,
length ≈ |triples| + imbalance + small repair for the linear wrap point (a closed
tour loses its wrap pair; re-create it by appending the first move plus a return
edge if that pair is required). Kiosk result: 84 triples in 93 screens (cap 125).

**Verify independently:** re-derive the trigger space from the spec in the checker
(no shared code with the builder); fault-inject one trigger at a time; note that a
literal "stale value" fault model can be invisible when first==last screen price —
rely on the spec's explicit guarantee only if the spec states it.