// 크리스마스 한정 배경 테마: 12월에 앱을 연 폰은 1월 뒤에도 쓰고, 처음 온 폰은 잠김
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
const RealDate = Date;
const at = (iso) => (globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } });
const { xmasOwned, themeLabel } = await import("../src/services/themeSettings.js");

at("2027-01-02T10:00:00"); assert.equal(xmasOwned(), false, "1월에 처음 온 폰은 잠김");
assert.equal(themeLabel("xred"), "소프트 블루");
at("2026-12-10T10:00:00"); assert.equal(xmasOwned(), true, "12월엔 모두");
at("2027-03-01T10:00:00"); assert.equal(xmasOwned(), true, "12월에 연 폰은 계속");
assert.equal(themeLabel("xred"), "산타 레드");
globalThis.Date = RealDate;
console.log("xmas-theme ok");
