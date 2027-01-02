/**
 * Local Print Server for Multiple Thermal Printers
 * Bypasses CORS restrictions by running locally
 * 
 * How to use:
 * 1. Install: npm install express cors
 * 2. Run: node print-server.js
 * 3. Server runs at http://localhost:3000
 * 4. Configure your app to use http://localhost:3000 as printer address
 */

const express = require('express');
const cors = require('cors');
const net = require('net');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 3000);
// Listen on this computer only, so other devices on the shop Wi-Fi cannot send print jobs.
// Set HOST=0.0.0.0 to share the print server on the network on purpose.
const HOST = process.env.HOST || '127.0.0.1';

// Only the billing website may use this server from a browser. Any other site the shop
// computer visits is refused, so it cannot print or reach devices on the shop network.
// Add more with ALLOWED_ORIGINS="https://a.example,https://b.example".
const DEFAULT_ALLOWED_ORIGINS = ['https://bfs-one.vercel.app'];
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// Raw printing ports (JetDirect 9100-9102). Anything else on the LAN is off limits.
const PRINTER_PORTS = new Set([9100, 9101, 9102]);

function originAllowed(origin, allowed) {
  if (!origin) return true;            // not a browser page (tests, curl, local tools)
  if (origin === 'null') return true;  // billing page opened from a local file
  return LOCAL_ORIGIN.test(origin) || allowed.includes(origin);
}

function allowedOriginsFromEnv() {
  return DEFAULT_ALLOWED_ORIGINS.concat(
    String(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean)
  );
}

// Your thermal printers configuration
const PRINTERS = {
  printer1: {
    ip: process.env.PRINTER1_IP || null,
    port: 9100,
    name: 'Printer 1'
  },
  printer2: {
    ip: process.env.PRINTER2_IP || null,
    port: 9100,
    name: 'Printer 2'
  }
};

function createApp({ printers = PRINTERS, send = sendToPrinter, test = testPrinter, allowedOrigins = allowedOriginsFromEnv() } = {}) {
  const app = express();
  // Refuse browser requests from any site except the billing website
  app.use((req, res, next) => {
    if (!originAllowed(req.headers.origin, allowedOrigins)) {
      res.status(403).json({ success: false, error: 'Origin not allowed' });
      return;
    }
    // Chrome asks HTTPS sites for permission before calling localhost
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    next();
  });
  app.use(cors({ origin: (origin, cb) => cb(null, originAllowed(origin, allowedOrigins)) }));
  app.use(express.raw({ type: 'application/octet-stream', limit: '10mb' }));

  // Relay raw ESC/POS bytes to a printer IP chosen in the website settings.
  // Limited to private LAN addresses so this cannot be used to reach the internet.
  const printTo = async (req, res) => {
    const ip = String(req.query.ip || '');
    const port = Number(req.query.port || 9100);
    if (!isPrivateIPv4(ip) || !PRINTER_PORTS.has(port)) {
      res.status(400).json({ success: false, error: 'Invalid printer address' });
      return;
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ success: false, error: 'Print job is empty' });
      return;
    }
    try {
      await send({ ip, port, name: `Printer ${ip}` }, req.body);
      res.json({ success: true });
    } catch (error) {
      res.status(502).json({ success: false, error: error.message || String(error) });
    }
  };
  app.post('/print-to', printTo);

  app.get('/', (req, res) => {
    res.json({ status: 'running', message: 'Multi-Printer Server', printers });
  });

  app.post(['/print/:printerId', '/print'], async (req, res) => {
    // POST /print?ip=...&port=... (older website versions) prints to that IP
    if (!req.params.printerId && req.query.ip) return printTo(req, res);
    const requestedId = req.params.printerId;
    const targets = requestedId ? [[requestedId, printers[requestedId]]] : Object.entries(printers);
    if (targets.some(([, printer]) => !printer)) {
      res.status(404).json({ success: false, error: 'Unknown printer' });
      return;
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ success: false, error: 'Print job is empty' });
      return;
    }

    const results = await Promise.all(targets.map(async ([printerId, printer]) => {
      try {
        if (!printer.ip) throw new Error(`${printer.name} IP is not configured`);
        await send(printer, req.body);
        return [printerId, { success: true }];
      } catch (error) {
        return [printerId, { success: false, error: error.message || String(error) }];
      }
    }));
    const byPrinter = Object.fromEntries(results);
    const success = results.every(([, result]) => result.success);
    res.status(success ? 200 : 502).json({
      success,
      message: success ? 'Print job sent' : 'One or more printers failed',
      results: byPrinter
    });
  });

  app.get(['/test/:printerId', '/test'], async (req, res) => {
    const requestedId = req.params.printerId;
    const targets = requestedId ? [[requestedId, printers[requestedId]]] : Object.entries(printers);
    if (targets.some(([, printer]) => !printer)) {
      res.status(404).json({ success: false, error: 'Unknown printer' });
      return;
    }

    const results = await Promise.all(targets.map(async ([printerId, printer]) => {
      try {
        if (!printer.ip) throw new Error(`${printer.name} IP is not configured`);
        await test(printer);
        return [printerId, { success: true, status: 'reachable' }];
      } catch (error) {
        return [printerId, { success: false, error: error.message || String(error) }];
      }
    }));
    const byPrinter = Object.fromEntries(results);
    const success = results.every(([, result]) => result.success);
    res.status(success ? 200 : 502).json({
      success,
      message: success ? 'Printer connection successful' : 'One or more printers unreachable',
      printers: byPrinter
    });
  });

  return app;
}

function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

// How a job reaches a printer. Network printers usually accept one connection at a time, so
// jobs for the same printer wait in line, and a printer that does not answer is tried again.
const CONNECT_TIMEOUT = 3000;
const SEND_TIMEOUT = 10000;
const RETRY_DELAYS = [700, 1500];   // wait before the 2nd and 3rd try
const queues = new Map();           // "ip:port" -> { tail, failing }

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs one task at a time per printer. A failed task does not stop the next one. */
function inLine(printer, task) {
  const key = `${printer.ip}:${printer.port}`;
  const queue = queues.get(key) || { tail: Promise.resolve(), failing: false };
  queues.set(key, queue);
  const run = queue.tail.then(() => task(queue));
  queue.tail = run.catch(() => {});
  return run;
}

/** Tries again only when the printer was never reached, so nothing is printed twice. */
async function withRetry(printer, queue, attempt) {
  // After a failed job the next one gets a single try, so a printer that is switched off
  // does not hold up the counter. One good job brings the retries back.
  const delays = queue.failing ? [] : RETRY_DELAYS;
  for (let i = 0; ; i++) {
    try {
      const result = await attempt();
      if (queue.failing || i) logLine(`${printer.name} is answering again`);
      queue.failing = false;
      return result;
    } catch (error) {
      logLine(`${printer.name} (${printer.ip}:${printer.port}) try ${i + 1}: ${error.code || ''} ${error.message}`);
      if (!error.notReached || i >= delays.length) {
        queue.failing = true;
        throw error;
      }
      await wait(delays[i]);
    }
  }
}

/** Opens one connection, sends the data (if any) and waits until the connection is closed. */
function connectOnce(printer, data) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    let connected = false;
    let failure = null;
    let flushed = false;
    let timer = setTimeout(() => {
      failure = Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' });
      client.destroy();
    }, CONNECT_TIMEOUT);

    client.on('connect', () => {
      connected = true;
      clearTimeout(timer);
      client.resume(); // read and drop status bytes; unread bytes make the close a reset
      timer = setTimeout(() => {
        failure = new Error('Print transmission timed out');
        client.destroy();
      }, SEND_TIMEOUT);
      client.end(data && data.length ? data : undefined, () => {
        flushed = true;
        // Some printers never close their side: free the connection for the next job
        clearTimeout(timer);
        timer = setTimeout(() => client.destroy(), 1000);
      });
    });
    client.on('error', (error) => { failure = failure || error; });
    client.on('close', () => {
      clearTimeout(timer);
      // Once every byte was handed over, a late reset is not a failed print
      if (flushed || (connected && !failure)) return resolve();
      const error = failure || new Error('Printer closed the connection');
      error.notReached = !connected;
      reject(error);
    });
    client.connect(printer.port, printer.ip);
  });
}

/**
 * Send data to a single printer
 */
function sendToPrinter(printer, data) {
  return inLine(printer, (queue) => withRetry(printer, queue, () => connectOnce(printer, data)))
    .then(() => {
      console.log(`✓ ${printer.name} job sent`);
      return { printer: printer.name, status: 'success' };
    });
}

/**
 * Test connection to a single printer
 */
function testPrinter(printer) {
  return inLine(printer, (queue) => withRetry(printer, queue, () => connectOnce(printer))).then(() => printer.name);
}

const LOG_FILE = path.join(__dirname, 'print-server.log');
/** Printer problems with their time, so a failure at the shop can be looked up later. */
function logLine(message) {
  const line = `${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}  ${message}`;
  console.log(line);
  if (require.main !== module) return;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 500000) fs.truncateSync(LOG_FILE);
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (_) { /* a full or read-only disk must not stop printing */ }
}

if (require.main === module) {
  {
  // Printer IPs come from the website settings via /print-to; env vars are optional
  const app = createApp();
  // One unexpected error must not stop printing for the whole shop
  process.on('uncaughtException', (error) => logLine(`Unexpected error: ${error.stack || error}`));
  process.on('unhandledRejection', (error) => logLine(`Unexpected error: ${(error && error.stack) || error}`));
  const server = app.listen(PORT, HOST, () => {
  logLine('Print server started');
  console.log(`
╔════════════════════════════════════════════╗
║   Multi-Printer Server Running!            ║
╠════════════════════════════════════════════╣
║                                            ║
║   Server: http://localhost:${PORT}            ║
║                                            ║
║   Printer 1: ${PRINTERS.printer1.ip}:${PRINTERS.printer1.port}              ║
║   Printer 2: ${PRINTERS.printer2.ip}:${PRINTERS.printer2.port}              ║
║                                            ║
║   Endpoints:                               ║
║   GET  /       - Server status             ║
║   GET  /test   - Test both printers        ║
║   GET  /test/printer1|printer2              ║
║   POST /print/printer1|printer2             ║
║   POST /print  - Print to both printers    ║
║                                            ║
╚════════════════════════════════════════════╝

Ready to print to BOTH printers simultaneously!
  `);
  });
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`The print server is already running (port ${PORT} is in use).`);
      process.exit(2); // start-print-server.bat does not restart on this code
    }
    logLine(`Print server could not start: ${error.message}`);
    process.exit(1);
  });
  }
}

module.exports = { createApp, PRINTERS, sendToPrinter, testPrinter, isPrivateIPv4 };