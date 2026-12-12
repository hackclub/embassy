#!/usr/bin/env node
// dependency-free on purpose: thesis (elixir), embassy (bun) and tty (node) all run it as is.
// supports the json schema subset the files in schemas/ use.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

function encode(value) {
	return Array.from(new TextEncoder().encode(value), (byte) => {
		const char = String.fromCharCode(byte);
		return /[A-Za-z0-9\-._~]/.test(char) ? char : '%' + byte.toString(16).toUpperCase().padStart(2, '0');
	}).join('');
}

function decode(value) {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

export function canonicalQuery(rawQuery) {
	const query = (rawQuery ?? '').replace(/^\?/, '');
	const pairs = query
		.split('&')
		.filter((part) => part !== '')
		.map((part) => {
			const index = part.indexOf('=');
			const name = index === -1 ? part : part.slice(0, index);
			const value = index === -1 ? '' : part.slice(index + 1);
			return [encode(decode(name)), encode(decode(value))];
		});
	const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
	pairs.sort((left, right) => compare(left[0], right[0]) || compare(left[1], right[1]));
	return pairs.map(([name, value]) => `${name}=${value}`).join('&');
}

export function signingMessage(request) {
	const body = request.body ?? '';
	return [
		'v1',
		String(request.timestamp),
		request.nonce,
		request.method.toUpperCase(),
		request.path,
		canonicalQuery(request.query),
		request.keyId,
		request.actor,
		request.actorSlackId ?? '',
		request.role,
		request.pii ? '1' : '0',
		request.idempotencyKey ?? '',
		createHash('sha256').update(body, 'utf8').digest('hex')
	].join('\n');
}

export function sign(secret, request) {
	return 'v1=' + createHmac('sha256', secret).update(signingMessage(request), 'utf8').digest('hex');
}

export function verify(secret, request, signature) {
	const expected = Buffer.from(sign(secret, request));
	const given = Buffer.from(String(signature ?? '').trim().toLowerCase());
	return expected.length === given.length && timingSafeEqual(expected, given);
}

const schemaCache = new Map();

export function loadSchema(name) {
	const file = name.endsWith('.json') ? name : `${name}.schema.json`;
	if (!schemaCache.has(file)) {
		schemaCache.set(file, JSON.parse(readFileSync(join(root, 'schemas', file), 'utf8')));
	}
	return schemaCache.get(file);
}

function typeOf(value) {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	if (Number.isInteger(value)) return 'integer';
	return typeof value;
}

function matchesType(value, type) {
	const actual = typeOf(value);
	return actual === type || (type === 'number' && actual === 'integer');
}

function resolve(ref, rootSchema) {
	const [file, pointer = ''] = ref.split('#');
	const base = file ? loadSchema(file) : rootSchema;
	const target = pointer
		.split('/')
		.filter(Boolean)
		.reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], base);
	if (!target) throw new Error(`unresolved $ref ${ref}`);
	return { schema: target, rootSchema: base };
}

function check(value, schema, rootSchema, path, errors) {
	if (schema === true) return;
	if (schema === false) return void errors.push(`${path}: not allowed`);
	if (schema.$ref) {
		const target = resolve(schema.$ref, rootSchema);
		check(value, target.schema, target.rootSchema, path, errors);
	}
	if (schema.type) {
		const types = [].concat(schema.type);
		if (!types.some((type) => matchesType(value, type))) {
			return void errors.push(`${path}: expected ${types.join('|')}, got ${typeOf(value)}`);
		}
	}
	if ('const' in schema && JSON.stringify(value) !== JSON.stringify(schema.const)) {
		errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
	}
	if (schema.enum && !schema.enum.some((option) => JSON.stringify(option) === JSON.stringify(value))) {
		errors.push(`${path}: ${JSON.stringify(value)} not in ${JSON.stringify(schema.enum)}`);
	}
	if (typeof value === 'string') {
		if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: too short`);
		if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: too long`);
		if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
		if (schema.format === 'date-time' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)) {
			errors.push(`${path}: not an RFC 3339 UTC time`);
		}
		if (schema.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${path}: not YYYY-MM-DD`);
	}
	if (typeof value === 'number') {
		if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
		if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
	}
	if (Array.isArray(value)) {
		if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: too few items`);
		if (schema.items) value.forEach((item, index) => check(item, schema.items, rootSchema, `${path}[${index}]`, errors));
	}
	if (typeOf(value) === 'object') {
		for (const key of schema.required ?? []) {
			if (!(key in value)) errors.push(`${path}: missing ${key}`);
		}
		const properties = schema.properties ?? {};
		for (const [key, item] of Object.entries(value)) {
			if (key in properties) check(item, properties[key], rootSchema, `${path}.${key}`, errors);
			else if (schema.additionalProperties === false) errors.push(`${path}: unexpected key ${key}`);
			else if (typeof schema.additionalProperties === 'object') {
				check(item, schema.additionalProperties, rootSchema, `${path}.${key}`, errors);
			}
		}
	}
	for (const part of schema.allOf ?? []) check(value, part, rootSchema, path, errors);
	if (schema.anyOf && !schema.anyOf.some((part) => collect(value, part, rootSchema, path).length === 0)) {
		errors.push(`${path}: matches none of anyOf`);
	}
	if (schema.oneOf) {
		const results = schema.oneOf.map((part) => collect(value, part, rootSchema, path));
		const passing = results.filter((result) => result.length === 0).length;
		if (passing !== 1) {
			const closest = results.reduce((best, result) => (result.length < best.length ? result : best));
			errors.push(`${path}: matches ${passing} of oneOf` + (passing === 0 ? ` (closest: ${closest.join('; ')})` : ''));
		}
	}
	if (schema.if) {
		const branch = collect(value, schema.if, rootSchema, path).length === 0 ? schema.then : schema.else;
		if (branch) check(value, branch, rootSchema, path, errors);
	}
}

function collect(value, schema, rootSchema, path) {
	const errors = [];
	check(value, schema, rootSchema, path, errors);
	return errors;
}

export function validate(schemaName, value) {
	const [file, pointer] = schemaName.split('#');
	const target = resolve(`${file.endsWith('.json') ? file : `${file}.schema.json`}#${pointer ?? ''}`, null);
	return collect(value, target.schema, target.rootSchema, "$");
}

export function validateLines(schemaName, text) {
	return text.split('\n').flatMap((line, index) => {
		if (line.trim() === '') return [];
		try {
			return validate(schemaName, JSON.parse(line)).map((error) => `line ${index + 1} ${error}`);
		} catch {
			return [`line ${index + 1}: invalid json`];
		}
	});
}

function fixtureFiles() {
	const base = join(root, 'fixtures');
	return readdirSync(base, { recursive: true })
		.filter((file) => String(file).endsWith('.json') && !String(file).startsWith('signing'))
		.map((file) => join(base, String(file)));
}

function runFixtures() {
	let failed = 0;
	for (const file of fixtureFiles()) {
		const fixture = JSON.parse(readFileSync(file, 'utf8'));
		const errors = fixture.schema ? validate(fixture.schema, fixture.body) : ["no schema key"];
		if (errors.length) {
			failed += 1;
			console.error(`FAIL ${file}\n  ${errors.join('\n  ')}`);
		}
	}
	return failed;
}

function runVectors() {
	const vectors = JSON.parse(readFileSync(join(root, 'fixtures/signing/admin-api-v1.json'), 'utf8'));
	let failed = 0;
	for (const vector of vectors.vectors) {
		const message = signingMessage(vector.request);
		const signature = sign(vectors.secret, vector.request);
		if (message !== vector.expected_message || signature !== vector.expected_signature) {
			failed += 1;
			console.error(`FAIL vector ${vector.name}`);
		}
	}
	return failed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const [mode, file] = process.argv.slice(2);
	let failed = 0;
	if (mode === '--fixtures') failed = runFixtures();
	else if (mode === '--vectors') failed = runVectors();
	else if (mode === '--all' || mode === undefined) failed = runFixtures() + runVectors();
	else {
		const text = readFileSync(file === '-' || !file ? 0 : file, 'utf8');
		const errors = file?.endsWith('.ndjson') ? validateLines(mode, text) : validate(mode, JSON.parse(text));
		if (errors.length) console.error(errors.join('\n'));
		failed = errors.length;
	}
	if (failed === 0) console.log('ok');
	process.exit(failed === 0 ? 0 : 1);
}
