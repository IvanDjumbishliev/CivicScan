// Isolated in-memory database, set before the first repository() call.
process.env.CIVICSCAN_DB_PATH = ":memory:";

import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { repository } from "@/lib/database";
import { commands } from "@/lib/validation/commands";

const session = "11111111-1111-4111-8111-111111111111";
/** 2x2 photo: top row white, bottom row black. Rotated 180°, the top-left pixel turns black. */
async function photo() {
  const data = Buffer.from([255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0]);
  return new Uint8Array(await sharp(data, { raw: { width: 2, height: 2, channels: 3 } }).jpeg({ quality: 100 }).toBuffer());
}
async function topLeft(response: Response) {
  const { data } = await sharp(Buffer.from(await response.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  return data[0];
}
function store(id: string, deviceId: string | undefined, bytes: Uint8Array) {
  const db = repository();
  db.save("capture", id, session, { id, sessionId: session, deviceId, timestamp: null, receivedAt: "2026-11-29T07:00:00.000Z", bytes: bytes.length });
  db.saveImage(id, bytes);
}

afterEach(() => { delete process.env.CIVICSCAN_DEVICE_ROTATE_180; });

it("turns ESP32 photos 180° only when CIVICSCAN_DEVICE_ROTATE_180=true, and never phone photos", async () => {
  const bytes = await photo();
  store("22222222-2222-4222-8222-222222222222", "civicscan-001", bytes);
  store("33333333-3333-4333-8333-333333333333", undefined, bytes);
  expect(await topLeft(await commands.photo(new Request("http://x"), "22222222-2222-4222-8222-222222222222"))).toBeGreaterThan(200);
  process.env.CIVICSCAN_DEVICE_ROTATE_180 = "true";
  expect(await topLeft(await commands.photo(new Request("http://x"), "22222222-2222-4222-8222-222222222222"))).toBeLessThan(60);
  expect(await topLeft(await commands.photo(new Request("http://x"), "33333333-3333-4333-8333-333333333333"))).toBeGreaterThan(200);
});
