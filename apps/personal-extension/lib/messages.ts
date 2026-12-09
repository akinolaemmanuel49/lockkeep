export interface CapturedLogin {
  id: string;
  url: string;
  username: string;
  password: string;
  capturedAt: string;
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

export type RuntimeMessage =
  | FillMessage
  | PingMessage
  | CaptureMessage
  | PendingMessage
  | DismissCaptureMessage;

export const CAPTURE_KEY = "lockkeep.pendingCaptures";
