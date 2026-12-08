import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createMedia, withFileExtension } from '../src/media.js';

let media;
let directory;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'huddle-media-test-'));
  media = createMedia({ localDirectory: directory });
});
after(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** A minimal PNG that passes the server's signature check (header + IHDR with a 1x1 size). */
function png(...extra) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(1, 8);
  ihdr.writeUInt32BE(1, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.from(extra)]);
}

function request(method, contentType, body = []) {
  const req = Readable.from(body);
  req.method = method;
  req.headers = contentType ? { 'content-type': contentType } : {};
  return req;
}

function response() {
  return {
    status: 0,
    headers: {},
    body: null,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(body) {
      this.body = body;
    },
  };
}

test('local upload is saved and returned as a readable photo URL', async () => {
  const image = png(1, 2, 3);
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'photo', contentType: 'image/png' });
  const uploadRes = response();
  await media.handleLocal(
    request('PUT', 'image/png', [image]),
    uploadRes,
    new URL(upload.uploadUrl, 'http://localhost'),
  );
  assert.equal(uploadRes.status, 204);

  const photoUrl = await media.viewUrl(upload.key);
  const photoRes = response();
  await media.handleLocal(request('GET'), photoRes, new URL(photoUrl, 'http://localhost'));
  assert.equal(photoRes.status, 200);
  assert.equal(photoRes.headers['Content-Type'], 'image/png');
  assert.deepEqual(photoRes.body, image);
});

test('static /media view serves without a signature and has a stable URL', async () => {
  const image = png(9, 9, 9);
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'post', contentType: 'image/png' });
  await media.handleLocal(request('PUT', 'image/png', [image]), response(), new URL(upload.uploadUrl, 'http://localhost'));

  // viewUrl returns a plain static path, no query signature, no expiry.
  const viewUrl = await media.viewUrl(upload.key);
  assert.ok(viewUrl.startsWith('/media/'), `expected /media/ path, got ${viewUrl}`);
  assert.ok(!viewUrl.includes('signature='), 'static URL must not be signed');

  const res = response();
  await media.handleLocal(request('GET'), res, new URL(viewUrl, 'http://localhost'));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, image);
});

test('static /media view rejects path traversal and unknown keys', async () => {
  // Encoded traversal reaches the handler (URL ctor won't pre-normalise it); the
  // key regex rejects it.
  await assert.rejects(
    media.handleLocal(request('GET'), response(), new URL('/media/..%2f..%2fetc%2fpasswd', 'http://localhost')),
    (err) => err.status === 404,
  );
  // A well-formed prefix but malformed key is also rejected.
  await assert.rejects(
    media.handleLocal(request('GET'), response(), new URL('/media/photo/not-a-valid-key', 'http://localhost')),
    (err) => err.status === 404,
  );
});

test('local upload rejects a tampered signed URL', async () => {
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'photo', contentType: 'image/png' });
  const url = new URL(upload.uploadUrl, 'http://localhost');
  url.searchParams.set('key', 'photo/000000000000000000000000/1-000000000000.png');
  await assert.rejects(
    media.handleLocal(request('PUT', 'image/png', [Buffer.from([1])]), response(), url),
    (err) => err.status === 403,
  );
});

test('local upload rejects a file whose contents do not match its type', async () => {
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'photo', contentType: 'image/png' });
  await assert.rejects(
    media.handleLocal(request('PUT', 'image/png', [Buffer.from('not really a png')]), response(), new URL(upload.uploadUrl, 'http://localhost')),
    (err) => err.status === 400,
  );
});

test('local upload rejects a mismatched content type', async () => {
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'photo', contentType: 'image/png' });
  const url = new URL(upload.uploadUrl, 'http://localhost');
  await assert.rejects(
    media.handleLocal(request('PUT', 'image/jpeg', [Buffer.from([1])]), response(), url),
    (err) => err.status === 400,
  );
});

test('local upload rejects files larger than 5 MB', async () => {
  const upload = await media.presignUpload({ userId: '0123456789abcdef01234567', kind: 'post', contentType: 'image/png' });
  const responseValue = response();
  await assert.rejects(
    media.handleLocal(request('PUT', 'image/png', [Buffer.alloc(5 * 1024 * 1024 + 1)]), responseValue, new URL(upload.uploadUrl, 'http://localhost')),
    (err) => err.status === 413,
  );
});

test('plain-text (.txt) CVs are accepted; binary pretending to be text is not', async () => {
  const { validateUploadBuffer } = await import('../src/media.js');
  const ok = validateUploadBuffer('cv', 'text/plain', Buffer.from('Asha Rao\nProduct Manager\n• Shipped ₹2 crore of revenue\n', 'utf8'));
  assert.ok(ok === undefined || ok);
  assert.throws(() => validateUploadBuffer('cv', 'text/plain', Buffer.from([0x41, 0x00, 0x42, 0x43])), /malformed|allowed|match/i);
  assert.throws(() => validateUploadBuffer('cv', 'text/plain', Buffer.from([0xff, 0xfe, 0xfd, 0x41])), /malformed|allowed|match/i);
  assert.throws(() => validateUploadBuffer('photo', 'text/plain', Buffer.from('hi')), /allowed/);
});

test('download names always end in the stored file type, so a CV opens as a PDF', async () => {
  assert.equal(withFileExtension('Main CV', 'cv/a/1-x.pdf'), 'Main CV.pdf');
  assert.equal(withFileExtension('CV for UI/UX Lead, Acme', 'cv/a/1-x.pdf'), 'CV for UI-UX Lead, Acme.pdf');
  assert.equal(withFileExtension('resume.PDF', 'cv/a/1-x.pdf'), 'resume.PDF');
  assert.equal(withFileExtension('old.docx', 'cv/a/1-x.pdf'), 'old.pdf');
  const url = await media.viewUrl('cv/aaaaaaaaaaaaaaaaaaaaaaaa/1-abc.pdf', { download: 'Main CV' });
  assert.match(url, /download=Main%20CV\.pdf$/);
});
