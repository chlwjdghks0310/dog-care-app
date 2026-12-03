// server/character.js retryBusy: 붐빔(503)만 다시 시도, 다른 오류는 바로 던짐, 횟수 넘으면 던짐
import assert from "node:assert/strict";
import { retryBusy } from "../server/character.js";

const busy = Object.assign(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'), { status: 503 });
let n = 0;
assert.equal(await retryBusy(async () => (++n < 3 ? Promise.reject(busy) : "ok"), [1, 1, 1]), "ok");
assert.equal(n, 3);
n = 0;
await assert.rejects(retryBusy(async () => { n++; throw new Error("400 bad request"); }, [1, 1]), /400/);
assert.equal(n, 1);
n = 0;
await assert.rejects(retryBusy(async () => { n++; throw busy; }, [1, 1]), /503/);
assert.equal(n, 3);
console.log("retry-busy ok");
