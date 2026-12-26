import { toSlackMarkdown } from '@/lib/slack-markdown';
import { slackAiSystemPrompt } from './prompt';
import { sanitizeModelReply } from './sanitize';
import type { ChatTurn, SlackAiDeps, ToolCall, ToolDefinition } from './types';

export const maxHistoryTurns = 20;
export const maxToolCalls = 4;
const maxReplyChars = 3500;
const maxToolResultChars = 12_000;

export const unfinishedReply =
	"I couldn't finish that look-up. Try asking for one thing at a time.";

export interface Requester {
	slackId: string;
	displayName: string | null;
}

function tidyAnswer(raw: string, requesterId: string | undefined): string {
	const text = toSlackMarkdown(raw.trim());
	const clipped = text.length > maxReplyChars ? `${text.slice(0, maxReplyChars - 1)}…` : text;
	return sanitizeModelReply(clipped, requesterId);
}

function requesterLine(requester: Requester): string {
	const name = requester.displayName?.replace(/[\r\n<>]+/g, ' ').slice(0, 80);
	return `Requester: ${name ? `${name} ` : ''}(<@${requester.slackId}>). This is who sent the current message.`;
}

function argsOf(call: ToolCall): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(call.function.arguments || '{}');
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

export async function answerSlackQuestion(input: {
	question: string;
	history: ChatTurn[];
	deps: SlackAiDeps;
	requester?: Requester;
	isDm?: boolean;
	tools?: ToolDefinition[];
}): Promise<string> {
	const tools = input.tools ?? [];
	const messages: ChatTurn[] = [
		{ role: 'system', content: slackAiSystemPrompt({ isDm: input.isDm }) },
		...(input.requester
			? [{ role: 'system' as const, content: requesterLine(input.requester) }]
			: []),
		...input.history.slice(-maxHistoryTurns),
		{ role: 'user', content: input.question }
	];

	let used = 0;
	// one extra round after the budget is spent, so the model can still answer
	for (let step = 0; step <= maxToolCalls; step += 1) {
		const completion = await input.deps.complete(messages, {
			tools,
			toolChoice: used < maxToolCalls ? 'auto' : 'none'
		});
		if (completion.toolCalls.length === 0) {
			return tidyAnswer(completion.content, input.requester?.slackId);
		}
		if (used >= maxToolCalls) break;

		messages.push({
			role: 'assistant',
			content: completion.content,
			tool_calls: completion.toolCalls,
			...(completion.reasoningDetails ? { reasoning_details: completion.reasoningDetails } : {})
		});
		for (const call of completion.toolCalls) {
			let result: unknown = { error: 'tool_limit' };
			if (used < maxToolCalls) {
				used += 1;
				try {
					result = await input.deps.runTool(call.function.name, argsOf(call));
				} catch (error) {
					result = {
						error: error instanceof Error ? error.message : 'tool_failed'
					};
				}
			}
			messages.push({
				role: 'tool',
				tool_call_id: call.id,
				content: JSON.stringify(result).slice(0, maxToolResultChars)
			});
		}
	}

	return unfinishedReply;
}
