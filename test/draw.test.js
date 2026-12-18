import test from "node:test";
import assert from "node:assert/strict";
import { pickGiftee, lastName, sameLastName } from "../src/draw.js";

const people = (names) => names.map((name, i) => ({ id: i + 1, name, giftee_id: null }));

function drawAll(list, order = list.map((p) => p.id)) {
  for (const id of order) {
    const g = pickGiftee(id, list);
    assert.ok(g, `no giftee for ${id}`);
    list.find((p) => p.id === id).giftee_id = g.id;
  }
  return list;
}

function shuffled(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

test("lastName handles accents and single names", () => {
  assert.equal(lastName("João  Simões"), "simoes");
  assert.equal(lastName("Madonna"), null);
  assert.ok(sameLastName("Ana Simões", "Rui Simoes"));
  assert.ok(!sameLastName("Cher", "Cher"));
});

test("every draw is a valid derangement, in any order", () => {
  for (let run = 0; run < 2000; run++) {
    const n = 3 + (run % 12);
    const list = people(Array.from({ length: n }, (_, i) => `Person ${i} Fam${i % 3}`));
    drawAll(list, shuffled(list.map((p) => p.id)));
    const giftees = list.map((p) => p.giftee_id);
    assert.equal(new Set(giftees).size, n, "each name drawn once");
    for (const p of list) assert.notEqual(p.giftee_id, p.id, "nobody draws themselves");
  }
});

test("same last name is avoided whenever possible", () => {
  for (let run = 0; run < 1000; run++) {
    const list = people(["Ana Silva", "João Silva", "Maria Costa", "Pedro Costa", "Rui Santos", "Eva Santos"]);
    drawAll(list, shuffled(list.map((p) => p.id)));
    for (const p of list) {
      const g = list.find((x) => x.id === p.giftee_id);
      assert.ok(!sameLastName(p.name, g.name), `${p.name} -> ${g.name}`);
    }
  }
});

test("falls back to same last name only when unavoidable", () => {
  for (let run = 0; run < 300; run++) {
    // 4 Silvas and 1 Costa: some Silva must give to a Silva.
    const list = people(["A Silva", "B Silva", "C Silva", "D Silva", "E Costa"]);
    drawAll(list, shuffled(list.map((p) => p.id)));
    assert.equal(new Set(list.map((p) => p.giftee_id)).size, 5);
    for (const p of list) assert.notEqual(p.giftee_id, p.id);
  }
});

test("returns null for someone who already drew", () => {
  const list = people(["A", "B", "C"]);
  list[0].giftee_id = 2;
  assert.equal(pickGiftee(1, list), null);
});
