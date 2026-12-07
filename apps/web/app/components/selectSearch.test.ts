import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSearch, searchScore } from "./selectSearch";

test("normalizes case, full-width text, spacing, accents and phone punctuation", () => {
  assert.equal(normalizeSearch("ＩｎＢｏｄｙ ０９１２－３４５－６７８"), "inbody0912345678");
  assert.equal(normalizeSearch("Café"), "cafe");
});
test("Chinese substring, nonadjacent characters, and mixed phone/name tokens match", () => {
  assert.ok(Number.isFinite(searchScore("王小明 · 0912-345-678", "王明")));
  assert.ok(Number.isFinite(searchScore("王小明 · 0912-345-678", "明 345")));
  assert.ok(Number.isFinite(searchScore("王小明 · 0912-345-678", "345 王")));
  assert.ok(Number.isFinite(searchScore("私人教練課程", "私教")));
  assert.equal(searchScore("王小明 · 0912-345-678", "不存在"), Infinity);
});
test("relevant exact, prefix and substring hits rank before fuzzy hits", () => {
  assert.equal(searchScore("InBody", "inbody"), 0);
  assert.equal(searchScore("InBody 檢測", "inbody"), 1);
  assert.equal(searchScore("附件 InBody", "inbody"), 2);
  assert.equal(searchScore("私人教練", "私教"), 4);
});
test("one-letter Latin typo is allowed, numeric or short Chinese typo is not", () => {
  assert.equal(searchScore("Pilates", "pilats"), 4);
  assert.equal(searchScore("Pilates", "pilatex"), 5);
  assert.equal(searchScore("0912345678", "0912345679"), Infinity);
  assert.equal(searchScore("王小明", "王小名"), Infinity);
});
test("empty query shows all options and unrelated terms produce no matches", () => {
  assert.equal(searchScore("尚無分類", "  "), 0);
  assert.equal(searchScore("888 一年約", "瑜珈"), Infinity);
});
