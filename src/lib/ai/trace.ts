// Tracing seam — no-op for now; LangSmith (or Langfuse) wraps this later.
// Keep the signature stable: every model call in the app goes through trace().
export async function trace<T>(
  name: string,
  meta: Record<string, unknown>,
  fn: () => Promise<T>,
): Promise<T> {
  void name;
  void meta;
  return fn();
}
