// Bill History Storage — BFSBillHistory IndexedDB module
// Exposes API via window.BillHistory

(function () {
  'use strict';

  // --- Internal DB connection cache ---
  let _dbPromise = null;
  const DB_VERSION = 2;
  const STORE_NAME = 'billsV2';

  /**
   * Opens (or creates) the BFSBillHistory IndexedDB database.
   * Caches and reuses the connection across all calls.
   * @returns {Promise<IDBDatabase>}
   */
  function _getDB() {
    if (_dbPromise) return _dbPromise;

    _dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        return reject(new Error('IndexedDB is not supported in this browser.'));
      }

      var request = window.indexedDB.open('BFSBillHistory', DB_VERSION);

      request.onupgradeneeded = function (event) {
        var db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          var newStore = db.createObjectStore(STORE_NAME, { keyPath: 'recordId' });
          if (db.objectStoreNames.contains('bills')) {
            var oldStore = event.target.transaction.objectStore('bills');
            oldStore.openCursor().onsuccess = function (cursorEvent) {
              var cursor = cursorEvent.target.result;
              if (!cursor) return;
              var record = cursor.value;
              record.recordId = record.date + '_' + record.billNo;
              newStore.put(record);
              cursor.continue();
            };
          }
        }
      };

      request.onsuccess = function (event) {
        resolve(event.target.result);
      };

      request.onerror = function (event) {
        _dbPromise = null; // allow retry on next call
        reject(new Error('Failed to open BFSBillHistory: ' + event.target.error));
      };
    });

    return _dbPromise;
  }

  // --- Date/time helpers ---

  /** Returns "DD-MM-YYYY" from a Date object. */
  function _formatDate(d) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).formatToParts(d).reduce(function(result, part) {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
    return parts.day + '-' + parts.month + '-' + parts.year;
  }

  /** Returns "HH:MM" (24-hour) from a Date object. */
  function _formatTime(d) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).format(d);
  }

  /**
   * Parses a "DD-MM-YYYY" string to a Date at midnight local time.
   * @param {string} str
   * @returns {Date}
   */
  function _parseDate(str) {
    var parts = str.split('-').map(Number);
    return new Date(parts[2], parts[1] - 1, parts[0]);
  }

  /**
   * Converts "DD-MM-YYYY" to an integer YYYYMMDD for fast comparison/sorting.
   * @param {string} dateStr
   * @returns {number}
   */
  function _dateKey(dateStr) {
    var parts = dateStr.split('-');
    return parseInt(parts[2] + parts[1] + parts[0], 10);
  }

  // --- Public functions ---

  /**
   * Saves (or overwrites) a bill record in IndexedDB.
   * Date and time are auto-generated from the device clock at call time.
  * @param {string} billNo  - Non-empty bill/invoice number for display.
   * @param {number} amount  - Finite numeric total in INR.
   * @param {Array}  items   - Optional array of item snapshots.
   * @param {string} printMethod - Optional print method ('browser' or 'thermal'), defaults to 'browser'.
   * @param {string} formatType - Optional format type ('customer', 'kitchen', 'both', 'none'), defaults to 'both'.
   * @param {string} customerName - Optional customer name to include on reprinted receipts.
   * @returns {Promise<void>}
   */
  function saveBillRecord(billNo, amount, items, printMethod, formatType, customerName) {
    if (typeof billNo !== 'string' || billNo.trim() === '') {
      return Promise.reject(new Error('billNo must be a non-empty string'));
    }
    if (typeof amount !== 'number' || !isFinite(amount)) {
      return Promise.reject(new Error('amount must be a finite number'));
    }

    var now = new Date();
    var date = _formatDate(now);
    var record = {
      recordId: date + '_' + billNo,
      billNo: billNo,
      amount: amount,
      date: date,
      time: _formatTime(now),
      items: Array.isArray(items) ? items : [],
      customerName: typeof customerName === 'string' ? customerName : '',
      // 'manual' = entered by hand without printing; 'wifi-thermal' is the thermal print path
      printMethod: printMethod === 'manual' ? 'manual'
        : (printMethod === 'thermal' || printMethod === 'wifi-thermal') ? 'thermal'
        : 'browser',
      // 'none' = saved to history without printing any bill/ticket
      formatType: (typeof formatType === 'string' && ['customer', 'kitchen', 'both', 'none'].indexOf(formatType) !== -1)
        ? formatType
        : 'both'
    };

    return _getDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var req = store.put(record);

        tx.oncomplete = function () {
          resolve();
          try { window.dispatchEvent(new CustomEvent('bfs:bill-saved', { detail: record })); } catch (e) { /* listeners must not affect billing */ }
        };
        tx.onabort = function (event) {
          reject(new Error('Failed to save bill record: ' + (event.target.error || 'transaction aborted')));
        };
        req.onerror = function (event) {
          reject(new Error('Failed to save bill record: ' + event.target.error));
        };
      });
    });
  }

  function appendBillItems(recordId, amendmentId, items) {
    if (typeof recordId !== 'string' || recordId === '') {
      return Promise.reject(new Error('recordId must be a non-empty string'));
    }
    if (typeof amendmentId !== 'string' || amendmentId === '') {
      return Promise.reject(new Error('amendmentId must be a non-empty string'));
    }
    if (!Array.isArray(items) || items.length === 0 || items.some(function(item) {
      return !item || !Number.isFinite(Number(item.total)) || Number(item.total) < 0;
    })) {
      return Promise.reject(new Error('items must contain valid bill items'));
    }

    return _getDB().then(function(db) {
      return new Promise(function(resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var req = store.get(recordId);
        var updatedRecord = null;
        var failure = null;

        req.onsuccess = function() {
          var record = req.result;
          if (!record) {
            failure = new Error('Bill record not found: ' + recordId);
            tx.abort();
            return;
          }

          record.appliedAmendments = Array.isArray(record.appliedAmendments) ? record.appliedAmendments : [];
          if (record.appliedAmendments.indexOf(amendmentId) !== -1) {
            updatedRecord = record;
            return;
          }

          record.items = (Array.isArray(record.items) ? record.items : []).concat(items);
          record.amount += items.reduce(function(sum, item) { return sum + Number(item.total); }, 0);
          record.appliedAmendments.push(amendmentId);
          updatedRecord = record;
          store.put(record);
        };

        req.onerror = function(event) {
          failure = new Error('Failed to retrieve bill record: ' + event.target.error);
        };
        tx.oncomplete = function() {
          if (failure) reject(failure);
          else resolve(updatedRecord);
        };
        tx.onabort = function(event) {
          reject(failure || new Error('Failed to amend bill record: ' + (event.target.error || 'transaction aborted')));
        };
        tx.onerror = function(event) {
          failure = failure || new Error('Failed to amend bill record: ' + event.target.error);
        };
      });
    });
  }

  /**
   * Reads a record, lets `change` modify it, and writes it back in one transaction.
   * Resolves with the updated record; rejects if the record does not exist.
   */
  function _updateRecord(recordId, change) {
    if (typeof recordId !== 'string' || recordId === '') {
      return Promise.reject(new Error('recordId must be a non-empty string'));
    }
    return _getDB().then(function(db) {
      return new Promise(function(resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var req = store.get(recordId);
        var updated = null;
        var failure = null;
        req.onsuccess = function() {
          var record = req.result;
          if (!record) {
            failure = new Error('Bill record not found: ' + recordId);
            tx.abort();
            return;
          }
          change(record);
          updated = record;
          store.put(record);
        };
        tx.oncomplete = function() {
          if (failure) reject(failure); else resolve(updated);
        };
        tx.onabort = function(event) {
          reject(failure || new Error('Failed to update bill record: ' + (event.target.error || 'transaction aborted')));
        };
      });
    });
  }

  /**
   * Records how a bill was paid: 'cash' or 'gpay'.
   * @param {string} recordId - "DD-MM-YYYY_billNo"
   * @param {string} method
   */
  function setPayMethod(recordId, method) {
    if (method !== 'cash' && method !== 'gpay') {
      return Promise.reject(new Error('method must be "cash" or "gpay"'));
    }
    return _updateRecord(recordId, function(record) {
      record.payMethod = method;
      record.paidAt = _formatTime(new Date());
    });
  }

  /**
   * Replaces a bill's items and amount (the cashier edited the bill).
   * Waiter amendments already applied stay recorded so they are not added twice.
   */
  function replaceBillItems(recordId, items) {
    if (!Array.isArray(items) || items.some(function(item) {
      return !item || !Number.isFinite(Number(item.total)) || Number(item.total) < 0;
    })) {
      return Promise.reject(new Error('items must contain valid bill items'));
    }
    return _updateRecord(recordId, function(record) {
      record.items = items;
      record.amount = items.reduce(function(sum, item) { return sum + Number(item.total); }, 0);
      record.editedAt = _formatTime(new Date());
    });
  }

  /**
   * Marks a bill as deleted (for example, the same order was entered twice).
   * The record is kept so Bill History can show it, but it no longer counts as a sale.
   */
  function markBillDeleted(recordId) {
    return _updateRecord(recordId, function(record) {
      record.deleted = true;
      record.deletedAt = _formatDate(new Date()) + ' ' + _formatTime(new Date());
    });
  }

  /**
   * Returns all bill records sorted newest-first (by date then time, descending).
   * Deleted bills are left out unless includeDeleted is true, so they never count in totals.
   * @param {boolean} [includeDeleted]
   * @returns {Promise<BillRecord[]>}
   */
  function getAllBillRecords(includeDeleted) {
    return _getDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var store = tx.objectStore(STORE_NAME);
        var req = store.getAll();

        req.onsuccess = function (event) {
          var records = event.target.result.filter(function(r) { return includeDeleted === true || !r.deleted; });
          records.sort(function (a, b) {
            var keyA = _dateKey(a.date) * 10000 + parseInt(a.time.replace(':', ''), 10);
            var keyB = _dateKey(b.date) * 10000 + parseInt(b.time.replace(':', ''), 10);
            return keyB - keyA; // descending
          });
          resolve(records);
        };

        req.onerror = function (event) {
          reject(new Error('Failed to retrieve bill records: ' + event.target.error));
        };
      });
    });
  }

  /**
   * Validates a "DD-MM-YYYY" date string.
   * @param {string} str
   * @returns {boolean}
   */
  function _isValidDateStr(str) {
    if (typeof str !== 'string') return false;
    var match = str.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!match) return false;
    var d = parseInt(match[1], 10);
    var m = parseInt(match[2], 10);
    var y = parseInt(match[3], 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    return true;
  }

  /**
   * Returns bill records whose date falls within [startDate, endDate] (inclusive).
   * Both dates must be in "DD-MM-YYYY" format.
   * @param {string} startDate
   * @param {string} endDate
   * @param {boolean} [includeDeleted]
   * @returns {Promise<BillRecord[]>}
   */
  function getBillRecordsByDateRange(startDate, endDate, includeDeleted) {
    if (!_isValidDateStr(startDate) || !_isValidDateStr(endDate)) {
      return Promise.reject(new Error('Invalid date format, expected DD-MM-YYYY'));
    }

    var startKey = _dateKey(startDate);
    var endKey = _dateKey(endDate);

    return getAllBillRecords(includeDeleted).then(function (records) {
      return records.filter(function (r) {
        var key = _dateKey(r.date);
        return key >= startKey && key <= endKey;
      });
    });
  }

  /**
   * Downloads bill records for a given day or month as a JSON file.
   * @param {"day"|"month"} mode   - "day" expects period in "DD-MM-YYYY"; "month" expects "MM-YYYY".
   * @param {string}        period - Date string matching the chosen mode.
   * @returns {Promise<void>}
   */
  function downloadBillHistory(mode, period) {
    var recordsPromise;
    var filename;

    if (mode === 'day') {
      if (!_isValidDateStr(period)) {
        return Promise.reject(new Error('Invalid date format, expected DD-MM-YYYY'));
      }
      recordsPromise = getBillRecordsByDateRange(period, period);
      filename = 'bills-' + period + '.json';

    } else if (mode === 'month') {
      var monthMatch = typeof period === 'string' && period.match(/^(\d{2})-(\d{4})$/);
      if (!monthMatch) {
        return Promise.reject(new Error('Invalid month format, expected MM-YYYY'));
      }
      var mm = parseInt(monthMatch[1], 10);
      var yyyy = parseInt(monthMatch[2], 10);
      if (mm < 1 || mm > 12) {
        return Promise.reject(new Error('Invalid month value in MM-YYYY'));
      }
      // First and last day of the month
      var firstDay = String(1).padStart(2, '0') + '-' + monthMatch[1] + '-' + monthMatch[2];
      var lastDayDate = new Date(yyyy, mm, 0); // day 0 of next month = last day of this month
      var lastDay = _formatDate(lastDayDate);
      recordsPromise = getBillRecordsByDateRange(firstDay, lastDay);
      filename = 'bills-' + period + '.json';

    } else {
      return Promise.reject(new Error('mode must be "day" or "month"'));
    }

    return recordsPromise.then(function (records) {
      var json = JSON.stringify(records, null, 2);
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    });
  }

  // --- Public API ---
  window.BillHistory = {
    saveBillRecord: saveBillRecord,
    appendBillItems: appendBillItems,
    setPayMethod: setPayMethod,
    replaceBillItems: replaceBillItems,
    markBillDeleted: markBillDeleted,
    getAllBillRecords: getAllBillRecords,
    getBillRecordsByDateRange: getBillRecordsByDateRange,
    downloadBillHistory: downloadBillHistory,
    // Internal helpers exposed for testability
    _getDB: _getDB,
    _formatDate: _formatDate,
    _formatTime: _formatTime,
    _parseDate: _parseDate,
    _dateKey: _dateKey
  };
})();
