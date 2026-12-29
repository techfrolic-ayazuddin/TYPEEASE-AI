/**
 * TypeEase AI - Permission policy for the session that the main window, popup and Improve button share.
 *
 * An Electron session keeps only the LAST permission handler it is given. When each window installed its own
 * deny-all handler, opening the popup silently revoked the microphone from voice typing. The handlers are
 * therefore installed once per session, here and nowhere else. Everything is denied unless a window was
 * granted the microphone explicitly, and that grant is re-evaluated on every request.
 * The voice overlay does not use this module: it runs in its own in-memory partition.
 */
import type { Session, WebContents } from "electron";

type MicrophoneGrant = (requestingUrl: string) => boolean;
const policies = new WeakMap<Session, Map<number, MicrophoneGrant>>();

/** Deny every permission for this session. Safe to call for each window; existing grants survive. */
export function denySessionPermissions(session: Session): Map<number, MicrophoneGrant> {
  const existing = policies.get(session);
  if (existing) return existing;
  const grants = new Map<number, MicrophoneGrant>();
  policies.set(session, grants);
  const allowed = (id: number | undefined, url: string) => id !== undefined && grants.get(id)?.(url) === true;
  session.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      permission === "media" && details.mediaType === "audio" && allowed(contents?.id, details.requestingUrl ?? ""),
  );
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(
      permission === "media" &&
        details.isMainFrame &&
        "mediaTypes" in details &&
        details.mediaTypes?.length === 1 &&
        details.mediaTypes[0] === "audio" &&
        allowed(contents.id, details.requestingUrl),
    );
  });
  return grants;
}

/** Let one window ask for audio capture. `allowed` runs on every request and must check the live state. */
export function grantMicrophone(contents: WebContents, allowed: MicrophoneGrant): void {
  const grants = denySessionPermissions(contents.session);
  const id = contents.id;
  grants.set(id, allowed);
  contents.on("destroyed", () => grants.delete(id));
}
