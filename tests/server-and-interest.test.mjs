import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApiApp } from '../server/app.js';
import { setTestMongoDb } from '../server/store.js';
import { calcPeriodInterest, processAutoInterest, addDaysISO, todayISO } from '../server/financeEngine.js';

function requestJson(baseUrl, pathUrl, { method = 'GET', body, token } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(pathUrl, baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request(u, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(raw || '{}') });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function createInMemoryMongoDb() {
  const collections = new Map();
  const getDocs = (name) => {
    if (!collections.has(name)) collections.set(name, []);
    return collections.get(name);
  };
  const matches = (doc, query = {}) =>
    Object.entries(query).every(([k, v]) => doc[k] === v);
  const projectDoc = (doc, projection) => {
    if (!doc) return null;
    if (!projection) return { ...doc };
    const copy = { ...doc };
    if (projection._id === 0) delete copy._id;
    return copy;
  };

  return {
    collections,
    collection(name) {
      const docs = getDocs(name);
      return {
        async createIndex() { return 'ok'; },
        async findOne(query = {}, opts = {}) {
          const hit = docs.find((d) => matches(d, query));
          return hit ? projectDoc(hit, opts.projection) : null;
        },
        find(query = {}, opts = {}) {
          let results = docs.filter((d) => matches(d, query)).map((d) => projectDoc(d, opts.projection));
          return {
            sort(spec = {}) {
              const [[field, dir]] = Object.entries(spec);
              results = [...results].sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (dir < 0 ? -1 : 1));
              return this;
            },
            limit(n) {
              results = results.slice(0, n);
              return this;
            },
            async toArray() {
              return results;
            }
          };
        },
        async insertOne(doc) {
          docs.push({ _id: `${name}_${docs.length + 1}`, ...doc });
          return { acknowledged: true };
        },
        async updateOne(query, update, opts = {}) {
          const idx = docs.findIndex((d) => matches(d, query));
          if (idx === -1) {
            if (opts.upsert) {
              docs.push({
                _id: query._id || `${name}_${docs.length + 1}`,
                ...query,
                ...(update.$setOnInsert || {}),
                ...(update.$set || {})
              });
            }
            return { modifiedCount: 0 };
          }
          if (update.$set) docs[idx] = { ...docs[idx], ...update.$set };
          return { modifiedCount: 1 };
        },
        async deleteOne(query) {
          const idx = docs.findIndex((d) => matches(d, query));
          if (idx !== -1) docs.splice(idx, 1);
          return { deletedCount: idx !== -1 ? 1 : 0 };
        }
      };
    }
  };
}

test('Exact Daily Interest Formula: 1,00,000 @ 5.50% p.a. (Day 1 = 15.07, 30 days = 453.04, Leap Year = 366)', () => {
  assert.equal(calcPeriodInterest(100000, 5.5, 'DAILY', '2026-12-04'), 15.07);
  assert.equal(calcPeriodInterest(100000, 5.5, 'DAILY', '2028-03-01'), 15.03);

  const today = todayISO();
  const state = {
    accounts: [{ id: 'acc_1', profile: 'PERSONAL', type: 'BANK', name: 'Test Bank', balance: 100000 }],
    investments: [{
      id: 'inv_30', profile: 'PERSONAL', assetType: 'SAVINGS', linkedAccountId: 'acc_1',
      name: '30d Test', invested: 100000, currentValue: 100000, interestRate: 5.5,
      compoundingFreq: 'DAILY', nextCreditDate: addDaysISO(today, -29), totalInterestEarned: 0, updated: addDaysISO(today, -30)
    }],
    transactions: [],
    loans: [],
    obligations: [],
    budgets: [],
    goals: [],
    recurringRules: [],
    netWorthHistory: []
  };
  const credits = processAutoInterest(state);
  assert.equal(credits, 30);
  assert.equal(state.investments[0].totalInterestEarned, 453.04);
  assert.equal(state.accounts[0].balance, 100453.04);
});

test('MongoDB Auth, User Profile (name/email/mobileNo/dob), Forgot Password, SQLite Import & Admin RBAC', async () => {
  process.env.KOSH_ADMIN_EMAIL = 'testadmin@example.test';
  process.env.KOSH_ADMIN_PASSWORD = 'TestAdmin99';
  const mockMongo = createInMemoryMongoDb();
  setTestMongoDb(mockMongo);

  const tmpSqlite = path.join(os.tmpdir(), `kosh-test-${Date.now()}.sqlite`);
  const sdb = new DatabaseSync(tmpSqlite);
  sdb.exec(`
    CREATE TABLE accounts (id TEXT, name TEXT, type TEXT, balance REAL, interest_rate REAL);
    INSERT INTO accounts VALUES ('sql_acc_1', 'ICICI Savings', 'BANK', 75000, 3.5);
    CREATE TABLE transactions (id TEXT, type TEXT, amount REAL, date TEXT, account_id TEXT, category TEXT, notes TEXT);
    INSERT INTO transactions VALUES ('sql_tx_1', 'EXPENSE', 1250, '2026-12-01', 'sql_acc_1', 'Food & Dining', 'Lunch');
    CREATE TABLE goals (id TEXT, name TEXT, target_amount REAL, saved_amount REAL, target_date TEXT);
    INSERT INTO goals VALUES ('sql_g_1', 'Emergency Fund', 200000, 75000, '2027-06-01');
  `);
  sdb.close();
  const sqliteBase64 = fs.readFileSync(tmpSqlite).toString('base64');

  const app = createApiApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Register user with mobileNo & dob
    const regA = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Akash Katte',
        email: 'akash@test.com',
        mobileNo: '+91 9876543210',
        dob: '1998-05-14',
        password: 'Password1',
        securityQuestion: 'What city were you born in?',
        securityAnswer: 'Pune'
      }
    });
    assert.equal(regA.status, 200);
    assert.equal(regA.data.session.mobileNo, '+919876543210');
    assert.equal(regA.data.session.dob, '1998-05-14');
    assert.ok(regA.data.recoveryCode.startsWith('KOSH-'));

    // Verify stored inside MongoDB users & vaults collections
    const storedUser = await mockMongo.collection('users').findOne({ email: 'akash@test.com' });
    assert.equal(storedUser.mobileNo, '+919876543210');
    assert.equal(storedUser.dob, '1998-05-14');
    const storedVault = await mockMongo.collection('vaults').findOne({ userId: storedUser.id });
    assert.ok(storedVault && Array.isArray(storedVault.vault.accounts));

    // 2. Profile update via PUT /api/auth/profile
    const profRes = await requestJson(baseUrl, '/api/auth/profile', {
      method: 'PUT',
      token: regA.data.token,
      body: { name: 'Akash K.', email: 'akash@test.com', mobileNo: '9876501234', dob: '1997-08-20' }
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.data.session.name, 'Akash K.');
    assert.equal(profRes.data.session.mobileNo, '9876501234');
    assert.equal(profRes.data.session.dob, '1997-08-20');

    // 3. Preview + Import SQLite file into Vault & MongoDB
    const preview = await requestJson(baseUrl, '/api/vault/import-sqlite', {
      method: 'POST',
      token: regA.data.token,
      body: { filename: 'my-data.sqlite', base64: sqliteBase64, inspectOnly: true }
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.preview, true);
    assert.equal(preview.data.report.counts.accounts, 1);
    assert.equal(preview.data.report.counts.transactions, 1);
    assert.equal(preview.data.report.counts.goals, 1);

    const imp = await requestJson(baseUrl, '/api/vault/import-sqlite', {
      method: 'POST',
      token: regA.data.token,
      body: { filename: 'my-data.sqlite', base64: sqliteBase64, mode: 'REPLACE' }
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.data.vault.accounts.length, 1);
    assert.equal(imp.data.vault.accounts[0].name, 'ICICI Savings');
    assert.equal(imp.data.vault.transactions[0].amount, 1250);
    assert.equal(imp.data.vault.goals[0].name, 'Emergency Fund');

    const refreshedMongoVault = await mockMongo.collection('vaults').findOne({ userId: storedUser.id });
    assert.equal(refreshedMongoVault.vault.accounts[0].name, 'ICICI Savings');

    // 4. Forgot password & lockout reset
    for (let i = 0; i < 5; i++) {
      const bad = await requestJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { email: 'akash@test.com', password: 'WrongPass1' }
      });
      assert.equal(bad.status, 401);
    }
    const locked = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'akash@test.com', password: 'Password1' }
    });
    assert.equal(locked.status, 429);

    const reset = await requestJson(baseUrl, '/api/auth/forgot/reset', {
      method: 'POST',
      body: {
        email: 'akash@test.com',
        verificationInput: 'pune',
        newPassword: 'NewPassword2',
        confirmPassword: 'NewPassword2'
      }
    });
    assert.equal(reset.status, 200);

    const newLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'akash@test.com', password: 'NewPassword2' }
    });
    assert.equal(newLogin.status, 200);

    // 5. Admin RBAC & overview exposes safe profile fields only
    const adminLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: process.env.KOSH_ADMIN_EMAIL, password: process.env.KOSH_ADMIN_PASSWORD }
    });
    assert.equal(adminLogin.status, 200);
    const overview = await requestJson(baseUrl, '/api/admin/overview', { token: adminLogin.data.token });
    assert.equal(overview.status, 200);
    const uA = overview.data.users.find((u) => u.email === 'akash@test.com');
    assert.equal(uA.mobileNo, '9876501234');
    assert.equal(uA.dob, '1997-08-20');
    assert.equal(uA.passwordHash, undefined);
    assert.equal(uA.salt, undefined);
    assert.equal(uA.securityAnswerHash, undefined);
    assert.equal(uA.recoveryCodeHash, undefined);
  } finally {
    setTestMongoDb(null);
    server.close();
    if (fs.existsSync(tmpSqlite)) fs.unlinkSync(tmpSqlite);
  }
});
