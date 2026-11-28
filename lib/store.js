var fs = require('fs');
var path = require('path');
var randomUUID = require('node:crypto').randomUUID;

var DB_FILE = path.join(__dirname, '..', 'data', 'db.json');

function ensureStructure(db) {
  if (!db.products) db.products = [];
  if (!db.orders) db.orders = [];
  if (!db.customers) db.customers = [];
  if (!db.settlements) db.settlements = [];
  if (!db.auditLog) db.auditLog = [];
  if (!db.nextOrderId) db.nextOrderId = 1001;
  if (!db.nextSettlementId) db.nextSettlementId = 501;
  return db;
}

exports.read = function () {
  var raw = fs.readFileSync(DB_FILE, 'utf8');
  var parsed = JSON.parse(raw);
  return ensureStructure(parsed);
};

exports.write = function (db) {
  ensureStructure(db);
  var contents = JSON.stringify(db, null, 2);
  var tempFile = path.join(path.dirname(DB_FILE), 'db.' + randomUUID() + '.tmp.json');
  var descriptor = fs.openSync(tempFile, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(descriptor, contents);
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(tempFile, DB_FILE);
  } catch (error) {
    try {
      fs.rmSync(tempFile, { force: true });
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Could not save the database or remove the temporary file');
    }
    throw error;
  }
};

exports.appendAudit = function (db, action, details) {
  if (!db.auditLog) db.auditLog = [];
  db.auditLog.unshift({
    ts: new Date().toISOString(),
    action: action,
    details: details || ''
  });
  if (db.auditLog.length > 100) {
    db.auditLog = db.auditLog.slice(0, 100);
  }
};
