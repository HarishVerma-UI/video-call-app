// Small HTTP helpers (we use Node's http module directly, no framework).

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

/** Read and parse a JSON request body with a size cap. */
export function readJson(req, limitBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const type = req.headers['content-type'] ?? '';
    if (!type.includes('application/json')) {
      reject(new HttpError(415, 'Expected application/json'));
      return;
    }
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (c) => {
      if (tooBig) return; // discard the rest; the error response closes the connection
      size += c.length;
      if (size > limitBytes) {
        tooBig = true;
        chunks.length = 0;
        reject(new HttpError(413, 'Request body too large', { closeConnection: true }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** Read a raw request body (e.g. an uploaded file) into a Buffer, with a size cap. */
export function readRaw(req, limitBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (c) => {
      if (tooBig) return;
      size += c.length;
      if (size > limitBytes) {
        tooBig = true;
        chunks.length = 0;
        reject(new HttpError(413, 'Files must be 5 MB or smaller.', { closeConnection: true }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!tooBig) resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

/**
 * Parse a multipart/form-data body: text fields plus uploaded files.
 * → { fields: { name: string | string[] }, files: [{ field, filename, contentType, data }] }
 * Repeated field names (jobIds=…&jobIds=…) become arrays.
 */
export async function readMultipart(req, limitBytes = 6 * 1024 * 1024) {
  const type = String(req.headers['content-type'] ?? '');
  const m = type.match(/^multipart\/form-data;.*boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (!m) throw new HttpError(415, 'Send the form as multipart/form-data.');
  const boundary = Buffer.from(`--${m[1] ?? m[2]}`);
  const body = await readRaw(req, limitBytes);
  const fields = {};
  const files = [];
  let pos = body.indexOf(boundary);
  if (pos < 0) throw new HttpError(400, 'The form is empty or malformed.');
  while (pos >= 0) {
    pos += boundary.length;
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break; // closing "--"
    if (body[pos] === 0x0d && body[pos + 1] === 0x0a) pos += 2;
    const headEnd = body.indexOf('\r\n\r\n', pos);
    if (headEnd < 0) throw new HttpError(400, 'The form is malformed.');
    const head = body.subarray(pos, headEnd).toString('utf8');
    const next = body.indexOf(boundary, headEnd + 4);
    if (next < 0) throw new HttpError(400, 'The form is malformed.');
    const data = body.subarray(headEnd + 4, next - 2); // drop the CRLF before the boundary
    const disp = head.match(/content-disposition:[^\r\n]*/i)?.[0] ?? '';
    const name = disp.match(/\bname="([^"]*)"/i)?.[1];
    const filename = disp.match(/\bfilename="([^"]*)"/i)?.[1];
    if (name) {
      if (filename !== undefined) {
        const contentType = (head.match(/content-type:\s*([^\r\n;]+)/i)?.[1] ?? 'application/octet-stream').trim().toLowerCase();
        files.push({ field: name, filename, contentType, data: Buffer.from(data) });
      } else {
        const v = data.toString('utf8');
        if (name in fields) fields[name] = [].concat(fields[name], v);
        else fields[name] = v;
      }
    }
    pos = next;
  }
  return { fields, files };
}

export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export function bearerToken(req) {
  const h = req.headers.authorization;
  if (typeof h !== 'string') return null;
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}
