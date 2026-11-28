// Image rules shared by the browser (UX checks) and the server (enforced checks).

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageType = (typeof ACCEPTED_TYPES)[number];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const EXTENSIONS: Record<ImageType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export function isAcceptedType(type: string): type is ImageType {
  return (ACCEPTED_TYPES as readonly string[]).includes(type);
}

/** Identify an accepted image format from its first bytes, ignoring any declared type. */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return "image/png";
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12) {
    const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  }
  return null;
}
