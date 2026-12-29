import { useEffect, useRef, useState } from "react";
import { CHATGPT_OFF, type PlanCommand, type PlanView } from "../../../../../shared/chatgpt";
import { AI_ERROR_COPY } from "../../../../../shared/ai/errors";
const empty: PlanView = { writing: false, formatting: false, version: 0, model: "", models: [] };
export function usePlan() {
  const [state, account] = useState(CHATGPT_OFF);
  const [plan, update] = useState(empty);
  const [error, notice] = useState("");
  const [pending, setPending] = useState("");
  const busy = useRef(false);
  useEffect(() => {
    const api = window.electronAPI?.chatgpt;
    if (!api) return;
    let valid = true,
      seen = false;
    const off = api.onState((s) => {
      seen = true;
      account(s);
    });
    const offPlan = api.onPlan((e) => {
      if (e.type === "state") update(e.state);
    });
    void api
      .getState()
      .then(async (s) => {
        if (!valid) return;
        if (!seen) account(s);
        if (s.available || s.routesLocked) {
          const data = await api.plan({ type: "state" });
          if (valid) update((old) => (old.version > data.version ? old : data));
        }
      })
      .catch(() => {
        if (valid) notice("Could not check your AI settings.");
      });
    return () => {
      valid = false;
      off();
      offPlan();
    };
  }, []);
  async function perform(label: string, task: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(label);
    notice("");
    try {
      await task();
    } catch {
      notice("Could not complete that change. Check your AI settings and try again.");
    } finally {
      busy.current = false;
      setPending("");
    }
  }
  const run = (cmd: PlanCommand) =>
    perform(cmd.type, async () => {
      const data = await window.electronAPI.chatgpt.plan(cmd);
      if (data.problem === "cancelled") {
        notice("Could not save or complete that change. Try again.");
        return;
      }
      if (data.problem) {
        notice(AI_ERROR_COPY[data.problem].message);
        return;
      }
      update((old) => (old.version > data.version ? old : data));
      if ((cmd.type === "discover" || cmd.type === "start-writing") && !data.problem && !data.models.length)
        notice("No models available. Try another account or use an API key.");
    });
  const auth = (method: "connect" | "disconnect" | "forget") =>
    perform(method, async () => {
      account(await window.electronAPI.chatgpt[method]());
    });
  const cancel = () => {
    if (state.attempt)
      void window.electronAPI.chatgpt
        .cancel(state.attempt)
        .then(account)
        .catch(() => notice("Could not cancel. Try again."));
  };
  return { state, plan, run, pending, error, auth, cancel };
}
