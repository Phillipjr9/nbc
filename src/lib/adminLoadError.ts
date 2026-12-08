/** Only fixed messages are shown: server errors can contain private profile data. */
export type AdminLoadFailure = "access" | "service" | "response" | "unexpected";

export class AdminProfileLoadError extends Error {
  constructor(readonly kind: AdminLoadFailure, readonly diagnostic = "") {
    super("Client files could not be loaded.");
    this.name = "AdminProfileLoadError";
  }
}

export function adminLoadFailureMessage(error: unknown): string {
  const kind = error instanceof AdminProfileLoadError ? error.kind : "unexpected";
  const diagnostic = error instanceof AdminProfileLoadError && /^(?:HTTP [1-5][0-9]{2}|network|PGRST[0-9]{3}|[0-9]{2}[A-Z0-9]{3})(?: \/ (?:PGRST[0-9]{3}|[0-9]{2}[A-Z0-9]{3}))?$/.test(error.diagnostic) ? ` (Reference: ${error.diagnostic})` : "";
  switch (kind) {
    case "access": return "The client service rejected this session. Sign out and sign in again.";
    case "service": return `The client service request failed${diagnostic}. Try again.`;
    case "response": return "The client service returned an incompatible response. Contact support.";
    default: return "The client files could not be prepared in this browser. Contact support.";
  }
}
