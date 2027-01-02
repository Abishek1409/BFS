const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { sendToPrinter } = require('../print-server');

const listen = (server, port = 0) => new Promise(r => server.listen(port, '127.0.0.1', () => r(server.address().port)));
const close = server => new Promise(r => server.close(r));
const to = port => ({ name: 'Kitchen', ip: '127.0.0.1', port });

/** Like most network printers: one connection at a time, others are dropped. */
function singleConnectionPrinter() {
  const jobs = []; let busy = false, dropped = 0;
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    if (busy) { dropped++; socket.destroy(); return; }
    busy = true;
    let text = '';
    socket.write('\x12'); // status byte, as real printers send
    socket.on('data', d => { text += d; });
    socket.on('end', () => setTimeout(() => socket.end(), 60));
    socket.on('close', () => { busy = false; jobs.push(text); });
  });
  return { server, jobs, dropped: () => dropped };
}

test('jobs sent together all print, in order, on a one-connection printer', async () => {
  const p = singleConnectionPrinter();
  const port = await listen(p.server);
  await Promise.all(['one', 'two', 'three'].map(t => sendToPrinter(to(port), Buffer.from(t))));
  await close(p.server);
  assert.deepEqual(p.jobs, ['one', 'two', 'three']);
  assert.equal(p.dropped(), 0);
});

test('a printer that comes back within a moment still prints, once', async () => {
  const p = singleConnectionPrinter();
  const port = await listen(p.server);
  await close(p.server);
  const job = sendToPrinter(to(port), Buffer.from('late'));
  setTimeout(() => p.server.listen(port, '127.0.0.1'), 400);
  await job;
  await close(p.server);
  assert.deepEqual(p.jobs, ['late']);
});

test('after a failure the next job fails fast, and printing recovers without a restart', async () => {
  const p = singleConnectionPrinter();
  const port = await listen(p.server);
  await close(p.server);
  await assert.rejects(sendToPrinter(to(port), Buffer.from('x')));
  const started = Date.now();
  await assert.rejects(sendToPrinter(to(port), Buffer.from('y')));
  assert.ok(Date.now() - started < 600);
  await listen(p.server, port);
  await sendToPrinter(to(port), Buffer.from('back'));
  await close(p.server);
  assert.deepEqual(p.jobs, ['back']);
});

test('a dead printer does not hold up the other one', async () => {
  const dead = singleConnectionPrinter(), ok = singleConnectionPrinter();
  const deadPort = await listen(dead.server); await close(dead.server);
  const okPort = await listen(ok.server);
  const failing = assert.rejects(sendToPrinter(to(deadPort), Buffer.from('x')));
  const started = Date.now();
  await sendToPrinter(to(okPort), Buffer.from('kitchen'));
  assert.ok(Date.now() - started < 600);
  await failing; await close(ok.server);
});
