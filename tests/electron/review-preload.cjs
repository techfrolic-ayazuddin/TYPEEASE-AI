// Only loaded by the isolated review check. No IPC or system clipboard.
const { contextBridge } = require("electron");
let receive;
let delay = 0;
const copies = [];
const actions = [];
const state = {
  phase: "review", session: "first", text: "", processed: "Improved text",
  message: "Automatic insertion is off. Review or copy your transcript.", reduceMotion: true,
};
const onState = (cb) => {
  receive = cb;
  return () => { receive = undefined; };
};
contextBridge.exposeInMainWorld("typeEaseVoice", {
  onState, state: async () => state,
  reveal: async () => {
    await new Promise(resolve => setTimeout(resolve, delay));
    return { original: "Please check the draft before lunch.", result: "Please review the draft before lunch." };
  },
  copy: async (_, original) => { copies.push(original); return false; },
  cancel: () => receive({ ...state, phase: "cancelled" }),
});
contextBridge.exposeInMainWorld("typeEasePopup", { onState, send: ({ type, mode, direction, language }) => actions.push({ type, mode, direction, language }) });
contextBridge.exposeInMainWorld("fixture", {
  delay: ms => { delay = ms; },
  actions: () => actions,
  copies: () => copies,
  voice: patch => receive({ ...state, ...patch }),
  popup: patch => receive({
    sessionId: 1, visible: true, phase: "result", selectionValid: true,
    original: "Please check the draft before lunch.", output: "Please review the draft before lunch.",
    mode: "improve", tone: "polite", inputLanguage: "en", inputScript: "latin", languageSource: "device",
    outputLanguage: "same", preferredLanguage: "same", variationsAvailable: true, alternatives: [],
    alternativesStatus: "idle", selectedAlternative: null, maxCardHeight: 420,
    applyStatus: "idle", placement: "below", reduceMotion: true, ...patch,
  }),
});
