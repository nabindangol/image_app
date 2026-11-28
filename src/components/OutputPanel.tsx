import { AlertCircle, Download, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { EXTENSIONS, isAcceptedType } from "../../shared/images.ts";

interface OutputPanelProps {
  imageUrl: string | null;
  mimeType: string | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onReset: () => void;
}

export default function OutputPanel({
  imageUrl,
  mimeType,
  isLoading,
  error,
  onRetry,
  onReset,
}: OutputPanelProps) {
  const extension = mimeType && isAcceptedType(mimeType) ? EXTENSIONS[mimeType] : "png";

  return (
    <div className="flex flex-col border border-black">
      <div className="relative aspect-[4/5] bg-tile" aria-live="polite" aria-busy={isLoading}>
        {isLoading ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin" strokeWidth={1.25} aria-hidden />
            <p className="text-xs font-medium uppercase tracking-[0.18em]">Generating image...</p>
            <p className="text-xs text-neutral-500">This can take up to a minute</p>
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
            <AlertCircle className="h-8 w-8 text-red-600" strokeWidth={1.25} aria-hidden />
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-2 border border-black px-5 py-2.5 text-xs font-medium uppercase tracking-[0.18em] hover:bg-black hover:text-white"
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> Retry
            </button>
          </div>
        ) : imageUrl ? (
          <img src={imageUrl} alt="Generated result" className="h-full w-full object-contain p-6" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <Sparkles className="h-8 w-8" strokeWidth={1.25} aria-hidden />
            <p className="text-xs font-medium uppercase tracking-[0.18em]">Your result appears here</p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-black px-5 py-4">
        <div className="min-w-0">
          <p className="text-base font-medium">Result</p>
          <p className="truncate text-sm text-neutral-500">
            {imageUrl && !isLoading ? `generated-image.${extension}` : "Generated image"}
          </p>
        </div>
        {imageUrl && !isLoading && (
          <div className="flex shrink-0 gap-2">
            <a
              href={imageUrl}
              download={`generated-image.${extension}`}
              aria-label="Download generated image"
              className="bg-black p-2.5 text-white hover:bg-neutral-800"
            >
              <Download className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={onReset}
              aria-label="Clear result"
              className="border border-black p-2.5 hover:bg-black hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
