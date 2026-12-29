/**
 * TypeEase AI - Development switch for Sign in with ChatGPT (Stage 15K.1C).
 *
 * Off unless a development copy is started with TYPEEASE_CHATGPT_SIGN_IN=1. Installed builds ignore the variable:
 * OpenAI has not yet confirmed that this app may offer ChatGPT plan usage to the public. When off, nothing in this
 * folder except the "not available" answer is loaded: no listener, no request, no file.
 */
export function chatGptSignInEnabled(packaged: boolean, env: Record<string, string | undefined>): boolean {
  return !packaged && env.TYPEEASE_CHATGPT_SIGN_IN === "1";
}
