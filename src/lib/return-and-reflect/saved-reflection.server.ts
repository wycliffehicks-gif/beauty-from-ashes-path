import "@tanstack/react-start/server-only";
import { Buffer } from "node:buffer";
import { z } from "zod";
import { feelings, preferences, type SavedReflection } from "./model";

const version = "v1";
const maxTokenLength = 65536;
const nonceLength = 12;
const tagLength = 16;
const maxPlaintextBytes = Math.floor((maxTokenLength - version.length - 1) * 3 / 4) - nonceLength - tagLength;
const passage = z.string().max(maxPlaintextBytes).refine(value => value.trim().length > 0);

// Each object projects the listed fields; raw replies and operation metadata are discarded.
const savedEntry = z.object({
  checkIn: z.object({
    feeling: z.enum(feelings),
    preference: z.enum(preferences).nullable(),
    showSpiritual: z.boolean(),
  }),
  reading: z.object({ text: passage, question: passage }),
  closing: z.object({ text: passage, practice: passage.optional() }),
});

export function normalizeSavedReflection(entry: unknown): SavedReflection {
  const parsed = savedEntry.safeParse(entry);
  if (!parsed.success) throw new Error("Invalid saved reflection");
  return parsed.data;
}

function authenticatedData(key: CryptoKey, ownerId: string, recordId: string) {
  const uuid = z.string().uuid();
  if (key.algorithm.name !== "AES-GCM" || (key.algorithm as AesKeyAlgorithm).length !== 256 ||
      !uuid.safeParse(ownerId).success || !uuid.safeParse(recordId).success) {
    throw new Error("Saved reflection unavailable");
  }
  return new TextEncoder().encode(
    JSON.stringify(["bfa:return-and-reflect", version, ownerId.toLowerCase(), recordId.toLowerCase()]),
  );
}

export async function sealSavedReflection(key: CryptoKey, ownerId: string, recordId: string, entry: unknown): Promise<string> {
  const additionalData = authenticatedData(key, ownerId, recordId);
  const plaintext = new TextEncoder().encode(JSON.stringify(normalizeSavedReflection(entry)));
  if (plaintext.length > maxPlaintextBytes) throw new Error("Invalid saved reflection");
  const iv = crypto.getRandomValues(new Uint8Array(nonceLength));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, plaintext);
  return version + "." + Buffer.concat([iv, new Uint8Array(encrypted)]).toString("base64url");
}

export async function openSavedReflection(key: CryptoKey, ownerId: string, recordId: string, token: string): Promise<SavedReflection> {
  try {
    if (token.length > maxTokenLength || !token.startsWith(version + ".")) throw new Error();
    const encoded = token.slice(version.length + 1);
    const packed = Buffer.from(encoded, "base64url");
    if (packed.length <= nonceLength + tagLength || packed.toString("base64url") !== encoded) throw new Error();
    const plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: packed.subarray(0, nonceLength), additionalData: authenticatedData(key, ownerId, recordId),
    }, key, packed.subarray(nonceLength));
    return normalizeSavedReflection(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext)));
  } catch {
    throw new Error("Saved reflection unavailable");
  }
}
