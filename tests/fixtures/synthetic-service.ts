// LOCAL CONTRACT FIXTURE ONLY. This is not MX and its endpoints are not proposed MX APIs.
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { randomUUID } from 'node:crypto';
export async function startSyntheticService() {
  const records = new Map<
    string,
    { id: string; run: string; details: string; status: string }
  >();
  const html = `<!doctype html><html lang="en"><title>Synthetic feedback fixture</title><main>
 <h1>Synthetic feedback fixture — not MX</h1><label for="details">Details</label><textarea id="details"></textarea>
 <button id="submit">Submit feedback</button><p role="alert"></p><p role="status"></p>
 </main><script>
 document.querySelector('#submit').onclick=async()=>{
 const details=document.querySelector('#details').value;
 const response=await fetch('/fixture/feedback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({details,run:new URLSearchParams(location.search).get('run')})});
 const data=await response.json();
 document.querySelector(response.ok?'[role=status]':'[role=alert]').textContent=response.ok?'Saved '+data.id:data.error;
 };
 </script></html>`;
  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      res.writeHead(500);
      res.end();
    });
  });
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url!, 'http://localhost');
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (u.pathname === '/fixture/session' && req.method === 'POST') {
      res.setHeader(
        'set-cookie',
        'fixture_session=synthetic; HttpOnly; SameSite=Strict; Path=/',
      );
      json(200, { role: 'synthetic-viewer' });
      return;
    }
    if (u.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
      return;
    }
    if (!req.headers.cookie?.includes('fixture_session=synthetic')) {
      json(401, { error: 'Synthetic session required' });
      return;
    }
    if (u.pathname === '/fixture/feedback' && req.method === 'POST') {
      let raw = '';
      for await (const part of req) raw += String(part);
      const data = JSON.parse(raw) as { run: string; details: string };
      if (!data.run?.startsWith('mx-local-') || !data.details?.trim()) {
        json(422, { error: 'Details and synthetic run namespace required' });
        return;
      }
      const record = {
        id: randomUUID(),
        run: data.run,
        details: data.details,
        status: 'New',
      };
      records.set(record.id, record);
      json(201, record);
      return;
    }
    if (u.pathname === '/fixture/feedback' && req.method === 'GET') {
      json(
        200,
        [...records.values()].filter(
          (x) => x.run === u.searchParams.get('run'),
        ),
      );
      return;
    }
    const id = u.pathname.split('/')[3];
    const record = records.get(id);
    if (!record) {
      json(404, { error: 'Not found' });
      return;
    }
    if (req.method === 'DELETE') {
      if (
        !u.searchParams.get('run')?.startsWith('mx-local-') ||
        record.run !== u.searchParams.get('run')
      ) {
        json(403, { error: 'Ownership mismatch' });
        return;
      }
      records.delete(id);
      json(200, { deleted: true });
      return;
    }
    if (req.method === 'GET') {
      json(200, record);
      return;
    }
    json(405, { error: 'Unsupported fixture operation' });
  }
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No fixture port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}
