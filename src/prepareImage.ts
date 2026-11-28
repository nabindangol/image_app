import { EXTENSIONS, isAcceptedType } from "../shared/images.ts";

/**
 * Both uploads travel in one request, and Vercel Functions reject request bodies over 4.5 MB,
 * so each image is kept under 2 MB.
 */
const TARGET_BYTES = 2 * 1024 * 1024;
const MAX_SIDE = 2048;
const MAX_ATTEMPTS = 6;

/**
 * Re-encode an image for upload: at most 2048 px on its longest side and under 2 MB. This also
 * applies the EXIF rotation and strips metadata such as GPS location. Images with transparency
 * become WebP; others become JPEG.
 */
export async function prepareForUpload(file: File, label: string): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`Could not read the ${label} image. Try a different file.`);
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const keepAlpha = file.type !== "image/jpeg" && hasTransparency(bitmap);
    const type = keepAlpha ? "image/webp" : "image/jpeg";
    let scale = Math.min(1, MAX_SIDE / longest);
    let quality = 0.92;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const blob = await encode(bitmap, scale, type, quality);
      // A browser without WebP encoding falls back to PNG, which the loop then shrinks.
      if (blob.size <= TARGET_BYTES && isAcceptedType(blob.type)) {
        const base = file.name.replace(/\.[^.]*$/, "") || label;
        return new File([blob], `${base}.${EXTENSIONS[blob.type]}`, { type: blob.type });
      }
      scale *= 0.8;
      quality = Math.max(0.75, quality - 0.05);
    }
    throw new Error(`The ${label} image is too large to upload. Try a smaller image.`);
  } finally {
    bitmap.close();
  }
}

function hasTransparency(bitmap: ImageBitmap): boolean {
  // A small sample is enough to spot a cut-out background.
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

function encode(bitmap: ImageBitmap, scale: number, type: string, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Your browser cannot process images."));
  if (type === "image/jpeg") {
    ctx.fillStyle = "#fff"; // JPEG has no alpha; avoid black fill
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare the image."))),
      type,
      quality,
    ),
  );
}
