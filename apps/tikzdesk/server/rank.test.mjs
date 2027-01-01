// The order of image-to-TikZ versions, on small drawn pictures.
import test from "node:test"; import assert from "node:assert/strict"; import { inkOf, similarity } from "../src/rank.ts";
const sheet = (w, h, bg = [255, 255, 255]) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4); return { data, width: w, height: h }; };
const box = (p, x, y, w, h, c = [0, 0, 0], t = 0) => { for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) if (!t || u < x + t || u >= x + w - t || v < y + t || v >= y + h - t) p.data.set([...c, 255], (v * p.width + u) * 4); return p; };
const figure = (p, dx = 0, dy = 0, c = [200, 30, 30]) => { box(p, 20 + dx, 20 + dy, 60, 40, c, 2); box(p, 120 + dx, 20 + dy, 60, 40, [0, 0, 0], 2); return box(p, 80 + dx, 39 + dy, 40, 2); };
const A = figure(sheet(200, 80));
test("the same picture scores 1, wherever it sits", () => { assert.ok(similarity(inkOf(A), inkOf(A)) > .999); assert.ok(similarity(inkOf(A), inkOf(figure(sheet(400, 300), 90, 70))) > .99); });
test("a missing line, a wrong colour and a wrong shape all cost something", () => {
  const a = inkOf(A), noLine = box(box(sheet(200, 80), 20, 20, 60, 40, [200, 30, 30], 2), 120, 20, 60, 40, [0, 0, 0], 2), blue = figure(sheet(200, 80), 0, 0, [30, 30, 200]), full = box(box(sheet(200, 80), 20, 20, 60, 40, [200, 30, 30]), 120, 20, 60, 40);
  for (const p of [noLine, blue, full]) assert.ok(similarity(a, inkOf(p)) < .99);
});
test("a strip of page text at the edge of a screenshot is left out", () => {
  const p = figure(sheet(200, 120, [250, 250, 247])); for (let x = 5; x < 190; x += 9) box(p, x, 115, 6, 5, [40, 40, 40]);
  const cut = inkOf(p, true), all = inkOf(p), a = inkOf(A); assert.ok(Math.abs(cut.box.h * 120 - 40) < 1.5); assert.ok(all.box.h * 120 > 90); assert.ok(similarity(a, cut) > similarity(a, all) + .1);
});
test("a figure cropped tightly keeps its edges", () => { const p = figure(sheet(160, 40), -20, -20), i = inkOf(p, true); assert.deepEqual([i.box.w, i.box.h], [1, 1]); });
test("an empty picture", () => { assert.equal(inkOf(sheet(50, 50), true), null); assert.equal(similarity(null, inkOf(A)), 0); });
