/**
 * TypeEase AI - Last line of defence for the log file: masks sign-in values that a caller should never have passed.
 *
 * The rule remains "do not log secrets". This catches the ones nobody planned, such as a crash report that quotes
 * a web address. Field names stay readable, values do not.
 */
const HIDDEN = "[hidden]";
const FIELDS =
  "access_token|refresh_token|id_token|id_token_hint|login_hint|code_verifier|code_challenge|ext_agent_host_id|client_secret";

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // JSON Web Token
  [/\beyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g, HIDDEN],
  [/\bBearer\s+[^\s"'\\]+/gi, `Bearer ${HIDDEN}`],
  // JSON, also inside an already quoted string
  [new RegExp(`((?:${FIELDS})\\\\*"\\s*:\\s*\\\\*")[^"\\\\]+`, "gi"), `$1${HIDDEN}`],
  // Web address or form body
  [new RegExp(`\\b((?:${FIELDS})=)[^&\\s"'\\\\]+`, "gi"), `$1${HIDDEN}`],
  [/([?&](?:code|state|nonce|client_id)=)[^&\s"'\\]+/gi, `$1${HIDDEN}`],
];

export const redactSecrets = (text: string): string =>
  RULES.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
