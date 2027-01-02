/**
 * Unified Printer Communication Module
 * Supports BOTH WiFi (network) and USB (Web Serial API) thermal printers
 * Allows mixing connection types - e.g., Printer 1 USB + Printer 2 WiFi
 */

// Printer connection state
const printerConnections = {
  printer1: {
    type: null, // 'usb' or 'wifi'
    name: 'Printer 1',
    connected: false,
    // USB-specific
    serialPort: null,
    serialWriter: null,
    serialReader: null,
    // WiFi-specific
    ip: null,
    port: 9100
  },
  printer2: {
    type: null,
    name: 'Printer 2',
    connected: false,
    // USB-specific
    serialPort: null,
    serialWriter: null,
    serialReader: null,
    // WiFi-specific
    ip: null,
    port: 9100
  }
};

// Discovered printers cache
let discoveredWiFiPrinters = [];

/* ===== CONFIGURATION MANAGEMENT ===== */

/**
 * Load printer configurations from localStorage
 */
function loadPrinterConfig() {
  try {
    const config = localStorage.getItem('bfsPrinterConfig');
    if (config) {
      const parsed = JSON.parse(config);
      
      if (parsed.printer1) {
        printerConnections.printer1.type = parsed.printer1.type || null;
        printerConnections.printer1.name = parsed.printer1.name || 'Printer 1';
        printerConnections.printer1.ip = parsed.printer1.ip || null;
        printerConnections.printer1.port = parsed.printer1.port || 9100;
      }
      
      if (parsed.printer2) {
        printerConnections.printer2.type = parsed.printer2.type || null;
        printerConnections.printer2.name = parsed.printer2.name || 'Printer 2';
        printerConnections.printer2.ip = parsed.printer2.ip || null;
        printerConnections.printer2.port = parsed.printer2.port || 9100;
      }
      
      console.log('Loaded printer configuration:', printerConnections);
    }
  } catch (error) {
    console.error('Failed to load printer config:', error);
  }
}

/**
 * Save printer configurations to localStorage
 */
function savePrinterConfig() {
  try {
    const config = {
      printer1: {
        type: printerConnections.printer1.type,
        name: printerConnections.printer1.name,
        ip: printerConnections.printer1.ip,
        port: printerConnections.printer1.port
      },
      printer2: {
        type: printerConnections.printer2.type,
        name: printerConnections.printer2.name,
        ip: printerConnections.printer2.ip,
        port: printerConnections.printer2.port
      }
    };
    localStorage.setItem('bfsPrinterConfig', JSON.stringify(config));
    console.log('Saved printer configuration');
  } catch (error) {
    console.error('Failed to save printer config:', error);
  }
}

/* ===== USB PRINTER FUNCTIONS (Web Serial API) ===== */

/**
 * Check if Web Serial API is available (for USB printers)
 */
function isUSBSupported() {
  return 'serial' in navigator;
}

/**
 * Connect to USB thermal printer via Web Serial API
 * @param {string} printerId - 'printer1' or 'printer2'
 * @returns {Promise<boolean>}
 */
async function connectUSBPrinter(printerId) {
  const printer = printerConnections[printerId];
  
  if (!isUSBSupported()) {
    throw new Error('USB printing requires Chrome or Edge browser with Web Serial API support');
  }

  try {
    // Request port with filters for common thermal printer vendors
    const port = await navigator.serial.requestPort({
      filters: [
        { usbVendorId: 0x04b8 }, // Epson
        { usbVendorId: 0x0483 }, // Star Micronics
        { usbVendorId: 0x1504 }, // Citizen
        { usbVendorId: 0x0416 }, // Bixolon
        { usbVendorId: 0x0525 }, // Generic POS printer
        { usbVendorId: 0x1CB0 }, // Xprinter
      ]
    });

    // Try common baud rates for thermal printers
    const baudRates = [115200, 9600, 19200, 38400];
    let connected = false;

    for (const baudRate of baudRates) {
      try {
        await port.open({
          baudRate: baudRate,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
          flowControl: 'none'
        });
        
        connected = true;
        console.log(`${printer.name} connected via USB at ${baudRate} baud`);
        break;
      } catch (err) {
        console.warn(`Failed to connect at ${baudRate} baud:`, err.message);
        if (port.readable || port.writable) {
          await port.close();
        }
      }
    }

    if (!connected) {
      throw new Error('Failed to establish USB connection at any baud rate');
    }

    // Store port references
    printer.serialPort = port;
    printer.serialWriter = port.writable.getWriter();
    printer.serialReader = port.readable.getReader();
    printer.type = 'usb';
    printer.connected = true;

    return true;
  } catch (error) {
    printer.connected = false;
    
    if (error.name === 'NotFoundError') {
      throw new Error('No USB printer selected');
    } else if (error.name === 'SecurityError') {
      throw new Error('Permission denied to access USB printer');
    } else {
      throw new Error(`USB connection failed: ${error.message}`);
    }
  }
}

/**
 * Send data to USB printer
 * @param {string} printerId - 'printer1' or 'printer2'
 * @param {Uint8Array} data - ESC/POS command bytes
 * @returns {Promise<Object>}
 */
async function sendToUSBPrinter(printerId, data) {
  const printer = printerConnections[printerId];
  
  if (!printer.serialPort || !printer.serialWriter) {
    return {
      success: false,
      error: `${printer.name} not connected via USB`
    };
  }

  try {
    const CHUNK_SIZE = 1024;
    const TIMEOUT_MS = 5000;

    // Split data into chunks for large receipts
    for (let i = 0; i < data.length; i += CHUNK_SIZE) {
      const chunk = data.slice(i, Math.min(i + CHUNK_SIZE, data.length));
      
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('USB transmission timeout')), TIMEOUT_MS);
      });

      const writePromise = printer.serialWriter.write(chunk);
      await Promise.race([writePromise, timeoutPromise]);
    }

    await printer.serialWriter.ready;
    console.log(`Sent ${data.length} bytes to ${printer.name} via USB`);
    
    return { success: true };
  } catch (error) {
    if (error.message === 'USB transmission timeout') {
      return { success: false, error: 'Printer not responding via USB' };
    } else if (error.name === 'NetworkError') {
      return { success: false, error: 'USB printer disconnected during transmission' };
    } else {
      return { success: false, error: `USB print failed: ${error.message}` };
    }
  }
}

/**
 * Disconnect USB printer
 * @param {string} printerId - 'printer1' or 'printer2'
 */
async function disconnectUSBPrinter(printerId) {
  const printer = printerConnections[printerId];
  
  try {
    if (printer.serialWriter) {
      printer.serialWriter.releaseLock();
      printer.serialWriter = null;
    }

    if (printer.serialReader) {
      printer.serialReader.releaseLock();
      printer.serialReader = null;
    }

    if (printer.serialPort) {
      await printer.serialPort.close();
      printer.serialPort = null;
    }

    printer.connected = false;
    console.log(`${printer.name} disconnected from USB`);
  } catch (error) {
    console.error(`Error disconnecting ${printer.name}:`, error);
    printer.serialPort = null;
    printer.serialWriter = null;
    printer.serialReader = null;
    printer.connected = false;
  }
}

/* ===== WIFI PRINTER FUNCTIONS ===== */

/**
 * Auto-discover WiFi thermal printers on the local network
 * @returns {Promise<Array>} Array of discovered printers
 */
async function discoverWiFiPrinters() {
  console.log('Starting WiFi printer discovery...');
  
  const discovered = [];
  const commonPorts = [9100, 9101, 9102, 8008];
  
  const baseIP = '192.168.1.';
  const startIP = 100;
  const endIP = 120;
  
  const scanPromises = [];
  for (let i = startIP; i <= endIP; i++) {
    const ip = baseIP + i;
    
    for (const port of commonPorts) {
      scanPromises.push(
        testWiFiPrinterAtAddress(ip, port)
          .then(result => {
            if (result.success) {
              discovered.push({
                ip: ip,
                port: port,
                name: `WiFi Printer at ${ip}:${port}`
              });
              console.log(`Found WiFi printer at ${ip}:${port}`);
            }
          })
          .catch(() => {})
      );
    }
  }
  
  await Promise.race([
    Promise.all(scanPromises),
    new Promise(resolve => setTimeout(resolve, 20000))
  ]);
  
  discoveredWiFiPrinters = discovered;
  console.log('WiFi discovery complete:', discovered);
  return discovered;
}

/**
 * Test if a WiFi printer exists at specific IP and port
 */
async function testWiFiPrinterAtAddress(ip, port) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 500);
    
    const response = await fetch(`http://${ip}:${port}/`, {
      method: 'GET',
      signal: controller.signal,
      mode: 'no-cors'
    });
    
    clearTimeout(timeoutId);
    return { success: true };
  } catch (error) {
    return { success: false };
  }
}

/**
 * Connect to WiFi thermal printer
 * For Vercel/HTTPS sites, connect to localhost print server instead
 * @param {string} printerId - 'printer1' or 'printer2'
 * @param {string} ip - Printer IP address or 'localhost' for print server
 * @param {number} port - Printer port (9100 for direct, 3000 for print server)
 * @returns {Promise<boolean>}
 */
async function connectWiFiPrinter(printerId, ip, port = 9100) {
  const printer = printerConnections[printerId];
  
  printer.ip = ip;
  printer.port = port;
  printer.type = 'wifi';
  
  try {
    // Detect if using localhost print server
    const isLocalServer = ip === 'localhost' || ip === '127.0.0.1' || port === 3000;
    
    if (isLocalServer) {
      // Test print server connection
      const testResponse = await fetch(`http://${ip}:${port}/test/${printerId}`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000)
      });
      
      if (testResponse.ok) {
        const result = await testResponse.json();
        if (result.success) {
          printer.connected = true;
          console.log(`${printer.name} connected via print server at ${ip}:${port}`);
          return true;
        }
      }
      throw new Error('Print server test failed');
    } else {
      // Send ESC @ (initialize, prints nothing) via the print server
      const testResult = await sendToPosiflow(printerId, new Uint8Array([0x1B, 0x40]));
      
      if (testResult.success) {
        printer.connected = true;
        console.log(`${printer.name} connected directly at ${ip}:${port}`);
        return true;
      } else {
        throw new Error(testResult.error || 'Direct connection test failed');
      }
    }
  } catch (error) {
    printer.connected = false;
    throw new Error(`Failed to connect ${printer.name}: ${error.message}`);
  }
}

/**
 * Send data to WiFi printer via HTTP POST
 * For HTTPS sites (like Vercel), uses a special CORS-bypass technique
 * @param {string} printerId - 'printer1' or 'printer2'
 * @param {Uint8Array} data - ESC/POS command bytes
 * @returns {Promise<Object>}
 */
async function sendToWiFiPrinter(printerId, data) {
  const printer = printerConnections[printerId];
  
  if (!printer.ip) {
    return {
      success: false,
      error: `${printer.name} WiFi not configured`
    };
  }

  try {
    // Method 1: Try direct HTTP POST (works for HTTP sites and some CORS-enabled printers)
    try {
      const localServer = isLocalServer(printer.ip, printer.port);
      warnDirectPrinter(printer);
      const endpoint = localServer ? `/print/${printerId}` : '/print';
      const response = await fetch(`http://${printer.ip}:${printer.port}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream'
        },
        body: data,
        signal: AbortSignal.timeout(10000),
        mode: 'no-cors' // Use no-cors mode for local network
      });

      // In no-cors mode, we can't check response status, so assume success if no error thrown
      console.log(`Sent ${data.length} bytes to ${printer.name} via WiFi (no-cors mode)`);
      return { success: true };
    } catch (fetchError) {
      console.warn('Direct fetch failed, trying alternative method:', fetchError.message);
      
      // Method 2: Use image tag trick for ESC/POS printers that support HTTP GET
      // This bypasses CORS by using a simple GET request
      return await sendViaImageTrick(printer, data);
    }
  } catch (error) {
    console.error(`Failed to send to ${printer.name} via WiFi:`, error);
    return {
      success: false,
      error: error.message || 'WiFi network error'
    };
  }
}

/**
 * Alternative method: Send print command via Image tag (CORS bypass)
 * Works for printers that accept commands via GET parameters
 */
async function sendViaImageTrick(printer, data) {
  return new Promise((resolve) => {
    // Convert Uint8Array to base64
    const base64Data = btoa(String.fromCharCode.apply(null, Array.from(data)));
    
    // Create a hidden image tag that triggers the printer
    const img = document.createElement('img');
    img.style.display = 'none';
    
    let resolved = false;
    
    img.onload = () => {
      if (!resolved) {
        resolved = true;
        document.body.removeChild(img);
        resolve({ success: true });
      }
    };
    
    img.onerror = () => {
      if (!resolved) {
        resolved = true;
        document.body.removeChild(img);
        // Even on error, the printer might have received the command
        resolve({ success: true }); // Assume success for no-cors mode
      }
    };
    
    // Timeout after 5 seconds
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        if (img.parentNode) {
          document.body.removeChild(img);
        }
        resolve({ success: true }); // Assume sent
      }
    }, 5000);
    
    // Try to trigger print via GET request
    img.src = `http://${printer.ip}:${printer.port}/print?data=${encodeURIComponent(base64Data)}`;
    document.body.appendChild(img);
  });
}

/**
 * BEST METHOD for Possiflow: Send via local print server or direct
 * Automatically detects if using localhost print server
 */
async function sendToPosiflow(printerId, data) {
  const printer = printerConnections[printerId];
  
  if (!printer.ip) {
    return {
      success: false,
      error: `${printer.name} WiFi not configured`
    };
  }

  const localServer = isLocalServer(printer.ip, printer.port);

  try {
    if (localServer) {
      // Method 1: Send via local print server (NO CORS issues!)
      console.log(`Sending to ${printer.name} via print server at ${printer.ip}:${printer.port}`);
      
      const response = await fetch(`http://${printer.ip}:${printer.port}/print/${printerId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream'
        },
        body: data,
        signal: AbortSignal.timeout(10000)
      });
      
      if (response.ok) {
        const result = await response.json();
        console.log(`Print server response:`, result);
        return { success: true };
      } else {
        const error = await response.text();
        return { success: false, error: `Print server error: ${error}` };
      }
    } else {
      // Method 2: Relay through the local print server so the printer gets
      // raw ESC/POS bytes. Browser HTTP requests make the printer print headers.
      try {
        await sendViaPrintServer(printer, data);
        return { success: true };
      } catch (serverError) {
        // Server answered (e.g. printer offline): report the real failure
        if (serverError.reachedServer) {
          return { success: false, error: serverError.message };
        }
      }

      // Print server not running. A browser can only reach port 9100 over HTTP,
      // and the printer prints those HTTP headers (IP, host, user agent) on the
      // receipt, so there is no direct fallback: report the failure instead.
      warnDirectPrinter(printer);
      return {
        success: false,
        error: 'Print server not running. Start it on this computer (start-print-server.bat or "npm start"), then retry.'
      };
    }
    
  } catch (error) {
    console.error(`Possiflow print error:`, error);
    return {
      success: false,
      error: error.message || 'Network error'
    };
  }
}

// Add isLocalServer check helper
function isLocalServer(ip, port) {
  return ip === 'localhost' || ip === '127.0.0.1' || port === 3000;
}

// Local print server that relays raw bytes to network printers
const PRINT_SERVER_URL = 'http://localhost:3000';

function isTimeoutError(error) {
  return !!error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * Send a job to a direct-IP printer through the local print server.
 * Throws with reachedServer=true when the server responded with an error,
 * or reachedServer=false when the server is not running.
 */
async function sendViaPrintServer(printer, data) {
  const query = `ip=${encodeURIComponent(printer.ip)}&port=${encodeURIComponent(printer.port)}`;
  const post = path => fetch(`${PRINT_SERVER_URL}${path}?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: data,
    signal: AbortSignal.timeout(25000) // the server itself tries the printer up to 3 times
  });
  let response;
  try {
    try {
      response = await post('/print-to');
    } catch (error) {
      if (isTimeoutError(error)) throw error;
      // The server may be restarting: it never got this job, so sending it again is safe
      await new Promise(resolve => setTimeout(resolve, 4000));
      response = await post('/print-to');
    }
    // Older print servers only accept POST /print?ip=...&port=...
    if (response.status === 404) response = await post('/print');
  } catch (error) {
    const err = new Error(isTimeoutError(error) ? 'Print server timed out' : 'Print server not running');
    // A timeout means the server took the job but did not finish in time
    err.reachedServer = isTimeoutError(error);
    throw err;
  }
  if (!response.ok) {
    let message = `Print server error (${response.status})`;
    try {
      const body = await response.json();
      message = body.error || (body.results && Object.values(body.results).map(r => r.error).filter(Boolean)[0]) || message;
    } catch (_) { /* non-JSON body */ }
    const err = new Error(printerProblemText(message, printer));
    err.reachedServer = true;
    throw err;
  }
}

/** Network codes from the print server in words the cashier can act on. */
function printerProblemText(message, printer) {
  if (/ECONNREFUSED|ECONNRESET/.test(message)) {
    return `The printer at ${printer.ip} refused the job. Switch it off and on, then retry.`;
  }
  if (/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|Connection timeout/.test(message)) {
    return `No answer from the printer at ${printer.ip}. Check that it is on and connected to the shop network, then retry.`;
  }
  return message;
}

// Printers already warned about in this page load
const directWarnedPrinters = new Set();

/**
 * Warn once per printer per page load when it is configured for direct mode.
 * Direct requests to port 9100 can make the printer print HTTP headers.
 * The printer IP is intentionally left out of the message.
 * @param {Object} printer - Entry from printerConnections
 */
function warnDirectPrinter(printer) {
  if (isLocalServer(printer.ip, printer.port) || directWarnedPrinters.has(printer.name)) {
    return;
  }
  directWarnedPrinters.add(printer.name);

  const title = 'Print server not running';
  const message = `${printer.name} needs the local print server. Start it with start-print-server.bat or "npm start" on this computer.`;

  if (typeof showWarningToast === 'function') {
    showWarningToast(title, message);
  } else {
    console.warn(`${title}: ${message}`);
  }
}

/* ===== UNIFIED PRINTING FUNCTIONS ===== */

/**
 * Print to specific printer (auto-detects USB or WiFi)
 * Optimized for Possiflow and other ESC/POS printers
 * @param {string} printerId - 'printer1' or 'printer2'
 * @param {Uint8Array} escposData - ESC/POS receipt data
 * @returns {Promise<Object>}
 */
const printerLines = {}; // last job of each printer

function printToUnifiedPrinter(printerId, escposData) {
  // One job at a time per printer. A failed job does not block the next one,
  // and the two printers never wait for each other.
  const run = (printerLines[printerId] || Promise.resolve()).then(() => printNow(printerId, escposData));
  printerLines[printerId] = run.catch(() => {});
  return run;
}

async function printNow(printerId, escposData) {
  const printer = printerConnections[printerId];
  
  if (!printer.type) {
    throw new Error(`${printer.name} not configured. Please configure connection type.`);
  }

  try {
    let result;
    
    if (printer.type === 'usb') {
      result = await sendToUSBPrinter(printerId, escposData);
    } else if (printer.type === 'wifi') {
      // Use Possiflow-optimized method for WiFi printers
      result = await sendToPosiflow(printerId, escposData);
    } else {
      throw new Error(`Unknown connection type: ${printer.type}`);
    }
    
    if (result.success) {
      printer.connected = true;
      return {
        success: true,
        printer: printer.name,
        type: printer.type
      };
    } else {
      printer.connected = false;
      throw new Error(result.error || 'Print failed');
    }
  } catch (error) {
    printer.connected = false;
    throw new Error(`Failed to print to ${printer.name}: ${error.message}`);
  }
}

/**
 * Print to both printers simultaneously
 * @param {Uint8Array} escposData - ESC/POS receipt data
 * @returns {Promise<Object>}
 */
async function printToBothPrinters(escposData) {
  const results = {
    printer1: { success: false, error: null },
    printer2: { success: false, error: null }
  };

  const promises = [];
  
  if (printerConnections.printer1.type) {
    promises.push(
      printToUnifiedPrinter('printer1', escposData)
        .then(result => {
          results.printer1 = result;
        })
        .catch(error => {
          results.printer1 = { success: false, error: error.message };
        })
    );
  }
  
  if (printerConnections.printer2.type) {
    promises.push(
      printToUnifiedPrinter('printer2', escposData)
        .then(result => {
          results.printer2 = result;
        })
        .catch(error => {
          results.printer2 = { success: false, error: error.message };
        })
    );
  }

  await Promise.all(promises);
  return results;
}

/**
 * Get connection status of all printers
 * @returns {Object}
 */
function getPrintersStatus() {
  return {
    printer1: {
      name: printerConnections.printer1.name,
      type: printerConnections.printer1.type,
      ip: printerConnections.printer1.ip,
      port: printerConnections.printer1.port,
      connected: printerConnections.printer1.connected,
      configured: !!printerConnections.printer1.type
    },
    printer2: {
      name: printerConnections.printer2.name,
      type: printerConnections.printer2.type,
      ip: printerConnections.printer2.ip,
      port: printerConnections.printer2.port,
      connected: printerConnections.printer2.connected,
      configured: !!printerConnections.printer2.type
    }
  };
}

/**
 * Test printer connection
 * @param {string} printerId - 'printer1' or 'printer2'
 * @returns {Promise<boolean>}
 */
async function testPrinterConnection(printerId) {
  const printer = printerConnections[printerId];
  
  if (!printer.type) {
    return false;
  }

  try {
    const testData = new Uint8Array([0x1B, 0x40]); // ESC @ - Initialize printer
    const result = printer.type === 'usb' 
      ? await sendToUSBPrinter(printerId, testData)
      : await sendToPosiflow(printerId, testData); // via print server, never raw HTTP to 9100
    
    printer.connected = result.success;
    return result.success;
  } catch (error) {
    printer.connected = false;
    return false;
  }
}

// Load printer config on module load
loadPrinterConfig();
