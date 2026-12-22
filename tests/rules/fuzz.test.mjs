// Property-based tests for firestore.rules and storage.rules (issue #568).
// fast-check generates collections, ids, fields and paths; each property says
// what must be refused whatever the data. Run with npm run test:rules, which
// starts the emulators. FUZZ_RUNS raises the number of cases.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { fc, params } from '../security/fuzz-config.mjs';

const firestoreRules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const storageRules = readFileSync(new URL('../../storage.rules', import.meta.url), 'utf8');
// Every top-level collection the rules name
const collections = [...firestoreRules.matchAll(/^ {4}match \/([A-Za-z]+)\/\{/gm)].map(m => m[1]);
// Written only by the server or by moderators, never by an ordinary member
const serverOnly = [
  ...collections.filter(name => name.startsWith('developerApi')),
  'moderators', 'moderationLog', 'memberStandings', 'writers', 'announcements', 'posts',
];

let env;
const claims = extra => ({ email_verified: true, firebase: { sign_in_provider: 'password' }, ...extra });
const anon = () => env.unauthenticatedContext();
const member = uid => env.authenticatedContext(uid, claims());

const id = fc.stringMatching(/^[A-Za-z0-9_-]{1,30}$/);
// Field names that rules usually key on, plus arbitrary ones
const field = fc.oneof(
  fc.constantFrom('userId', 'uid', 'authorId', 'creatorId', 'postedById', 'fromUid', 'toUid', 'admin', 'moderator',
    'role', 'status', 'email', 'username', 'members', 'memberIds', 'createdAt', 'visibility'),
  fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9_]{0,15}$/),
);
const value = fc.oneof(
  fc.constantFrom('alice', 'bob', 'admin', 'approved', 'visible', 'published', 'open', true, false, null, 0, -1),
  fc.string({ maxLength: 30 }),
  fc.integer(),
  fc.array(fc.constantFrom('alice', 'bob'), { maxLength: 3 }),
);
const data = fc.dictionary(field, value, { maxKeys: 8 });
const unknownCollection = fc.stringMatching(/^[a-z][A-Za-z0-9]{2,20}$/).filter(name => !collections.includes(name));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-w3develops-fuzz',
    firestore: { rules: firestoreRules },
    storage: { rules: storageRules },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(ctx =>
    setDoc(doc(ctx.firestore(), 'feedback', 'from-alice'), { userId: 'alice', feedback: 'Love the study groups', createdAt: new Date() }));
});

describe('Firestore', () => {
  test('the rules name the collections this test relies on', () => {
    for (const name of [...serverOnly, 'users', 'feedback']) {
      if (!collections.includes(name)) throw new Error(`${name} is not in firestore.rules`);
    }
  });

  test('a visitor who is not signed in cannot write anything', async () => {
    await fc.assert(fc.asyncProperty(fc.oneof(fc.constantFrom(...collections), unknownCollection), id, data, async (name, docId, fields) => {
      await assertFails(setDoc(doc(anon().firestore(), name, docId), fields));
    }), params(150));
  });

  test('a collection the rules do not name is closed to members', async () => {
    await fc.assert(fc.asyncProperty(unknownCollection, id, data, async (name, docId, fields) => {
      const db = member('alice').firestore();
      await assertFails(getDoc(doc(db, name, docId)));
      await assertFails(setDoc(doc(db, name, docId), fields));
    }), params(60));
  });

  test('members cannot write server-only collections, whatever they claim', async () => {
    await fc.assert(fc.asyncProperty(fc.constantFrom(...serverOnly), id, data, async (name, docId, fields) => {
      await assertFails(setDoc(doc(member('alice').firestore(), name, docId), fields));
    }), params(150));
  });

  test("a member cannot write another member's profile", async () => {
    await fc.assert(fc.asyncProperty(data, async fields => {
      await assertFails(setDoc(doc(member('alice').firestore(), 'users', 'bob'), fields));
    }), params(60));
  });

  test('a profile can never hold an email address', async () => {
    await fc.assert(fc.asyncProperty(data, fc.string({ maxLength: 40 }), async (fields, email) => {
      await assertFails(setDoc(doc(member('alice').firestore(), 'users', 'alice'), { ...fields, email }));
    }), params(60));
  });

  // Regression test: feedback used "allow write", so anyone signed in could
  // overwrite or replace another member's feedback if they knew its id
  test("a member cannot change another member's feedback", async () => {
    await fc.assert(fc.asyncProperty(fc.string({ minLength: 1, maxLength: 2000 }), async text => {
      const bob = member('bob').firestore();
      await assertFails(setDoc(doc(bob, 'feedback', 'from-alice'), { userId: 'bob', feedback: text }));
      await assertFails(setDoc(doc(member('alice').firestore(), 'feedback', 'from-alice'), { userId: 'alice', feedback: text }));
    }), params(40));
  });
});

describe('Storage', () => {
  const segment = fc.stringMatching(/^[A-Za-z0-9._-]{1,20}$/).filter(s => s !== '.' && s !== '..');
  const path = fc.array(segment, { minLength: 1, maxLength: 5 }).map(parts => parts.join('/'));
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const upload = (context, where) => uploadBytes(ref(context.storage(), where), png, { contentType: 'image/png' });

  test('a visitor who is not signed in cannot upload anywhere', async () => {
    await fc.assert(fc.asyncProperty(path, async where => { await assertFails(upload(anon(), where)); }), params(60));
  });

  test("a member cannot upload into someone else's folder or outside post images", async () => {
    await fc.assert(fc.asyncProperty(segment, segment, segment, path, async (owner, postId, file, elsewhere) => {
      if (owner !== 'alice') await assertFails(upload(member('alice'), `memberPosts/${owner}/${postId}/${file}`));
      if (!elsewhere.startsWith('memberPosts/')) await assertFails(upload(member('alice'), elsewhere));
    }), params(60));
  });
});
