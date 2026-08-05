// Videos live in Vercel Blob (store ai-academy-videos), not in the repo —
// content JSON keeps stable "/videos/..." paths and this maps them to the CDN.
// Diagrams and any other /public asset pass through unchanged.
const BLOB_BASE = "https://celvpfyinyi4z3uy.public.blob.vercel-storage.com";

export function videoUrl(src: string): string {
  return src.startsWith("/videos/") ? `${BLOB_BASE}${src}` : src;
}
