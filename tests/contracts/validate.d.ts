export interface SigningRequest {
	timestamp: number | string;
	nonce: string;
	method: string;
	path: string;
	query?: string | null;
	keyId: string;
	actor: string;
	actorSlackId?: string | null;
	role: 'superadmin' | 'admin' | 'reviewer' | 'system';
	pii: boolean;
	idempotencyKey?: string | null;
	body?: string | null;
}

export function canonicalQuery(rawQuery: string | null | undefined): string;
export function signingMessage(request: SigningRequest): string;
export function sign(secret: string, request: SigningRequest): string;
export function verify(secret: string, request: SigningRequest, signature: string | null | undefined): boolean;
export function loadSchema(name: string): unknown;
export function validate(schemaName: string, value: unknown): string[];
export function validateLines(schemaName: string, ndjson: string): string[];
