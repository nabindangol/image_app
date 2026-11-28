import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { ImagePlus, X } from "lucide-react";
import { ACCEPTED_TYPES } from "../../shared/images.ts";
import { validateFile } from "../api";

interface UploadSlotProps {
  title: string;
  subtitle: string;
  previewUrl: string | null;
  fileName: string | null;
  disabled: boolean;
  onSelect: (file: File) => void;
  onRemove: () => void;
}

export default function UploadSlot({
  title,
  subtitle,
  previewUrl,
  fileName,
  disabled,
  onSelect,
  onRemove,
}: UploadSlotProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const errorId = useId();

  function handleFile(file: File | undefined) {
    if (!file) return;
    const message = validateFile(file);
    setError(message);
    if (!message) onSelect(file);
  }

  function openPicker() {
    if (!disabled) inputRef.current?.click();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker();
    }
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    if (!disabled) setDragging(true);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) handleFile(e.dataTransfer.files[0]);
  }

  return (
    <div className="flex flex-col border border-black">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${title}: ${previewUrl ? "replace image" : "upload image"}`}
        aria-describedby={error ? errorId : undefined}
        aria-disabled={disabled}
        onClick={openPicker}
        onKeyDown={onKeyDown}
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`relative aspect-[4/5] bg-tile outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-black ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        } ${dragging ? "outline-2 outline-dashed outline-black" : ""}`}
      >
        {previewUrl ? (
          <img src={previewUrl} alt={`${title} preview`} className="h-full w-full object-contain p-6" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <ImagePlus className="h-8 w-8" strokeWidth={1.25} aria-hidden />
            <p className="text-xs font-medium uppercase tracking-[0.18em]">
              Click or drop image
            </p>
            <p className="text-xs text-neutral-500">JPEG, PNG or WebP · max 10 MB</p>
          </div>
        )}

        {previewUrl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setError(null);
              onRemove();
            }}
            disabled={disabled}
            aria-label={`Remove ${title} image`}
            className="absolute right-3 top-3 rounded-full bg-white p-1.5 hover:bg-black hover:text-white disabled:pointer-events-none"
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          className="hidden"
          disabled={disabled}
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = ""; // allow re-selecting the same file
          }}
        />
      </div>

      <div className="border-t border-black px-5 py-4">
        <p className="text-base font-medium">{title}</p>
        <p className="truncate text-sm text-neutral-500">{fileName ?? subtitle}</p>
        {error && (
          <p id={errorId} role="alert" className="mt-2 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
