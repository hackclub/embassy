import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canonicalQuery, sign, signingMessage, validate, validateLines, verify } from './validate.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const clone = (value) => structuredClone(value);
const vectors = read('./fixtures/signing/admin-api-v1.json');

test('every signing vector reproduces its message and signature', () => {
	for (const vector of vectors.vectors) {
		assert.equal(signingMessage(vector.request), vector.expected_message, vector.name);
		assert.equal(sign(vectors.secret, vector.request), vector.expected_signature, vector.name);
		assert.ok(verify(vectors.secret, vector.request, vector.expected_signature.toUpperCase().replace('V1=', 'v1=')));
	}
});

test('verify refuses a changed request, secret or signature', () => {
	const vector = vectors.vectors.find((item) => item.request.body);
	const signature = vector.expected_signature;
	assert.ok(verify(vectors.secret, vector.request, signature));
	assert.equal(verify('tas_other', vector.request, signature), false);
	assert.equal(verify(vectors.secret, { ...vector.request, body: vector.request.body + ' ' }, signature), false);
	assert.equal(verify(vectors.secret, { ...vector.request, role: 'superadmin' }, signature), false);
	assert.equal(verify(vectors.secret, { ...vector.request, pii: !vector.request.pii }, signature), false);
	assert.equal(verify(vectors.secret, { ...vector.request, path: vector.request.path + '/' }, signature), false);
	assert.equal(verify(vectors.secret, vector.request, signature.slice(0, -1)), false);
	assert.equal(verify(vectors.secret, vector.request, undefined), false);
});

test('canonical query sorts, keeps plus literal and re-encodes', () => {
	assert.equal(canonicalQuery(''), '');
	assert.equal(canonicalQuery(undefined), '');
	assert.equal(canonicalQuery('?b=2&a=1'), 'a=1&b=2');
	assert.equal(canonicalQuery('a=x+y'), 'a=x%2By');
	assert.equal(canonicalQuery('a=%7e&a=%7E'), 'a=~&a=~');
	assert.equal(canonicalQuery('q=ada%20l&flag&&'), 'flag=&q=ada%20l');
	assert.equal(canonicalQuery('e=%C3%A9&e=é'), 'e=%C3%A9&e=%C3%A9');
	assert.equal(canonicalQuery('z=%ZZ'), 'z=%25ZZ');
	assert.equal(canonicalQuery('s=b&s=a'), 's=a&s=b');
});

test('the validator rejects broken review payloads', () => {
	const approved = read('./fixtures/review/v2-review-approved.json');
	assert.deepEqual(validate(approved.schema, approved.body), []);

	const unknownEvent = clone(approved.body);
	unknownEvent.event = 'review.maybe';
	assert.notDeepEqual(validate(approved.schema, unknownEvent), []);

	const noSequence = clone(approved.body);
	delete noSequence.sequence;
	assert.notDeepEqual(validate(approved.schema, noSequence), []);

	const badStage = clone(approved.body);
	badStage.stage = 't4';
	assert.notDeepEqual(validate(approved.schema, badStage), []);

	const fraud = read('./fixtures/review/v2-fraud-scored-failed.json');
	const badScore = clone(fraud.body);
	badScore.fraud.score = 11;
	assert.notDeepEqual(validate(fraud.schema, badScore), []);

	const status = read('./fixtures/review/status-v2-in-t2.json');
	const badPhase = clone(status.body);
	badPhase.phase = 'stage_two';
	assert.notDeepEqual(validate(status.schema, badPhase), []);
});

test('the validator rejects broken admin api bodies', () => {
	const detail = read('./fixtures/admin-api/users-detail-admin.json');
	assert.deepEqual(validate(detail.schema, detail.body), []);
	assert.notDeepEqual(validate(detail.schema, []), []);
	assert.notDeepEqual(validate(detail.schema, null), []);

	const error = read('./fixtures/admin-api/error-invalid.json');
	const badCode = clone(error.body);
	badCode.error.code = 'oops';
	assert.notDeepEqual(validate(error.schema, badCode), []);
});

test('unified push fixtures match their schemas and refuse unknown statuses', () => {
	const list = read('./fixtures/admin-api/unified-list.json');
	assert.deepEqual(validate(list.schema, list.body), []);
	const retry = read('./fixtures/admin-api/unified-retry.json');
	assert.deepEqual(validate(retry.schema, retry.body), []);
	const bad = clone(list.body);
	bad.data[0].status = 'queued';
	assert.notDeepEqual(validate(list.schema, bad), []);
	const leaked = clone(retry.body);
	leaked.push.payload = {};
	assert.notDeepEqual(validate(retry.schema, leaked), []);
});

test('history import lines must be decided and well formed', () => {
	const record = read('./fixtures/review/import-record-approved.json');
	assert.deepEqual(validate(record.schema, record.body), []);

	const open = clone(record.body);
	open.status.decision = null;
	open.status.phase = 'review';
	assert.notDeepEqual(validate(record.schema, open), []);

	const withThesisId = clone(record.body);
	withThesisId.status.id = 'TH-1';
	assert.notDeepEqual(validate(record.schema, withThesisId), []);

	const lines = [JSON.stringify(record.body), '', '{nope', JSON.stringify(open)].join('\n');
	const errors = validateLines(record.schema, lines);
	assert.ok(errors.some((error) => error.startsWith('line 3')));
	assert.ok(errors.some((error) => error.startsWith('line 4')));
	assert.ok(!errors.some((error) => error.startsWith('line 1')));
});

test('revert shortfall and challenge seconds are optional additions', () => {
	const project = read('./fixtures/admin-api/project-detail-shortfall.json');
	assert.deepEqual(validate(project.schema, project.body), []);
	const bad = clone(project.body);
	bad.project.revert_shortfall = { amount: 4.5, unit: 'shells' };
	assert.notDeepEqual(validate(project.schema, bad), []);

	const t2 = read('./fixtures/review/v2-t2-decided-approved.json');
	const without = clone(t2.body);
	delete without.t2.hours.challenge_seconds;
	assert.deepEqual(validate(t2.schema, without), []);
	without.t2.hours.challenge_seconds = -1;
	assert.notDeepEqual(validate(t2.schema, without), []);
});
