// Minimal multipart/form-data parser (enough for one screenshot + a few text fields).

export interface Part {
  name: string;
  filename?: string;
  contentType?: string;
  data: Buffer;
}

export function parseMultipart(body: Buffer, boundary: string): Part[] {
  const delim = Buffer.from(`--${boundary}`);
  const parts: Part[] = [];
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (body.slice(start, start + 2).toString() === '--') break;
    const next = body.indexOf(delim, start);
    if (next === -1) break;
    // part = CRLF headers CRLF CRLF data CRLF
    const chunk = body.slice(start + 2, next - 2);
    const sep = chunk.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = chunk.slice(0, sep).toString('utf8');
      const data = chunk.slice(sep + 4);
      const name = head.match(/name="([^"]*)"/i)?.[1] ?? '';
      const filename = head.match(/filename="([^"]*)"/i)?.[1];
      const contentType = head.match(/content-type:\s*([^\r\n;]+)/i)?.[1]?.trim();
      parts.push({ name, filename, contentType, data });
    }
    pos = next;
  }
  return parts;
}
