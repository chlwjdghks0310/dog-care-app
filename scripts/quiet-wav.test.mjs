import assert from "node:assert/strict";
import { quietWav } from "../server/quietWav.js";

const wav = (f) => { const n = 16000, b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(f(i) * 32767), 44 + i * 2); return b; };
assert.equal(quietWav(wav(() => 0)), true, "무음");
assert.equal(quietWav(wav((i) => 0.005 * Math.sin(i / 3))), true, "아주 작은 잡음");
assert.equal(quietWav(wav((i) => (i > 8000 && i < 11000 ? 0.3 * Math.sin(i / 5) : 0))), false, "중간에 말소리");
assert.equal(quietWav(Buffer.from("not a wav file at all, just some bytes here........")), false, "WAV 아님 → 막지 않음");
console.log("quiet-wav ok");
