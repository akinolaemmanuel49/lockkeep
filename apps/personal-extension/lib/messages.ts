import type { DecryptedItem, MeResult } from "@lockkeep/core";

export interface CapturedLogin {
  id: string;
  url: string;
  username: string;
  password: string;
  capturedAt: string;
}

export interface VaultSession {
  keyHex: string;
  items: DecryptedItem[];
  me: MeResult;
  expiresAt: number;
}

export interface AutofillCandidate {
  id: string;
  name: string;
  username: string;
}

export interface FillMessage {
  type: "LK_FILL";
  username: string;
  password: string;
}

export interface PingMessage {
  type: "LK_PING";
}

export interface CaptureMessage {
  type: "LK_CAPTURE";
  username: string;
  password: string;
  url: string;
}

export interface PendingMessage {
  type: "LK_PENDING";
}

export interface DismissCaptureMessage {
  type: "LK_DISMISS_CAPTURE";
  id: string;
}

export interface GetSessionMessage {
  type: "LK_GET_SESSION";
}

export interface SetSessionMessage {
  type: "LK_SET_SESSION";
  session: VaultSession;
}

export interface UpdateSessionItemsMessage {
  type: "LK_UPDATE_SESSION_ITEMS";
  items: DecryptedItem[];
}

export interface ClearSessionMessage {
  type: "LK_CLEAR_SESSION";
}

export interface QueryLoginsMessage {
  type: "LK_QUERY_LOGINS";
}

export interface GetCredentialMessage {
  type: "LK_GET_CREDENTIAL";
  id: string;
}

export type RuntimeMessage =
  | FillMessage
  | PingMessage
  | CaptureMessage
  | PendingMessage
  | DismissCaptureMessage
  | GetSessionMessage
  | SetSessionMessage
  | UpdateSessionItemsMessage
  | ClearSessionMessage
  | QueryLoginsMessage
  | GetCredentialMessage;

export const CAPTURE_KEY = "lockkeep.pendingCaptures";
export const CAPTURE_TTL_MS = 10 * 60 * 1000;
export const SESSION_KEY = "lockkeep.vaultSession";
export const SESSION_TTL_MS = 30 * 60 * 1000;
