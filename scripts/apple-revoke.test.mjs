// Apple client_secret: 헤더·내용이 애플 문서대로이고, 공개키로 서명이 맞는지
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { appleClientSecret, APPLE_CLIENT_ID } from "../server/appleRevoke.js";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const jwt = appleClientSecret({ teamId: "HD2P8W9QWP", keyId: "ABC123DEFG", privateKey: pem.replace(/\n/g, "\\n"), now: 1000 }); // Render에 한 줄(\n)로 넣어도 되게
const [h, b, sig] = jwt.split(".");
assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", kid: "ABC123DEFG" });
assert.deepEqual(JSON.parse(Buffer.from(b, "base64url")), { iss: "HD2P8W9QWP", iat: 1000, exp: 1300, aud: "https://appleid.apple.com", sub: APPLE_CLIENT_ID });
assert.ok(verify("sha256", Buffer.from(`${h}.${b}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")), "서명");
console.log("apple-revoke ok");
