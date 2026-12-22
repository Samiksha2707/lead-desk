import { digestWindow } from '../server/lib/digest.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});
test('manager can only see leads belonging to their own team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES
      ('Sales Lead', 'sales@test.com', 'Sales enquiry', 'sales'),
      ('Accounts Lead', 'accounts@test.com', 'Accounts enquiry', 'accounts')
  `).run();

  const res = await t.request('/api/leads', { userId: 2 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].team, 'sales');

  await t.close();
});
test('digest window uses IST boundaries regardless of server timezone', () => {
  const previousTZ = process.env.TZ;

  try {
    process.env.TZ = 'UTC';

    const { ymd, start, end } = digestWindow(
      new Date('2026-12-22T03:30:00.000Z')
    );

    assert.equal(ymd, '2026-12-21');
    assert.equal(start.toISOString(), '2026-12-20T18:30:00.000Z');
    assert.equal(end.toISOString(), '2026-12-21T18:29:59.999Z');
  } finally {
    if (previousTZ === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = previousTZ;
    }
  }
});
test('stats counts leads created today from the database', async () => {
  const now = new Date('2026-12-22T03:30:00.000Z');
  const t = await startTestServer({ clock: () => now });

  t.db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    'Today Lead',
    'today@test.com',
    'Test enquiry',
    '2026-12-22T02:00:00.000Z'
  );

  const res = await t.request('/api/stats');

  assert.equal(res.status, 200);
  assert.equal(res.body.leadsToday, 1);

  await t.close();
});
test('lead list includes owner name and notes count', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  const lead = t.db.prepare(`
    INSERT INTO leads (name, email, message, owner_id)
    VALUES (?, ?, ?, ?)
  `).run('Test Lead', 'lead@test.com', 'Hello', 1);

  t.db.prepare(`
    INSERT INTO notes (lead_id, author_id, body, content)
    VALUES (?, ?, ?, ?)
  `).run(Number(lead.lastInsertRowid), 1, 'First note', 'First note');

  const res = await t.request('/api/leads', { userId: 1 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].owner_name, 'User 1');
  assert.equal(res.body[0].notes_count, 1);

  await t.close();
});