/** Only fixed messages are shown: server errors can contain private profile data. */
export type AdminLoadFailure = "access" | "service" | "response" | "unexpected";

export class AdminProfileLoadError extends Error {
  constructor(readonly kind: AdminLoadFailure) {
    super("Client files could not be loaded.");
    this.name = "AdminProfileLoadError";
  }
}

export function adminLoadFailureMessage(error: unknown): string {
  const kind = error instanceof AdminProfileLoadError ? error.kind : "unexpected";
  switch (kind) {
    case "access": return "The client service rejected this session. Sign out and sign in again.";
    case "service": return "The client service could not be reached or is unavailable. Try again.";
    case "response": return "The client service returned an incompatible response. Contact support.";
    default: return "The client files could not be prepared in this browser. Contact support.";
  }
}
