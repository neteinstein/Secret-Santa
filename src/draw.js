// Drawing logic for Secret Santa.
//
// Draws happen one at a time: when a person claims their name, a giftee is
// picked for them on the spot. To guarantee the draw can always be completed
// for everybody who has not drawn yet, every candidate is checked with a
// bipartite matching: the candidate is only accepted if the remaining givers
// can still each be given a distinct remaining receiver (never themselves).
//
// Preferences, in order:
//   1. giftee has a different last name AND the rest can still be completed
//      using only different-last-name pairs;
//   2. giftee has a different last name AND the rest can be completed at all;
//   3. giftee has the same last name (only when nothing else works).

/** Last name of a full name: the last word, lower-cased and without accents. */
export function lastName(name) {
  const words = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length > 1 ? words[words.length - 1] : null;
}

export function sameLastName(a, b) {
  const la = lastName(a);
  const lb = lastName(b);
  return la !== null && la === lb;
}

/**
 * Whether every giver can be given a distinct receiver.
 * givers / receivers: arrays of {id, name}; same length.
 */
export function hasPerfectMatching(givers, receivers, strict) {
  if (givers.length !== receivers.length) return false;
  const allowed = (g, r) => g.id !== r.id && !(strict && sameLastName(g.name, r.name));
  const matchOfReceiver = new Array(receivers.length).fill(-1);

  const tryAssign = (gi, seen) => {
    for (let ri = 0; ri < receivers.length; ri++) {
      if (seen[ri] || !allowed(givers[gi], receivers[ri])) continue;
      seen[ri] = true;
      if (matchOfReceiver[ri] === -1 || tryAssign(matchOfReceiver[ri], seen)) {
        matchOfReceiver[ri] = gi;
        return true;
      }
    }
    return false;
  };

  for (let gi = 0; gi < givers.length; gi++) {
    if (!tryAssign(gi, new Array(receivers.length).fill(false))) return false;
  }
  return true;
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pick a giftee for `giverId`.
 * participants: array of {id, name, giftee_id} for the whole event.
 * Returns the chosen participant, or null if no valid giftee exists.
 */
export function pickGiftee(giverId, participants, rng = Math.random) {
  const giver = participants.find((p) => p.id === giverId);
  if (!giver || giver.giftee_id != null) return null;

  const taken = new Set(participants.filter((p) => p.giftee_id != null).map((p) => p.giftee_id));
  const available = participants.filter((p) => !taken.has(p.id));
  const otherGivers = participants.filter((p) => p.giftee_id == null && p.id !== giverId);

  const candidates = shuffle(
    available.filter((p) => p.id !== giverId),
    rng,
  );
  const differentLast = candidates.filter((c) => !sameLastName(giver.name, c.name));
  const sameLast = candidates.filter((c) => sameLastName(giver.name, c.name));

  const completes = (c, strict) =>
    hasPerfectMatching(
      otherGivers,
      available.filter((p) => p.id !== c.id),
      strict,
    );

  return (
    differentLast.find((c) => completes(c, true)) ||
    differentLast.find((c) => completes(c, false)) ||
    sameLast.find((c) => completes(c, false)) ||
    null
  );
}
