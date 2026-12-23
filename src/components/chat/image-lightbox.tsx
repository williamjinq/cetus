"use client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** Full-size view of an attached image. The dialog itself is chromeless and
 *  exactly as large as the image, so only the image casts a shadow and a click
 *  anywhere beside it closes the view. */
export function ImageLightbox({
  src,
  label,
  open,
  onClose,
}: {
  src: string | undefined;
  label: string;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        // w-max, not w-fit: the box is anchored at left-1/2, where w-fit would
        // cap it at half the window.
        className="w-max max-w-[90vw] gap-0 rounded-lg bg-transparent p-0 shadow-none ring-0 sm:max-w-[90vw]"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {src && (
          <img
            src={src}
            alt={label}
            className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-dialog"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
