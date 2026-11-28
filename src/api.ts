import { isAcceptedType, MAX_FILE_BYTES } from "../shared/images.ts";
import { GENERATE_URL } from "./config";

/** Returns an error message, or null if the file is acceptable. The server re-checks. */
export function validateFile(file: File): string | null {
  if (!isAcceptedType(file.type)) return "Unsupported file type. Use JPEG, PNG or WebP.";
  if (file.size > MAX_FILE_BYTES) {
    return `File is too large. Maximum is ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
  }
  return null;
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
  const formData = new FormData();
  formData.append("image1", image1);
  formData.append("image2", image2);

  // No Content-Type header: the browser sets multipart/form-data with its boundary.
  const response = await fetch(GENERATE_URL, { method: "POST", body: formData, signal });

  if (!response.ok) {
    throw new Error(
      (await readErrorMessage(response)) ?? `Generation failed (HTTP ${response.status}).`,
    );
  }

  // The server has already verified the bytes; only accept its declared raster types.
  const blob = await response.blob();
  if (blob.size === 0 || !isAcceptedType(blob.type)) {
    throw new Error("The server did not return a valid image.");
  }
  return blob;
}
