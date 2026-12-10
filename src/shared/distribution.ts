export interface StartupStatus {
  supported: boolean;
  enabled: boolean;
  message: string;
}
export type UpdatePhase =
  | "disabled"
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "error";
export interface UpdateState {
  phase: UpdatePhase;
  message: string;
  version?: string;
  percent?: number;
}
export type UpdateAction = "check" | "download" | "cancel" | "install";
