/** A modal prevents accidental double clicks and returns focus on cancellation. */
import { useLayoutEffect, useRef } from "react";
import { Button } from "../../../../shared/ui/Button";

export function HistoryConfirmation({
  title,
  detail,
  confirm,
  close,
}: {
  title: string;
  detail: string;
  confirm: string;
  close: (confirmed: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="history-question"
      aria-describedby="history-impact"
      className="m-auto w-96 max-w-[90%] rounded-xl border border-line bg-surface-1 p-5 text-fg shadow-xl backdrop:bg-overlay"
      onCancel={(event) => {
        event.preventDefault();
        close(false);
      }}
    >
      <h3 id="history-question" className="text-heading font-semibold">
        {title}
      </h3>
      <p id="history-impact" className="my-3 text-small text-fg-muted">
        {detail}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => close(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="danger" onClick={() => close(true)}>
          {confirm}
        </Button>
      </div>
    </dialog>
  );
}
