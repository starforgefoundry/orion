import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import postgres from 'postgres';
import { FakeFarm, Refusal } from './fake-farm.ts';

const { DATABASE_URL, FARM_URL } = process.env;
if (!DATABASE_URL || !FARM_URL) throw new Error('Set DATABASE_URL and FARM_URL');
if (new URL(DATABASE_URL).hostname !== '127.0.0.1') throw new Error('Use a local database');

const SECOND_MS = 1000;
const TICKET_MS = 60 * SECOND_MS;
const BOUNDARY = 'frame';
const CAMERA_FRAME = await readFile(new URL('camera.jpg', import.meta.url));

const sql = postgres(DATABASE_URL, { onnotice: () => {} });
const farm = await new FakeFarm(sql).setUp();
setInterval(() => void farm.tick(), SECOND_MS);

function streamCamera(response: ServerResponse) {
  response.writeHead(200, { 'content-type': `multipart/x-mixed-replace; boundary=${BOUNDARY}` });
  const send = () => {
    response.write(`--${BOUNDARY}\r\ncontent-type: image/jpeg\r\ncontent-length: `);
    response.write(`${CAMERA_FRAME.length}\r\n\r\n`);
    response.write(CAMERA_FRAME);
    response.write('\r\n');
  };
  send();
  const timer = setInterval(send, SECOND_MS);
  response.on('close', () => clearInterval(timer));
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = await request.toArray();
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
}

async function reply(method: string, url: URL, body: never): Promise<unknown> {
  const [, , resource, id, part, slot] = url.pathname.split('/');
  const route = [method, resource, part].filter(Boolean).join(' ');
  switch (route) {
    case 'GET printers':
      return { dispatch: farm.dispatch, printers: farm.printers };
    case 'POST printers commands':
      return await farm.command(farm.find(id), body);
    case 'PUT printers mode':
      return farm.setMode(farm.find(id), body);
    case 'PUT printers slots':
      return farm.setSlot(farm.find(id), Number(slot), body);
    case 'POST printers stream-ticket':
      return {
        ticket: 'ticket',
        kind: 'mjpeg',
        url: `${FARM_URL}/stream/v1/${farm.find(id).id}/mjpeg?ticket=ticket`,
        expires_at: new Date(Date.now() + TICKET_MS).toISOString(),
      };
    case 'GET prints':
      return { prints: farm.screenPrints(url.searchParams.get('printer_id') ?? undefined) };
    case 'PUT dispatch':
      return farm.setDispatch(body);
    case 'GET buttons':
      return { buttons: farm.buttons };
    case 'POST buttons':
      return { button: farm.addButton(), token: 'development-token' };
    case 'PUT buttons':
      return farm.bindButton(farm.findButton(id), (body as { printer_id?: string }).printer_id);
    case 'DELETE buttons':
      return farm.removeButton(farm.findButton(id));
    case 'POST buttons token':
      return { button: farm.findButton(id), token: 'development-token' };
    case 'POST buttons identify':
      return void farm.findButton(id);
    default:
      throw new Refusal(404, 'invalid_request', `${method} ${url.pathname}`);
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url!, FARM_URL);
  if (url.pathname.startsWith('/stream/')) return streamCamera(response);
  if (url.pathname === '/healthz') return response.end('{"status":"ok","version":"fake"}');
  try {
    const body = await reply(request.method!, url, (await readBody(request)) as never);
    response.writeHead(body === undefined ? 204 : 200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  } catch (error) {
    const { status, type, message } =
      error instanceof Refusal
        ? error
        : { status: 500, type: 'invalid_request', message: String(error) };
    response.writeHead(status, { 'content-type': 'application/problem+json' });
    response.end(JSON.stringify({ type, title: message, status, detail: message }));
  }
}).listen(Number(new URL(FARM_URL).port), '127.0.0.1');
console.log(`Fake farm on ${FARM_URL}`);
