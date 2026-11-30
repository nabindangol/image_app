import { useEffect, useRef, useState } from "react";
import { ChevronRight, Loader2, LogOut, Wand2 } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import AuthForm from "./components/AuthForm";
import UploadSlot from "./components/UploadSlot";
import OutputPanel from "./components/OutputPanel";
import PaidAccess from "./components/PaidAccess";
import { generateImage } from "./api";
import { TIMEOUT_MS } from "./config";
import { supabase } from "./supabase";

/** Object URL for a File/Blob, revoked automatically when it changes or on unmount. */
function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

const NETWORK_ERROR = "Request timed out or network failed. Please try again.";

/** Shell: sign-in form until there is a Supabase session, then the paywall until paid, then the studio. */
export default function App() {
  // undefined = still reading the stored session, null = signed out.
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <div className="min-h-screen font-sans">
      <div className="bg-black py-1.5 text-center text-xs font-medium uppercase tracking-[0.18em] text-white">
        AI virtual try-on · upload two photos
      </div>

      <header className="relative border-b border-neutral-300 px-4 py-5 text-center">
        <p className="text-3xl font-medium uppercase tracking-[0.12em] sm:text-4xl">Try-On Studio</p>
        {session && (
          <div className="mt-3 flex items-center justify-center gap-3 text-sm sm:absolute sm:inset-y-0 sm:right-6 sm:mt-0">
            <span className="max-w-56 truncate text-neutral-500">{session.user.email}</span>
            <button
              type="button"
              onClick={() => void supabase.auth.signOut()}
              className="flex items-center gap-2 border border-black px-4 py-2 text-xs font-medium uppercase tracking-[0.15em] hover:bg-black hover:text-white"
            >
              Sign out <LogOut className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        {session === undefined ? null : session ? (
          <PaidAccess key={session.user.id} session={session}>
            <TryOn />
          </PaidAccess>
        ) : (
          <AuthForm />
        )}
      </main>
    </div>
  );
}

function TryOn() {
  const [image1, setImage1] = useState<File | null>(null);
  const [image2, setImage2] = useState<File | null>(null);
  const [output, setOutput] = useState<Blob | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const image1PreviewUrl = useObjectUrl(image1);
  const image2PreviewUrl = useObjectUrl(image2);
  const outputImageUrl = useObjectUrl(output);

  const controllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const canGenerate = image1 !== null && image2 !== null && !isLoading;
  const readyCount = Number(image1 !== null) + Number(image2 !== null);

  async function generate() {
    if (!image1 || !image2 || isLoading) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    setIsLoading(true);
    setError(null);
    setOutput(null);
    try {
      setOutput(await generateImage(image1, image2, controller.signal));
    } catch (err) {
      if (controller.signal.aborted || err instanceof TypeError) {
        setError(NETWORK_ERROR);
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      }
    } finally {
      clearTimeout(timer);
      if (controllerRef.current === controller) controllerRef.current = null;
      setIsLoading(false);
    }
  }

  function clearAll() {
    setImage1(null);
    setImage2(null);
    setOutput(null);
    setError(null);
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mt-8 flex items-center gap-3 text-sm">
        <span>Studio</span>
        <ChevronRight className="h-3.5 w-3.5 text-neutral-400" aria-hidden />
        <span className="text-neutral-500">Virtual Try-On</span>
      </nav>

      <h1 className="mt-6 text-4xl font-medium sm:text-6xl">Virtual Try-On</h1>
      <div className="mt-6 flex flex-wrap gap-3 text-sm">
        {["1 · Person", "2 · Item", "3 · Generate"].map((step) => (
          <span key={step} className="rounded-full border border-black px-5 py-2">
            {step}
          </span>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
        <div className="flex w-full sm:w-auto">
          <button
            type="button"
            onClick={generate}
            disabled={!canGenerate}
            className="flex flex-1 items-center justify-between gap-10 border border-black bg-black px-6 py-4 text-sm font-medium uppercase tracking-[0.15em] text-white disabled:cursor-not-allowed disabled:border-neutral-400 disabled:bg-neutral-400 sm:w-72 sm:flex-none"
          >
            {isLoading ? "Generating" : "Generate"}
            {isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            ) : (
              <Wand2 className="h-5 w-5" strokeWidth={1.5} aria-hidden />
            )}
          </button>
          <button
            type="button"
            onClick={clearAll}
            disabled={isLoading || (readyCount === 0 && !output && !error)}
            className="flex-1 border border-l-0 border-black px-6 py-4 text-left text-sm font-medium uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-400 sm:w-72 sm:flex-none"
          >
            Clear all
          </button>
        </div>
        <p className="text-sm">{readyCount} of 2 images</p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 lg:gap-12">
        <UploadSlot
          title="Person"
          subtitle="image1 · the subject"
          previewUrl={image1PreviewUrl}
          fileName={image1?.name ?? null}
          disabled={isLoading}
          onSelect={setImage1}
          onRemove={() => setImage1(null)}
        />
        <UploadSlot
          title="Item"
          subtitle="image2 · hat, jacket, etc."
          previewUrl={image2PreviewUrl}
          fileName={image2?.name ?? null}
          disabled={isLoading}
          onSelect={setImage2}
          onRemove={() => setImage2(null)}
        />
        <div>
          <OutputPanel
            imageUrl={outputImageUrl}
            mimeType={output?.type ?? null}
            isLoading={isLoading}
            error={error}
            onRetry={generate}
            onReset={() => {
              setOutput(null);
              setError(null);
            }}
          />
        </div>
      </div>
    </>
  );
}
