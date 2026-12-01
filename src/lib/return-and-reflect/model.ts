export const feelings = ["Anxious", "Low", "Lonely", "Tired", "Grieving", "Stuck", "Not sure"] as const;
export const preferences = ["Understanding", "Steadiness", "Room for a feeling", "A next step"] as const;

export type CheckIn = Readonly<{
  feeling: (typeof feelings)[number];
  preference: (typeof preferences)[number] | null;
  showSpiritual: boolean;
}>;

export type Reading = Readonly<{ text: string; question: string }>;
export type Closing = Readonly<{ text: string; practice?: string }>;

// Neither a temporary reply nor its form state belongs in the saved record.
export type SavedReflection = Readonly<{ checkIn: CheckIn; reading: Reading; closing: Closing }>;
