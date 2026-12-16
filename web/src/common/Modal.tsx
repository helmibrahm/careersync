import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function Modal({
  title,
  description,
  children,
  close,
  kind = "",
  initialFocus,
  closeLabel = "Close dialog",
  onRestoreFocus,
}: {
  title: string;
  description: string;
  children: ReactNode;
  close: () => void;
  kind?: string;
  initialFocus?: string;
  closeLabel?: string;
  onRestoreFocus?: () => void;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content
          className={`modal ${kind}`}
          onEscapeKeyDown={(event) => {
            // Radix sees Escape before React's editor handler. Let the draft
            // handle it without dismissing the dialog around it.
            if (
              event.target instanceof HTMLElement &&
              event.target.closest("[data-inline-editor]")
            )
              event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus?.();
          }}
          onOpenAutoFocus={(event) => {
            const match =
              initialFocus &&
              (
                event.currentTarget as HTMLElement | null
              )?.querySelector<HTMLElement>(initialFocus);
            if (match) {
              event.preventDefault();
              match.focus();
            }
          }}
        >
          <div className="modal-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description>{description}</Dialog.Description>
            </div>
            <Dialog.Close
              type="button"
              className="icon-button"
              aria-label={closeLabel}
            >
              <X size={17} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
