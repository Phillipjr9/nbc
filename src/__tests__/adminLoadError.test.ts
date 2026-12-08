import { describe, expect, it } from "vitest";
import { AdminProfileLoadError, adminLoadFailureMessage } from "../lib/adminLoadError";

describe("safe admin load diagnostics", () => {
  it("shows a safe status and database code", () => {
    expect(adminLoadFailureMessage(new AdminProfileLoadError("service", "HTTP 404 / PGRST202"))).toContain("HTTP 404 / PGRST202");
    expect(adminLoadFailureMessage(new AdminProfileLoadError("service", "network"))).toContain("network");
  });
  it("never displays arbitrary server or exception text", () => {
    expect(adminLoadFailureMessage(new AdminProfileLoadError("service", "private data"))).not.toContain("private data");
    expect(adminLoadFailureMessage(new Error("private data"))).not.toContain("private data");
  });
});
