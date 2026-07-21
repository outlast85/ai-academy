export function sseEncode(event: object): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
