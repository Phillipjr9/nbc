import { describe, expect, it, vi } from "vitest";
import type { BankUserProfile } from "../banking/bankingTypes";

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: false,
  supabase: {},
}));

import { upsertProfile } from "../lib/profileSync";

describe("profile synchronization configuration", () => {
  it("rejects a save when Supabase is not configured instead of reporting success", async () => {
    await expect(upsertProfile({} as BankUserProfile)).rejects.toThrow(
      "Supabase is not configured; the profile was not saved."
    );
  });
});
