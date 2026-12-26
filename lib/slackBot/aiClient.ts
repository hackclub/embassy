import type { ChatTurn, Completion, CompletionOptions, ToolCall } from './types';

const aiBaseUrl = 'https://ai.hackclub.com/proxy/v1/chat/completions';
const defaultModel = 'anthropic/claude-sonnet-5.6';
const aiTimeoutMs = 60_000;

export function slackAiModel(): string {
	return process.env.HACKCLUB_AI_MODEL?.trim() || defaultModel;
}

function toolCallsOf(value: unknown): ToolCall[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry, index) => {
		const call = entry as {
			id?: unknown;
			function?: { name?: unknown; arguments?: unknown };
		};
		if (typeof call?.function?.name !== 'string') return [];
		return [
			{
				id: typeof call.id === 'string' && call.id ? call.id : `call_${index}`,
				type: 'function' as const,
				function: {
					name: call.function.name,
					arguments: typeof call.function.arguments === 'string' ? call.function.arguments : '{}'
				}
			}
		];
	});
}

export async function callHackClubAi(
	messages: ChatTurn[],
	options: CompletionOptions
): Promise<Completion> {
	const apiKey = process.env.HACKCLUB_AI_API_KEY?.trim();
	if (!apiKey) throw new Error('hackclub_ai_not_configured');

	const response = await fetch(aiBaseUrl, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			model: slackAiModel(),
			messages,
			...(options.tools.length > 0
				? { tools: options.tools, tool_choice: options.toolChoice }
				: {}),
			stream: false,
			max_tokens: 4000
		}),
		cache: 'no-store',
		signal: AbortSignal.timeout(aiTimeoutMs)
	});

	if (!response.ok) throw new Error(`hackclub_ai_http_${response.status}`);

	const payload = (await response.json()) as {
		choices?: Array<{
			message?: {
				content?: unknown;
				tool_calls?: unknown;
				reasoning_details?: unknown;
			};
		}>;
	};
	const message = payload.choices?.[0]?.message;
	const content = typeof message?.content === 'string' ? message.content : '';
	const toolCalls = toolCallsOf(message?.tool_calls);
	if (!content.trim() && toolCalls.length === 0) throw new Error('hackclub_ai_empty');
	return { content, toolCalls, reasoningDetails: message?.reasoning_details };
}
