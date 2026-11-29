// Apple 로그인 연결 끊기에 쓰는 client_secret(JWT, ES256) — 애플 문서 "Creating a client secret". 서버 /api/account/revoke-apple이 쓴다
import { sign } from "crypto";
export const APPLE_CLIENT_ID = "kr.meongcare.app";
export function appleClientSecret({ teamId, keyId, privateKey, now = Math.floor(Date.now() / 1000) }) {
  const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: keyId }), body = b64({ iss: teamId, iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: APPLE_CLIENT_ID });
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key: privateKey.replace(/\\n/g, "\n"), dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${head}.${body}.${sig}`;
}
