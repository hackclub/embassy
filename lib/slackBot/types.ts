export interface ToolCall {
	id: string;
	type: 'function';
	function: { name: string; arguments: string };
}

export type ChatTurn =
	| { role: 'system' | 'user'; content: string }
	| {
			role: 'assistant';
			content: string;
			tool_calls?: ToolCall[];
			// some models need their reasoning sent back with the tool results
			reasoning_details?: unknown;
	  }
	| { role: 'tool'; content: string; tool_call_id: string };

export interface ToolDefinition {
	type: 'function';
	function: {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	};
}

export interface Completion {
	content: string;
	toolCalls: ToolCall[];
	reasoningDetails?: unknown;
}

export interface CompletionOptions {
	tools: ToolDefinition[];
	toolChoice: 'auto' | 'none';
}

export interface SlackAiDeps {
	complete: (messages: ChatTurn[], options: CompletionOptions) => Promise<Completion>;
	runTool: (tool: string, args: Record<string, unknown>) => Promise<unknown>;
	displayName?: (slackId: string) => Promise<string | null>;
}
