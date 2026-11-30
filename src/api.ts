import { isAcceptedType, MAX_FILE_BYTES } from "../shared/images.ts";
import { GENERATE_URL } from "./config";
import { prepareForUpload } from "./prepareImage";
import { supabase } from "./supabase";

/** Returns an error message, or null if the file is acceptable. The server re-checks. */
export function validateFile(file: File): string | null {
  if (!isAcceptedType(file.type)) return "Unsupported file type. Use JPEG, PNG or WebP.";
  if (file.size > MAX_FILE_BYTES) {
    return `File is too large. Maximum is ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

/** For errors that don't come from our handler (e.g. the hosting platform). */
function fallbackMessage(status: number): string {
  if (status === 404) return "The image service is not available on this deployment (HTTP 404).";
  if (status === 413) return "The images are too large to upload. Try smaller images.";
  return `Generation failed (HTTP ${status}).`;
}

async function readErrorMessage(response: Response): Promise<string | null> {
  try {
    const json = await response.json();
    return typeof json?.error === "string" ? json.error : null;
  } catch {
    return null;
  }
}

export async function generateImage(
  image1: File,
  image2: File,
  signal: AbortSignal,
): Promise<Blob> {
  const [upload1, upload2] = await Promise.all([
    prepareForUpload(image1, "person"),
    prepareForUpload(image2, "item"),
  ]);
  signal.throwIfAborted();

  const formData = new FormData();
  formData.append("image1", upload1);
  formData.append("image2", upload2);

  // getSession() refreshes the access token if it has expired. The server checks it with Supabase.
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Please sign in to generate images.");

  // No Content-Type header: the browser sets multipart/form-data with its boundary.
  const response = await fetch(GENERATE_URL, {
    method: "POST",
    body: formData,
    headers: { Authorization: `Bearer ${data.session.access_token}` },
    signal,
  });

  if (!response.ok) {
    throw new Error((await readErrorMessage(response)) ?? fallbackMessage(response.status));
  }

  // The server has already verified the bytes; only accept its declared raster types.
  const blob = await response.blob();
  if (blob.size === 0 || !isAcceptedType(blob.type)) {
    throw new Error("The server did not return a valid image.");
  }
  return blob;
}
