// 16비트 WAV에서 가장 큰 0.1초(16kHz) 구간의 소리 크기가 앱 말소리 기준(VoiceButton VOICE_RMS 0.02)보다 작으면 무음.
// 12/3: 무음을 받아쓰기 AI에 보내면 "오늘 날씨가 참 좋네요." 같은 문장을 지어냈다.
export function quietWav(buf, limit = 0.02, win = 1600) {
  if (buf.length < 46 || buf.toString("ascii", 0, 4) !== "RIFF") return false;
  const n = Math.floor((buf.length - 44) / 2);
  let max = 0;
  for (let i = 0; i < n; i += win) {
    let sum = 0, k = i;
    for (; k < Math.min(n, i + win); k++) sum += (buf.readInt16LE(44 + k * 2) / 32768) ** 2;
    max = Math.max(max, Math.sqrt(sum / (k - i)));
  }
  return max < limit;
}
