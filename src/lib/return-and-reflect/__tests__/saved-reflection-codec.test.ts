import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { normalizeSavedReflection, openSavedReflection, sealSavedReflection } from "../saved-reflection.server";

const owner = crypto.randomUUID();
const id = crypto.randomUUID();
const key = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const entry = {
  checkIn: { feeling: "Tired", preference: null, showSpiritual: false },
  reading: { text: "A fictional reading ☀", question: "A fictional question?" },
  closing: { text: "A fictional closing", practice: "A fictional practice" },
};

describe("sealed saved check-in", () => {
  it("round-trips only disclosed fields with a new nonce per save", async () => {
    const k = await key();
    const withExtras = {
      ...entry, rawReply: "private fictional reply",
      checkIn: { ...entry.checkIn, history: "fixture history" },
      reading: { ...entry.reading, providerId: "fixture metadata" },
      closing: { ...entry.closing, rawReply: "private fictional reply" },
    };
    const first = await sealSavedReflection(k, owner, id, withExtras);
    const second = await sealSavedReflection(k, owner, id, withExtras);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(await openSavedReflection(k, owner.toUpperCase(), id, first)).toEqual(entry);
    expect(normalizeSavedReflection(withExtras)).toEqual(entry);
  });

  it("rejects swapped owners, records and keys, damaged data, and noncanonical encodings", async () => {
    const k = await key();
    const token = await sealSavedReflection(k, owner, id, entry);
    const damaged = Buffer.from(token.slice(3), "base64url");
    damaged[damaged.length - 1] ^= 1;
    for (const [o, r, value] of [
      [crypto.randomUUID(), id, token], [owner, crypto.randomUUID(), token],
      [owner, id, "v1." + damaged.toString("base64url")], [owner, id, token + "="],
      [owner, id, token.replace("v1.", "v2.")], [owner, id, token.slice(0, -4)],
    ]) {
      await expect(openSavedReflection(k, o, r, value)).rejects.toThrow("Saved reflection unavailable");
    }
    await expect(openSavedReflection(await key(), owner, id, token)).rejects.toThrow("Saved reflection unavailable");
  });

  it("refuses malformed records and caps the encoded byte count for Unicode text", async () => {
    const k = await key();
    for (const invalid of [
      {}, { ...entry, checkIn: { ...entry.checkIn, feeling: "arbitrary" } },
      { ...entry, reading: { ...entry.reading, text: " " } },
      { ...entry, closing: { text: "☀".repeat(20000) } },
    ]) {
      await expect(sealSavedReflection(k, owner, id, invalid)).rejects.toThrow("Invalid saved reflection");
    }
  });
});
