/** Focusable editor. Enter edits text; only an explicit Generate click submits a request. */
import { useEffect, useRef, useState } from "react";
import { Textarea } from "../../shared/ui/Textarea";
import { Button } from "../../shared/ui/Button";
import { CustomInstructionSchema, INSTRUCTION_LIMIT } from "../../shared/settings/writing-style";
import { OUTPUT_LANGUAGES, type OutputLanguage } from "../../shared/ai/types";
import type { PopupState } from "../../shared/popup/types";

export function InstructionEditor({ state }: { state: PopupState }) {
  const [instruction, setInstruction] = useState(state.customInstruction);
  const [language, setLanguage] = useState<OutputLanguage>(state.outputLanguage);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const send = window.typeEasePopup.send;
  return (
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-3">
      <h2 className="text-small font-semibold">
        {state.customReply ? "Custom Reply" : "Custom Instructions"}
      </h2>
      <p className="text-caption text-fg-muted">Typing here changes focus. This capture is Copy-only.</p>
      <label htmlFor="custom-instruction" className="sr-only">
        Instructions
      </label>
      <Textarea
        ref={ref}
        id="custom-instruction"
        rows={4}
        maxLength={INSTRUCTION_LIMIT}
        placeholder={
          state.customReply
            ? "Describe the reply you want to draft..."
            : "Tell TypeEase how you want to improve your text..."
        }
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        aria-describedby="instruction-count"
      />
      <p id="instruction-count" className="text-caption text-fg-subtle">
        {instruction.length}/{INSTRUCTION_LIMIT}
      </p>
      <div className="flex flex-wrap gap-1">
        {(state.customReply
          ? ["Ask for clarification politely.", "Acknowledge without making a commitment."]
          : ["Write this for my manager.", "Keep technical terms unchanged."]
        ).map((text) => (
          <button
            key={text}
            type="button"
            className="action-choice"
            onClick={() => {
              setInstruction(text);
              ref.current?.focus();
            }}
          >
            {text}
          </button>
        ))}
      </div>
      <label className="text-caption text-fg-muted">
        Output language
        <select
          className="ml-2 rounded-md border border-line bg-surface-2 p-1 text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          value={language}
          onChange={(e) => setLanguage(e.target.value as OutputLanguage)}
        >
          {OUTPUT_LANGUAGES.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-caption text-fg-subtle">
        One request only. For defaults, see Writing Style or Apps in Settings. Your provider gets the selection and instruction. History may keep instructions repeated in results.
      </p>
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => send({ type: "cancel-instructions", sessionId: state.sessionId })}
        >
          Back
        </Button>
        <Button
          size="sm"
          disabled={!CustomInstructionSchema.safeParse(instruction).success}
          onClick={() =>
            send({ type: "custom-instructions", sessionId: state.sessionId, instruction, language })
          }
        >
          Generate
        </Button>
      </div>
    </div>
  );
}
