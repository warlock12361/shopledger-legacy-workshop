const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function createStore(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'shopledger-store-test-'));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const dataDir = path.join(root, 'data');
  const dbFile = path.join(dataDir, 'db.json');
  const storePath = path.join(root, 'lib', 'store.js');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(path.dirname(storePath));
  fs.copyFileSync(path.resolve(__dirname, '../lib/store.js'), storePath);
  const prior = '{"products":[{"id":1,"stock":8}]}';
  fs.writeFileSync(dbFile, prior);
  return { store: require(storePath), dataDir, dbFile, prior };
}

test('store replaces the database and removes the temporary file', (t) => {
  const { store, dataDir } = createStore(t);
  const next = store.read();
  next.products[0].stock = 7;
  store.write(next);
  assert.deepEqual(store.read(), next);
  assert.deepEqual(fs.readdirSync(dataDir), ['db.json']);
});

test('store preserves the current database after a partial write', (t) => {
  const { store, dataDir, dbFile, prior } = createStore(t);
  const write = fs.writeFileSync;
  const failure = new Error('Simulated write failure');
  t.mock.method(fs, 'writeFileSync', (destination) => {
    write(destination, '{"products":[');
    throw failure;
  });

  assert.throws(() => store.write({ products: [] }), (error) => error === failure);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), prior);
  assert.deepEqual(fs.readdirSync(dataDir), ['db.json']);
});

test('store preserves the current database after a failed replacement', (t) => {
  const { store, dataDir, dbFile, prior } = createStore(t);
  const failure = new Error('Simulated rename failure');
  t.mock.method(fs, 'renameSync', (source, destination) => {
    assert.equal(path.dirname(source), dataDir);
    assert.equal(destination, dbFile);
    assert.deepEqual(JSON.parse(fs.readFileSync(source, 'utf8')).products, []);
    throw failure;
  });

  assert.throws(() => store.write({ products: [] }), (error) => error === failure);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), prior);
  assert.deepEqual(fs.readdirSync(dataDir), ['db.json']);
});
