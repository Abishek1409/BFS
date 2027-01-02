if (!window.firebaseConfig) {
  console.error('Missing firebase-config.js; Firebase order syncing is disabled.');
} else {
  firebase.initializeApp(window.firebaseConfig);
  if (window.ShopAuth) ShopAuth.initShop(); // QR queue and live map wait for the shop sign-in
}

/* ===== MENU DATA ===== */
// Built-in seed for the Inventory on first run (Req 8.1). Live menu comes from Inventory.
// Items, prices, categories and photos live in menu-data.js (shared with order.html).
const DEFAULT_MENU = (window.BFS_MENU || []).map(i => ({ ...i, specs: i.specs.slice() }));
const CAT_ICONS = window.BFS_CAT_ICONS || { All: '🍽️' };

/* ===== STATE ===== */
let billItems   = [];
let currentItem = null;
const BILL_START_NUMBER = 100; // Bill numbers start at 100 and reset every day
let billCounter = BILL_START_NUMBER;
let activeQrOrderId = null;

/* ===== STORAGE HELPERS ===== */
function safeGetStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    console.warn('localStorage read disabled or blocked:', e);
    return null;
  }
}

function safeSetStorage(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch (e) {
    console.warn('localStorage write disabled or blocked:', e);
  }
}

/* ===== INDIA DATE HELPER ===== */
function getIndiaDateParts(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date).reduce(function(parts, part) {
    if (part.type !== 'literal') parts[part.type] = part.value;
    return parts;
  }, {});
}

function getIndiaTodayDate() {
  const parts = getIndiaDateParts(new Date());
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/* ===== UNIFIED PRINTER MANAGEMENT (USB + WiFi) ===== */

/**
 * Update printer status UI
 */
function updatePrinterStatusUI() {
  const status = getPrintersStatus();
  
  // Update Printer 1
  const p1Dot = document.getElementById('printer1Dot');
  const p1Name = document.getElementById('printer1Name');
  const p1Status = document.getElementById('printer1Status');
  
  if (p1Dot) {
    p1Dot.className = 'printer-status-dot';
    if (status.printer1.configured && status.printer1.connected) {
      p1Dot.classList.add('connected');
    } else if (status.printer1.configured) {
      p1Dot.classList.add('configured'); // Add new class for configured but not connected
    }
  }
  // Keep the role label when updating printer name
  if (p1Name) {
    const roleSuffix = ' (Customer Receipts)';
    const baseName = status.printer1.name.replace(roleSuffix, '');
    p1Name.textContent = baseName + roleSuffix;
  }
  if (p1Status) {
    if (status.printer1.type === 'usb') {
      p1Status.textContent = status.printer1.connected ? '🔌 USB Connected' : '🔌 USB (Ready)';
    } else if (status.printer1.type === 'wifi') {
      const statusText = status.printer1.connected ? 'Connected' : 'Ready';
      p1Status.textContent = `📡 ${status.printer1.ip} (${statusText})`;
    } else {
      p1Status.textContent = 'Not configured';
    }
  }
  
  // Update Printer 2
  const p2Dot = document.getElementById('printer2Dot');
  const p2Name = document.getElementById('printer2Name');
  const p2Status = document.getElementById('printer2Status');
  
  if (p2Dot) {
    p2Dot.className = 'printer-status-dot';
    if (status.printer2.configured && status.printer2.connected) {
      p2Dot.classList.add('connected');
    } else if (status.printer2.configured) {
      p2Dot.classList.add('configured');
    }
  }
  // Keep the role label when updating printer name
  if (p2Name) {
    const roleSuffix = ' (Kitchen Tickets)';
    const baseName = status.printer2.name.replace(roleSuffix, '');
    p2Name.textContent = baseName + roleSuffix;
  }
  if (p2Status) {
    if (status.printer2.type === 'usb') {
      p2Status.textContent = status.printer2.connected ? '🔌 USB Connected' : '🔌 USB (Ready)';
    } else if (status.printer2.type === 'wifi') {
      const statusText = status.printer2.connected ? 'Connected' : 'Ready';
      p2Status.textContent = `📡 ${status.printer2.ip} (${statusText})`;
    } else {
      p2Status.textContent = 'Not configured';
    }
  }
  
  // Update configure button text based on configuration state
  const configBtn = document.querySelector('.btn-configure-printers');
  if (configBtn) {
    const hasAnyConfigured = status.printer1.configured || status.printer2.configured;
    configBtn.textContent = hasAnyConfigured ? '⚙️ Manage Printers' : '⚙️ Configure Printers';
  }

  // Update print button label to indicate which format will print
  const printBtn = document.getElementById('printBtn');
  const printBtnLabel = document.getElementById('printBtnLabel');
  if (printBtn && printBtnLabel) {
    const p1Configured = status.printer1.configured;
    const p2Configured = status.printer2.configured;

    if (p1Configured && p2Configured) {
      // Both printers configured - dual printing
      printBtnLabel.textContent = 'Print Receipt + Kitchen Ticket';
    } else if (p1Configured && !p2Configured) {
      // Only Printer 1 - customer receipt only
      printBtnLabel.textContent = 'Print Customer Receipt';
    } else if (!p1Configured && p2Configured) {
      // Only Printer 2 - kitchen ticket only
      printBtnLabel.textContent = 'Print Kitchen Ticket';
    } else {
      // No printers configured
      printBtnLabel.textContent = 'Print Receipt';
    }
  }
}

/**
 * Select printer connection type and show appropriate UI
 */
function selectPrinterType(printerId, type) {
  const num = printerId === 'printer1' ? '1' : '2';
  
  // Update toggle buttons
  const parent = document.querySelector(`#configPrinter${num}Name`).closest('div').parentElement;
  const toggleBtns = parent.querySelectorAll('.toggle-btn');
  toggleBtns.forEach(btn => {
    btn.classList.remove('selected');
    if (btn.getAttribute('data-val') === type) {
      btn.classList.add('selected');
    }
  });
  
  // Show/hide appropriate sections
  const usbSection = document.getElementById(`printer${num}UsbSection`);
  const wifiSection = document.getElementById(`printer${num}WifiSection`);
  
  if (type === 'usb') {
    if (usbSection) usbSection.style.display = 'block';
    if (wifiSection) wifiSection.style.display = 'none';
  } else if (type === 'wifi') {
    if (usbSection) usbSection.style.display = 'none';
    if (wifiSection) wifiSection.style.display = 'block';
  }
}

/**
 * Connect USB printer via UI
 */
async function connectUSBPrinterUI(printerId) {
  try {
    setPrintLoading(true, 'Connecting to USB printer...');
    
    await connectUSBPrinter(printerId);
    
    setPrintLoading(false);
    showSuccessToast('USB Printer Connected', `${printerConnections[printerId].name} is ready`);
    
  } catch (error) {
    setPrintLoading(false);
    
    if (error.message.includes('No USB printer selected')) {
      // User cancelled - no error message needed
      return;
    }
    
    showErrorToast('USB Connection Failed', error.message);
  }
}

/**
 * Test WiFi printer connection via UI
 */
async function testWiFiPrinterUI(printerId) {
  const num = printerId === 'printer1' ? '1' : '2';
  const ip = document.getElementById(`configPrinter${num}IP`).value.trim();
  const port = parseInt(document.getElementById(`configPrinter${num}Port`).value) || 9100;
  
  if (!ip) {
    showErrorToast('Invalid IP', 'Please enter a valid IP address');
    return;
  }
  
  try {
    setPrintLoading(true, 'Testing WiFi connection...');
    
    await connectWiFiPrinter(printerId, ip, port);
    
    setPrintLoading(false);
    showSuccessToast('WiFi Connection Successful', `Printer at ${ip}:${port} is ready`);
    
  } catch (error) {
    setPrintLoading(false);
    showErrorToast('WiFi Connection Failed', error.message);
  }
}

/**
 * Discover WiFi printers and fill form for specific printer
 */
async function discoverAndFillPrinter(printerId) {
  try {
    showToast({
      type: 'info',
      title: 'Discovering WiFi Printers...',
      message: 'Scanning network. This may take 10-20 seconds.',
      duration: 0
    });
    
    const printers = await discoverWiFiPrinters();
    
    // Dismiss discovery toast
    const toasts = document.querySelectorAll('.toast');
    toasts.forEach(toast => {
      if (toast.textContent.includes('Discovering')) {
        dismissToast(toast);
      }
    });
    
    if (printers.length === 0) {
      showWarningToast('No WiFi Printers Found', 'Please check printers are connected to WiFi');
      return;
    }
    
    // Fill the form for the requested printer
    const num = printerId === 'printer1' ? '1' : '2';
    const printerIndex = printerId === 'printer1' ? 0 : Math.min(1, printers.length - 1);
    
    if (printers[printerIndex]) {
      document.getElementById(`configPrinter${num}IP`).value = printers[printerIndex].ip;
      document.getElementById(`configPrinter${num}Port`).value = printers[printerIndex].port;
      
      showSuccessToast('WiFi Printer Found', `Auto-filled ${printers[printerIndex].ip}`);
    }
    
  } catch (error) {
    showErrorToast('Discovery Failed', error.message);
  }
}

/**
 * Handle keyboard shortcuts for modal
 */
function handleModalKeyboard(event) {
  if (event.key === 'Escape') {
    closePrinterConfig();
  }
}

/**
 * Show printer configuration modal
 */
function showPrinterConfig() {
  // Add keyboard event listener
  document.addEventListener('keydown', handleModalKeyboard);
  
  const status = getPrintersStatus();
  
  // Load Printer 1 config
  document.getElementById('configPrinter1Name').value = status.printer1.name;
  if (status.printer1.type) {
    selectPrinterType('printer1', status.printer1.type);
    if (status.printer1.type === 'wifi') {
      document.getElementById('configPrinter1IP').value = status.printer1.ip || '';
      document.getElementById('configPrinter1Port').value = status.printer1.port;
    }
  }
  
  // Load Printer 2 config
  document.getElementById('configPrinter2Name').value = status.printer2.name;
  if (status.printer2.type) {
    selectPrinterType('printer2', status.printer2.type);
    if (status.printer2.type === 'wifi') {
      document.getElementById('configPrinter2IP').value = status.printer2.ip || '';
      document.getElementById('configPrinter2Port').value = status.printer2.port;
    }
  }
  
  document.getElementById('printerConfigOverlay').classList.add('show');
}

/**
 * Close printer configuration modal
 */
function closePrinterConfig() {
  document.getElementById('printerConfigOverlay').classList.remove('show');
  // Remove keyboard event listener
  document.removeEventListener('keydown', handleModalKeyboard);
}

/**
 * Close printer config if clicked outside modal
 */
function closePrinterConfigIfClickedOutside(event) {
  if (event.target.id === 'printerConfigOverlay') {
    closePrinterConfig();
  }
}

/**
 * Save printer configuration
 */
function savePrinterConfiguration() {
  // Printer 1
  const p1Name = document.getElementById('configPrinter1Name').value.trim();
  const p1Type = document.querySelector('#configPrinter1Name').closest('div').parentElement.querySelector('.toggle-btn.selected')?.getAttribute('data-val');
  
  if (p1Type) {
    printerConnections.printer1.name = p1Name || 'Printer 1';
    printerConnections.printer1.type = p1Type;
    
    if (p1Type === 'wifi') {
      const p1IP = document.getElementById('configPrinter1IP').value.trim();
      const p1Port = parseInt(document.getElementById('configPrinter1Port').value) || 9100;
      printerConnections.printer1.ip = p1IP;
      printerConnections.printer1.port = p1Port;
    }
  }
  
  // Printer 2
  const p2Name = document.getElementById('configPrinter2Name').value.trim();
  const p2Type = document.querySelector('#configPrinter2Name').closest('div').parentElement.querySelector('.toggle-btn.selected')?.getAttribute('data-val');
  
  if (p2Type) {
    printerConnections.printer2.name = p2Name || 'Printer 2';
    printerConnections.printer2.type = p2Type;
    
    if (p2Type === 'wifi') {
      const p2IP = document.getElementById('configPrinter2IP').value.trim();
      const p2Port = parseInt(document.getElementById('configPrinter2Port').value) || 9100;
      printerConnections.printer2.ip = p2IP;
      printerConnections.printer2.port = p2Port;
    }
  }
  
  savePrinterConfig();
  updatePrinterStatusUI();
  closePrinterConfig();
  
  showSuccessToast('Configuration Saved', 'Printer settings have been updated');
}

/* ===== PRINT METHOD MANAGEMENT (Removed - Unified Only) ===== */
/* ===== PRINT METHOD MANAGEMENT (Removed - WiFi Only) ===== */

/* ===== TOAST NOTIFICATION SYSTEM ===== */
/**
 * Show toast notification with optional actions
 * @param {Object} options - Toast configuration
 * @param {string} options.type - 'success', 'error', 'warning', 'info'
 * @param {string} options.title - Toast title
 * @param {string} options.message - Toast message
 * @param {number} options.duration - Auto-dismiss duration in ms (0 = no auto-dismiss)
 * @param {Array} options.actions - Array of action buttons {label, onClick, primary}
 */
function showToast(options) {
  const {
    type = 'info',
    title,
    message,
    duration = 3000,
    actions = [],
    hint
  } = options;

  const container = document.getElementById('toastContainer');
  if (!container) return;

  // Create toast element
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  // Icon based on type
  const icons = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ'
  };

  // Build toast HTML
  let actionsHTML = '';
  if (actions.length > 0) {
    actionsHTML = '<div class="toast-actions">';
    actions.forEach((action, index) => {
      const btnClass = action.primary ? 'toast-btn-primary' : 'toast-btn-secondary';
      actionsHTML += `<button class="toast-btn ${btnClass}" data-action="${index}">${escMenu(action.label)}</button>`;
    });
    actionsHTML += '</div>';
  }

  toast.innerHTML = `
    <div class="toast-icon">${icons[type]}</div>
    <div class="toast-content">
      <div class="toast-title">${escMenu(title)}</div>
      ${message ? `<div class="toast-message">${escMenu(message)}</div>` : ''}
      ${hint ? `<div class="toast-hint">${escMenu(hint)}</div>` : ''}
      ${actionsHTML}
    </div>
    <button class="toast-close" aria-label="Close">×</button>
  `;

  // Add to container
  container.appendChild(toast);

  // Attach action button handlers
  actions.forEach((action, index) => {
    const btn = toast.querySelector(`[data-action="${index}"]`);
    if (btn) {
      btn.onclick = () => {
        if (action.onClick) action.onClick();
        dismissToast(toast);
      };
    }
  });

  // Close button handler
  const closeBtn = toast.querySelector('.toast-close');
  if (closeBtn) {
    closeBtn.onclick = () => dismissToast(toast);
  }

  // Auto-dismiss
  if (duration > 0) {
    setTimeout(() => dismissToast(toast), duration);
  }

  return toast;
}

/**
 * Dismiss a toast notification
 * @param {HTMLElement} toast - Toast element to dismiss
 */
function dismissToast(toast) {
  if (!toast || toast.classList.contains('removing')) return;
  
  toast.classList.add('removing');
  setTimeout(() => {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, 300);
}

/**
 * Show success toast
 * @param {string} title - Success title
 * @param {string} message - Success message
 */
function showSuccessToast(title, message) {
  showToast({ type: 'success', title, message, duration: 3000 });
}

/**
 * Show error toast
 * @param {string} title - Error title
 * @param {string} message - Error message
 * @param {Array} actions - Optional action buttons
 */
function showErrorToast(title, message, actions = []) {
  showToast({ type: 'error', title, message, duration: 0, actions });
}

/**
 * Show warning toast
 * @param {string} title - Warning title
 * @param {string} message - Warning message
 */
function showWarningToast(title, message) {
  showToast({ type: 'warning', title, message, duration: 4000 });
}

/**
 * Show info toast
 * @param {string} title - Info title
 * @param {string} message - Info message
 */
function showInfoToast(title, message) {
  showToast({ type: 'info', title, message, duration: 3000 });
}

/**
 * Show/hide print loading indicator
 * @param {boolean} show - Whether to show or hide
 * @param {string} text - Loading text
 */
function setPrintLoading(show, text = 'Generating receipt...') {
  const loadingEl = document.getElementById('printLoading');
  const loadingTextEl = document.getElementById('printLoadingText');
  const printBtn = document.getElementById('printBtn');
  
  if (!loadingEl) return;
  
  if (show) {
    loadingEl.classList.add('show');
    if (loadingTextEl) loadingTextEl.textContent = text;
    if (printBtn) printBtn.disabled = true;
  } else {
    loadingEl.classList.remove('show');
    if (printBtn) printBtn.disabled = false;
  }
}

/* ===== PRINTER CONNECTION MANAGEMENT ===== */
/**
 * Update printer status UI indicator
 * @param {string} status - 'connected', 'disconnected', or 'connecting'
 * @param {string} message - Status message to display
 */
function updatePrinterStatus(status, message) {
  const statusEl = document.getElementById('printerStatus');
  const statusTextEl = document.getElementById('printerStatusText');
  const connectBtn = document.getElementById('connectPrinterBtn');
  const settingsBtn = document.getElementById('printerSettingsBtn');
  
  if (!statusEl || !statusTextEl || !connectBtn) return;
  
  // Remove all status classes
  statusEl.classList.remove('connected', 'connecting', 'disconnected');
  
  // Add appropriate status class
  statusEl.classList.add(status);
  
  // Update status text
  statusTextEl.textContent = message;
  
  // Update button state
  if (status === 'connected') {
    connectBtn.textContent = 'Disconnect';
    connectBtn.onclick = handleDisconnectPrinter;
    // Show settings button when connected
    if (settingsBtn) settingsBtn.style.display = 'block';
  } else if (status === 'connecting') {
    connectBtn.textContent = 'Connecting...';
    connectBtn.disabled = true;
    if (settingsBtn) settingsBtn.style.display = 'none';
  } else {
    connectBtn.textContent = 'Connect';
    connectBtn.disabled = false;
    connectBtn.onclick = handleConnectPrinter;
    if (settingsBtn) settingsBtn.style.display = 'none';
  }
}

/**
 * Show printer settings dialog
 */
function showPrinterSettings() {
  const currentSupport = localStorage.getItem('printerUnicodeSupport') === 'true';
  const currentMode = currentSupport ? 'Unicode' : 'ASCII';
  const currentSymbols = currentSupport ? '■ □ ◧ ▦' : '[X] [ ] [/] [#]';
  
  showToast({
    type: 'info',
    title: 'Printer Settings',
    message: `Current character set: ${currentMode}\nSymbols: ${currentSymbols}\n\nSwitch if symbols don't print correctly.`,
    duration: 0,
    actions: [
      {
        label: currentSupport ? 'Switch to ASCII' : 'Switch to Unicode',
        onClick: () => togglePrinterCharacterSet(),
        primary: true
      },
      {
        label: 'Test Print',
        onClick: () => testPrinterSymbols(),
        primary: false
      }
    ]
  });
}

/**
 * Test printer symbol rendering
 * Prints a small test pattern to verify symbol support
 */
async function testPrinterSymbols() {
  if (typeof isConnected === 'undefined' || !isConnected()) {
    showErrorToast('No Printer', 'Please connect a printer first');
    return;
  }
  
  try {
    setPrintLoading(true, 'Printing test pattern...');
    
    // Create a minimal test receipt with all symbols
    const testBillData = {
      billNo: 'TEST',
      customerName: 'Character Set Test',
      items: [
        { name: 'With Ice + Sugar', qty: 1, ice: 'With Ice', sugar: 'Normal Sugar' },
        { name: 'No Ice + No Sugar', qty: 1, ice: 'Without Ice', sugar: 'No Sugar' },
        { name: 'With Ice + No Sugar', qty: 1, ice: 'With Ice', sugar: 'No Sugar' },
        { name: 'No Ice + Sugar', qty: 1, ice: 'Without Ice', sugar: 'Normal Sugar' }
      ],
      subtotal: 0,
      grandTotal: 0,
      date: new Date()
    };
    
    const escposData = generateKitchenTicket(testBillData);
    await sendToPrinter(escposData);
    
    setPrintLoading(false);
    showSuccessToast('Test Complete', 'Check the printed symbols. If they look wrong, switch character sets.');
  } catch (error) {
    setPrintLoading(false);
    showErrorToast('Test Failed', error.message);
  }
}

/**
 * Handle printer connection request
 */
async function handleConnectPrinter() {
  // Check if Web Serial API is supported
  if (!('serial' in navigator)) {
    showErrorToast(
      'Browser Not Supported',
      'Thermal printing requires Web Serial API. Please use Chrome or Edge browser.',
      [
        {
          label: 'Learn More',
          onClick: () => window.open('https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API', '_blank'),
          primary: false
        }
      ]
    );
    return;
  }
  
  try {
    updatePrinterStatus('connecting', 'Connecting...');
    
    // Import the printer communication module
    if (typeof connectThermalPrinter === 'undefined') {
      updatePrinterStatus('disconnected', 'Disconnected');
      showErrorToast(
        'Module Not Loaded',
        'Printer communication module not loaded. Please refresh the page.',
        [
          {
            label: 'Refresh',
            onClick: () => location.reload(),
            primary: true
          }
        ]
      );
      return;
    }
    
    await connectThermalPrinter();
    
    // Check printer character set capability and store in localStorage
    await detectPrinterCharacterSet();
    
    // Get port info for display
    const portInfo = getPortInfo();
    let printerName = 'Thermal Printer';
    
    if (portInfo && portInfo.usbVendorId) {
      const vendorNames = {
        0x04b8: 'Epson',
        0x0483: 'Star',
        0x1504: 'Citizen',
        0x0416: 'Bixolon',
        0x1CB0: 'Xprinter'
      };
      printerName = vendorNames[portInfo.usbVendorId] || 'Thermal Printer';
    }
    
    updatePrinterStatus('connected', printerName + ' connected');
    showSuccessToast('Printer Connected', `${printerName} is ready to print`);
    console.log('Printer connected successfully');
    
  } catch (error) {
    console.error('Printer connection error:', error);
    
    // Log compatibility information for debugging
    console.log('Connection failure details:', {
      webSerial: 'serial' in navigator,
      browser: navigator.userAgent,
      error: error.message
    });
    
    updatePrinterStatus('disconnected', 'Disconnected');
    
    // Handle specific error types with detailed messages
    if (error.message.includes('No printer selected')) {
      // User cancelled the selection dialog - no error message needed
      return;
    } else if (error.message.includes('Permission denied') || error.message.includes('SecurityError')) {
      showErrorToast(
        'Permission Denied',
        'Browser permission to access the printer was denied. You can use browser print instead.',
        [
          {
            label: 'Retry Connection',
            onClick: () => handleConnectPrinter(),
            primary: true
          },
          {
            label: 'Use Browser Print',
            onClick: () => {
              // Switch to browser print method
              const browserRadio = document.querySelector('input[name="printMethod"][value="browser"]');
              if (browserRadio) {
                browserRadio.checked = true;
                savePrintMethod();
              }
              showInfoToast('Switched to Browser Print', 'You can now print using your browser\'s print dialog');
            },
            primary: false
          },
          {
            label: 'Help',
            onClick: () => {
              showToast({
                type: 'info',
                title: 'How to Allow Printer Access',
                message: '1. Click the lock icon in the address bar\n2. Find "Serial ports" permission\n3. Change to "Allow"\n4. Retry connection',
                duration: 0
              });
            },
            primary: false
          }
        ]
      );
    } else if (error.message.includes('Connection refused') || error.message.includes('Failed to establish')) {
      showErrorToast(
        'Connection Refused',
        'Printer is not responding. You can troubleshoot or use browser print.',
        [
          {
            label: 'Retry',
            onClick: () => handleConnectPrinter(),
            primary: true
          },
          {
            label: 'Use Browser Print',
            onClick: () => {
              // Switch to browser print method
              const browserRadio = document.querySelector('input[name="printMethod"][value="browser"]');
              if (browserRadio) {
                browserRadio.checked = true;
                savePrintMethod();
              }
              showInfoToast('Switched to Browser Print', 'You can now print using your browser\'s print dialog');
            },
            primary: false
          },
          {
            label: 'Troubleshoot',
            onClick: () => {
              showToast({
                type: 'info',
                title: 'Troubleshooting Steps',
                message: '• Check printer power\n• Verify USB connection\n• Try a different USB port\n• Restart the printer',
                duration: 0
              });
            },
            primary: false
          }
        ]
      );
    } else if (error.message.includes('not supported')) {
      // Web Serial API not supported - offer to switch to browser print
      console.warn('Web Serial API not supported, browser print remains available');
      
      showErrorToast(
        'Browser Not Supported',
        'Your browser does not support thermal printing. Browser print is still available.',
        [
          {
            label: 'Use Browser Print',
            onClick: () => {
              // Switch to browser print method
              const browserRadio = document.querySelector('input[name="printMethod"][value="browser"]');
              if (browserRadio) {
                browserRadio.checked = true;
                savePrintMethod();
              }
              showInfoToast('Switched to Browser Print', 'You can now print using your browser\'s print dialog');
            },
            primary: true
          },
          {
            label: 'Learn More',
            onClick: () => window.open('https://caniuse.com/web-serial', '_blank'),
            primary: false
          }
        ]
      );
    } else {
      // Generic connection error with fallback option
      showErrorToast(
        'Connection Failed',
        error.message || 'Failed to connect to printer. You can retry or use browser print.',
        [
          {
            label: 'Retry',
            onClick: () => handleConnectPrinter(),
            primary: true
          },
          {
            label: 'Use Browser Print',
            onClick: () => {
              // Switch to browser print method
              const browserRadio = document.querySelector('input[name="printMethod"][value="browser"]');
              if (browserRadio) {
                browserRadio.checked = true;
                savePrintMethod();
              }
              showInfoToast('Switched to Browser Print', 'You can now print using your browser\'s print dialog');
            },
            primary: false
          }
        ]
      );
    }
  }
}

/**
 * Detect printer character set capabilities
 * Tests if printer supports Unicode box-drawing characters
 */
async function detectPrinterCharacterSet() {
  try {
    // Check if we already detected capabilities
    const storedCapability = localStorage.getItem('printerUnicodeSupport');
    
    if (storedCapability !== null) {
      const supportsUnicode = storedCapability === 'true';
      if (typeof setASCIIFallback !== 'undefined') {
        setASCIIFallback(!supportsUnicode);
      }
      console.log(`Using ${supportsUnicode ? 'Unicode' : 'ASCII'} symbols for printer`);
      return;
    }
    
    // Send a test pattern to detect character set support
    // Most modern thermal printers support Unicode, but some older models don't
    try {
      // Try to get printer status which might give us hints about capabilities
      if (typeof getPrinterStatus !== 'undefined') {
        const status = await getPrinterStatus();
        
        // Check vendor - some vendors are known to support Unicode better
        const portInfo = getPortInfo();
        if (portInfo && portInfo.usbVendorId) {
          // Epson, Star, and Bixolon generally support Unicode well
          const unicodeVendors = [0x04b8, 0x0483, 0x0416];
          if (unicodeVendors.includes(portInfo.usbVendorId)) {
            localStorage.setItem('printerUnicodeSupport', 'true');
            if (typeof setASCIIFallback !== 'undefined') {
              setASCIIFallback(false);
            }
            console.log('Printer supports Unicode characters (vendor detected)');
            
            // Show info toast about character set
            showInfoToast(
              'Unicode Support Detected',
              'Printer will use enhanced symbols (■ □ ◧ ▦) for preferences'
            );
            return;
          }
        }
      }
    } catch (statusError) {
      console.warn('Could not check printer status for character set detection:', statusError);
    }
    
    // Default to Unicode support for modern printers
    // User can manually switch if symbols don't print correctly
    localStorage.setItem('printerUnicodeSupport', 'true');
    if (typeof setASCIIFallback !== 'undefined') {
      setASCIIFallback(false);
    }
    console.log('Defaulting to Unicode character support');
    
    // Show info with option to switch to ASCII if needed
    showToast({
      type: 'info',
      title: 'Character Set: Unicode',
      message: 'If symbols don\'t print correctly, switch to ASCII mode in printer settings.',
      duration: 5000
    });
    
  } catch (error) {
    console.warn('Could not detect printer character set:', error);
    // Default to Unicode support
    localStorage.setItem('printerUnicodeSupport', 'true');
    if (typeof setASCIIFallback !== 'undefined') {
      setASCIIFallback(false);
    }
  }
}

/**
 * Toggle between Unicode and ASCII character sets for printer
 * Called when user manually switches character set preference
 */
function togglePrinterCharacterSet() {
  const currentSupport = localStorage.getItem('printerUnicodeSupport') === 'true';
  const newSupport = !currentSupport;
  
  localStorage.setItem('printerUnicodeSupport', newSupport.toString());
  
  if (typeof setASCIIFallback !== 'undefined') {
    setASCIIFallback(!newSupport);
  }
  
  const mode = newSupport ? 'Unicode' : 'ASCII';
  const symbols = newSupport ? '■ □ ◧ ▦' : '[X] [ ] [/] [#]';
  
  showSuccessToast(
    `Character Set: ${mode}`,
    `Printer will use ${mode} symbols: ${symbols}`
  );
  
  console.log(`Switched to ${mode} character set for printer`);
}

/**
 * Handle printer disconnection request
 */
async function handleDisconnectPrinter() {
  try {
    if (typeof disconnectPrinter !== 'undefined') {
      await disconnectPrinter();
    }
    updatePrinterStatus('disconnected', 'Disconnected');
    console.log('Printer disconnected');
  } catch (error) {
    console.error('Disconnect error:', error);
    updatePrinterStatus('disconnected', 'Disconnected');
  }
}

function checkAndResetDailyCounter() {
  const today = getIndiaTodayDate();
  const storedData = safeGetStorage('bfsBillData');
  if (storedData) {
    try {
      const data = JSON.parse(storedData);
      // Counters saved before the 100 start (e.g. 4) are moved up to 100
      if (data && typeof data === 'object' && data.date === today && typeof data.counter === 'number' && data.counter >= BILL_START_NUMBER) {
        return data.counter;
      }
    } catch (e) {
      console.warn('Invalid stored bill data:', e);
    }
  }
  // New day or first time boot -> Reset bill counter to 100 for the new day
  safeSetStorage('bfsBillData', JSON.stringify({ date: today, counter: BILL_START_NUMBER }));
  return BILL_START_NUMBER;
}

function ensureTodayBillCounter() {
  let savedDate = '';
  try { savedDate = JSON.parse(safeGetStorage('bfsBillData') || '{}').date; } catch (e) {}
  if (savedDate === getIndiaTodayDate()) return;
  billCounter = checkAndResetDailyCounter();
  const pad = String(billCounter);
  const billNoEl = document.getElementById('billNoInput');
  if (billNoEl) billNoEl.value = pad;
  updateHeaderBill(pad);
}

/* ===== BOOT ===== */
function init() {
  billCounter = checkAndResetDailyCounter();
  
  const pad = String(billCounter).padStart(3, '0');
  const billNoEl = document.getElementById('billNoInput');
  if (billNoEl) billNoEl.value = pad;
  updateHeaderBill(pad);
  
  // Load WiFi printer configuration
  loadPrinterConfig();
  updatePrinterStatusUI();
  
  // Load printer character set preference
  loadPrinterCharacterSetPreference();
  
  // Restore the bill that was open before switching pages
  try {
    const draft = JSON.parse(safeGetStorage('bfsDraftBill') || '[]');
    if (Array.isArray(draft)) billItems = draft;
  } catch (e) { /* ignore a broken draft */ }
  selectedTable = normalizeTableNo(safeGetStorage('bfsDraftTable') || '');
  renderBill();

  initMenuFromInventory();
  initAdminAuthUI();
  restorePendingManualOrders();
  renderQueue();
  if (window.ShopAuth && window.firebaseConfig) {
    setQrConnection('Shop sign-in needed', false);
    ShopAuth.whenShop(function () { connectOrderServer(); startMenuStockSync(); });
  } else {
    connectOrderServer();
    startMenuStockSync();
  }
}

/**
 * Load printer character set preference from localStorage
 */
function loadPrinterCharacterSetPreference() {
  const storedSupport = localStorage.getItem('printerUnicodeSupport');
  if (storedSupport !== null) {
    const supportsUnicode = storedSupport === 'true';
    if (typeof setASCIIFallback !== 'undefined') {
      setASCIIFallback(!supportsUnicode);
    }
    console.log(`Loaded printer character set: ${supportsUnicode ? 'Unicode' : 'ASCII'}`);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/* ===== MENU ===== */
// Live menu items, rebuilt from Inventory.getAvailable() (Req 6.5, 8.2)
let menuItems = [];
let activeMenuCat = "All";

function escMenu(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function refreshMenuItems() {
  const items = window.Inventory ? window.Inventory.getAvailable() : DEFAULT_MENU.slice();
  // Lowest to highest price inside each category (also applies to new items and the All tab)
  menuItems = window.BFS_sortMenu ? window.BFS_sortMenu(items) : items;
}

function initMenuFromInventory() {
  if (window.Inventory) {
    // Re-render menu whenever prices, items, availability, or stock change (Req 5.2)
    window.Inventory.onChange(() => {
      refreshMenuItems();
      buildCategoryTabs();
      renderMenuGrid(activeMenuCat);
    });
    window.Inventory.load(DEFAULT_MENU); // seeds on first run and fires onChange
  } else {
    console.warn('inventory.js not loaded; using built-in menu');
    refreshMenuItems();
    buildCategoryTabs();
    renderMenuGrid(activeMenuCat);
  }
}

function buildCategoryTabs() {
  const cats = ["All", ...new Set(menuItems.map(i => i.cat))];
  if (!cats.includes(activeMenuCat)) activeMenuCat = "All";
  const icons = CAT_ICONS;
  const tabsEl = document.getElementById('catTabs');
  if (!tabsEl) return; // not on the billing page
  // Jelly chips (jelly-radio.js): the chosen category swells and pushes its neighbours
  tabsEl.setAttribute('aria-label', 'Menu categories');
  tabsEl.innerHTML = cats.map(c => {
    const on = c === activeMenuCat;
    return `<button type="button" role="radio" aria-checked="${on}" data-on="${on}" tabindex="${on ? 0 : -1}" class="cat-tab jelly-radio__chip ${on ? 'active' : ''}" data-cat="${escMenu(c)}" onclick="filterCat(this, this.dataset.cat)"><span class="jelly-radio__skin"><span class="jelly-radio__label">${escMenu(c)}</span></span></button>`;
  }).join('');
  if (window.BFS_jelly) window.BFS_jelly.mount(tabsEl);
}

function isMenuItemOutOfStock(item) {
  return item.inStock === false;
}

/* Publishes out-of-stock item ids to Firebase (menuStock/{id}: false) so order.html can block them. */
let menuStockSyncOn = false;
function publishMenuStock() {
  if (!menuStockSyncOn || !window.Inventory || !window.firebase || !firebase.apps.length) return;
  const map = {};
  Inventory.getAll().forEach(i => { if (i.inStock === false) map[i.id] = false; });
  firebase.database().ref('menuStock').set(Object.keys(map).length ? map : null)
    .catch(e => console.warn('Could not sync stock to QR page:', e));
}
function startMenuStockSync() {
  if (menuStockSyncOn || !window.Inventory) return;
  menuStockSyncOn = true;
  Inventory.onChange(publishMenuStock);
  publishMenuStock();
  startMenuSync();
}

/* Shares the whole menu (items, prices, images, availability) through Firebase `menu/items`,
   so every billing laptop and the QR site show the same items. Last save wins. */
let menuSyncReady = false;
// Added to the shared menu once by the signed-in shop computer; edit or remove them in the inventory after that
const NEW_MENU_ITEMS = [
  { name: 'Egg Wrap', price: 110, cat: 'Wraps', imgOf: 'Veg Wrap' }, // spl egg wrap becomes its type
  { name: 'Spl Pomegranate Juice', price: 150, cat: 'special items', specs: ['ice', 'sugar'], imgOf: 'Pomegranate Juice' }
];
function uploadMenu() {
  if (!menuSyncReady) return;
  const items = {};
  Inventory.getAll().forEach(i => {
    items[i.id] = { id: i.id, name: i.name, price: i.price, cat: i.cat, img: i.img || '', emoji: i.emoji || '',
      specs: i.specs || [], available: i.available !== false, inStock: i.inStock !== false };
  });
  firebase.database().ref('menu').set({ items, updatedAt: firebase.database.ServerValue.TIMESTAMP })
    .then(() => Inventory.markUploaded())
    .catch(e => {
      console.warn('Could not save menu to Firebase:', e);
      showToast({ type: 'error', title: 'Menu not shared', message: 'Saved on this laptop only. Check internet / shop sign-in.' });
    });
}
function startMenuSync() {
  if (!window.firebase || !firebase.apps.length) return;
  Inventory.onCommit(uploadMenu); // local edits -> Firebase
  firebase.database().ref('menu/items').on('value', snap => {
    const val = snap.val();
    menuSyncReady = true;
    if (!val) { uploadMenu(); return; } // first laptop to connect seeds the shared menu
    const res = Inventory.applyRemote(Object.values(val));
    if (res.kept) uploadMenu(); // items added on this laptop while offline
    if (res.ok && Date.now() < Date.UTC(2027, 0, 10)) Inventory.addOnce('2026-12-27', NEW_MENU_ITEMS);
  }, e => console.warn('Could not load shared menu:', e));
}

function renderMenuGrid(cat) {
  activeMenuCat = cat;
  if (!document.getElementById('menuGrid')) return; // not on the billing page
  const searchEl = document.getElementById('menuSearch');
  const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
  // While searching, look through every category so items are never hidden by the active tab
  let items = (cat === "All" || q) ? menuItems : menuItems.filter(i => i.cat === cat);
  if (q) items = items.filter(i => i.name.toLowerCase().includes(q) || String(i.cat).toLowerCase().includes(q));
  if (!items.length) {
    document.getElementById('menuGrid').innerHTML = `<div class="menu-empty">${q ? `No items match "${escMenu(q)}"` : 'No items in this category yet.'}</div>`;
    return;
  }
  // All hot teas share one "Tea" card, all hot coffees one "Coffee" card, and a Spl item
  // shares the card of its original; the type is picked in the popup
  const cards = [];
  const groupSeen = {};
  items.forEach(item => {
    const group = menuGroupOf(item);
    const members = group ? menuGroupMembers(group) : [];
    if (members.length < 2) { cards.push(item); return; }
    if (groupSeen[group.key]) return;
    groupSeen[group.key] = true;
    // Tapping the card opens on the normal tea / coffee (first in members).
    // While searching ("ginger"), the popup opens on the matching type instead.
    const matches = q ? members.filter(m => items.includes(m)) : members;
    cards.push({ group, members, open: matches.find(m => !isMenuItemOutOfStock(m)) || members.find(m => !isMenuItemOutOfStock(m)) || members[0] });
  });
  document.getElementById('menuGrid').innerHTML = cards.map((item, idx) => {
    if (item.group) return renderMenuGroupCard(item, idx);
    const out = isMenuItemOutOfStock(item); // Req 7.5
    return `
    <div class="menu-card${out ? ' out-of-stock' : ''}" id="menuCard-${item.id}" data-cat="${escMenu(item.cat)}" style="--i:${Math.min(idx, 20)}" onclick="openModal(${item.id})">
      ${out ? '<div class="out-of-stock-label">Out of stock</div>' : ''}
      ${item.img
        ? `<img class="item-photo${item.img.includes('/icons/') ? ' is-icon' : ''}" src="${escMenu(item.img)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'emoji',textContent:this.dataset.emoji}))" data-emoji="${escMenu(item.emoji)}">`
        : `<span class="emoji">${escMenu(item.emoji)}</span>`}
      <div class="item-name">${escMenu(item.name)}</div>
      <div class="item-price">&#x20B9;${item.price}</div>
      <div class="item-cat-badge">${escMenu(item.cat)}</div>
    </div>`;
  }).join('');
  animateMenuItems(cat, q);
}

/* ===== MENU GROUPS: one card for all teas, one for all coffees ===== */
// Hot drinks only, so Cold Coffee and Watermelon Iced Tea keep their own cards.
const MENU_GROUPS = [
  // `normal`: the plain tea / coffee, selected first when the card is tapped
  { key: 'tea',    name: 'Tea',    emoji: '\u{1F375}', test: i => i.cat === 'Hot' && /\btea\b/i.test(i.name),    normal: /^tea$/i },
  { key: 'coffee', name: 'Coffee', emoji: '\u2615',    test: i => i.cat === 'Hot' && /\bcoffee\b/i.test(i.name), normal: /^filter coffee$/i }
];
function menuGroupOf(item) { return item ? MENU_GROUPS.find(g => g.test(item)) || splGroupOf(item) : null; }
/** Original + Spl as one group, e.g. Paneer Wrap with its Spl type (rule lives in menu-data.js). */
function splGroupOf(item) {
  const types = typeof window.BFS_splTypes === 'function' ? window.BFS_splTypes(item, menuItems) : null;
  if (!types) return null;
  return { key: 'spl-' + types[0].id, name: types[0].name, emoji: types[0].emoji, members: types };
}
/** Types of a Tea / Coffee group: the normal one first, then the rest by price (low to high). */
function menuGroupMembers(group) {
  if (group.members) return group.members; // original first, then Spl
  const isNormal = m => group.normal && group.normal.test(String(m.name).trim());
  return menuItems.filter(group.test).sort((a, b) =>
    (isNormal(b) - isNormal(a)) || (Number(a.price) - Number(b.price)) || String(a.name).localeCompare(String(b.name)));
}

function renderMenuGroupCard(card, idx) {
  const { group, members } = card;
  const out = members.every(isMenuItemOutOfStock);
  const prices = members.map(m => Number(m.price));
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const photo = members.find(m => m.img);
  const cat = members[0].cat;
  return `
    <div class="menu-card menu-group-card${out ? ' out-of-stock' : ''}" id="menuCard-group-${group.key}" data-cat="${escMenu(cat)}" style="--i:${Math.min(idx, 20)}" onclick="openModal(${card.open.id})" title="${escMenu(members.map(m => m.name).join(', '))}">
      ${out ? '<div class="out-of-stock-label">Out of stock</div>' : ''}
      ${photo
        ? `<img class="item-photo${photo.img.includes('/icons/') ? ' is-icon' : ''}" src="${escMenu(photo.img)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'emoji',textContent:this.dataset.emoji}))" data-emoji="${escMenu(group.emoji)}">`
        : `<span class="emoji">${escMenu(group.emoji)}</span>`}
      <div class="item-name">${escMenu(group.name)}</div>
      <div class="item-price">&#x20B9;${lo === hi ? lo : lo + '\u2013' + hi}</div>
      <div class="item-cat-badge">${members.length} types</div>
    </div>`;
}

/* Plays the staggered entrance only when the visible set really changes (first load, tab switch,
   clearing search). Typing in search re-renders silently so it stays instant. */
let lastMenuIntroKey = null;
function animateMenuItems(cat, q) {
  const grid = document.getElementById('menuGrid');
  const key = q ? 'search' : 'cat:' + cat;
  if (key === lastMenuIntroKey) return;
  lastMenuIntroKey = key;
  if (q) return; // starting a search: no replay
  grid.classList.remove('intro');
  void grid.offsetWidth; // restart the animation
  grid.classList.add('intro');
  clearTimeout(animateMenuItems.t);
  animateMenuItems.t = setTimeout(() => grid.classList.remove('intro'), 900);
}

function filterCat(btn, cat) {
  const tabs = Array.from(document.querySelectorAll('.cat-tab'));
  tabs.forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  if (window.BFS_jelly) window.BFS_jelly.select(btn.parentElement, tabs.indexOf(btn));
  renderMenuGrid(cat);
}

/* ===== MODAL ===== */
// Set while the popup edits a line already on a bill: { items, index, onSave }
let modalEdit = null;

function openModal(id, edit) {
  // Lookup from live Inventory so new prices apply to new bills (Req 5.4)
  const item = menuItems.find(i => i.id === id);
  if (!item) return;
  modalEdit = edit || null;
  const line = modalEdit ? modalEdit.items[modalEdit.index] : null;

  document.getElementById('modalQty').value  = line ? line.qty : 1;
  document.getElementById('modalNote').value = line && line.note ? line.note : '';

  // Reset toggles to first option
  ['iceRow','sugarRow','sizeRow'].forEach(rowId => {
    const row = document.getElementById(rowId);
    if (!row) return;
    row.querySelectorAll('.toggle-btn').forEach((b,i) => b.classList.toggle('selected', i === 0));
  });
  // Default to the order type already used on this bill
  const typeBill = modalEdit ? modalEdit.items : billItems;
  const lastType = line ? line.orderType : (typeBill.length ? typeBill[typeBill.length - 1].orderType : 'Dine In');
  setToggleVal('orderTypeRow', lastType || 'Dine In');
  if (line) {
    setToggleVal('iceRow', line.ice);
    setToggleVal('sugarRow', line.sugar);
    setToggleVal('sizeRow', line.size);
  }

  setModalItem(item);
  const addLabel = document.getElementById('modalAddLabel');
  if (addLabel) addLabel.textContent = modalEdit && !modalEdit.adding ? 'Save changes' : 'Add to bill';
  document.getElementById('itemOverlay').classList.add('show');
}

/** Shows `item` in the popup: name, its options, the type buttons and the price. */
function setModalItem(item) {
  currentItem = item;
  document.getElementById('modalItemName').textContent = item.name;
  const photoEl = document.getElementById('modalPhoto');
  if (photoEl) {
    const img = menuItemPhoto(item);
    photoEl.innerHTML = img
      ? `<img src="${escMenu(img)}" alt="" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'sheet-emoji',textContent:this.dataset.emoji}))" data-emoji="${escMenu(item.emoji || '')}">`
      : `<span class="sheet-emoji">${escMenu(item.emoji || '')}</span>`;
  }

  const s = item.specs || [];
  document.getElementById('iceRow').style.display   = s.includes('ice')   ? '' : 'none';
  document.getElementById('sugarRow').style.display = s.includes('sugar') ? '' : 'none';
  document.getElementById('sizeRow').style.display  = s.includes('size')  ? '' : 'none';
  showHotOnlySugar('sugarRow', allowsBrownSugar(item));

  // Tea / Coffee / Spl: pick the type (Ginger, Masala, Spl...) with its own price
  const variantRow = document.getElementById('variantRow');
  if (variantRow) {
    const group = menuGroupOf(item);
    const members = group ? menuGroupMembers(group) : [];
    variantRow.style.display = members.length > 1 ? '' : 'none';
    if (members.length > 1) {
      document.getElementById('variantLabel').textContent = group.members ? 'Choose type' : 'Choose ' + group.name.toLowerCase();
      document.getElementById('variantGroup').innerHTML = members.map(m => {
        const out = isMenuItemOutOfStock(m);
        const img = menuItemPhoto(m);
        const thumb = img
          ? `<img class="variant-thumb" src="${escMenu(img)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'variant-thumb variant-emoji',textContent:this.dataset.emoji}))" data-emoji="${escMenu(m.emoji || '')}">`
          : `<span class="variant-thumb variant-emoji">${escMenu(m.emoji || '')}</span>`;
        return `<button type="button" class="variant-btn${m.id === item.id ? ' selected' : ''}" aria-pressed="${m.id === item.id}"${out ? ' disabled title="Out of stock"' : ''} onclick="selectVariant(${m.id})">` +
          thumb + `<span class="variant-name">${escMenu(m.name)}</span><span class="variant-price">&#x20B9;${escMenu(m.price)}</span>` +
          (out ? '<span class="variant-out">Out of stock</span>' : '') + `</button>`;
      }).join('');
    }
  }
  updateModalPrice();
}

/** Photo of an item; a Spl item without its own photo uses the photo of its original. */
function menuItemPhoto(item) {
  if (item.img) return item.img;
  const group = splGroupOf(item);
  return group ? group.members[0].img || '' : '';
}

function selectVariant(id) {
  const item = menuItems.find(i => i.id === id);
  if (item && !isMenuItemOutOfStock(item)) setModalItem(item);
}

function closeModal() {
  document.getElementById('itemOverlay').classList.remove('show');
  currentItem = null;
  modalEdit = null;
}

const itemOverlayEl = document.getElementById('itemOverlay');
if (itemOverlayEl) itemOverlayEl.addEventListener('click', e => {
  if (e.target === itemOverlayEl) closeModal();
});

function selectToggle(btn, rowId) {
  document.getElementById(rowId).querySelectorAll('.toggle-btn')
    .forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  updateModalPrice();
}

/** Selects the button whose value is `val`; leaves the row as it is when none matches. */
function setToggleVal(rowId, val) {
  const row = document.getElementById(rowId);
  if (!row || val == null) return;
  const btns = Array.from(row.querySelectorAll('.toggle-btn'));
  if (!btns.some(b => b.dataset.val === val)) return;
  btns.forEach(b => b.classList.toggle('selected', b.dataset.val === val));
}

function getToggleVal(rowId) {
  const row = document.getElementById(rowId);
  if (!row || row.style.display === 'none') return null;
  const sel = row.querySelector('.toggle-btn.selected');
  return sel ? sel.dataset.val : null;
}

// Brown Sugar: Rs 5 extra per glass, offered on hot drinks (tea, coffee, Boost, Horlicks)
// and on plain Milk. Rose Milk and Badam Milk are juices and do not get it.
const BROWN_SUGAR_EXTRA = 5;
function isHotDrink(item) {
  const s = (item && item.specs) || [];
  return s.includes('sugar') && !s.includes('ice');
}
function isPlainMilk(item) {
  return /^milk$/i.test(String((item && item.name) || '').trim());
}
function allowsBrownSugar(item) {
  return isHotDrink(item) || isPlainMilk(item);
}
function brownSugarExtra(sugar) {
  return sugar === 'Brown Sugar' ? BROWN_SUGAR_EXTRA : 0;
}
/** Shows the hot-only sugar buttons; if one was picked and is now hidden, goes back to Normal. */
function showHotOnlySugar(rowId, show) {
  const row = document.getElementById(rowId);
  if (!row) return;
  row.querySelectorAll('.toggle-btn.hot-only').forEach(b => {
    b.style.display = show ? '' : 'none';
    if (!show && b.classList.contains('selected')) {
      b.classList.remove('selected');
      const first = row.querySelector('.toggle-btn');
      if (first) first.classList.add('selected');
    }
  });
}

/** Price of one of the item as set up in the popup (type, size, sugar, take away). */
function modalUnitPrice() {
  if (!currentItem) return 0;
  const size = getToggleVal('sizeRow');
  const orderType = getToggleVal('orderTypeRow') || 'Dine In';
  const sugar = getToggleVal('sugarRow');
  return currentItem.price + (size === 'Large' ? 10 : 0) + brownSugarExtra(sugar) + takeAwayExtraFor(currentItem, orderType);
}

function updateModalPrice() {
  const el = document.getElementById('modalItemPrice');
  if (!el || !currentItem) return;
  const qty = Math.max(1, parseInt(document.getElementById('modalQty').value) || 1);
  const unit = modalUnitPrice();
  el.innerHTML = '&#x20B9;' + unit + (qty > 1 ? '<span class="price-each"> each</span>' : '');
  const totalEl = document.getElementById('modalAddTotal');
  if (totalEl) totalEl.innerHTML = '&#x20B9;' + (unit * qty);
}

// Rs 5 extra per unit for every Take Away item (rule lives in menu-data.js)
function takeAwayExtraFor(menuItem, orderType) {
  return typeof window.BFS_takeAwayExtra === 'function' ? window.BFS_takeAwayExtra(menuItem, orderType) : 0;
}

function addToBill() {
  if (!currentItem) return;
  const qty  = Math.max(1, parseInt(document.getElementById('modalQty').value) || 1);
  const note = document.getElementById('modalNote').value.trim();

  const ice   = getToggleVal('iceRow');
  const sugar = getToggleVal('sugarRow');
  const size  = getToggleVal('sizeRow');
  const orderType = getToggleVal('orderTypeRow') || 'Dine In';
  const takeAwayExtra = takeAwayExtraFor(currentItem, orderType);
  const unitPrice = modalUnitPrice();

  const line = {
    uid: Date.now() + Math.random(),
    name:  currentItem.name,
    emoji: currentItem.emoji,
    price: unitPrice,
    qty,
    ice, sugar, size, note, orderType,
    ...(takeAwayExtra ? { takeAwayExtra } : {}),
    total: unitPrice * qty
  };

  // Editing a line already on a bill: replace it in place
  if (modalEdit) {
    const edit = modalEdit;
    const old = edit.items[edit.index] || {};
    if (old.uid != null) line.uid = old.uid;
    if (old.amendmentId) line.amendmentId = old.amendmentId;
    if (old.isNew) line.isNew = true;
    if (old.editFrom != null) line.editFrom = old.editFrom;
    edit.items[edit.index] = line;
    closeModal();
    edit.onSave();
    return;
  }

  billItems.push(line);

  // briefly flash the menu card to show item was added
  try {
    flashCard(currentItem.id, qty);
    const group = menuGroupOf(currentItem);
    if (group) flashCard('group-' + group.key, qty);
  } catch(e){}

  renderBill();
  closeModal();
}

/** Menu item a bill line was made from (lines keep the item name, not its id). */
function findMenuItemForLine(line) {
  const name = String((line && (line.baseName || line.name)) || '').trim().toLowerCase();
  return menuItems.find(i => i.name.toLowerCase() === name) || null;
}

/** ✎ on a bill line: reopen the popup with that line's choices. */
function editLineInModal(items, index, onSave) {
  const line = items[index];
  const item = findMenuItemForLine(line);
  if (!item) {
    showWarningToast('Item not on the menu', '"' + (line && line.name) + '" is no longer on the menu. Change its quantity or remove it.');
    return;
  }
  openModal(item.id, { items, index, onSave });
}

function editBillItem(idx) {
  editLineInModal(billItems, idx, renderBill);
}

function flashCard(itemId, qty) {
  var el = document.getElementById('menuCard-' + itemId);
  if (!el) return;
  // add badge
  var badge = document.createElement('div');
  badge.className = 'added-badge';
  badge.textContent = 'Added ×' + qty;
  el.appendChild(badge);
  el.classList.add('just-added');
  setTimeout(function() {
    el.classList.remove('just-added');
    if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
  }, 900);
}

/* ===== TABLE PICKER ===== */
// Same tables as the Live Map (map3d/lib/layout.ts). liveMap/tables in Firebase only holds
// the tables used so far (their occupied flag), so it is not the table list.
var billTables = ['1', '2', '3', '4', '5', '6', '7', '8'];
var selectedTable = '';

/** "T3", "Table 3", " 03 " -> "3"; anything else is returned trimmed. Matches normalizeTable in map3d/lib/orders.ts. */
function normalizeTableNo(v) {
  var s = v == null ? '' : String(v).trim();
  var m = /^(?:table|tbl|t)?\s*[-#:.]?\s*0*(\d+)$/i.exec(s);
  return m ? m[1] : s;
}

/** Table of a queued order: QR orders carry it, manual bills carry it or a "Table 3" customer name. */
function queueOrderTable(o) {
  if (!o) return '';
  if (o.table != null && o.table !== '') return normalizeTableNo(o.table);
  var m = o.source !== 'qr' && /^\s*(?:table|tbl|t)\s*[-#:.]?\s*0*(\d+)\s*$/i.exec(o.customer || '');
  return m ? m[1] : '';
}

function selectTable(table) {
  selectedTable = table ? normalizeTableNo(table) : '';
  safeSetStorage('bfsDraftTable', selectedTable);
  renderTablePicker();
}

function renderTablePicker() {
  var row = document.getElementById('tablePicker');
  if (!row) return;
  // Adding items to a queued order keeps that order's table
  var locked = !!addOnOrderId;
  var busy = {};
  orderQueue.forEach(function(o) {
    var t = !o.payMethod && queueOrderTable(o);
    if (t) busy[t] = true;
  });
  row.innerHTML = [''].concat(billTables).map(function(t) {
    var cls = 'table-chip' + (t === selectedTable ? ' selected' : '') + (t && busy[t] ? ' busy' : '');
    var title = !t ? 'No table (takeaway or counter)' : busy[t] ? 'Table ' + t + ' has an unpaid bill' : 'Table ' + t;
    return '<button type="button" class="' + cls + '" title="' + escapeQueueText(title) + '"' +
      ' aria-pressed="' + (t === selectedTable) + '"' + (locked ? ' disabled' : '') +
      ' onclick="selectTable(\'' + escapeQueueText(t) + '\')">' + (t ? escapeQueueText(t) : 'None') + '</button>';
  }).join('');
}

function renderBill() {
  const list     = document.getElementById('billItemsList');
  const totalsEl = document.getElementById('billTotals');
  if (!list) return; // not on the billing page
  // Keep the open bill when the cashier switches to another page and back
  safeSetStorage('bfsDraftBill', JSON.stringify(addOnOrderId ? [] : billItems));
  updateAddOnBanner();
  renderTablePicker();

  if (billItems.length === 0) {
    list.innerHTML = `<div class="empty-bill">Tap an item on the menu to start this bill.</div>`;
    totalsEl.style.display = 'none';
    var pLabel = document.getElementById('printBtnLabel'); if (pLabel) pLabel.textContent = addOnOrderId ? 'Tap menu items to add' : 'Print bill';
    return;
  }

  list.innerHTML = billItems.map((item, idx) => {
    const parts = billItemSpecParts(item);
    parts.push((item.orderType || 'Dine In') + (item.takeAwayExtra ? ' +\u20B9' + item.takeAwayExtra : ''));
    const prefCode = (item.ice || item.sugar) && typeof getPreferenceSymbol === 'function' ? getPreferenceSymbol(item) : '';
    const spec = (prefCode ? '<b>' + escMenu(prefCode) + '</b> &middot; ' : '') + parts.map(escMenu).join(' &middot; ');
    return `
      <div class="bill-item">
        <div class="bill-item-info">
          <div class="bill-item-name">${escMenu(item.name)}</div>
          <div class="bill-item-spec">${spec}</div>
        </div>
        <div class="bill-item-qty-price">
          <div class="qty-stepper">
            <button type="button" onclick="changeBillQty(${idx}, -1)" ${item.qty <= 1 ? 'disabled' : ''} aria-label="Decrease ${escMenu(item.name)}">&minus;</button>
            <span class="qty-val">${item.qty}</span>
            <button type="button" onclick="changeBillQty(${idx}, 1)" aria-label="Increase ${escMenu(item.name)}">+</button>
          </div>
          <div class="bill-item-unit">&#x20B9;${escMenu(item.price)} each</div>
          <div class="bill-item-total">&#x20B9;${item.total.toFixed(2)}</div>
        </div>
        <div class="bill-item-btns">
          <button class="bill-item-edit" onclick="editBillItem(${idx})" title="Edit item" aria-label="Edit ${escMenu(item.name)}">&#x270E;</button>
          <button class="bill-item-del" onclick="removeItem(${idx})" title="Remove item">&#x2715;</button>
        </div>
      </div>`;
  }).join('');

  const subtotal = billItems.reduce((s,i) => s + i.total, 0);
  document.getElementById('subtotalVal').innerHTML = '&#x20B9;' + subtotal.toFixed(2);
  document.getElementById('grandTotal').innerHTML  = '&#x20B9;' + subtotal.toFixed(2);
  totalsEl.style.display = 'block';
  var totalItems = billItems.reduce(function(s,i){ return s + (i.qty||0); }, 0);
  var pLabel = document.getElementById('printBtnLabel'); if (pLabel) pLabel.textContent = addOnOrderId
    ? 'Adding ' + totalItems + ' item' + (totalItems === 1 ? '' : 's') + ': choose below'
    : 'Print bill (' + totalItems + (totalItems === 1 ? ' item)' : ' items)');
}

/** Choices shown under a bill line and saved as its "spec" (ice, sugar, size, note). */
function billItemSpecParts(it) {
  const parts = [];
  if (it.ice)   parts.push(it.ice);
  if (it.sugar && it.sugar !== 'Normal Sugar') parts.push(it.sugar);
  if (it.size  && it.size  !== 'Regular')      parts.push(it.size);
  if (it.note) parts.push(it.note);
  return parts;
}

/** Bill line as saved for printing, the orders queue and history. */
function snapshotBillItem(it) {
  return {
    name: it.name, baseName: it.baseName || it.name, emoji: it.emoji,
    qty: it.qty, price: it.price, total: it.total,
    ice: it.ice, sugar: it.sugar, size: it.size, note: it.note,
    orderType: it.orderType || 'Dine In',
    spec: billItemSpecParts(it).join(', ') || 'Standard',
    ...(it.takeAwayExtra ? { takeAwayExtra: it.takeAwayExtra } : {}),
    ...(it.amendmentId ? { amendmentId: it.amendmentId } : {})
  };
}

function removeItem(idx) {
  billItems.splice(idx, 1);
  renderBill();
}

// + / − on a bill line. Minimum is 1; use ✕ to remove the line.
function changeBillQty(idx, delta) {
  const item = billItems[idx];
  if (!item) return;
  item.qty = Math.max(1, (Number(item.qty) || 1) + delta);
  item.total = item.price * item.qty;
  renderBill();
}

// + / − in the add-item popup
function stepModalQty(delta) {
  const input = document.getElementById('modalQty');
  input.value = Math.max(1, (parseInt(input.value) || 1) + delta);
  updateModalPrice();
}

function advanceBillCounter() {
  const today = getIndiaTodayDate();
  const storedData = safeGetStorage('bfsBillData');
  let currentSavedDate = '';
  if (storedData) {
    try { currentSavedDate = JSON.parse(storedData).date; } catch(e) {}
  }
  if (currentSavedDate !== today) {
    // First bill of a new day
    billCounter = BILL_START_NUMBER;
  } else {
    billCounter = Math.max(BILL_START_NUMBER, billCounter + 1);
  }
  safeSetStorage('bfsBillData', JSON.stringify({ date: today, counter: billCounter }));
  const pad = String(billCounter).padStart(3, '0');
  const billNoEl = document.getElementById('billNoInput');
  if (billNoEl) billNoEl.value = pad;
  updateHeaderBill(pad);
}

function clearBill() {
  if (addOnOrderId) { cancelAddToOrder(); return; }
  if (billItems.length > 0 && !confirm('Clear all items and start a new bill?')) return;
  billItems = [];
  const custEl = document.getElementById('customerName');
  if (custEl) custEl.value = '';
  selectTable('');
  renderBill();
}

function updateHeaderBill(val) {
  const el = document.getElementById('headerBillNo');
  if (el) el.textContent = 'Bill #' + (val || '---');
}

/* ===== ADMIN AUTH UI ===== */
let adminLockTimer = null;
let adminPendingAction = null; // runs after a successful login (e.g. open History)

function setAdminControls(active) {
  document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = !active; });
  // "Admin login needed" notice on the History / Reports / Inventory pages
  document.querySelectorAll('[data-admin-locked]').forEach(el => { el.hidden = active; });
  const loginBtn = document.getElementById('adminLoginBtn');
  if (loginBtn) loginBtn.hidden = active;
  if (!active) {
    // Close protected views when the session ends (Req 3.3, 3.4)
    closeHistDrawer();
    closeRptDrawer();
    if (typeof closeAdminPanel === 'function') closeAdminPanel();
  }
}

function initAdminAuthUI() {
  setAdminControls(false);
  if (!window.AdminAuth) { console.warn('adminAuth.js not loaded; admin features disabled'); return; }
  AdminAuth.onChange(setAdminControls);
  AdminAuth.setLoginPrompt(showAdminLogin);
  // Validate stored token with the server before showing protected controls (Req 3.1)
  AdminAuth.validate().then(setAdminControls);
}

function showAdminLogin(onGranted) {
  adminPendingAction = typeof onGranted === 'function' ? onGranted : null;
  const err = document.getElementById('adminLoginError');
  const pw = document.getElementById('adminPassword');
  err.textContent = '';
  pw.value = '';
  document.getElementById('adminLoginOverlay').classList.add('show');
  updateAdminLockout();
  if (!pw.disabled) pw.focus();
}

function closeAdminLogin() {
  document.getElementById('adminLoginOverlay').classList.remove('show');
  if (adminLockTimer) { clearInterval(adminLockTimer); adminLockTimer = null; }
  adminPendingAction = null;
}

/** Disables the form and shows a countdown while locked out (Req 2.5). */
function updateAdminLockout() {
  const ms = window.AdminAuth ? AdminAuth.lockedForMs() : 0;
  const pw = document.getElementById('adminPassword');
  const btn = document.getElementById('adminLoginSubmit');
  const err = document.getElementById('adminLoginError');
  const locked = ms > 0;
  pw.disabled = locked;
  btn.disabled = locked;
  if (locked) {
    const s = Math.ceil(ms / 1000);
    err.textContent = `Too many attempts. Try again in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (!adminLockTimer) adminLockTimer = setInterval(updateAdminLockout, 1000);
  } else if (adminLockTimer) {
    clearInterval(adminLockTimer);
    adminLockTimer = null;
    err.textContent = '';
    pw.focus();
  }
}

function submitAdminLogin(e) {
  e.preventDefault();
  if (!window.AdminAuth) return;
  const pw = document.getElementById('adminPassword');
  const btn = document.getElementById('adminLoginSubmit');
  const err = document.getElementById('adminLoginError');
  btn.disabled = true;
  err.textContent = '';
  AdminAuth.login(pw.value).then(res => {
    btn.disabled = false;
    if (res.ok) {
      const next = adminPendingAction;
      closeAdminLogin();
      // Open the requested view, or the Admin_Panel by default (Req 2.3)
      (next || openAdminPanel)();
      return;
    }
    pw.value = '';
    err.textContent = res.error || 'Login failed'; // "Incorrect password" (Req 2.4)
    if (res.lockedForMs) updateAdminLockout();
  });
}

function adminLogout() {
  if (window.AdminAuth) AdminAuth.logout(); // fires onChange -> hides controls (Req 3.4)
  setAdminControls(false);
}

/** Gate helper: runs fn only with a valid session, else shows login (Req 3.2, 4.3). */
function withAdmin(fn) {
  if (!window.AdminAuth) return;
  AdminAuth.requireAdmin(fn);
}

function openAdminPanel() {
  withAdmin(showAdminPanelDrawer);
}

/* ===== HEADER HAMBURGER MENU ===== */
function isNavMenuOpen() {
  const menu = document.getElementById('navMenu');
  return !!menu && menu.classList.contains('open');
}

/** Opens/closes the right-side menu panel. */
function toggleNavMenu(force) {
  const menu = document.getElementById('navMenu');
  const btn = document.getElementById('navMenuBtn');
  if (!menu || !btn) return; // pages use the sidebar instead
  const open = typeof force === 'boolean' ? force : !isNavMenuOpen();
  const wasOpen = isNavMenuOpen();
  menu.classList.toggle('open', open);
  document.getElementById('navBackdrop').classList.toggle('open', open);
  menu.setAttribute('aria-hidden', String(!open));
  btn.setAttribute('aria-expanded', String(open));
  if (open) {
    const first = menu.querySelector('.nav-item:not([hidden])');
    if (first) first.focus();
  } else if (wasOpen && menu.contains(document.activeElement)) {
    btn.focus(); // return focus to the hamburger when the panel closes
  }
}

/** Closes the menu, then runs the chosen action. */
function navGo(fn) {
  toggleNavMenu(false);
  if (typeof fn === 'function') fn();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isNavMenuOpen()) toggleNavMenu(false);
});

/* ===== ADMIN PANEL DRAWER ===== */
let apListenerBound = false;

function showAdminPanelDrawer() {
  if (!window.Inventory) { showToast({ type: 'error', title: 'Inventory unavailable', message: 'inventory.js not loaded' }); return; }
  // Inventory lives on its own page now
  if (!document.getElementById('apTableBody')) { location.href = 'inventory.html'; return; }
  const drawer = document.getElementById('adminDrawer');
  if (!apListenerBound) {
    // Keep the table in sync with any Inventory change while shown
    Inventory.onChange(() => { if (!drawer || drawer.classList.contains('open')) renderAdminPanel(); });
    apListenerBound = true;
  }
  document.getElementById('apFileMsg').textContent = '';
  document.getElementById('apNewErr').textContent = '';
  renderAdminPanel();
  if (drawer) {
    drawer.classList.add('open');
    document.getElementById('adminBackdrop').classList.add('open');
  }
}

function closeAdminPanel() {
  const d = document.getElementById('adminDrawer');
  if (!d) return;
  d.classList.remove('open');
  document.getElementById('adminBackdrop').classList.remove('open');
}

/** Opens History/Reports from the panel (Req 4.1, 4.2). */
function apOpen(showFn) {
  withAdmin(() => { closeAdminPanel(); showFn(); });
}

/** Re-validates the session before every admin save (Req 3.2). */
function apGuard(action) {
  withAdmin(action);
}

function apEl(tag, props, children) {
  const el = document.createElement(tag);
  const { ariaLabel, ...rest } = props || {};
  Object.assign(el, rest);
  if (ariaLabel) el.setAttribute('aria-label', ariaLabel);
  (children || []).forEach(c => el.append(c));
  return el;
}


function renderAdminPanel() {
  const items = Inventory.getAll();
  const body = document.getElementById('apTableBody');
  body.replaceChildren();

  // Category suggestions for the new item form + category list (includes admin-added empty ones)
  const cats = Inventory.getCategories ? Inventory.getCategories() : [...new Set(items.map(i => i.cat).filter(Boolean))];
  document.getElementById('apCatList').replaceChildren(...cats.map(c => apEl('option', { value: c })));
  document.getElementById('apCatChips').replaceChildren(...cats.map(c => {
    const n = items.filter(i => i.cat === c).length;
    return apEl('span', { className: 'ap-cat-chip', textContent: `${c} (${n})` });
  }));
  apCats = cats;

  if (!items.length) {
    body.append(apEl('tr', {}, [apEl('td', { colSpan: 6, className: 'hist-empty', textContent: 'No items' })]));
    return;
  }
  items.forEach(item => body.append(apRow(item)));
}

function apRow(item) {
  const err = apEl('div', { className: 'ap-err', role: 'alert' });
  const show = res => { err.textContent = res.ok ? '' : res.error; return res.ok; };

  // Name (Req 5.1)
  const nameCell = apEl('td', {}, [`${item.emoji || ''} ${item.name}`.trim()]);

  // Price edit (Req 5.2, 5.3)
  const priceIn = apEl('input', { type: 'number', className: 'ap-num', value: String(item.price), min: '1', max: '100000', step: 'any', ariaLabel: `Price for ${item.name}` });
  const priceBtn = apEl('button', { type: 'button', className: 'ap-small-btn', textContent: 'Save' });
  const savePrice = () => apGuard(() => show(Inventory.updatePrice(item.id, priceIn.value)));
  priceBtn.onclick = savePrice;
  priceIn.onkeydown = e => { if (e.key === 'Enter') savePrice(); };
  const priceCell = apEl('td', {}, [apEl('div', { className: 'ap-cell' }, [priceIn, priceBtn]), err]);

  // Availability (Req 6.4)
  const avail = apEl('input', { type: 'checkbox', checked: item.available, ariaLabel: `${item.name} available` });
  avail.onchange = () => {
    const want = avail.checked;
    avail.checked = !want; // revert until the save succeeds
    apGuard(() => show(Inventory.setAvailable(item.id, want)));
  };

  // Category: move an item to any existing category
  const catSel = apEl('select', { className: 'ap-cat-select', ariaLabel: `Category for ${item.name}` },
    (apCats.includes(item.cat) ? apCats : [item.cat, ...apCats]).map(c => apEl('option', { value: c, textContent: c, selected: c === item.cat })));
  catSel.onchange = () => {
    const want = catSel.value;
    catSel.value = item.cat; // revert until the save succeeds
    apGuard(() => show(Inventory.updateCategory(item.id, want)));
  };

  return apEl('tr', {}, [
    nameCell,
    apEl('td', {}, [catSel]),
    priceCell,
    apEl('td', {}, [avail]),
    apEl('td', {}, apStockCell(item)),
    apEl('td', {}, [apRemoveBtn(item, show)])
  ]);
}

/** Two-step remove: first click asks "Sure?", second click within 4s deletes everywhere. */
function apRemoveBtn(item, show) {
  const btn = apEl('button', { type: 'button', className: 'ap-remove-btn', textContent: 'Remove', ariaLabel: `Remove ${item.name} from the menu` });
  let timer = null;
  btn.onclick = () => {
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.textContent = 'Sure? Remove';
      btn.setAttribute('aria-label', `Click again to permanently remove ${item.name}`);
      timer = setTimeout(() => {
        btn.classList.remove('confirm');
        btn.textContent = 'Remove';
        btn.setAttribute('aria-label', `Remove ${item.name} from the menu`);
      }, 4000);
      return;
    }
    clearTimeout(timer);
    apGuard(() => {
      if (show(Inventory.removeItem(item.id))) {
        showToast({ type: 'success', title: 'Item removed', message: `${item.name} removed from menu and QR page` });
      }
    });
  };
  return btn;
}

/** One-click In stock / Out of stock toggle. Also hides/blocks the item on the QR order page. */
function apStockCell(item) {
  const err = apEl('div', { className: 'ap-err', role: 'alert' });
  const out = item.inStock === false;
  const btn = apEl('button', {
    type: 'button',
    className: out ? 'ap-stock-btn is-out' : 'ap-stock-btn',
    textContent: out ? 'Out of stock' : 'In stock',
    title: out ? 'Click to mark In stock' : 'Click to mark Out of stock',
    ariaLabel: `${item.name}: ${out ? 'out of stock' : 'in stock'}. Click to change.`
  });
  btn.setAttribute('aria-pressed', String(out));
  btn.onclick = () => apGuard(() => {
    const res = Inventory.setInStock(item.id, out);
    err.textContent = res.ok ? '' : res.error;
  });
  return [btn, err];
}

let apCats = [];

/** Adds a new (empty) category; items can then be added to it or moved into it. */
function apAddCategory(e) {
  e.preventDefault();
  const err = document.getElementById('apCatErr');
  const input = document.getElementById('apNewCatName');
  apGuard(() => {
    const res = Inventory.addCategory(input.value);
    err.classList.toggle('ap-ok', res.ok);
    if (!res.ok) { err.textContent = res.error; return; }
    err.textContent = `Added category "${res.category}". Add an item to it to show it on the menu.`;
    input.value = '';
    document.getElementById('apNewCat').value = res.category;
    renderAdminPanel();
  });
}

/** New item form (Req 6.1, 6.2, 6.3). */
function apAddItem(e) {
  e.preventDefault();
  const err = document.getElementById('apNewErr');
  const val = id => document.getElementById(id).value;
  const specs = [];
  if (document.getElementById('apNewIce').checked) specs.push('ice');
  if (document.getElementById('apNewSugar').checked) specs.push('sugar');
  const fields = { name: val('apNewName'), img: apNewImg, price: val('apNewPrice'), cat: val('apNewCat'), specs };

  apGuard(() => {
    const res = Inventory.addItem(fields);
    err.classList.toggle('ap-ok', res.ok);
    if (!res.ok) { err.textContent = res.error; return; }
    err.textContent = `Added "${res.item.name}" to ${res.item.cat}`;
    ['apNewName', 'apNewPrice'].forEach(id => { document.getElementById(id).value = ''; });
    apClearNewImage();
  });
}

/* New item photo: shrunk to max 480px JPEG and stored as a data URL so it syncs with the menu. */
let apNewImg = '';
function apPickNewImage(input) {
  const err = document.getElementById('apNewErr');
  const file = input.files && input.files[0];
  if (!file) return;
  if (!/^image\//.test(file.type)) { err.textContent = 'Please choose an image file'; input.value = ''; return; }
  if (file.size > 15 * 1024 * 1024) { err.textContent = 'Image is too large (max 15 MB)'; input.value = ''; return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 480 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    apNewImg = c.toDataURL('image/jpeg', 0.8);
    const prev = document.getElementById('apNewImgPreview');
    prev.src = apNewImg;
    prev.hidden = false;
    err.textContent = '';
  };
  img.onerror = () => { URL.revokeObjectURL(url); err.textContent = 'Could not read that image'; input.value = ''; };
  img.src = url;
}
function apClearNewImage() {
  apNewImg = '';
  document.getElementById('apNewImg').value = '';
  const prev = document.getElementById('apNewImgPreview');
  prev.hidden = true;
  prev.removeAttribute('src');
}

/** Downloads the Inventory as JSON (Req 8.4). */
function apExport() {
  apGuard(() => {
    const blob = new Blob([Inventory.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = apEl('a', { href: url, download: `inventory-${getIndiaTodayDate()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

/** Imports the Inventory from a JSON file (Req 8.4, 8.5). */
function apImport(input) {
  const file = input.files && input.files[0];
  const msg = document.getElementById('apFileMsg');
  input.value = ''; // allow re-selecting the same file
  if (!file) return;
  apGuard(() => {
    file.text().then(text => {
      const res = Inventory.importJson(text);
      msg.classList.toggle('ap-ok', res.ok);
      msg.textContent = res.ok ? `Imported ${res.count} items` : res.error; // "Invalid inventory file"
    }, () => {
      msg.classList.remove('ap-ok');
      msg.textContent = 'Invalid inventory file';
    });
  });
}

/* ===== HISTORY DRAWER ===== */
function openHistDrawer() {
  withAdmin(showHistDrawer);
}

function showHistDrawer() {
  // History lives on its own page now
  if (!document.getElementById('histTableBody')) { location.href = 'history.html'; return; }
  const d = document.getElementById('histDrawer');
  if (d) {
    d.classList.add('open');
    document.getElementById('histBackdrop').classList.add('open');
  }
  loadHistory();
}

function closeHistDrawer() {
  const d = document.getElementById('histDrawer');
  if (!d) return;
  d.classList.remove('open');
  document.getElementById('histBackdrop').classList.remove('open');
}

function onHistFilterChange() {
  const mode = document.getElementById('histFilterMode').value;
  document.getElementById('histDateInput').style.display  = mode === 'day'   ? '' : 'none';
  document.getElementById('histMonthInput').style.display = mode === 'month' ? '' : 'none';
  loadHistory();
}

function loadHistory() {
  if (!window.BillHistory) return;
  const mode = document.getElementById('histFilterMode').value;
  let promise;

  if (mode === 'day') {
    const val = document.getElementById('histDateInput').value; // YYYY-MM-DD
    if (!val) { promise = window.BillHistory.getAllBillRecords(true); }
    else {
      const [y,m,d] = val.split('-');
      const dStr = d + '-' + m + '-' + y;
      promise = window.BillHistory.getBillRecordsByDateRange(dStr, dStr, true);
    }
  } else if (mode === 'month') {
    const val = document.getElementById('histMonthInput').value; // YYYY-MM
    if (!val) { promise = window.BillHistory.getAllBillRecords(true); }
    else {
      const [y,m] = val.split('-');
      promise = window.BillHistory.downloadBillHistory ? // reuse range logic
        (function(){
          const mm = parseInt(m,10), yyyy = parseInt(y,10);
          const first = '01-' + m + '-' + y;
          const last  = new Date(yyyy, mm, 0);
          const lastStr = String(last.getDate()).padStart(2,'0') + '-' + m + '-' + y;
          return window.BillHistory.getBillRecordsByDateRange(first, lastStr, true);
        })()
        : window.BillHistory.getAllBillRecords(true);
    }
  } else {
    promise = window.BillHistory.getAllBillRecords(true);
  }

  promise.then(renderHistoryTable).catch(function(e) {
    document.getElementById('histTableBody').innerHTML =
      '<tr><td colspan="10" class="hist-empty">Error: ' + e.message + '</td></tr>';
  });
}

/**
 * How a whole order is served, from its items: 'Dine In', 'Take Away', 'Mixed' when it
 * has both, or '' for old bills saved before the order type was recorded.
 */
function orderTypeOf(items) {
  const types = new Set((items || []).map(it => normalizeOrderType(it.orderType)).filter(Boolean));
  return types.size > 1 ? 'Mixed' : [...types][0] || '';
}
/** Dine in / Take away label for the orders queue and history. */
function orderTypeTag(items) {
  const type = orderTypeOf(items);
  if (!type) return '';
  if (type === 'Mixed') return '<span class="ot-tag ot-mixed">Dine in + Take away</span>';
  return type === 'Take Away' ? '<span class="ot-tag ot-away">Take away</span>' : '<span class="ot-tag ot-dine">Dine in</span>';
}
/** In a mixed order, marks which items are the parcel ones. */
function itemTypeNote(it, items) {
  return orderTypeOf(items) === 'Mixed' && normalizeOrderType(it.orderType) === 'Take Away'
    ? ' <span class="ot-item">Take away</span>' : '';
}

function renderHistoryTable(records) {
  const tbody = document.getElementById('histTableBody');
  const summary = document.getElementById('histSummary');

  if (!records || records.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="hist-empty">No records found.</td></tr>';
    summary.textContent = '';
    return;
  }

  // Deleted bills stay listed but are not sales
  const sales = records.filter(function(r) { return !r.deleted; });
  const deletedCount = records.length - sales.length;
  const total = sales.reduce(function(s, r) { return s + r.amount; }, 0);
  const paidBy = function(m) {
    return sales.filter(function(r) { return r.payMethod === m; })
      .reduce(function(s, r) { return s + Number(r.amount); }, 0);
  };
  summary.textContent = sales.length + ' bill' + (sales.length === 1 ? '' : 's') +
    '  ·  Total: ₹' + total.toFixed(2) +
    '  ·  Cash: ₹' + paidBy('cash').toFixed(2) +
    '  ·  GPay: ₹' + paidBy('gpay').toFixed(2) +
    (deletedCount ? '  ·  ' + deletedCount + ' deleted (not counted)' : '');

  tbody.innerHTML = records.map(function(r, i) {
    const itemList = (r.items && r.items.length)
      ? r.items.map(function(it) {
          return escMenu(it.emoji) + ' ' + escMenu(it.name) + ' x' + escMenu(it.qty) + (it.spec && it.spec !== 'Standard' ? ' (' + escMenu(it.spec) + ')' : '') + itemTypeNote(it, r.items);
        }).join('<br>')
      : '<span style="color:#737373">—</span>';
    
    const typeTag = orderTypeTag(r.items); // Dine in / Take away, above the items

    // Print method indicator with icon
    const printMethod = r.printMethod || 'browser';
    let methodIcon = '';
    let methodText = '';
    let methodColor = '';
    
    if (printMethod === 'thermal') {
      methodIcon = '🖨️';
      methodText = 'Thermal';
      methodColor = '#d9a83e';
    } else if (printMethod === 'manual') {
      methodIcon = '✍️';
      methodText = 'Manual';
      methodColor = '#7dd3fc';
    } else {
      methodIcon = '🌐';
      methodText = 'Browser';
      methodColor = '#94a3b8';
    }
    
    const methodCell = '<span style="display:inline-flex;align-items:center;gap:4px;font-size:.75rem;color:' + methodColor + '">' +
      '<span style="font-size:.9rem">' + methodIcon + '</span>' +
      '<span>' + methodText + '</span>' +
      '</span>';
    
    // Format type indicator - with backward compatibility
    const formatType = r.formatType || 'both'; // Default to 'both' for existing records
    let formatIcon = '';
    let formatText = '';
    let formatColor = '#64748b';
    
    if (formatType === 'customer') {
      formatIcon = '🧾';
      formatText = 'Customer';
    } else if (formatType === 'kitchen') {
      formatIcon = '👨‍🍳';
      formatText = 'Kitchen';
    } else if (formatType === 'none') {
      formatIcon = '📝';
      formatText = 'No Print';
    } else {
      formatIcon = '📋';
      formatText = 'Both';
    }
    
    const formatCell = '<span style="display:inline-flex;align-items:center;gap:4px;font-size:.75rem;color:' + formatColor + '">' +
      '<span style="font-size:.9rem">' + formatIcon + '</span>' +
      '<span>' + formatText + '</span>' +
      '</span>';
    
    // How the bill was paid (bills paid before this was recorded show a dash)
    const payCell = r.payMethod === 'gpay'
      ? '<span class="hist-pay hist-pay-gpay">📱 GPay</span>'
      : r.payMethod === 'cash'
        ? '<span class="hist-pay hist-pay-cash">💵 Cash</span>'
        : '<span class="hist-pay hist-pay-none" title="Not paid yet, or paid before payment was recorded">—</span>';

    return '<tr' + (r.deleted ? ' class="hist-deleted"' : '') + '>' +
      '<td>' + (i + 1) + '</td>' +
      '<td><strong>#' + escMenu(r.billNo) + '</strong></td>' +
      '<td>' + escMenu(r.date) + '</td>' +
      '<td>' + escMenu(r.time) + '</td>' +
      '<td>' + methodCell + '</td>' +
      '<td>' + formatCell + '</td>' +
      '<td>' + payCell + '</td>' +
      '<td style="font-size:.78rem;line-height:1.6">' + (typeTag ? typeTag + '<br>' : '') + itemList + '</td>' +
      '<td class="hist-amount">₹' + Number(r.amount).toFixed(2) + '</td>' +
      '<td>' + (r.deleted
        ? '<span class="hist-deleted-tag">Deleted</span><br><span class="hist-deleted-time">' + escMenu(r.deletedAt || '') + '</span>'
        : '<div class="hist-actions">' +
      '<button type="button" class="hist-print-btn" data-history-index="' + i + '" data-printer-id="printer1">Bill · P1</button>' +
      '<button type="button" class="hist-print-btn hist-print-kitchen-btn" data-history-index="' + i + '" data-printer-id="printer2">Kitchen · P2</button>' +
      '</div>') + '</td>' +
      '</tr>';
  }).join('');

  tbody.querySelectorAll('.hist-print-btn').forEach(function(button) {
    button.addEventListener('click', function() {
      printHistoryBill(records[Number(button.dataset.historyIndex)], button, button.dataset.printerId);
    });
  });
}

async function printHistoryBill(record, button, printerId) {
  if (!record || !Array.isArray(record.items) || record.items.length === 0) {
    showErrorToast('Cannot print bill', 'This history record has no saved item details.');
    return;
  }

  const printer = getPrintersStatus()[printerId];
  const isCustomerReceipt = printerId === 'printer1';
  if (!printer.configured) {
    const label = isCustomerReceipt ? 'customer bill' : 'kitchen ticket';
    showErrorToast(`${printer.name} not configured`, `Configure ${printer.name} to print this saved ${label}.`,
      [{ label: 'Configure Printers', onClick: () => showPrinterConfig(), primary: true }]);
    return;
  }

  const dateParts = String(record.date || '').split('-').map(Number);
  const timeParts = String(record.time || '').split(':').map(Number);
  const hasNumericParts = dateParts.length === 3 && timeParts.length === 2 &&
    dateParts.every(Number.isInteger) && timeParts.every(Number.isInteger);
  const billDate = hasNumericParts
    ? new Date(Date.UTC(dateParts[2], dateParts[1] - 1, dateParts[0], timeParts[0], timeParts[1]) - 330 * 60 * 1000)
    : new Date(NaN);
  const indiaDate = Number.isNaN(billDate.getTime()) ? null : getIndiaDateParts(billDate);
  const indiaTime = indiaDate && new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(billDate).reduce(function(parts, part) {
    if (part.type !== 'literal') parts[part.type] = part.value;
    return parts;
  }, {});
  const validDate = dateParts.length === 3 && timeParts.length === 2 &&
    hasNumericParts && indiaDate && indiaTime &&
    Number(indiaDate.day) === dateParts[0] && Number(indiaDate.month) === dateParts[1] &&
    Number(indiaDate.year) === dateParts[2] &&
    Number(indiaTime.hour) === timeParts[0] && Number(indiaTime.minute) === timeParts[1];
  if (!validDate) {
    showErrorToast('Cannot print bill', 'The saved bill date or time is invalid.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Printing…';
  try {
    const billData = {
      billNo: record.billNo,
      customerName: record.customerName || '',
      items: record.items,
      subtotal: record.amount,
      grandTotal: record.amount,
      date: billDate
    };
    const receipt = isCustomerReceipt
      ? generateCustomerReceipt(billData)
      : generateKitchenTicket(billData);
    await printToUnifiedPrinter(printerId, receipt);
    showSuccessToast(isCustomerReceipt ? 'Bill printed' : 'Kitchen ticket printed',
      `Bill #${record.billNo} sent to ${printer.name}`);
  } catch (error) {
    showErrorToast(isCustomerReceipt ? 'Bill print failed' : 'Kitchen ticket print failed',
      error.message || 'Could not print the saved record.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
}

function downloadHistory() {
  if (!window.BillHistory) return;
  const mode = document.getElementById('histFilterMode').value;
  let promise, filename, label;

  if (mode === 'day') {
    const val = document.getElementById('histDateInput').value;
    if (!val) { alert('Pick a date first.'); return; }
    const [y,m,d] = val.split('-');
    const dStr = d + '-' + m + '-' + y;
    promise = window.BillHistory.getBillRecordsByDateRange(dStr, dStr);
    filename = 'bills-' + dStr + '.html';
    label = 'Date: ' + dStr;
  } else if (mode === 'month') {
    const val = document.getElementById('histMonthInput').value;
    if (!val) { alert('Pick a month first.'); return; }
    const [y,m] = val.split('-');
    const mm = parseInt(m,10), yyyy = parseInt(y,10);
    const first = '01-' + m + '-' + y;
    const last  = new Date(yyyy, mm, 0);
    const lastStr = String(last.getDate()).padStart(2,'0') + '-' + m + '-' + y;
    promise = window.BillHistory.getBillRecordsByDateRange(first, lastStr);
    filename = 'bills-' + m + '-' + y + '.html';
    label = 'Month: ' + m + '-' + y;
  } else {
    promise = window.BillHistory.getAllBillRecords();
    filename = 'bills-all.html';
    label = 'All Records';
  }

  promise.then(function(records) {
    const total = records.reduce(function(s,r){ return s + r.amount; }, 0);
    const rows = records.map(function(r, i) {
      const itemList = (r.items && r.items.length)
        ? r.items.map(function(it){ return it.emoji + ' ' + it.name + ' x' + it.qty + (it.spec && it.spec !== 'Standard' ? ' (' + it.spec + ')' : '') + itemTypeNote(it, r.items); }).join('<br>')
        : '—';
      
      // Print method for export
      const printMethod = r.printMethod || 'browser';
      const methodText = printMethod === 'thermal' ? '🖨️ Thermal' : printMethod === 'manual' ? '✍️ Manual' : '🌐 Browser';
      
      // Format type for export - with backward compatibility
      const formatType = r.formatType || 'both';
      let formatText = '';
      if (formatType === 'customer') {
        formatText = '🧾 Customer';
      } else if (formatType === 'kitchen') {
        formatText = '👨‍🍳 Kitchen';
      } else if (formatType === 'none') {
        formatText = '📝 No Print';
      } else {
        formatText = '📋 Both';
      }
      
      return '<tr>' +
        '<td>' + (i+1) + '</td>' +
        '<td><strong>#' + r.billNo + '</strong></td>' +
        '<td>' + r.date + '</td>' +
        '<td>' + r.time + '</td>' +
        '<td style="font-size:.8rem">' + methodText + '</td>' +
        '<td style="font-size:.8rem">' + formatText + '</td>' +
        '<td style="font-size:.8rem">' + (orderTypeTag(r.items) || '—') + '</td>' +
        '<td style="font-size:.8rem;line-height:1.7">' + itemList + '</td>' +
        '<td style="color:#b45309;font-weight:700;">&#x20B9;' + Number(r.amount).toFixed(2) + '</td>' +
        '</tr>';
    }).join('');

    const html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>' +
      '<title>Bill History — Best Fruits Stall</title>' +
      '<style>' +
        'body{font-family:Eternalo,Georgia,"Segoe UI",serif;background:#121212;color:#f5f5f5;padding:24px;margin:0}' +
        'h2{font-size:1.3rem;margin-bottom:4px}' +
        '.meta{color:#a3a3a3;font-size:.85rem;margin-bottom:16px}' +
        'table{width:100%;border-collapse:collapse;font-size:.88rem}' +
        'th{background:#222;color:#a3a3a3;padding:10px 14px;text-align:left;border-bottom:1px solid #404040}' +
        'td{padding:10px 14px;border-bottom:1px solid #262626;vertical-align:top}' +
        'tr:nth-child(even) td{background:#1a1a1a}' +
        '.ot-item{color:#e0b34c;font-weight:600}' +
        '.summary{margin-top:16px;font-size:.9rem;color:#a3a3a3}' +
        '.summary strong{color:#f5f5f5}' +
      '</style></head><body>' +
      '<h2>&#x1F4DC; Bill History — Best Fruits Stall</h2>' +
      '<div class="meta">' + label + ' &nbsp;|&nbsp; Generated: ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + '</div>' +
      '<table><thead><tr><th>#</th><th>Bill No.</th><th>Date</th><th>Time</th><th>Method</th><th>Format</th><th>Order type</th><th>Items</th><th>Amount</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="9" style="text-align:center;color:#a3a3a3;padding:32px">No records found.</td></tr>') + '</tbody></table>' +
      '<div class="summary">' + records.length + ' bill' + (records.length !== 1 ? 's' : '') +
        ' &nbsp;·&nbsp; Total: <strong>&#x20B9;' + total.toFixed(2) + '</strong></div>' +
      '</body></html>';

    const blob = new Blob([html], {type: 'text/html'});
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }).catch(function(e){ alert('Download failed: ' + e.message); });
}


/**
 * Main print bill function - prints to unified thermal printers (USB or WiFi)
 */
async function printBill(mode) {
  if (billItems.length === 0) { 
    showWarningToast('Empty Bill', 'Add at least one item before printing');
    return; 
  }

  // Adding to a bill already in the queue: the cashier picks Counter Bill, Kitchen Bill or Save (No Print)
  if (addOnOrderId) return addItemsToOrder(mode === 'customer' ? 'counter' : 'kitchen');

  const status = getPrintersStatus();

  // Single-copy print: customer bill only (Printer 1) or kitchen ticket only (Printer 2)
  if (mode === 'customer' || mode === 'kitchen') {
    return printSingleFormat(mode, status);
  }
  
  // Check if at least one printer is configured
  if (!status.printer1.configured && !status.printer2.configured) {
    showErrorToast(
      'No Printers Configured',
      'Please configure at least one printer (USB or WiFi) before printing.',
      [
        {
          label: 'Configure Printers',
          onClick: () => showPrinterConfig(),
          primary: true
        }
      ]
    );
    return;
  }

  try {
    setPrintLoading(true, 'Generating receipt...');
    
    // Page left open past midnight: restart at 100 for the new day
    ensureTodayBillCounter();

    // Collect bill data from UI
    const billNo = document.getElementById('billNoInput').value;
    const table = selectedTable;
    const customer = document.getElementById('customerName').value.trim() || (table ? 'Table ' + table : '');
    const now = new Date();
    
    // Calculate subtotal and grand total
    const grandTotalAmount = billItems.reduce((s, i) => s + i.total, 0);
    
    const itemsSnapshot = billItems.map(snapshotBillItem);

    // Prepare bill data
    const billData = {
      billNo: billNo,
      customerName: customer,
      table: table,
      items: itemsSnapshot,
      subtotal: grandTotalAmount,
      grandTotal: grandTotalAmount,
      date: now
    };

    setPrintLoading(true, 'Printing to printers...');
    
    // Generate customer receipt for Printer 1
    const customerReceipt = generateCustomerReceipt(billData);
    
    // Generate kitchen ticket for Printer 2
    const kitchenTicket = generateKitchenTicket(billData);
    
    // Print to respective printers with different formats
    const results = await printDualFormats(customerReceipt, kitchenTicket);
    
    setPrintLoading(false);
    
    // Handle print results and display appropriate toast messages
    const p1Success = results.printer1.success;
    const p2Success = results.printer2.success;
    const p1Configured = status.printer1.configured;
    const p2Configured = status.printer2.configured;
    
    // Single-printer scenario handling
    if (p1Configured && !p2Configured && p1Success) {
      // Only Printer 1 configured - customer receipt only
      const p1Type = results.printer1.type === 'usb' ? '🔌 USB' : '📡 WiFi';
      showSuccessToast('Customer Receipt Printed', `Printed to ${p1Type} printer (Kitchen ticket not configured)`);
      saveBillToHistory(billNo, grandTotalAmount, itemsSnapshot, customer, 'customer');
    } else if (!p1Configured && p2Configured && p2Success) {
      // Only Printer 2 configured - kitchen ticket only
      const p2Type = results.printer2.type === 'usb' ? '🔌 USB' : '📡 WiFi';
      showSuccessToast('Kitchen Ticket Printed', `Printed to ${p2Type} printer (Customer receipt not configured)`);
      saveBillToHistory(billNo, grandTotalAmount, itemsSnapshot, customer, 'kitchen');
    } else if (p1Success && p2Success) {
      // Both printers succeeded
      const p1Type = results.printer1.type === 'usb' ? '🔌 USB' : '📡 WiFi';
      const p2Type = results.printer2.type === 'usb' ? '🔌 USB' : '📡 WiFi';
      showSuccessToast('Print Successful', `Customer receipt (${p1Type}) + Kitchen ticket (${p2Type})`);
      saveBillToHistory(billNo, grandTotalAmount, itemsSnapshot, customer, 'both');
    } else if (p1Success || p2Success) {
      // Partial success - at least one failed
      const successPrinter = p1Success ? status.printer1.name : status.printer2.name;
      const failedPrinter = p1Success ? status.printer2.name : status.printer1.name;
      const formatType = p1Success ? 'customer' : 'kitchen';
      showWarningToast(
        'Partial Success',
        `Printed to ${successPrinter}, but ${failedPrinter} failed`
      );
      saveBillToHistory(billNo, grandTotalAmount, itemsSnapshot, customer, formatType);
    } else {
      // Both failed - use handlePrintResults for error handling
      handlePrintResults(results, billData);
      return; // Don't save to history if print failed
    }
    
    // Auto-advance to next bill after printing
    clearCurrentBill();
    
  } catch (error) {
    console.error('Print error:', error);
    setPrintLoading(false);
    
    showErrorToast(
      'Print Failed',
      error.message || 'Failed to print receipt',
      [
        {
          label: 'Retry',
          onClick: () => printBill(),
          primary: true
        },
        {
          label: 'Configure Printers',
          onClick: () => showPrinterConfig(),
          primary: false
        }
      ]
    );
  }
}

/** Builds the bill snapshot used for printing and history. */
function collectBillData() {
  ensureTodayBillCounter(); // page left open past midnight: restart at 100
  const billNo = document.getElementById('billNoInput').value;
  const table = selectedTable;
  const customer = document.getElementById('customerName').value.trim() || (table ? 'Table ' + table : '');
  const grandTotal = billItems.reduce((s, i) => s + i.total, 0);
  const items = billItems.map(snapshotBillItem);
  return { billNo, customerName: customer, table, items, subtotal: grandTotal, grandTotal, date: new Date() };
}

/**
 * Prints only one format: 'customer' -> Printer 1, 'kitchen' -> Printer 2.
 * The sale is saved to history with that format.
 */
async function printSingleFormat(mode, status) {
  const printerId = mode === 'customer' ? 'printer1' : 'printer2';
  const label = mode === 'customer' ? 'Customer bill' : 'Kitchen ticket';
  if (!status[printerId].configured) {
    showErrorToast(`${status[printerId].name} not configured`, `Configure it to print the ${label.toLowerCase()}.`,
      [{ label: 'Configure Printers', onClick: () => showPrinterConfig(), primary: true }]);
    return;
  }
  try {
    setPrintLoading(true, `Printing ${label.toLowerCase()}...`);
    const billData = collectBillData();
    const data = mode === 'customer' ? generateCustomerReceipt(billData) : generateKitchenTicket(billData);
    await printToUnifiedPrinter(printerId, data);
    setPrintLoading(false);
    showSuccessToast(`${label} printed`, `Sent to ${status[printerId].name}`);
    saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName, mode);
    clearCurrentBill();
  } catch (error) {
    setPrintLoading(false);
    showErrorToast(`${label} failed`, error.message || 'Print failed', [
      { label: 'Retry', onClick: () => printBill(mode), primary: true },
      { label: 'Save without printing', onClick: () => saveBillWithoutPrint(), primary: false }
    ]);
  }
}

/**
 * Records the sale in history without printing anything.
 * For customers who ate and paid without asking for a bill, or orders taken directly in the kitchen.
 */
function saveBillWithoutPrint() {
  if (addOnOrderId) return addItemsToOrder('save');
  if (billItems.length === 0) {
    showWarningToast('Empty Bill', 'Add the items the customer had before saving');
    return;
  }
  const billData = collectBillData();
  if (!confirm(`Save Bill #${billData.billNo} (₹${billData.grandTotal.toFixed(2)}) to history without printing?`)) return;
  if (!window.BillHistory) { showErrorToast('History unavailable', 'billHistory.js not loaded'); return; }
  // Save first so the history entry exists before the bill is cleared
  window.BillHistory.saveBillRecord(billData.billNo, billData.grandTotal, billData.items, 'manual', 'none', billData.customerName)
    .then(function() {
      showSuccessToast('Saved to history', `Bill #${billData.billNo} recorded without printing`);
      finishBill(billData, false);
      clearCurrentBill();
    })
    .catch(function(err) {
      console.error('Manual bill save failed:', err);
      showErrorToast('Save failed', err.message || 'Could not save to history');
    });
}

/** QR order bookkeeping after a bill is recorded (shared with saveBillToHistory). */
function finishBill(billData, wasPrinted, orderIdOverride) {
  var qrId = typeof orderIdOverride === 'undefined' ? activeQrOrderId : orderIdOverride;
  if (qrId) {
    var qrOrder = orderQueue.find(function(o) { return o.serverId === qrId; });
    var printedAt = wasPrinted ? Date.now() : null;
    if (window.firebaseConfig && typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) {
      var orderStatus = {
        billNo: billData.billNo,
        billDate: window.BillHistory._formatDate(new Date()),
        status: 'billed',
        includedAmendments: []
      };
      (billData.items || []).forEach(function(item) {
        if (item.amendmentId && orderStatus.includedAmendments.indexOf(item.amendmentId) === -1) {
          orderStatus.includedAmendments.push(item.amendmentId);
        }
      });
      if (qrOrder && qrOrder.uid) orderStatus.uid = qrOrder.uid;
      if (printedAt) orderStatus.printedAt = printedAt;
      firebase.database().ref('orderStatus/' + qrId).set(orderStatus)
        .then(function() {
          return firebase.database().ref('orderAmendments/' + qrId).once('value').then(function(snapshot) {
            var amendments = snapshot.val() || {};
            var updates = Object.keys(amendments).map(function(amendmentId) {
              var amendmentRef = firebase.database().ref('orderAmendments/' + qrId + '/' + amendmentId);
              if (orderStatus.includedAmendments.indexOf(amendmentId) !== -1) {
                return amendmentRef.update({ status: 'printed' });
              }
              if (amendments[amendmentId].status === 'printed') return Promise.resolve();
              return applyBilledOrderAmendment(qrId, amendmentId, amendments[amendmentId], orderStatus, billData.billNo);
            });
            return Promise.all(updates);
          }).then(function() {
            return firebase.database().ref('orders/' + qrId).remove();
          });
        })
        .catch(function(error) { console.error('Could not save or remove QR order in Firebase:', error); });
    }
    if (qrOrder) {
      qrOrder.status = wasPrinted ? 'printed' : 'billed';
      qrOrder.billNo = billData.billNo;
      if (window.BillHistory) qrOrder.billDate = window.BillHistory._formatDate(new Date());
      if (printedAt) qrOrder.printedAt = printedAt;
    }
    if (activeQrOrderId === qrId) activeQrOrderId = null;
    // Keep the billed QR order across page changes until Cash / GPay is chosen
    persistPendingManualOrders();
    renderQueue();
  } else {
    addToQueue(billData.billNo, billData.customerName, billData.grandTotal, billData.items,
      wasPrinted ? Date.now() : null, billData.table);
  }
}

/* ===== REMOVED: Browser Print and Old Serial Thermal Print (WiFi Only) ===== */

/**
 * Save bill to history (extracted common logic)
 * @param {string} billNo - Bill number
 * @param {number} amount - Total amount
 * @param {Array} items - Bill items snapshot
 * @param {string} customer - Customer name
 * @param {string} formatType - Format type ('customer', 'kitchen', 'both')
 */
function saveBillToHistory(billNo, amount, items, customer, formatType, wasPrinted) {
  var qrOrderId = activeQrOrderId;
  var billData = { billNo: billNo, customerName: customer, table: selectedTable, grandTotal: amount, items: items };
  if (!window.BillHistory) {
    showErrorToast('History unavailable', 'Could not save this bill to history.');
    finishBill(billData, wasPrinted !== false, qrOrderId);
    return;
  }

  window.BillHistory.saveBillRecord(billNo, amount, items, 'wifi-thermal', formatType || 'both', customer)
    .then(function() {
      finishBill(billData, wasPrinted !== false, qrOrderId);
    })
    .catch(function(error) {
      console.error('Bill save failed:', error);
      showErrorToast('Bill history save failed', error.message || 'Could not save this bill to history.');
      finishBill(billData, wasPrinted !== false, qrOrderId);
    });
}

/**
 * Handle print results from dual printer printing
 * Displays appropriate error/warning toasts and provides retry options
 * @param {Object} results - Print results from printDualFormats
 * @param {Object} billData - Bill data for retry functionality
 */
function handlePrintResults(results, billData) {
  const status = getPrintersStatus();
  const p1Success = results.printer1.success;
  const p2Success = results.printer2.success;
  
  // Case 1: Both printers failed
  if (!p1Success && !p2Success) {
    const errors = [];
    if (results.printer1.error) errors.push(`${status.printer1.name}: ${results.printer1.error}`);
    if (results.printer2.error) errors.push(`${status.printer2.name}: ${results.printer2.error}`);
    
    showErrorToast(
      'Print Failed - Both Printers',
      errors.join('\n') || 'Both printers failed to print',
      [
        {
          label: 'Retry Both',
          onClick: () => retryPrint('both', billData),
          primary: true
        },
        {
          label: 'Check Printers',
          onClick: () => showPrinterConfig(),
          primary: false
        }
      ]
    );
  }
  // Case 2: Printer 1 (customer receipt) failed, Printer 2 succeeded
  else if (!p1Success && p2Success) {
    showToast({
      type: 'warning',
      title: 'Customer Receipt Failed',
      message: `${status.printer1.name} failed: ${results.printer1.error || 'Unknown error'}`,
      duration: 0,
      actions: [
        {
          label: 'Retry Printer 1',
          onClick: () => retryPrint('printer1', billData),
          primary: true
        },
        {
          label: 'Continue',
          onClick: () => {
            // Save to history and clear bill since kitchen ticket printed
            saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName, 'kitchen');
            clearCurrentBill();
          },
          primary: false
        }
      ]
    });
  }
  // Case 3: Printer 2 (kitchen ticket) failed, Printer 1 succeeded
  else if (p1Success && !p2Success) {
    showToast({
      type: 'warning',
      title: 'Kitchen Ticket Failed',
      message: `${status.printer2.name} failed: ${results.printer2.error || 'Unknown error'}`,
      duration: 0,
      actions: [
        {
          label: 'Retry Printer 2',
          onClick: () => retryPrint('printer2', billData),
          primary: true
        },
        {
          label: 'Continue',
          onClick: () => {
            // Save to history and clear bill since customer receipt printed
            saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName, 'customer');
            clearCurrentBill();
          },
          primary: false
        }
      ]
    });
  }
}

/**
 * Retry print for individual printers or both
 * @param {string} printerTarget - 'printer1', 'printer2', or 'both'
 * @param {Object} billData - Bill data to print
 */
async function retryPrint(printerTarget, billData) {
  try {
    setPrintLoading(true, 'Retrying print...');
    
    if (printerTarget === 'both') {
      // Retry both printers
      const customerReceipt = generateCustomerReceipt(billData);
      const kitchenTicket = generateKitchenTicket(billData);
      const results = await printDualFormats(customerReceipt, kitchenTicket);
      
      setPrintLoading(false);
      
      const p1Success = results.printer1.success;
      const p2Success = results.printer2.success;
      
      if (p1Success && p2Success) {
        showSuccessToast('Retry Successful', 'Both printers printed successfully');
        saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName);
        clearCurrentBill();
      } else {
        handlePrintResults(results, billData);
      }
    } else if (printerTarget === 'printer1') {
      // Retry only Printer 1 (customer receipt)
      const customerReceipt = generateCustomerReceipt(billData);
      const result = await printToUnifiedPrinter('printer1', customerReceipt);
      
      setPrintLoading(false);
      
      if (result.success) {
        showSuccessToast('Customer Receipt Printed', 'Printer 1 retry successful');
        saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName);
        clearCurrentBill();
      } else {
        showErrorToast(
          'Printer 1 Failed Again',
          result.error || 'Could not print customer receipt',
          [
            {
              label: 'Retry Again',
              onClick: () => retryPrint('printer1', billData),
              primary: true
            },
            {
              label: 'Continue Without',
              onClick: () => {
                saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName, undefined, false);
                clearCurrentBill();
              },
              primary: false
            }
          ]
        );
      }
    } else if (printerTarget === 'printer2') {
      // Retry only Printer 2 (kitchen ticket)
      const kitchenTicket = generateKitchenTicket(billData);
      const result = await printToUnifiedPrinter('printer2', kitchenTicket);
      
      setPrintLoading(false);
      
      if (result.success) {
        showSuccessToast('Kitchen Ticket Printed', 'Printer 2 retry successful');
        saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName);
        clearCurrentBill();
      } else {
        showErrorToast(
          'Printer 2 Failed Again',
          result.error || 'Could not print kitchen ticket',
          [
            {
              label: 'Retry Again',
              onClick: () => retryPrint('printer2', billData),
              primary: true
            },
            {
              label: 'Continue Without',
              onClick: () => {
                saveBillToHistory(billData.billNo, billData.grandTotal, billData.items, billData.customerName, undefined, false);
                clearCurrentBill();
              },
              primary: false
            }
          ]
        );
      }
    }
  } catch (error) {
    console.error('Retry print error:', error);
    setPrintLoading(false);
    
    showErrorToast(
      'Retry Failed',
      error.message || 'Failed to retry printing',
      [
        {
          label: 'Try Again',
          onClick: () => retryPrint(printerTarget, billData),
          primary: true
        },
        {
          label: 'Cancel',
          onClick: () => {},
          primary: false
        }
      ]
    );
  }
}

/**
 * Print different formats to designated printers
 * Routes customer receipt to Printer 1 and kitchen ticket to Printer 2
 * @param {Uint8Array} customerReceipt - ESC/POS data for customer receipt
 * @param {Uint8Array} kitchenTicket - ESC/POS data for kitchen ticket
 * @returns {Promise<Object>} Results with success status for each printer
 */
async function printDualFormats(customerReceipt, kitchenTicket) {
  const results = {
    printer1: { success: false, error: null },
    printer2: { success: false, error: null }
  };

  // Both printers can share one server; its printer-specific routes keep formats distinct.
  const promises = [];
  
  // Send customer receipt to Printer 1
  if (printerConnections.printer1.type) {
    promises.push(
      printToUnifiedPrinter('printer1', customerReceipt)
        .then(result => {
          results.printer1 = result;
        })
        .catch(error => {
          results.printer1 = { success: false, error: error.message };
        })
    );
  }
  
  // Send kitchen ticket to Printer 2
  if (printerConnections.printer2.type) {
    promises.push(
      printToUnifiedPrinter('printer2', kitchenTicket)
        .then(result => {
          results.printer2 = result;
        })
        .catch(error => {
          results.printer2 = { success: false, error: error.message };
        })
    );
  }

  // Execute both print jobs in parallel
  await Promise.all(promises);
  return results;
}

/**
 * Clear current bill and advance counter (extracted common logic)
 */
function clearCurrentBill() {
  billItems = [];
  advanceBillCounter();
  const custEl = document.getElementById('customerName');
  if (custEl) custEl.value = '';
  selectTable('');
  renderBill();
}

/* ===== ORDERS QUEUE ===== */
var orderQueue = [];
var ordersRef = window.firebaseConfig ? firebase.database().ref('orders') : null;
var orderAmendmentsRef = window.firebaseConfig ? firebase.database().ref('orderAmendments') : null;
var firebaseConnectionRef = window.firebaseConfig ? firebase.database().ref('.info/connected') : null;
var orderAmendmentRefs = {};
var processingOrderAmendments = {};

function restorePendingManualOrders() {
  var stored = safeGetStorage('bfsPendingManualOrders');
  if (!stored) {
    orderQueue = [];
    return;
  }

  try {
    var orders = JSON.parse(stored);
    if (!Array.isArray(orders)) throw new Error('Pending orders must be an array');
    orderQueue = orders.filter(function(order) {
      return order && order.billNo != null && (order.source !== 'qr' || order.serverId) &&
        Array.isArray(order.items) && Number.isFinite(Number(order.amount));
    }).map(function(order) {
      return Object.assign({}, order, {
        // Billed QR orders keep their QR details (table, order number, server id)
        source: order.source === 'qr' ? 'qr' : 'manual',
        amount: Number(order.amount),
        placedAt: Number(order.placedAt) || Date.now(),
        printedAt: Number(order.printedAt) || null,
        payMethod: order.payMethod === 'cash' || order.payMethod === 'gpay' ? order.payMethod : null
      });
    });
  } catch (error) {
    console.warn('Could not restore pending manual orders:', error);
    orderQueue = [];
  }
}

function persistPendingManualOrders(orders) {
  // Manual bills, plus QR orders that are already billed: those are removed from Firebase
  // once printed, so this device is the only place they wait for Cash / GPay.
  // QR orders not billed yet stay in Firebase and are loaded from there.
  var pending = (orders || orderQueue).filter(function(order) {
    return order && (order.source !== 'qr' || (order.billNo != null && order.serverId));
  });
  safeSetStorage('bfsPendingManualOrders', JSON.stringify(pending));
}

async function clearOrderQueue() {
  if (!ordersRef) {
    showErrorToast('QR orders unavailable', 'Firebase is not configured on this page.');
    return;
  }

  var user = window.firebase && window.firebase.auth && firebase.apps.length
    ? firebase.auth().currentUser
    : null;
  if (!user || user.isAnonymous) {
    showErrorToast('Firebase sign-in required', 'Sign in with the authorized billing Firebase account to delete QR orders.');
    if (window.ShopAuth) window.ShopAuth.showLogin();
    return;
  }

  if (!window.confirm('Clear all orders currently in this billing queue and delete the QR orders currently stored in Firebase? This cannot be undone. Bill history, orderStatus, and orderAmendments will be kept.')) return;

  var button = document.getElementById('clearQueueBtn');
  if (button) {
    button.disabled = true;
    button.textContent = 'Clearing…';
  }

  var queueIdsAtStart = new Set(orderQueue.map(function(order) { return String(order.id); }));
  var manualCount = orderQueue.filter(function(order) { return order.source !== 'qr'; }).length;

  try {
    var snapshot = await ordersRef.once('value');
    var records = snapshot.val() || {};
    var remoteIds = Object.keys(records);
    var remoteIdSet = new Set(remoteIds);
    var outcomes = await Promise.all(remoteIds.map(function(orderId) {
      return ordersRef.child(orderId).remove()
        .then(function() { return { id: orderId }; })
        .catch(function(error) {
          console.error('Could not delete QR order:', orderId, error);
          return { id: orderId, error: error };
        });
    }));
    var failedIds = new Set(outcomes.filter(function(result) { return result.error; }).map(function(result) { return result.id; }));
    var failedCount = failedIds.size;
    var deletedCount = outcomes.length - failedCount;

    orderQueue = orderQueue.filter(function(order) {
      var wasQueued = queueIdsAtStart.has(String(order.id)) ||
        (order.source === 'qr' && remoteIdSet.has(order.serverId));
      if (!wasQueued) return true;
      if (failedCount && order.source !== 'qr') return true;
      return order.source === 'qr' && failedIds.has(order.serverId);
    });
    persistPendingManualOrders();
    renderQueue();

    if (failedCount) {
      var firstError = outcomes.find(function(result) { return result.error; }).error;
      var detail = firstError && (firstError.code || firstError.message);
      showErrorToast(
        'Queue partially cleared',
        'Deleted ' + deletedCount + ' QR order(s), but ' + failedCount +
          ' could not be deleted. Manual queue items were kept. ' +
          (detail ? 'Firebase error: ' + detail : 'Check the Firebase account and try again.')
      );
    } else {
      showSuccessToast(
        'Queue cleared',
        'Cleared ' + manualCount + ' local queue order(s) and deleted ' + deletedCount +
          ' QR order(s). Bill history and amendment/status records were kept.'
      );
    }
  } catch (error) {
    console.error('Could not clear the order queue:', error);
    showErrorToast('Could not clear orders', error.message || 'Firebase did not allow the operation. Check the billing Firebase account and reconnect.');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Clear Queue & QR Orders';
    }
  }
}

function escapeQueueText(value) {
  var div = document.createElement('div');
  div.textContent = value == null ? '' : String(value);
  return div.innerHTML;
}

function setQrConnection(message, connected) {
  var el = document.getElementById('oqConnection');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('connected', !!connected);
}

// Shows the shop sign-in when not signed in, otherwise reconnects.
function reconnectQr() {
  var user = window.firebase && firebase.auth && firebase.apps.length ? firebase.auth().currentUser : null;
  if (window.ShopAuth && (!user || user.isAnonymous)) { ShopAuth.showLogin(); return; }
  connectOrderServer();
}

function configureOrderServer() {
  connectOrderServer();
}

function connectOrderServer() {
  if (!ordersRef) {
    setQrConnection('Firebase config missing', false);
    return;
  }
  setQrConnection('Connecting…', false);
  ordersRef.off();
  if (orderAmendmentsRef) {
    orderAmendmentsRef.off();
    Object.keys(orderAmendmentRefs).forEach(function(orderId) {
      orderAmendmentRefs[orderId].off();
    });
    orderAmendmentRefs = {};
  }
  firebaseConnectionRef.off();
  firebaseConnectionRef.on('value', function(snapshot) {
    setQrConnection(snapshot.val() === true ? 'QR live' : 'QR offline', snapshot.val() === true);
  }, handleOrderSyncError);
  // child_added replays every existing order first; only chime for orders that arrive after that.
  var qrInitialLoad = true;
  ordersRef.once('value').then(function() { qrInitialLoad = false; }, function() { qrInitialLoad = false; });
  ordersRef.on('child_added', function(snapshot) {
    var order = snapshot.val();
    var isNew = order && order.status === 'pending' && !orderQueue.some(function(o) { return o.serverId === snapshot.key; });
    if (order && order.status !== 'served') addQrOrder(order, snapshot.key);
    if (isNew && !qrInitialLoad) notifyNewQrOrder(order, snapshot.key);
    renderQueue();
  }, handleOrderSyncError);
  ordersRef.on('child_changed', function(snapshot) {
    updateQrOrder(snapshot.key, snapshot.val());
  }, handleOrderSyncError);
  ordersRef.on('child_removed', function(snapshot) {
    dropOrderDeletedElsewhere(snapshot.key);
  }, handleOrderSyncError);
  if (orderAmendmentsRef) {
    orderAmendmentsRef.on('child_added', function(snapshot) {
      var orderId = snapshot.key;
      if (orderAmendmentRefs[orderId]) return;
      orderAmendmentRefs[orderId] = snapshot.ref;
      snapshot.ref.on('child_added', function(amendmentSnapshot) {
        handleOrderAmendment(orderId, amendmentSnapshot.key, amendmentSnapshot.val());
      }, handleOrderSyncError);
    }, handleOrderSyncError);
  }
}

/* ===== NEW QR ORDER ALERT (toast + soft chime + system notification) ===== */
var orderChimeCtx = null;
var orderChimePending = false; // an order arrived before sound was unlocked
var orderChimeResume = null;
var orderTitleTimer = null;
var baseDocTitle = document.title;

function notifyNewQrOrder(order, serverId) {
  playOrderChime();
  var table = order && order.table != null ? order.table : '?';
  var items = (order && order.items) || [];
  // showToast escapes the title and message itself, so pass plain text here (no HTML tags).
  var summary = items.slice(0, 3).map(function(it) {
    return (it.name || 'Item') + ' x' + (Number(it.qty) || 1);
  }).join(', ') + (items.length > 3 ? ' +' + (items.length - 3) + ' more' : '');
  var total = Number(order && (order.total || order.amount || order.grandTotal)) || 0;
  var soundLocked = !orderChimeCtx || orderChimeCtx.state !== 'running';

  showToast({
    type: 'info',
    title: '🔔 New order · Table ' + table,
    message: summary + (total ? ' · ₹' + total.toFixed(2) : ''),
    hint: soundLocked ? 'Click anywhere on the page once to enable the alert sound.' : '',
    duration: 0, // stays until the cashier acts on it
    actions: [
      { label: 'Load & Print', primary: true, onClick: function() { loadQrOrder(serverId); } },
      { label: 'Later', onClick: function() {} }
    ]
  });

  flashTitle('🔔 New order · Table ' + table);

  // System notification is useful when the billing tab is in the background
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try {
      var n = new Notification('New order · Table ' + table, { body: items.map(function(it) { return it.name + ' x' + (it.qty || 1); }).join(', '), tag: 'qr-order-' + serverId });
      n.onclick = function() { window.focus(); n.close(); };
    } catch (e) { /* notifications unsupported in this context */ }
  }
}

function flashTitle(text) {
  clearInterval(orderTitleTimer);
  var on = false;
  orderTitleTimer = setInterval(function() {
    document.title = (on = !on) ? text : baseDocTitle;
  }, 1000);
}
function stopFlashTitle() {
  clearInterval(orderTitleTimer);
  orderTitleTimer = null;
  document.title = baseDocTitle;
}
document.addEventListener('visibilitychange', function() { if (!document.hidden) setTimeout(stopFlashTitle, 3000); });

/* Notification chime (generated, no sound file). A louder, mid-range repeating
   pattern (square-wave, 660/880 Hz, 3 bursts) cuts through ambient noise on POS
   speakers. Browsers only allow audio after a user gesture, so the AudioContext
   is created in the unlock handler below. */
function playOrderChime() {
  try {
    var ctx = orderChimeCtx;
    if (!ctx) {
      orderChimePending = true;
      return;
    }
    if (ctx.state !== 'running') {
      orderChimePending = true;
      resumeOrderAudio().then(function(running) {
        if (running && orderChimePending) playOrderChime();
      });
      return;
    }
    orderChimePending = false;
    var t = ctx.currentTime + 0.005;
    // Master gain controls the overall level and prevents clipping when
    // multiple notes play.
    var masterGain = ctx.createGain();
    masterGain.gain.value = 0.8;
    masterGain.connect(ctx.destination);
    // Mid-range alternating tones (660 Hz E5 / 880 Hz A5) in 3 bursts — a
    // telephone-ring cadence that reliably attracts attention. Notes never
    // overlap so the pattern stays clearly rhythmic.
    var noteDur = 0.28;            // each note's decay length (s)
    var slot = 0.32;               // spacing between consecutive notes (s)
    var burstGap = 0.16;           // extra gap between bursts (s)
    var peakGain = 0.75;           // per-note peak — loud but not harsh
    var notes = [];
    var baseOffset = 0;
    for (var burst = 0; burst < 3; burst++) {
      notes.push([660, baseOffset]);
      notes.push([880, baseOffset + slot]);
      baseOffset += slot * 2 + burstGap;
    }
    notes.forEach(function(n) { // 660 Hz then 880 Hz, x3 bursts
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = n[0];
      gain.gain.setValueAtTime(0.0001, t + n[1]);
      gain.gain.exponentialRampToValueAtTime(peakGain, t + n[1] + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + noteDur);
      osc.connect(gain).connect(masterGain);
      osc.start(t + n[1]);
      osc.stop(t + n[1] + noteDur + 0.02);
    });
  } catch (e) { console.warn('Order chime failed:', e); }
}

function resumeOrderAudio() {
  if (orderChimeCtx.state === 'running') return Promise.resolve(true);
  if (!orderChimeResume) {
    orderChimeResume = orderChimeCtx.resume().then(function() {
      return orderChimeCtx.state === 'running';
    }).catch(function(error) {
      console.warn('Order chime resume failed:', error);
      return false;
    }).then(function(running) {
      orderChimeResume = null;
      return running;
    });
  }
  return orderChimeResume;
}

// Browsers block audio until the page is clicked once; unlock on user interaction.
function unlockOrderAlerts() {
  stopFlashTitle();
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!orderChimeCtx) orderChimeCtx = new AC();
  resumeOrderAudio().then(function(running) {
    if (!running) return;
    ['click', 'keydown', 'touchstart'].forEach(function(ev) {
      document.removeEventListener(ev, unlockOrderAlerts, true);
    });
    if (orderChimePending) playOrderChime();
  }).catch(function() { /* try again on the next gesture */ });
  // Ask once for system notifications (needs a gesture in most browsers)
  if ('Notification' in window && Notification.permission === 'default') {
    try { Notification.requestPermission(); } catch (e) { /* ignore */ }
  }
}
['click', 'keydown', 'touchstart'].forEach(function(ev) {
  document.addEventListener(ev, unlockOrderAlerts, true);
});

function handleOrderSyncError(error) {
  console.error('QR order connection failed:', error);
  setQrConnection('QR connection failed', false);
}

/**
 * Customers build QR orders on their own phones, so the price and total they send
 * cannot be trusted. Look the item up in this device's menu and use the shop's price
 * (+10 for Large, same as the billing popup). Items not on the menu keep the sent
 * price but are marked so the cashier checks them.
 */
function verifyQrItemPrice(item, fallbackOrderType) {
  // Full name first: some menu names end in brackets themselves, e.g. "Chicken Wings (4 pcs)"
  var fullName = String(item.baseName || item.name || '').trim();
  var shortName = fullName.replace(/\s*\([^)]*\)\s*$/, '').trim();
  var findByName = function(name) {
    return (typeof menuItems !== 'undefined' ? menuItems : []).find(function(m) {
      return m && String(m.name).trim().toLowerCase() === name.toLowerCase();
    });
  };
  var menuItem = findByName(fullName) || findByName(shortName);
  var quantity = Math.min(99, Math.max(1, Math.floor(Number(item.qty)) || 1));
  if (!menuItem || !Number.isFinite(Number(menuItem.price))) {
    var sent = Math.max(0, Number(item.price) || 0);
    return { price: sent, qty: quantity, total: sent * quantity, priceUnverified: true };
  }
  var large = item.size === 'Large' || /\blarge\b/i.test(String(item.spec || '') + ' ' + String(item.name || ''));
  var orderType = normalizeOrderType(item.orderType) || normalizeOrderType(fallbackOrderType) || 'Dine In';
  var extra = takeAwayExtraFor(menuItem, orderType);
  var sugarExtra = item.sugar === 'Brown Sugar' && allowsBrownSugar(menuItem) ? BROWN_SUGAR_EXTRA : 0;
  var price = Number(menuItem.price) + (large ? 10 : 0) + sugarExtra + extra;
  return { price: price, qty: quantity, total: price * quantity, priceUnverified: false, emoji: menuItem.emoji, takeAwayExtra: extra };
}

// QR orders may say "dine-in" / "takeaway"; bills use "Dine In" / "Take Away".
function normalizeOrderType(value) {
  var v = String(value || '').toLowerCase().replace(/[^a-z]/g, '');
  if (v === 'takeaway' || v === 'parcel') return 'Take Away';
  if (v === 'dinein') return 'Dine In';
  return null;
}

function addQrOrder(order, orderId) {
  if (!order || !orderId || orderQueue.some(function(item) { return item.serverId === orderId; })) return;
  var orderItems = (order.items || []).map(function(item) {
    var checked = verifyQrItemPrice(item, order.orderType);
    var quantity = checked.qty;
    var price = checked.price;
    return {
      name: item.name,
      baseName: item.baseName,
      emoji: checked.emoji || item.emoji || '🍹',
      qty: quantity,
      price: price,
      total: checked.total,
      priceUnverified: checked.priceUnverified,
      ice: item.ice,
      sugar: item.sugar,
      size: item.size,
      note: item.note,
      orderType: normalizeOrderType(item.orderType) || normalizeOrderType(order.orderType) || 'Dine In',
      ...(checked.takeAwayExtra ? { takeAwayExtra: checked.takeAwayExtra } : {}),
      spec: item.spec || 'Standard'
    };
  });
  orderQueue.push({
    id: Date.now() + Math.random(),
    serverId: orderId,
    uid: order.uid || '',
    orderNo: order.orderNo || '',
    source: 'qr',
    table: order.table,
    status: order.status || 'pending',
    placedAt: Number(order.createdAt) || Date.now(),
    printedAt: Number(order.printedAt) || null,
    // Always the sum of verified line totals, never the total the customer sent
    amount: orderItems.reduce(function(sum, item) { return sum + item.total; }, 0),
    items: orderItems,
    time: order.createdAt ? new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '',
    payMethod: null
  });
}

function updateQrOrder(orderId, order) {
  var row = orderQueue.find(function(item) { return item.serverId === orderId; });
  if (!row) {
    if (order && order.status !== 'served') addQrOrder(order, orderId);
    renderQueue();
    return;
  }
  if (!order || order.status === 'served') {
    orderQueue = orderQueue.filter(function(item) { return item.serverId !== orderId; });
  } else {
    row.status = order.status || row.status;
  }
  renderQueue();
}

function getAmendmentItems(items, amendmentId, orderType) {
  if (!Array.isArray(items)) return [];
  return items.filter(function(item) {
    return item && typeof item.name === 'string' && Number.isFinite(Number(item.price)) && Number(item.price) >= 0;
  }).map(function(item) {
    var normalized = normalizeQrItemPreferences(item);
    var checked = verifyQrItemPrice(item, orderType);
    var qty = checked.qty;
    var price = checked.price;
    var parts = [];
    if (normalized.ice) parts.push(normalized.ice);
    if (normalized.sugar && normalized.sugar !== 'Normal Sugar') parts.push(normalized.sugar);
    if (normalized.size && normalized.size !== 'Regular') parts.push(normalized.size);
    if (normalized.note) parts.push(normalized.note);
    return Object.assign({}, normalized, {
      qty: qty,
      price: price,
      total: price * qty,
      emoji: normalized.emoji || '🍹',
      uid: Date.now() + Math.random(),
      amendmentId: amendmentId,
      orderType: normalizeOrderType(normalized.orderType) || normalizeOrderType(orderType) || 'Dine In',
      takeAwayExtra: checked.takeAwayExtra || 0,
      spec: parts.join(', ') || 'Standard'
    });
  });
}

function handleOrderAmendment(orderId, amendmentId, amendment) {
  if (!amendment || amendment.status === 'printed') return;

  var statusRef = firebase.database().ref('orderStatus/' + orderId);
  statusRef.once('value').then(function(statusSnapshot) {
    var orderStatus = statusSnapshot.val() || {};
    if (Array.isArray(orderStatus.includedAmendments) && orderStatus.includedAmendments.indexOf(amendmentId) !== -1) {
      return firebase.database().ref('orderAmendments/' + orderId + '/' + amendmentId)
        .update({ status: 'printed' });
    }
    var billNo = orderStatus.billNo || amendment.billNo;
    if (billNo) {
      return applyBilledOrderAmendment(orderId, amendmentId, amendment, orderStatus, billNo);
    }

    return ordersRef.child(orderId).once('value').then(function(orderSnapshot) {
      var order = orderSnapshot.val();
      if (!order) throw new Error('The original QR order is no longer available.');
      applyPreBillAmendment(orderId, amendmentId, amendment, order);
    });
  }).catch(function(error) {
    console.error('Could not apply QR order amendment:', orderId, amendmentId, error);
    // Stale amendments (order already gone/billed) are not actionable by the cashier — log only.
    if (!error.message || error.message.indexOf('no longer available') === -1) {
      showErrorToast('Order update failed', error.message || 'Could not update the existing bill.');
    }
  });
}

function applyPreBillAmendment(orderId, amendmentId, amendment, order) {
  var row = orderQueue.find(function(item) { return item.serverId === orderId; });
  if (!row) {
    addQrOrder(order, orderId);
    row = orderQueue.find(function(item) { return item.serverId === orderId; });
  }
  if (!row) throw new Error('Could not find the original order in the billing queue.');

  row.appliedAmendments = Array.isArray(row.appliedAmendments) ? row.appliedAmendments : [];
  if (row.appliedAmendments.indexOf(amendmentId) !== -1) return;

  var additions = getAmendmentItems(amendment.items, amendmentId, amendment.orderType);
  if (!additions.length) throw new Error('The order update contains no valid items.');
  row.items = row.items.concat(additions);
  row.amount += additions.reduce(function(sum, item) { return sum + item.total; }, 0);
  row.appliedAmendments.push(amendmentId);

  if (activeQrOrderId === orderId) {
    billItems = billItems.concat(additions);
    renderBill();
  }

  firebase.database().ref('orderAmendments/' + orderId + '/' + amendmentId)
    .update({ status: 'queued' })
    .catch(function(error) { console.error('Could not acknowledge QR order amendment:', error); });
  renderQueue();
  showSuccessToast('Order updated', 'Additional items were added to the existing order.');
}

// Waiter added items after the bill was printed: update the queue row (items + amount)
// the same way the counter "+ Add" does. Idempotent per amendment, so replays and
// reprint retries do not count the items twice.
function applyAmendmentToBilledQueueRow(orderId, amendmentId, additions) {
  var row = orderQueue.find(function(item) { return item.serverId === orderId; });
  if (!row) {
    // The bill is no longer waiting in this queue (for example it was already paid).
    // Never add items silently: tell the cashier so the extra amount is collected.
    var addTotal = additions.reduce(function(sum, item) { return sum + item.total; }, 0);
    showToast({ type: 'warning', duration: 0, title: 'Items added to a closed bill', message:
      additions.map(function(it) { return it.name + ' x' + it.qty + (it.orderType === 'Take Away' ? ' (Take Away)' : ''); }).join(', ') +
      ' \u00B7 \u20B9' + addTotal.toFixed(2) + '. Collect this amount; Bill History has the updated bill.' });
    return;
  }
  row.appliedAmendments = Array.isArray(row.appliedAmendments) ? row.appliedAmendments : [];
  if (row.appliedAmendments.indexOf(amendmentId) !== -1) return;
  var alreadyListed = (row.items || []).some(function(item) { return item && item.amendmentId === amendmentId; });
  if (!alreadyListed) {
    row.items = (row.items || []).concat(additions);
    row.amount = Number(row.amount) + additions.reduce(function(sum, item) { return sum + item.total; }, 0);
  }
  row.appliedAmendments.push(amendmentId);
  persistPendingManualOrders();
  renderQueue();
  if (addOnOrderId === row.id) updateAddOnBanner();
}

async function applyBilledOrderAmendment(orderId, amendmentId, amendment, orderStatus, billNo) {
  var key = orderId + '/' + amendmentId;
  if (processingOrderAmendments[key]) return processingOrderAmendments[key];
  var operation = applyBilledOrderAmendmentOnce(orderId, amendmentId, amendment, orderStatus, billNo);
  processingOrderAmendments[key] = operation.finally(function() {
    delete processingOrderAmendments[key];
  });
  return processingOrderAmendments[key];
}

async function applyBilledOrderAmendmentOnce(orderId, amendmentId, amendment, orderStatus, billNo) {
  if (!window.BillHistory || !window.BillHistory.appendBillItems) {
    throw new Error('Bill history is unavailable on this device.');
  }

  var additions = getAmendmentItems(amendment.items, amendmentId, amendment.orderType);
  if (!additions.length) throw new Error('The order update contains no valid items.');

  var billDate = orderStatus.billDate || amendment.billDate ||
    window.BillHistory._formatDate(new Date(Number(amendment.createdAt) || Date.now()));
  var recordId = billDate + '_' + String(billNo);
  var record = await window.BillHistory.appendBillItems(recordId, amendmentId, additions);
  // Show the added items and new total on the billed order waiting for Cash / GPay.
  applyAmendmentToBilledQueueRow(orderId, amendmentId, additions);
  var amendmentRef = firebase.database().ref('orderAmendments/' + orderId + '/' + amendmentId);
  await amendmentRef.update({ status: 'updated', updatedAt: Date.now() });

  try {
    var amendmentSnapshot = await amendmentRef.once('value');
    var amendmentState = amendmentSnapshot.val() || amendment;
    var billData = {
      billNo: record.billNo,
      customerName: record.customerName || '',
      // The queue row knows the table; once paid, the saved "Table 3" customer name does
      table: queueOrderTable(orderQueue.find(function(o) { return o.serverId === orderId; }) || { customer: record.customerName }),
      addOn: true,
      items: record.items,
      subtotal: record.amount,
      grandTotal: record.amount,
      date: new Date()
    };
    var printerStatus = getPrintersStatus();
    var shouldPrintCustomer = record.formatType === 'customer' || record.formatType === 'both' || record.formatType === 'none';
    var shouldPrintKitchen = record.formatType === 'kitchen' || record.formatType === 'both';
    if (shouldPrintCustomer &&
        printerStatus.printer1.configured && !amendmentState.customerPrintedAt) {
      await printToUnifiedPrinter('printer1', generateCustomerReceipt(billData));
      await amendmentRef.update({ customerPrintedAt: Date.now() });
    }
    if (shouldPrintKitchen &&
        printerStatus.printer2.configured && !amendmentState.kitchenPrintedAt) {
      await printToUnifiedPrinter('printer2', generateKitchenTicket(Object.assign({}, billData, {
        billNo: record.billNo + ' ADD-ON',
        items: additions,
        subtotal: additions.reduce(function(sum, item) { return sum + item.total; }, 0),
        grandTotal: additions.reduce(function(sum, item) { return sum + item.total; }, 0)
      })));
      await amendmentRef.update({ kitchenPrintedAt: Date.now() });
    }
    if (shouldPrintCustomer &&
        !printerStatus.printer1.configured && !amendmentState.customerPrintedAt) {
      throw new Error('Customer receipt printer is not configured.');
    }
    if (shouldPrintKitchen &&
        !printerStatus.printer2.configured && !amendmentState.kitchenPrintedAt) {
      throw new Error('Kitchen printer is not configured.');
    }
    if (!shouldPrintCustomer && !shouldPrintKitchen) {
      throw new Error('The saved bill has no printable format.');
    }
    await amendmentRef.update({ status: 'printed', printedAt: Date.now() });
    showSuccessToast('Bill updated', 'Bill #' + billNo + ' was updated and reprinted.');
  } catch (error) {
    console.error('Bill amendment reprint failed:', error);
    showErrorToast('Bill updated; reprint failed', error.message || 'Use Bill History to retry printing.', [
      {
        label: 'Retry Reprint',
        onClick: function() {
          applyBilledOrderAmendment(orderId, amendmentId, amendment, orderStatus, billNo)
            .catch(function(retryError) {
              console.error('Bill amendment reprint retry failed:', retryError);
              showErrorToast('Reprint failed', retryError.message || 'Use Bill History to retry printing.');
            });
        },
        primary: true
      }
    ]);
  }
}

// QR site codes (added to the item name, e.g. "Orange Juice (II)"):
// no code = with ice + with sugar, I = without ice, II = without sugar, III = without both.
var QR_PREF_CODES = {
  'I':   { ice: 'Without Ice', sugar: 'Normal Sugar' },
  'II':  { ice: 'With Ice',    sugar: 'No Sugar' },
  'III': { ice: 'Without Ice', sugar: 'No Sugar' }
};

function normalizeQrItemPreferences(item) {
  var normalized = Object.assign({}, item);
  var fullName = String(item.name || '');

  // A customer note comes after " — " (e.g. "Orange Juice (II) — less ice")
  var noteSplit = fullName.split(/\s+[\u2014\u2013]\s+/);
  var namePart = noteSplit[0];
  var qrNote = noteSplit.length > 1 ? noteSplit.slice(1).join(' \u2014 ').trim() : '';

  var source = item.spec || '';
  var nameMatch = namePart.match(/\(([^)]*)\)\s*$/);
  if (nameMatch && (!source || source === 'Standard')) source = nameMatch[1];
  var preferenceText = String(source).trim();
  var code = QR_PREF_CODES[preferenceText.toUpperCase()];

  if (code) {
    if (normalized.ice == null) normalized.ice = code.ice;
    if (normalized.sugar == null) normalized.sugar = code.sugar;
  }
  if (normalized.ice == null) {
    if (/without ice|no ice/i.test(preferenceText)) normalized.ice = 'Without Ice';
    else if (/less ice/i.test(preferenceText)) normalized.ice = 'Less Ice';
    else if (/with ice/i.test(preferenceText)) normalized.ice = 'With Ice';
  }
  if (normalized.sugar == null) {
    if (/no sugar|without sugar/i.test(preferenceText)) normalized.sugar = 'No Sugar';
    else if (/less sugar/i.test(preferenceText)) normalized.sugar = 'Less Sugar';
    else if (/normal sugar|\bnormal\b|with sugar/i.test(preferenceText)) normalized.sugar = 'Normal Sugar';
  }
  if (normalized.size == null && /large/i.test(preferenceText)) normalized.size = 'Large';
  if (!normalized.baseName && (nameMatch || qrNote)) {
    normalized.name = namePart.replace(/\s*\([^)]*\)\s*$/, '');
  }
  if (qrNote && !normalized.note) normalized.note = qrNote;
  return normalized;
}

function loadQrOrder(serverId) {
  // Bills are built on the billing page; the order waits there in the queue
  if (!document.getElementById('billItemsList')) { location.href = 'billing.html'; return; }
  var order = orderQueue.find(function(item) { return item.serverId === serverId; });
  if (!order) return;
  billItems = order.items.map(function(item) {
    return Object.assign(normalizeQrItemPreferences(item), { uid: Date.now() + Math.random() });
  });
  activeQrOrderId = serverId;
  document.getElementById('billNoInput').value = document.getElementById('billNoInput').value || String(BILL_START_NUMBER);
  document.getElementById('customerName').value = 'Table ' + order.table;
  selectTable(order.table);
  renderBill();
  printBill();
}

function setQrOrderStatus(serverId, status) {
  if (!ordersRef || !serverId) return;
  firebase.database().ref('orders/' + serverId + '/status').set(status)
    .catch(function(error) { console.error('Could not update QR order status:', error); });
}

function addToQueue(billNo, customer, amount, items, printedAt, table) {
  var now = new Date();
  orderQueue.push({
    id: Date.now(),
    source: 'manual',
    billNo: billNo,
    customer: customer || '',
    table: table ? normalizeTableNo(table) : '',
    amount: amount,
    items: items || [],
    placedAt: now.getTime(),
    printedAt: Number(printedAt) || null,
    billDate: typeof window !== 'undefined' && window.BillHistory ? window.BillHistory._formatDate(now) : null,
    time: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }),
    payMethod: null
  });
  persistPendingManualOrders();
  renderQueue();
}

function formatQueueTimestamp(timestamp) {
  var date = new Date(Number(timestamp));
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  return date.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata'
  });
}

function formatQueueTime(timestamp) {
  var date = new Date(Number(timestamp));
  if (!Number.isFinite(date.getTime())) return '';
  var opts = { timeZone: 'Asia/Kolkata' };
  var dayKey = function(dt) { return dt.toLocaleDateString('en-IN', opts); };
  var time = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  if (dayKey(date) === dayKey(new Date())) return time;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' }) + ', ' + time;
}

var OQ_DELETE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

function renderQueue() {
  renderTablePicker(); // busy tables follow the queue
  // The Live Map shows tables from this queue too (billed tables waiting for Cash / GPay).
  try { window.dispatchEvent(new Event('bfs:queue-changed')); } catch (e) { /* map is optional */ }
  var list = document.getElementById('oqList');
  var badge = document.getElementById('oqCount');
  if (!list || !badge) return; // queue is shown on the billing page
  badge.textContent = orderQueue.length;

  if (orderQueue.length === 0) {
    list.innerHTML = '<div class="oq-empty">No orders waiting.</div>';
    return;
  }

  list.innerHTML = orderQueue.map(function(o) {
    var itemsSummary = (o.items || []).map(function(it) {
      return escapeQueueText((it.emoji ? it.emoji + ' ' : '') + it.name) + ' <b>\u00D7' + escapeQueueText(it.qty) + '</b>' +
        (it.priceUnverified ? ' <span class="oq-warn" title="Not on the menu: check this price">\u26A0 check price</span>' : '') +
        itemTypeNote(it, o.items);
    }).join('<span class="oq-sep">\u00B7</span>');

    var isQr = o.source === 'qr';
    var title = isQr
      ? 'Table ' + escapeQueueText(o.table) + (o.billNo ? ' <span class="oq-row-sub">#' + escapeQueueText(o.billNo) + '</span>' : '')
      : '#' + escapeQueueText(o.billNo);

    var meta = [];
    var rowTable = !isQr && queueOrderTable(o);
    if (rowTable) meta.push('Table ' + escapeQueueText(rowTable));
    if (o.customer && !isQr && o.customer !== 'Table ' + rowTable) meta.push(escapeQueueText(o.customer));
    if (isQr) meta.push('QR' + (o.orderNo ? ' ' + escapeQueueText(o.orderNo) : ''));
    meta.push(escapeQueueText(formatQueueTime(o.placedAt || Date.now())));
    if (o.printedAt) meta.push('Printed ' + escapeQueueText(formatQueueTime(o.printedAt)));
    var fullTimes = 'Placed: ' + formatQueueTimestamp(o.placedAt || Date.now()) +
      (o.printedAt ? ' | Printed: ' + formatQueueTimestamp(o.printedAt) : '');

    var qrNeedsPrint = isQr && !o.billNo && o.status !== 'preparing' && o.status !== 'printed';
    var adding = addOnOrderId === o.id;
    var actions = qrNeedsPrint
      ? '<button class="oq-btn oq-btn-wide" onclick="loadQrOrder(\'' + escapeQueueText(o.serverId) + '\')">Load &amp; Print</button>'
      : (o.billNo
          ? '<button class="oq-btn oq-btn-edit" onclick="startEditOrder(' + o.id + ')" title="Add, change or remove items on this bill">\u270E Edit</button>'
          : '') +
        '<button class="oq-btn oq-btn-pay" onclick="payOrder(' + o.id + ',\'cash\')" title="Paid in cash \u2014 close this order">\uD83D\uDCB5 Cash</button>' +
        '<button class="oq-btn oq-btn-pay" onclick="payOrder(' + o.id + ',\'gpay\')" title="Paid by GPay \u2014 close this order">\uD83D\uDCF1 GPay</button>';

    return '<div class="oq-row' + (adding ? ' is-adding' : '') + '" id="oqcard-' + o.id + '">' +
      '<div class="oq-row-head">' +
        '<span class="oq-row-bill">' + title + '</span>' +
        orderTypeTag(o.items) +
        '<span class="oq-row-meta" title="' + escapeQueueText(fullTimes) + '">' + meta.join(' \u00B7 ') + '</span>' +
        '<span class="oq-row-amount">\u20B9' + Number(o.amount).toFixed(2) + '</span>' +
        '<button type="button" class="oq-del" onclick="deleteOrder(' + o.id + ')" title="Delete this order (entered twice or by mistake)" aria-label="Delete ' +
          escapeQueueText(o.billNo ? 'Bill #' + o.billNo : 'order for Table ' + o.table) + '">' + OQ_DELETE_ICON + '</button>' +
      '</div>' +
      '<div class="oq-row-body">' +
        '<div class="oq-row-items">' + itemsSummary + '</div>' +
        '<div class="oq-row-pay">' + actions + '</div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function setPayMethod(id, method) {
  var order = orderQueue.find(function(o) { return o.id === id; });
  if (!order) return;
  order.payMethod = order.payMethod === method ? null : method;
  persistPendingManualOrders();
  renderQueue();
}

function completeOrder(id) {
  var row = document.getElementById('oqcard-' + id);
  if (row) {
    row.classList.add('removing');
    persistPendingManualOrders(orderQueue.filter(function(o) { return o.id !== id; }));
    setTimeout(function() {
      var completed = orderQueue.find(function(o) { return o.id === id; });
      orderQueue = orderQueue.filter(function(o) { return o.id !== id; });
      if (completed && completed.serverId) setQrOrderStatus(completed.serverId, 'served');
      persistPendingManualOrders();
      renderQueue();
    }, 300);
  }
}

/* ===== DELETE ONE ORDER FROM THE QUEUE (entered twice or by mistake) ===== */
function deleteOrder(id) {
  var order = orderQueue.find(function(o) { return o.id === id; });
  if (!order) return;
  var name = order.billNo ? 'Bill #' + order.billNo : 'Order';
  if (addOnOrderId === id) {
    showWarningToast('Finish adding first', 'Send or cancel the items being added to ' + name + ', then delete it.');
    return;
  }
  var table = queueOrderTable(order);
  var items = (order.items || []).map(function(it) { return it.name + ' x' + it.qty; }).join(', ');
  if (!window.confirm('Delete ' + name + (table ? ' · Table ' + table : '') + ' · ₹' + Number(order.amount).toFixed(2) + '?\n\n' +
    items + '\n\nUse this only for an order entered twice or by mistake. It will not be counted in sales. ' +
    'If the kitchen already has the ticket, tell them to cancel it.')) return;
  // The queue can change while the question is open (paid or deleted on another device)
  if (orderQueue.indexOf(order) === -1) return;

  if (editOrderId === id) closeEditOrder();
  // Loaded in the bill panel but not billed yet: empty the panel, or it would be billed again
  if (order.serverId && activeQrOrderId === order.serverId) {
    activeQrOrderId = null;
    billItems = [];
    var customerEl = document.getElementById('customerName');
    if (customerEl) customerEl.value = '';
    selectTable('');
    renderBill();
  }
  orderQueue = orderQueue.filter(function(o) { return o !== order; });
  persistPendingManualOrders();
  renderQueue();

  var recordId = queueOrderRecordId(order);
  var remote = order.source === 'qr' ? deleteQrOrderRemote(order, table) : Promise.resolve();
  var saved;
  if (order.billNo) {
    // Billed: Bill History is what counts it as a sale. The order itself already left Firebase.
    saved = recordId ? window.BillHistory.markBillDeleted(recordId).catch(function(error) {
      // Never saved to history: nothing to take out of the sales total
      if (/not found/i.test(error.message)) return;
      throw error;
    }) : Promise.resolve();
    remote.catch(function(error) {
      console.error('Could not tell the waiter app about the deleted order:', error);
      showWarningToast('Waiter app not updated', name + ' is deleted here, but Table ' + table + ' may still look busy in the waiter app.');
    });
  } else {
    saved = remote;
  }

  showSuccessToast(name + ' deleted', (table ? 'Table ' + table + ' · ' : '') + '₹' + Number(order.amount).toFixed(2) + ' removed');
  return saved.catch(function(error) {
    console.error('Could not delete order:', error);
    if (!orderQueue.some(function(o) { return o.id === order.id || (order.serverId && o.serverId === order.serverId); })) orderQueue.push(order);
    persistPendingManualOrders();
    renderQueue();
    showErrorToast(name + ' was not deleted', 'It is back in the queue. ' + (error.message || 'Check the connection and shop sign-in, then try again.'));
  });
}

/** Tells the waiter app and other billing devices, clears the Live Map entry, then removes the order. */
function deleteQrOrderRemote(order, table) {
  if (!ordersRef || !order.serverId) return Promise.resolve();
  var db = firebase.database();
  return db.ref('orderStatus/' + order.serverId).update({
    status: 'deleted',
    deletedAt: firebase.database.ServerValue.TIMESTAMP
  }).then(function() {
    return ordersRef.child(order.serverId).remove();
  }).then(function() {
    var live = {};
    live['progress/' + order.serverId] = null;
    // The table stays busy when it still has its real order
    var stillBusy = orderQueue.some(function(o) { return !o.payMethod && queueOrderTable(o) === table; });
    if (/^[1-8]$/.test(table) && !stillBusy) live['tables/' + table + '/occupied'] = false;
    db.ref('liveMap').update(live).catch(function(error) { console.error('Could not update the Live Map:', error); });
  });
}

/** An unbilled order was removed from Firebase: drop it here too if it was deleted, not billed. */
function dropOrderDeletedElsewhere(orderId) {
  var waiting = function(o) { return o.serverId === orderId && !o.billNo && activeQrOrderId !== orderId; };
  if (!orderQueue.some(waiting)) return;
  firebase.database().ref('orderStatus/' + orderId).once('value').then(function(snapshot) {
    if ((snapshot.val() || {}).status !== 'deleted') return;
    orderQueue = orderQueue.filter(function(o) { return !waiting(o); });
    renderQueue();
  }).catch(handleOrderSyncError);
}

/* ===== ADD MORE ITEMS TO A BILL IN THE QUEUE ===== */
var addOnOrderId = null;

function getAddOnOrder() {
  return addOnOrderId ? orderQueue.find(function(o) { return o.id === addOnOrderId; }) : null;
}

// Tells the waiter app the table has paid, so it frees the table and clears its bill number.
function markQrOrderPaid(order, method) {
  if (!order || order.source !== 'qr' || !order.serverId) return;
  if (!(window.firebaseConfig && typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length)) return;
  firebase.database().ref('orderStatus/' + order.serverId).update({
    paid: true,
    payMethod: method === 'gpay' ? 'gpay' : 'cash',
    paidAt: firebase.database.ServerValue.TIMESTAMP
  }).catch(function(error) { console.error('Could not mark QR order paid in Firebase:', error); });
}

/** History record id of a queued bill: "DD-MM-YYYY_billNo". */
function queueOrderRecordId(order) {
  if (!order || order.billNo == null || !window.BillHistory) return '';
  var billDate = order.billDate ||
    window.BillHistory._formatDate(new Date(Number(order.printedAt || order.placedAt) || Date.now()));
  return billDate + '_' + order.billNo;
}

// Bill History shows whether the bill was paid by Cash or GPay
function savePayMethodToHistory(order, method) {
  var recordId = queueOrderRecordId(order);
  if (!recordId || !window.BillHistory.setPayMethod) return;
  window.BillHistory.setPayMethod(recordId, method === 'gpay' ? 'gpay' : 'cash').catch(function(error) {
    console.error('Could not save payment method to history:', error);
    showWarningToast('Payment not in history', 'Bill #' + order.billNo + ' was closed, but Cash / GPay was not saved to Bill History.');
  });
}

// One tap: record the payment and close the order
function payOrder(id, method) {
  var order = orderQueue.find(function(o) { return o.id === id; });
  if (!order) return;
  if (addOnOrderId === id) {
    if (billItems.length) {
      showWarningToast('Items not sent yet', 'Send the added items to the kitchen or cancel them first.');
      return;
    }
    cancelAddToOrder();
  }
  if (editOrderId === id) closeEditOrder();
  order.payMethod = method;
  persistPendingManualOrders();
  markQrOrderPaid(order, method);
  savePayMethodToHistory(order, method);
  completeOrder(id);
  showSuccessToast('Paid by ' + (method === 'gpay' ? 'GPay' : 'Cash'),
    (order.billNo ? 'Bill #' + order.billNo : 'Table ' + order.table) + ' · ₹' + Number(order.amount).toFixed(2));
}

function startAddToOrder(id) {
  var order = orderQueue.find(function(o) { return o.id === id; });
  if (!order || !order.billNo) return;
  if (addOnOrderId === id) { cancelAddToOrder(); return; }
  if (billItems.length && !addOnOrderId) {
    showWarningToast('Current bill not empty', 'Print or clear the current bill before adding to Bill #' + order.billNo + '.');
    return;
  }
  if (billItems.length && addOnOrderId && !confirm('Discard the items being added and switch to Bill #' + order.billNo + '?')) return;
  billItems = [];
  addOnOrderId = id;
  renderBill();
  renderQueue();
}

function cancelAddToOrder() {
  if (billItems.length && !confirm('Discard the items you were adding?')) return;
  addOnOrderId = null;
  billItems = [];
  renderBill();
  renderQueue();
}

/* ===== EDIT A BILL IN THE QUEUE ===== */
// The cashier adds items, changes quantities, types and options, or removes items,
// on a bill waiting for Cash / GPay.
var editOrderId = null;
var editOrderItems = [];
var editOrderStartLength = 0;

function startEditOrder(id) {
  var order = orderQueue.find(function(o) { return o.id === id; });
  if (!order || !order.billNo) return;
  if (addOnOrderId === id) {
    showWarningToast('Finish adding first', 'Send or cancel the items being added to Bill #' + order.billNo + ', then edit it.');
    return;
  }
  editOrderId = id;
  editOrderItems = (order.items || []).map(function(it, i) { return Object.assign({}, it, { editFrom: i }); });
  editOrderStartLength = editOrderItems.length;
  toggleEditAdd(false);
  renderEditOrder();
  document.getElementById('editOrderOverlay').classList.add('show');
}

/** Opens or closes the menu inside the edit window. */
function toggleEditAdd(open) {
  var panel = document.getElementById('editAddPanel');
  var button = document.getElementById('editAddToggle');
  if (!panel || !button) return;
  if (open === undefined) open = panel.hidden;
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Close menu' : '+ Add items';
  if (!open) return;
  var search = document.getElementById('editAddSearch');
  search.value = '';
  renderEditAddMenu();
  button.scrollIntoView({ block: 'start' });
  // On phones the keyboard would cover the list
  if (!window.matchMedia('(pointer: coarse)').matches) search.focus();
}

function renderEditAddMenu() {
  var q = document.getElementById('editAddSearch').value.trim().toLowerCase();
  var cats = [], byCat = {};
  menuItems.forEach(function(item) {
    if (q && (item.name + ' ' + item.cat).toLowerCase().indexOf(q) === -1) return;
    if (!byCat[item.cat]) { byCat[item.cat] = []; cats.push(item.cat); }
    byCat[item.cat].push(item);
  });
  document.getElementById('editAddMenu').innerHTML = cats.map(function(cat) {
    return '<div class="edit-add-cat">' + escMenu(cat) + '</div>' + byCat[cat].map(function(item) {
      var out = isMenuItemOutOfStock(item);
      return '<button type="button" class="edit-add-item" onclick="addEditOrderItem(' + Number(item.id) + ')"' + (out ? ' disabled' : '') + '>' +
        '<span>' + escMenu(item.emoji || '') + ' ' + escMenu(item.name) + '</span>' +
        '<span class="edit-add-price">' + (out ? 'Out of stock' : '&#x20B9;' + escMenu(item.price)) + '</span></button>';
    }).join('');
  }).join('') || '<div class="empty-bill">No items match.</div>';
}

/** Picks the options in the usual popup, then puts the item on the bill being edited. */
function addEditOrderItem(menuId) {
  var items = editOrderItems, index = items.length;
  openModal(menuId, { items: items, index: index, adding: true, onSave: function() {
    items[index].isNew = true;
    renderEditOrder();
    var list = document.getElementById('editOrderList');
    list.scrollTop = list.scrollHeight;
  } });
}

function getEditOrder() {
  return editOrderId ? orderQueue.find(function(o) { return o.id === editOrderId; }) : null;
}

function renderEditOrder() {
  var order = getEditOrder();
  var list = document.getElementById('editOrderList');
  if (!order || !list) { closeEditOrder(); return; }
  document.getElementById('editOrderTitle').textContent = 'Edit Bill #' + order.billNo +
    (queueOrderTable(order) ? ' · Table ' + queueOrderTable(order) : '');
  var total = editOrderItems.reduce(function(s, i) { return s + Number(i.total); }, 0);
  document.getElementById('editOrderTotal').innerHTML = 'Total &#x20B9;' + total.toFixed(2) +
    (Math.abs(total - Number(order.amount)) > 0.001 ? ' <span class="edit-order-was">was &#x20B9;' + Number(order.amount).toFixed(2) + '</span>' : '');

  // Selected when every item it changes has that type; a mix shows neither
  var typeTargets = editOrderTypeTargets();
  var typeLabel = document.getElementById('editOrderTypeLabel');
  if (typeLabel) typeLabel.textContent = typeTargets === editOrderItems ? 'Whole bill' : 'New items only';
  var billType = orderTypeOf(typeTargets.map(function(it) { return { orderType: it.orderType || 'Dine In' }; }));
  document.querySelectorAll('#editOrderType .toggle-btn').forEach(function(btn) {
    btn.classList.toggle('selected', btn.dataset.val === billType);
    btn.setAttribute('aria-pressed', String(btn.dataset.val === billType));
  });

  if (!editOrderItems.length) {
    list.innerHTML = '<div class="empty-bill">All items removed. Cancel to keep the bill as it was.</div>';
    return;
  }
  list.innerHTML = editOrderItems.map(function(item, idx) {
    var parts = billItemSpecParts(item);
    var away = item.orderType === 'Take Away';
    var typeButton = function(type, label, on) {
      return '<button type="button" aria-pressed="' + on + '" onclick="setEditItemType(' + idx + ', \'' + type + '\')">' + label + '</button>';
    };
    return '<div class="bill-item">' +
      '<div class="bill-item-info">' +
        '<div class="bill-item-name">' + escMenu(item.emoji || '') + ' ' + escMenu(item.name) + (item.isNew ? ' <span class="edit-new-tag">New</span>' : '') + '</div>' +
        (parts.length ? '<div class="bill-item-spec">' + parts.map(escMenu).join(' &middot; ') + '</div>' : '') +
        '<div class="edit-item-type" role="group" aria-label="' + escMenu(item.name) + '">' +
          typeButton('Dine In', 'Dine in', !away) +
          typeButton('Take Away', 'Take away', away) +
        '</div>' +
      '</div>' +
      '<div class="bill-item-qty-price">' +
        '<div class="qty-stepper">' +
          '<button type="button" onclick="changeEditOrderQty(' + idx + ', -1)"' + (item.qty <= 1 ? ' disabled' : '') + ' aria-label="Decrease">&minus;</button>' +
          '<span class="qty-val">' + escMenu(item.qty) + '</span>' +
          '<button type="button" onclick="changeEditOrderQty(' + idx + ', 1)" aria-label="Increase">+</button>' +
        '</div>' +
        '<div class="bill-item-total">&#x20B9;' + Number(item.total).toFixed(2) + '</div>' +
      '</div>' +
      '<div class="bill-item-btns">' +
        '<button class="bill-item-edit" onclick="editEditOrderItem(' + idx + ')" title="Change type or options">&#x270E;</button>' +
        '<button class="bill-item-del" onclick="removeEditOrderItem(' + idx + ')" title="Remove item">&#x2715;</button>' +
      '</div>' +
    '</div>';
  }).join('');
}

/**
 * A bill line changed to Dine In or Take Away. The take away charge is added or taken off
 * per unit; everything else, including the price it was sold at, stays the same.
 */
function lineWithOrderType(line, type) {
  if ((line.orderType || 'Dine In') === type) return line;
  var out = Object.assign({}, line, { orderType: type });
  var extra = takeAwayExtraFor(findMenuItemForLine(line) || line, type);
  out.price = Number(line.price) - (Number(line.takeAwayExtra) || 0) + extra;
  out.total = out.price * (Number(line.qty) || 1);
  if (extra) out.takeAwayExtra = extra;
  else delete out.takeAwayExtra;
  // QR order names carry their choices: "Tea (Less Sugar, Take Away)"
  if (type === 'Dine In') {
    out.name = String(line.name).replace(/,\s*Take Away(?=[,)])/i, '').replace(/\(Take Away,\s*/i, '(').replace(/\s*\(Take Away\)/i, '');
  }
  return out;
}

/** Items the top Dine in / Take away buttons change: only the new ones once something was added, else the whole bill. */
function editOrderTypeTargets() {
  var added = editOrderItems.filter(function(it) { return it.isNew; });
  return added.length ? added : editOrderItems;
}

/** Dine in / Take away buttons at the top of the edit window. */
function setEditOrderType(type) {
  var targets = editOrderTypeTargets();
  editOrderItems = editOrderItems.map(function(it) { return targets.indexOf(it) === -1 ? it : lineWithOrderType(it, type); });
  renderEditOrder();
}

/** Dine in / Take away switch on one item. */
function setEditItemType(idx, type) {
  if (!editOrderItems[idx]) return;
  editOrderItems[idx] = lineWithOrderType(editOrderItems[idx], type);
  renderEditOrder();
}

function changeEditOrderQty(idx, delta) {
  var item = editOrderItems[idx];
  if (!item) return;
  item.qty = Math.max(1, (Number(item.qty) || 1) + delta);
  item.total = Number(item.price) * item.qty;
  renderEditOrder();
}

function removeEditOrderItem(idx) {
  editOrderItems.splice(idx, 1);
  renderEditOrder();
}

function editEditOrderItem(idx) {
  editLineInModal(editOrderItems, idx, renderEditOrder);
}

function closeEditOrder() {
  var overlay = document.getElementById('editOrderOverlay');
  if (overlay) overlay.classList.remove('show');
  editOrderId = null;
  editOrderItems = [];
}

/** What changed on a bill line, for the kitchen: '' when nothing the kitchen cares about did. */
function editNoteFor(was, now) {
  if (!was) return 'NEW';
  var notes = [];
  if (Number(was.qty) !== Number(now.qty)) notes.push('QTY WAS ' + was.qty);
  if ((was.orderType || 'Dine In') !== (now.orderType || 'Dine In')) notes.push('NOW ' + String(now.orderType || 'Dine In').toUpperCase());
  var kitchenName = function(it) { return it.baseName || it.name; };
  if (kitchenName(was) !== kitchenName(now)) notes.push('WAS ' + kitchenName(was));
  if (['ice', 'sugar', 'size', 'note'].some(function(k) { return (was[k] || '') !== (now[k] || ''); })) notes.push('OPTIONS CHANGED');
  return notes.join(' | ');
}

/**
 * Kitchen ticket for an edited bill: EDITED at the top, then the whole order with the new,
 * changed and removed items highlighted.
 */
function editKitchenTicket(order, before, edited, items) {
  var stillThere = {};
  var printed = items.map(function(it, i) {
    var line = edited[i];
    if (!line) return it; // added by a waiter meanwhile: it has its own ticket
    if (line.editFrom != null) stillThere[line.editFrom] = true;
    var note = editNoteFor(line.editFrom != null ? before[line.editFrom] : null, it);
    return note ? Object.assign({}, it, { editNote: note }) : it;
  });
  before.forEach(function(it, i) {
    // No order type: a removed item must not change Dine In / Take Away at the bottom
    if (!stillThere[i]) printed.push(Object.assign({}, it, { editNote: 'REMOVED - DO NOT MAKE', orderType: '' }));
  });
  var total = items.reduce(function(s, i) { return s + Number(i.total); }, 0);
  return {
    billNo: order.billNo,
    edited: true,
    customerName: order.source === 'qr' ? 'Table ' + order.table : (order.customer || ''),
    table: queueOrderTable(order),
    items: printed,
    subtotal: total,
    grandTotal: total,
    date: new Date()
  };
}

/** Prints an edited bill's ticket. The bill is already saved, so a printer problem only shows a Retry. */
function printEditTicket(ticket) {
  var label = 'Bill #' + ticket.billNo;
  if (!getPrintersStatus().printer2.configured) {
    showErrorToast('Saved, but not printed', label + ': the kitchen printer (Printer 2) is not set up.', [
      { label: 'Configure Printers', onClick: function() { showPrinterConfig(); }, primary: true }]);
    return Promise.resolve(false);
  }
  return printToUnifiedPrinter('printer2', generateKitchenTicket(ticket)).then(function() {
    showSuccessToast('Printed in kitchen', label);
    return true;
  }).catch(function(error) {
    console.error('Edited bill did not print:', error);
    showErrorToast('Saved, but not printed in kitchen', label + ': ' + (error.message || 'the printer did not answer.'), [
      { label: 'Print again', onClick: function() { printEditTicket(ticket); }, primary: true }]);
    return false;
  });
}

/** Saves the edited bill first. Printing comes after, so a printer can never block the save. */
function saveEditOrder(print) {
  var order = getEditOrder();
  if (!order) { closeEditOrder(); return; }
  if (!editOrderItems.length) {
    showWarningToast('Bill is empty', 'Keep at least one item on Bill #' + order.billNo + ', or press Cancel.');
    return;
  }
  var before = (order.items || []).slice(0, editOrderStartLength);
  // A waiter may have added items while this was open: keep them
  var items = editOrderItems.map(snapshotBillItem).concat((order.items || []).slice(editOrderStartLength));
  var total = items.reduce(function(s, i) { return s + Number(i.total); }, 0);
  var ticket = print ? editKitchenTicket(order, before, editOrderItems, items) : null;

  order.items = items;
  order.amount = total;
  persistPendingManualOrders();

  var recordId = queueOrderRecordId(order);
  if (recordId && window.BillHistory.replaceBillItems) {
    window.BillHistory.replaceBillItems(recordId, items).catch(function(error) {
      console.error('Could not update bill history:', error);
      showWarningToast('History not updated', 'Bill #' + order.billNo + ' was changed in the queue but not in Bill History.');
    });
  }

  closeEditOrder();
  renderQueue();
  showSuccessToast('Bill saved', 'Bill #' + order.billNo + ' is now ₹' + total.toFixed(2) + (print ? '. Sending to kitchen…' : ''));
  if (ticket) return printEditTicket(ticket);
}

var editOrderOverlayEl = document.getElementById('editOrderOverlay');
if (editOrderOverlayEl) editOrderOverlayEl.addEventListener('click', function(e) {
  if (e.target === editOrderOverlayEl) closeEditOrder();
});

function updateAddOnBanner() {
  var banner = document.getElementById('addOnBanner');
  var panel = document.querySelector('.bill-panel');
  var order = getAddOnOrder();
  if (addOnOrderId && !order) addOnOrderId = null; // order was closed meanwhile
  if (panel) panel.classList.toggle('is-addon', !!order);
  updateBillOptionLabels(!!order);
  if (!banner) return;
  if (!order) { banner.hidden = true; banner.innerHTML = ''; return; }
  var adding = billItems.reduce(function(s, i) { return s + i.total; }, 0);
  banner.hidden = false;
  banner.innerHTML =
    '<div class="addon-text">' +
      '<span class="addon-label">Adding to</span>' +
      '<strong>Bill #' + escapeQueueText(order.billNo) + '</strong>' +
      '<span class="addon-sub">Current ₹' + Number(order.amount).toFixed(2) +
        (adding ? ' → New ₹' + (Number(order.amount) + adding).toFixed(2) : '') + '</span>' +
    '</div>' +
    '<button type="button" class="addon-cancel" onclick="cancelAddToOrder()">Cancel</button>';
}

// The three option buttons are relabelled while adding items to a bill in the queue
function updateBillOptionLabels(adding) {
  var labels = adding
    ? { optCustomerBtn: ['Counter bill', 'Add the items and print the updated full bill on the counter printer (Printer 1)'],
        optKitchenBtn:  ['Kitchen bill', 'Add the items and send only the new items to the kitchen printer (Printer 2)'],
        optSaveBtn:     ['Save without printing', 'Add the items to the bill without printing anything'] }
    : { optCustomerBtn: ['Customer bill', 'Print only the customer bill (Printer 1)'],
        optKitchenBtn:  ['Kitchen ticket', 'Print only the kitchen ticket (Printer 2)'],
        optSaveBtn:     ['Save without printing', 'Customer ate without asking for a bill: save the sale to history without printing'] };
  Object.keys(labels).forEach(function(id) {
    var btn = document.getElementById(id);
    if (!btn) return;
    // Fold buttons keep their icon: only the label span changes
    var textEl = btn.querySelector('.fs-text') || btn;
    if (textEl.textContent === labels[id][0]) return;
    textEl.textContent = labels[id][0];
    btn.title = labels[id][1];
  });
}

// Kept for older callers: kitchen ticket, or no print when skipPrint is true
function sendAddOnToKitchen(skipPrint) {
  return addItemsToOrder(skipPrint ? 'save' : 'kitchen');
}

/**
 * Adds the items on the bill panel to the bill being added to.
 *   'kitchen' : new items only go to the kitchen printer (Printer 2)
 *   'counter' : the updated full bill prints on the counter printer (Printer 1)
 *   'save'    : items are added with no printing
 */
async function addItemsToOrder(mode) {
  mode = mode || 'kitchen';
  var order = getAddOnOrder();
  if (!order) { addOnOrderId = null; renderBill(); return; }
  if (!billItems.length) { showWarningToast('Nothing to add', 'Tap menu items to add them to Bill #' + order.billNo); return; }

  var amendmentId = 'counter-' + Date.now();
  var additions = collectBillData().items.map(function(it) {
    return Object.assign({}, it, { amendmentId: amendmentId });
  });
  var addTotal = additions.reduce(function(s, i) { return s + i.total; }, 0);

  var customerLabel = order.source === 'qr' ? 'Table ' + order.table : (order.customer || '');

  if (mode === 'counter') {
    var counterStatus = getPrintersStatus();
    var counterRetry = [
      { label: 'Retry', onClick: function() { addItemsToOrder('counter'); }, primary: true },
      { label: 'Add without printing', onClick: function() { addItemsToOrder('save'); }, primary: false }
    ];
    if (!counterStatus.printer1.configured) {
      showErrorToast('Counter printer not configured', 'Configure Printer 1 to print the counter bill.', counterRetry);
      return;
    }
    var fullItems = (order.items || []).concat(additions);
    var fullTotal = Number(order.amount) + addTotal;
    try {
      setPrintLoading(true, 'Printing updated counter bill...');
      await printToUnifiedPrinter('printer1', generateCustomerReceipt({
        billNo: order.billNo,
        customerName: customerLabel,
        table: queueOrderTable(order),
        addOn: true,
        items: fullItems,
        subtotal: fullTotal,
        grandTotal: fullTotal,
        date: new Date()
      }));
      setPrintLoading(false);
    } catch (error) {
      setPrintLoading(false);
      console.error('Add-on counter print failed:', error);
      showErrorToast('Counter bill failed', error.message || 'Could not print the counter bill.', counterRetry);
      return;
    }
  }

  if (mode === 'kitchen') {
    var status = getPrintersStatus();
    var retryActions = [
      { label: 'Retry', onClick: function() { addItemsToOrder('kitchen'); }, primary: true },
      { label: 'Add without printing', onClick: function() { addItemsToOrder('save'); }, primary: false }
    ];
    if (!status.printer2.configured) {
      showErrorToast('Kitchen printer not configured', 'Configure Printer 2 to send the added items to the kitchen.', retryActions);
      return;
    }
    try {
      setPrintLoading(true, 'Sending added items to kitchen...');
      await printToUnifiedPrinter('printer2', generateKitchenTicket({
        billNo: order.billNo + ' ADD-ON',
        customerName: customerLabel,
        table: queueOrderTable(order),
        addOn: true,
        items: additions,
        subtotal: addTotal,
        grandTotal: addTotal,
        date: new Date()
      }));
      setPrintLoading(false);
    } catch (error) {
      setPrintLoading(false);
      console.error('Add-on kitchen print failed:', error);
      showErrorToast('Kitchen print failed', error.message || 'Could not print the added items.', retryActions);
      return;
    }
  }

  order.items = (order.items || []).concat(additions);
  order.amount = Number(order.amount) + addTotal;
  persistPendingManualOrders();

  if (window.BillHistory && window.BillHistory.appendBillItems) {
    var billDate = order.billDate || window.BillHistory._formatDate(new Date(Number(order.printedAt || order.placedAt) || Date.now()));
    window.BillHistory.appendBillItems(billDate + '_' + order.billNo, amendmentId, additions)
      .catch(function(error) {
        console.error('Could not update bill history:', error);
        showWarningToast('History not updated', 'Bill #' + order.billNo + ' was updated in the queue but not in Bill History.');
      });
  }

  addOnOrderId = null;
  billItems = [];
  renderBill();
  renderQueue();
  var doneTitle = mode === 'kitchen' ? 'Sent to kitchen' : (mode === 'counter' ? 'Counter bill printed' : 'Bill saved (no print)');
  showSuccessToast(doneTitle, 'Bill #' + order.billNo + ' is now ₹' + order.amount.toFixed(2));
}

/* ===== REPORTS ===== */
var rptMode = 'day';
var RPT_COLORS = [
  '#D9AA45', // metallic gold
  '#F5D27A', // champagne highlight
  '#B87828', // antique gold
  '#E5E0D2', // champagne neutral
  '#FFFFFF', // white for contrast
  '#D9AA45', '#F5D27A', '#B87828', '#8F641D', '#DFAF7A',
  '#C76B5E', '#C8B98F', '#F7E9D8', '#A88A50', '#6F5425'
];

function setRptMode(mode) {
  rptMode = mode;
  document.getElementById('rptBtnDay').classList.toggle('active', mode === 'day');
  document.getElementById('rptBtnMonth').classList.toggle('active', mode === 'month');
  var allBtn = document.getElementById('rptBtnAll');
  if (allBtn) allBtn.classList.toggle('active', mode === 'all');
  document.getElementById('rptDatePicker').style.display  = mode === 'day'   ? '' : 'none';
  document.getElementById('rptMonthPicker').style.display = mode === 'month' ? '' : 'none';
  loadReports();
}

function loadReports() {
  if (!window.BillHistory) return;
  var promise;
  if (rptMode === 'all') {
    promise = window.BillHistory.getAllBillRecords();
  } else if (rptMode === 'day') {
    var val = document.getElementById('rptDatePicker').value;
    if (!val) { renderReports([]); return; }
    var parts = val.split('-');
    var dStr = parts[2] + '-' + parts[1] + '-' + parts[0];
    promise = window.BillHistory.getBillRecordsByDateRange(dStr, dStr);
  } else {
    var mval = document.getElementById('rptMonthPicker').value;
    if (!mval) { renderReports([]); return; }
    var mp = mval.split('-');
    var mm = parseInt(mp[1], 10), yyyy = parseInt(mp[0], 10);
    var first = '01-' + mp[1] + '-' + mp[0];
    var lastD = new Date(yyyy, mm, 0);
    var lastStr = String(lastD.getDate()).padStart(2,'0') + '-' + mp[1] + '-' + mp[0];
    promise = window.BillHistory.getBillRecordsByDateRange(first, lastStr);
  }
  promise.then(renderReports).catch(function(e) { console.error('Reports error:', e); });
}

/* Day-by-day totals for the selected period (newest first). Clicking a row opens that day. */
function renderReportDays(records) {
  var body = document.getElementById('rptDaysBody');
  if (!body) return;
  var days = {};
  records.forEach(function(r) {
    var d = days[r.date] || (days[r.date] = { date: r.date, bills: 0, items: 0, revenue: 0, cash: 0, gpay: 0 });
    var amt = Number(r.amount) || 0;
    d.bills += 1;
    d.revenue += amt;
    if (r.payMethod === 'cash') d.cash += amt;
    else if (r.payMethod === 'gpay') d.gpay += amt;
    (r.items || []).forEach(function(it) { d.items += (it.qty || 1); });
  });
  var list = Object.values(days).sort(function(a, b) {
    return window.BillHistory._dateKey(b.date) - window.BillHistory._dateKey(a.date);
  });
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="7" class="hist-empty">No bills saved on this device for this period.</td></tr>';
    return;
  }
  body.innerHTML = list.map(function(d) {
    var p = d.date.split('-'); // DD-MM-YYYY
    return '<tr><td>' + d.date + '</td><td>' + d.bills + '</td><td>' + d.items + '</td>' +
      '<td class="hist-pay-cash">₹' + d.cash.toFixed(2) + '</td>' +
      '<td class="hist-pay-gpay">₹' + d.gpay.toFixed(2) + '</td>' +
      '<td class="hist-amount">₹' + d.revenue.toFixed(2) + '</td>' +
      '<td><button type="button" class="ap-small-btn" onclick="openReportDay(\'' + p[2] + '-' + p[1] + '-' + p[0] + '\')">View day</button></td></tr>';
  }).join('');
}

function openReportDay(isoDate) {
  document.getElementById('rptDatePicker').value = isoDate;
  setRptMode('day');
}

/** Money received by Cash and by GPay for the selected day, month or all days. */
function rptPaymentTotals(records) {
  var t = { cash: 0, gpay: 0, none: 0, cashBills: 0, gpayBills: 0, noneBills: 0 };
  records.forEach(function(r) {
    var amt = Number(r.amount) || 0;
    if (r.payMethod === 'cash') { t.cash += amt; t.cashBills += 1; }
    else if (r.payMethod === 'gpay') { t.gpay += amt; t.gpayBills += 1; }
    else { t.none += amt; t.noneBills += 1; }
  });
  return t;
}

function renderPayments(records) {
  var el = document.getElementById('rptPayments');
  if (!el) return;
  var t = rptPaymentTotals(records);
  var total = t.cash + t.gpay + t.none;
  if (!records.length || total <= 0) {
    el.innerHTML = '<div class="rpt-empty">No payments for this period</div>';
    return;
  }
  var bills = function(n) { return n + ' bill' + (n === 1 ? '' : 's'); };
  var pct = function(v) { return Math.round(v / total * 100); };
  var rows = [
    { label: '💵 Cash', value: t.cash, valueText: rptMoney(t.cash), sub: pct(t.cash) + '% · ' + bills(t.cashBills),
      tip: 'Cash: ' + rptMoney(t.cash) + ' from ' + bills(t.cashBills) },
    { label: '📱 GPay', value: t.gpay, valueText: rptMoney(t.gpay), sub: pct(t.gpay) + '% · ' + bills(t.gpayBills),
      tip: 'GPay: ' + rptMoney(t.gpay) + ' from ' + bills(t.gpayBills) }
  ];
  if (t.noneBills) {
    rows.push({ label: 'Not recorded', value: t.none, valueText: rptMoney(t.none), sub: bills(t.noneBills), muted: true,
      tip: 'Bills with no Cash / GPay saved (not paid yet, or billed before payment was recorded)' });
  }
  el.innerHTML = rptRows(rows, Math.max(t.cash, t.gpay, t.none));
}

function renderReports(records) {
  renderReportDays(records);
  renderPayments(records);
  // Aggregate item quantities and revenue
  var itemMap = {};
  records.forEach(function(r) {
    if (!r.items) return;
    r.items.forEach(function(it) {
      var key = it.name;
      if (!itemMap[key]) itemMap[key] = { name: it.name, emoji: it.emoji || '', qty: 0, revenue: 0 };
      itemMap[key].qty     += (it.qty || 1);
      itemMap[key].revenue += (it.total || 0);
    });
  });

  var items = Object.values(itemMap).sort(function(a,b) { return b.qty - a.qty; });
  var totalQty     = items.reduce(function(s,i){ return s + i.qty; }, 0);
  var totalRevenue = items.reduce(function(s,i){ return s + i.revenue; }, 0);
  var totalBills   = records.length;

  // Stats row
  var statsEl = document.getElementById('rptStats');
  if (items.length === 0) {
    statsEl.innerHTML = '';
    if (document.getElementById('rptTopItems')) {
      ['rptTopItems', 'rptCategories', 'rptTrend'].forEach(function(id) {
        document.getElementById(id).innerHTML = '<div class="rpt-empty">No sales for this period</div>';
      });
      var note = document.getElementById('rptTrendNote'); if (note) note.textContent = '';
      return;
    }
    document.getElementById('rptPieLegend').innerHTML = '';
    clearCanvas('rptPieCanvas');
    clearCanvas('rptBarCanvas');
    drawEmpty('rptPieCanvas', 'No data for selected period');
    drawEmpty('rptBarCanvas', 'No data for selected period');
    return;
  }
  var pay = rptPaymentTotals(records);
  statsEl.innerHTML =
    stat(rptMoney(totalRevenue), 'Total Revenue') +
    stat(rptMoney(pay.cash), 'Cash') +
    stat(rptMoney(pay.gpay), 'GPay') +
    stat(totalBills, 'Bills') +
    stat(totalQty, 'Items Sold') +
    stat(items.length, 'Unique Items') +
    stat(rptMoney(totalBills ? totalRevenue / totalBills : 0), 'Avg Bill');

  // The reports page uses clean HTML charts; the older pie/bar canvases are kept for index.legacy.html.
  if (document.getElementById('rptTopItems')) {
    renderTopItems(items, totalQty);
    renderCategories(items, totalRevenue);
    renderTrend(records);
  } else {
    drawPie(items, totalQty);
    drawBar(items);
  }
}

/* ===== REPORT CHARTS (HTML, one gold hue, sharp at any size) ===== */
var RPT_TOP_N = 10;

function rptMoney(n) {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

/** Horizontal bar rows: label, bar scaled to the largest value, value text. */
function rptRows(rows, max) {
  return rows.map(function(r) {
    var pct = max > 0 ? Math.min(100, Math.max(1.5, (r.value / max) * 100)) : 0;
    return '<div class="rpt-row' + (r.muted ? ' is-muted' : '') + '" title="' + escMenu(r.tip) + '">' +
      '<div class="rpt-row-label">' + r.label + '</div>' +
      '<div class="rpt-row-track"><div class="rpt-row-bar" style="width:' + pct.toFixed(1) + '%"></div></div>' +
      '<div class="rpt-row-val">' + r.valueText + (r.sub ? '<small>' + r.sub + '</small>' : '') + '</div>' +
    '</div>';
  }).join('');
}

function renderTopItems(items, totalQty) {
  var el = document.getElementById('rptTopItems');
  if (!el) return;
  var top = items.slice(0, RPT_TOP_N);
  var rest = items.slice(RPT_TOP_N);
  var rows = top.map(function(it, i) {
    return {
      label: '<span class="rpt-rank">' + (i + 1) + '</span>' + escMenu(it.emoji) + ' ' + escMenu(it.name),
      value: it.qty, valueText: escMenu(it.qty), sub: rptMoney(it.revenue),
      tip: it.name + ': ' + it.qty + ' sold, ' + rptMoney(it.revenue) + ' (' + Math.round(it.qty / totalQty * 100) + '% of items)'
    };
  });
  if (rest.length) {
    var rq = rest.reduce(function(s, i) { return s + i.qty; }, 0);
    var rr = rest.reduce(function(s, i) { return s + i.revenue; }, 0);
    rows.push({ label: '<span class="rpt-rank"></span>' + rest.length + ' other items', value: rq, valueText: rq,
      sub: rptMoney(rr), tip: rest.length + ' other items: ' + rq + ' sold, ' + rptMoney(rr), muted: true });
  }
  // Scale to the top items; the "other items" row is a sum, so it may fill its bar
  var max = Math.max.apply(null, rows.filter(function(r) { return !r.muted; }).map(function(r) { return r.value; }));
  el.innerHTML = rptRows(rows, max);
}

/** Menu category of a sold item; names may carry a spec suffix such as "(Large)". */
function rptCategoryOf(name) {
  var full = String(name || '').trim().toLowerCase();
  var base = full.replace(/\s*\([^)]*\)\s*$/, '').trim();
  var list = (typeof menuItems !== 'undefined' && menuItems.length) ? menuItems : (window.BFS_MENU || []);
  var find = function(n) { return list.find(function(m) { return String(m.name).trim().toLowerCase() === n; }); };
  var hit = find(full) || find(base);
  return hit && hit.cat ? hit.cat : 'Other';
}

function renderCategories(items, totalRevenue) {
  var el = document.getElementById('rptCategories');
  if (!el) return;
  var cats = {};
  items.forEach(function(it) {
    var c = rptCategoryOf(it.name);
    var row = cats[c] || (cats[c] = { name: c, revenue: 0, qty: 0 });
    row.revenue += it.revenue;
    row.qty += it.qty;
  });
  var list = Object.values(cats).sort(function(a, b) { return b.revenue - a.revenue; });
  var max = list.length ? list[0].revenue : 0;
  el.innerHTML = rptRows(list.map(function(c) {
    var share = totalRevenue > 0 ? Math.round(c.revenue / totalRevenue * 100) : 0;
    return {
      label: escMenu(c.name), value: c.revenue, valueText: share + '%', sub: rptMoney(c.revenue),
      tip: c.name + ': ' + rptMoney(c.revenue) + ' (' + share + '%), ' + c.qty + ' items'
    };
  }), max);
}

/** Vertical bars over time: by hour for one day, by day for a month or all days. */
function renderTrend(records) {
  var el = document.getElementById('rptTrend');
  if (!el) return;
  var titleEl = document.getElementById('rptTrendTitle');
  var noteEl = document.getElementById('rptTrendNote');
  var buckets = [];
  if (rptMode === 'day') {
    var byHour = {};
    records.forEach(function(r) {
      var h = parseInt(String(r.time || '').split(':')[0], 10);
      if (isNaN(h)) return;
      var b = byHour[h] || (byHour[h] = { revenue: 0, bills: 0 });
      b.revenue += Number(r.amount) || 0; b.bills += 1;
    });
    var hours = Object.keys(byHour).map(Number);
    var from = hours.length ? Math.min.apply(null, hours) : 8;
    var to = hours.length ? Math.max.apply(null, hours) : 22;
    for (var h = from; h <= to; h++) {
      var v = byHour[h] || { revenue: 0, bills: 0 };
      var h12 = (h % 12) || 12;
      buckets.push({ label: h12 + (h < 12 ? 'a' : 'p'), revenue: v.revenue, bills: v.bills,
        tip: h12 + ':00 ' + (h < 12 ? 'AM' : 'PM') + ', ' + rptMoney(v.revenue) + ', ' + v.bills + ' bills' });
    }
    if (titleEl) titleEl.textContent = 'Revenue by hour';
  } else {
    var byDay = {};
    records.forEach(function(r) {
      var b = byDay[r.date] || (byDay[r.date] = { date: r.date, revenue: 0, bills: 0 });
      b.revenue += Number(r.amount) || 0; b.bills += 1;
    });
    var days = Object.values(byDay).sort(function(a, b) {
      return window.BillHistory._dateKey(a.date) - window.BillHistory._dateKey(b.date);
    });
    if (rptMode === 'all') days = days.slice(-31);
    buckets = days.map(function(d) {
      var p = d.date.split('-');
      return { label: String(parseInt(p[0], 10)), revenue: d.revenue, bills: d.bills,
        tip: d.date + ', ' + rptMoney(d.revenue) + ', ' + d.bills + ' bills' };
    });
    if (titleEl) titleEl.textContent = rptMode === 'all' ? 'Revenue by day (last 31 days with sales)' : 'Revenue by day';
  }
  var max = Math.max.apply(null, buckets.map(function(b) { return b.revenue; }).concat([0]));
  var best = buckets.reduce(function(a, b) { return !a || b.revenue > a.revenue ? b : a; }, null);
  if (noteEl) noteEl.textContent = best && best.revenue > 0 ? 'Best: ' + best.tip.split(',')[0] + ' · ' + rptMoney(best.revenue) : '';
  // Axis: 0, half and max, rounded to a friendly number
  var step = max > 0 ? Math.pow(10, Math.floor(Math.log10(max))) / 2 : 1;
  var top = max > 0 ? Math.ceil(max / step) * step : 1;
  var every = Math.ceil(buckets.length / 16);   // thin out labels when there are many bars
  el.innerHTML =
    '<div class="rpt-trend-axis"><span>' + rptMoney(top) + '</span><span>' + rptMoney(top / 2) + '</span><span>₹0</span></div>' +
    '<div class="rpt-trend-plot">' +
      '<div class="rpt-trend-grid"><i></i><i></i><i></i></div>' +
      '<div class="rpt-trend-bars">' + buckets.map(function(b, i) {
        var hgt = top > 0 ? (b.revenue / top) * 100 : 0;
        return '<div class="rpt-col' + (b === best && b.revenue > 0 ? ' is-best' : '') + '" title="' + escMenu(b.tip) + '">' +
          '<div class="rpt-col-bar" style="height:' + hgt.toFixed(1) + '%"></div>' +
          '<span class="rpt-col-label">' + (i % every === 0 ? escMenu(b.label) : '') + '</span>' +
        '</div>';
      }).join('') + '</div>' +
    '</div>';
}

function stat(val, lbl) {
  return '<div class="rpt-stat"><div class="rpt-stat-val">' + val + '</div><div class="rpt-stat-lbl">' + lbl + '</div></div>';
}

function clearCanvas(id) {
  var canvas = document.getElementById(id);
  var ctx = canvas.getContext('2d');
  canvas.width = canvas.offsetWidth || 400;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function drawEmpty(id, msg) {
  var canvas = document.getElementById(id);
  canvas.width = canvas.offsetWidth || 400;
  canvas.height = 200;
  var ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c4a882';
  ctx.font = '14px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(msg, canvas.width / 2, canvas.height / 2);
}

function drawPie(items, totalQty) {
  var canvas = document.getElementById('rptPieCanvas');
  canvas.width  = canvas.offsetWidth || 400;
  canvas.height = 300;
  var ctx   = canvas.getContext('2d');
  var cx    = canvas.width / 2;
  var cy    = canvas.height / 2;
  var r     = Math.min(cx, cy) - 20;
  var angle = -Math.PI / 2;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  items.forEach(function(item, i) {
    var slice = (item.qty / totalQty) * 2 * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, angle, angle + slice);
    ctx.closePath();
    ctx.fillStyle = RPT_COLORS[i % RPT_COLORS.length];
    ctx.fill();
    ctx.strokeStyle = '#2e1010';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Label if slice big enough
    if (slice > 0.25) {
      var mid = angle + slice / 2;
      var lx  = cx + (r * 0.65) * Math.cos(mid);
      var ly  = cy + (r * 0.65) * Math.sin(mid);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round((item.qty / totalQty) * 100) + '%', lx, ly);
    }
    angle += slice;
  });

  // Legend
  var legendEl = document.getElementById('rptPieLegend');
  legendEl.innerHTML = items.map(function(item, i) {
    return '<div class="rpt-legend-item">' +
      '<div class="rpt-legend-dot" style="background:' + RPT_COLORS[i % RPT_COLORS.length] + '"></div>' +
      escMenu(item.emoji) + ' ' + escMenu(item.name) + ' (' + escMenu(item.qty) + ')' +
      '</div>';
  }).join('');
}

function drawBar(items) {
  var canvas = document.getElementById('rptBarCanvas');
  canvas.width  = canvas.offsetWidth || 400;
  canvas.height = 300;
  var ctx    = canvas.getContext('2d');
  var pad    = { top: 20, right: 20, bottom: 80, left: 50 };
  var W      = canvas.width  - pad.left - pad.right;
  var H      = canvas.height - pad.top  - pad.bottom;
  var maxQty = Math.max.apply(null, items.map(function(i){ return i.qty; }));
  var barW   = Math.max(8, Math.floor(W / items.length) - 6);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Gridlines
  ctx.strokeStyle = '#5c2a2a';
  ctx.lineWidth = 1;
  for (var g = 0; g <= 4; g++) {
    var gy = pad.top + H - (g / 4) * H;
    ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + W, gy); ctx.stroke();
    ctx.fillStyle = '#c4a882';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(Math.round((g / 4) * maxQty), pad.left - 6, gy);
  }

  // Bars
  items.forEach(function(item, i) {
    var bh  = maxQty > 0 ? (item.qty / maxQty) * H : 0;
    var bx  = pad.left + i * (W / items.length) + (W / items.length - barW) / 2;
    var by  = pad.top + H - bh;
    var col = RPT_COLORS[i % RPT_COLORS.length];

    // Bar fill
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, barW, bh, [4,4,0,0]) : ctx.rect(bx, by, barW, bh);
    ctx.fill();

    // Value on top
    if (bh > 14) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(item.qty, bx + barW / 2, by - 2);
    }

    // X-axis label (emoji + truncated name)
    ctx.fillStyle = '#c4a882';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var label = item.emoji + ' ' + (item.name.length > 8 ? item.name.slice(0,7) + '…' : item.name);
    ctx.save();
    ctx.translate(bx + barW / 2, pad.top + H + 8);
    ctx.rotate(-Math.PI / 5);
    ctx.fillText(label, 0, 0);
    ctx.restore();
  });

  // Y-axis line
  ctx.strokeStyle = '#5c2a2a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top);
  ctx.lineTo(pad.left, pad.top + H);
  ctx.lineTo(pad.left + W, pad.top + H);
  ctx.stroke();
}

/* ===== REPORTS DRAWER ===== */
function openRptDrawer() {
  withAdmin(showRptDrawer);
}

function showRptDrawer() {
  // Reports live on their own page now
  if (!document.getElementById('rptStats')) { location.href = 'reports.html'; return; }
  var d = document.getElementById('rptDrawer');
  var b = document.getElementById('rptBackdrop');
  if (!d) { loadReports(); return; }
  // make elements visible first
  d.style.display = 'flex';
  b.style.display = 'block';
  // force reflow then open
  void d.offsetWidth;
  d.classList.add('open');
  b.classList.add('open');
  setTimeout(loadReports, 80);
}

function closeRptDrawer() {
  var d = document.getElementById('rptDrawer');
  var b = document.getElementById('rptBackdrop');
  if (!d) return;
  d.classList.remove('open');
  b.classList.remove('open');
  // hide after transition completes
  setTimeout(function() { d.style.display = 'none'; b.style.display = 'none'; }, 320);
}

// Init reports default dates
(function initReports() {
  var today = getIndiaDateParts(new Date());
  var yy = today.year;
  var mm = today.month;
  var dd = today.day;
  if (!document.getElementById('rptDatePicker')) return; // not on the reports page
  document.getElementById('rptDatePicker').value  = yy + '-' + mm + '-' + dd;
  document.getElementById('rptMonthPicker').value = yy + '-' + mm;
})();

/* ===== PAGE BOOT: each page opens its own view (billing.html, history.html, ...) ===== */
/** Shows this page's admin view (used on load and after logging in from the sidebar). */
function showPageAdminView() {
  var page = document.body.dataset.page;
  if (!['history', 'reports', 'inventory'].includes(page)) return;
  setAdminControls(true); // unhide first so charts measure their real width
  if (page === 'history') showHistDrawer();
  else if (page === 'reports') setRptMode('all'); // open on every saved day; pick Day/Month to narrow
  else showAdminPanelDrawer();
}

/** Sidebar / notice "Admin Login": stay on this page and open its view. */
function pageAdminLogin() {
  showAdminLogin(['history', 'reports', 'inventory'].includes(document.body.dataset.page) ? showPageAdminView : function () {});
}

(function bootPage() {
  var page = document.body.dataset.page;
  function run() {
    if (page === 'live-map') { openLiveMapPage(); return; }
    // Admin pages: open the view when a valid session exists; otherwise the "admin only" notice stays
    if (['history', 'reports', 'inventory'].includes(page) && window.AdminAuth) {
      AdminAuth.validate().then(function (ok) { if (ok) showPageAdminView(); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else setTimeout(run, 0);
})();

/* Live Map page: boot.js is a module (deferred), so wait for window.BFSLiveMap */
function openLiveMapPage() {
  var tries = 0;
  (function wait() {
    if (window.BFSLiveMap) {
      // Wait for the saved shop sign-in to be restored before opening. ShopAuth shows the
      // sign-in box only if this computer is really signed out.
      if (window.ShopAuth && window.firebaseConfig) ShopAuth.whenShop(function () { window.BFSLiveMap.open(); });
      else window.BFSLiveMap.open();
      return;
    }
    if (++tries < 100) setTimeout(wait, 50);
  })();
}


/* ===== ORDERS QUEUE: click the header to open it big, like a drop-down ===== */
function setQueueExpanded(open) {
  var section = document.querySelector('.oq-section');
  var head = document.getElementById('oqHead');
  var list = document.getElementById('oqList');
  var toggle = document.getElementById('oqToggle');
  if (!section || !head || !list) return;
  if (open === section.classList.contains('oq-expanded')) return;
  if (open) {
    // Hold the queue's normal height so the bill below does not jump up
    section.style.height = section.offsetHeight + 'px';
    placeQueuePanel();
  } else {
    section.style.height = '';
    list.style.top = list.style.left = list.style.width = list.style.maxHeight = '';
  }
  section.classList.toggle('oq-expanded', open);
  if (toggle) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.title = open ? 'Close the orders queue' : 'Open the orders queue';
  }
}

function placeQueuePanel() {
  var head = document.getElementById('oqHead');
  var list = document.getElementById('oqList');
  if (!head || !list) return;
  // A larger panel pinned under the header: wider than the column (it grows to the
  // left over the menu) and tall enough to read, even with only a few orders
  var headRect = head.getBoundingClientRect();
  var rightEdge = headRect.right;
  var width = Math.min(Math.max(headRect.width, 620), rightEdge - 16);
  var top = headRect.bottom + 8;
  list.style.top = top + 'px';
  list.style.left = (rightEdge - width) + 'px';
  list.style.width = width + 'px';
  list.style.maxHeight = (window.innerHeight - top - 16) + 'px';
}

function onQueueHeadClick(event) {
  // The Reconnect / Clear buttons keep their own job
  if (event.target.closest('button') && !event.target.closest('#oqToggle')) return;
  var section = document.querySelector('.oq-section');
  setQueueExpanded(!(section && section.classList.contains('oq-expanded')));
}

document.addEventListener('click', function(event) {
  var section = document.querySelector('.oq-section.oq-expanded');
  if (!section) return;
  // Close when clicking outside, or after choosing "+ Add" so the bill is in view
  if (event.target.closest('.oq-btn-add')) { setQueueExpanded(false); return; }
  // A queue button may re-render the list, detaching the clicked element: that still counts as inside
  if (!document.contains(event.target)) return;
  if (!section.contains(event.target)) setQueueExpanded(false);
});

document.addEventListener('keydown', function(event) {
  if (event.key === 'Escape') setQueueExpanded(false);
});

// Keep the open panel lined up with the header when the window size changes
window.addEventListener('resize', function() {
  if (document.querySelector('.oq-section.oq-expanded')) placeQueuePanel();
});
