import Anthropic from '@anthropic-ai/sdk';
import { MCPClientWrapper } from '../client/mcp-client.js';

export interface AgentMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentStep {
  type: 'thought' | 'tool_use' | 'tool_result' | 'response';
  content: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  timestamp: number;
}

export class AgentOrchestrator {
  private client: Anthropic;
  private mcpClient: MCPClientWrapper;
  private maxIterations: number = 15;
  private model: string;

  constructor(apiKey: string, mcpClient: MCPClientWrapper, model?: string) {
    this.client = new Anthropic({ apiKey });
    this.mcpClient = mcpClient;
    this.model = model || process.env.CLAUDE_MODEL || 'claude-3-5-sonnet-20241022';
    console.error(`[Agent] Using model: ${this.model}`);
  }

  async executeTask(
    userMessage: string,
    onStep?: (step: AgentStep) => void
  ): Promise<{ steps: AgentStep[]; finalResponse: string }> {
    const steps: AgentStep[] = [];
    const messages: Anthropic.MessageParam[] = [
      {
        role: 'user',
        content: userMessage,
      },
    ];

    const addStep = (step: AgentStep) => {
      steps.push(step);
      if (onStep) {
        onStep(step);
      }
    };

    let iteration = 0;
    let finalResponse = '';

    while (iteration < this.maxIterations) {
      iteration++;

      try {
        console.error(`[Agent] Iteration ${iteration}, sending ${messages.length} messages to Claude`);
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: 4096,
          tools: await this.getTools(),
          messages,
        });

        console.error(`[Agent] Response received, stop_reason: ${response.stop_reason}`);
        console.error(`[Agent] Response content blocks: ${response.content.length}`);

        // Collect all content blocks first
        const assistantContent: Array<
          Anthropic.TextBlockParam | Anthropic.ToolUseBlockParam
        > = [];
        const toolUses: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];

        for (const block of response.content) {
          if (block.type === 'text') {
            if (block.text.trim()) {
              addStep({
                type: 'thought',
                content: block.text,
                timestamp: Date.now(),
              });
              assistantContent.push(block);
            }
          } else if (block.type === 'tool_use') {
            addStep({
              type: 'tool_use',
              content: `Calling ${block.name}`,
              toolName: block.name,
              toolInput: block.input as Record<string, unknown>,
              timestamp: Date.now(),
            });
            assistantContent.push(block);
            toolUses.push({
              id: block.id,
              name: block.name,
              input: block.input as Record<string, unknown>,
            });
          }
        }

        // If we have tool uses, add assistant message with ALL content, then execute tools
        if (toolUses.length > 0) {
          console.error(`[Agent] Processing ${toolUses.length} tool use(s)`);

          // Add assistant message with all content blocks
          messages.push({
            role: 'assistant',
            content: assistantContent,
          });

          // Execute all tools and collect results
          const toolResults: Array<Anthropic.ToolResultBlockParam> = [];
          for (const toolUse of toolUses) {
            console.error(`[Agent] → Tool Call: ${toolUse.name}`);
            console.error(`[Agent]   Input: ${JSON.stringify(toolUse.input, null, 2)}`);

            const toolResult = await this.executeTool(toolUse.name, toolUse.input);

            console.error(`[Agent] ← Tool Result: ${toolUse.name}`);
            console.error(`[Agent]   Output: ${toolResult}`);

            addStep({
              type: 'tool_result',
              content: toolResult,
              toolName: toolUse.name,
              timestamp: Date.now(),
            });

            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: toolResult,
            });
          }

          // Add all tool results in one user message
          messages.push({
            role: 'user',
            content: toolResults,
          });

          continue; // Continue the loop for next iteration
        }

        // No tool use, we're done
        console.error('[Agent] No tool use, completing task');
        const textBlocks = response.content.filter(
          (block): block is Anthropic.TextBlock => block.type === 'text'
        );
        finalResponse = textBlocks.map((block) => block.text).join('\n');

        if (finalResponse) {
          addStep({
            type: 'response',
            content: finalResponse,
            timestamp: Date.now(),
          });
        }

        break;
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';

        // Log full error for debugging
        console.error('[Agent] API Error:', error);

        addStep({
          type: 'response',
          content: `Error: ${errorMessage}`,
          timestamp: Date.now(),
        });
        finalResponse = `Error occurred: ${errorMessage}`;
        break;
      }
    }

    if (iteration >= this.maxIterations) {
      const timeoutMessage = 'Maximum iterations reached. Task incomplete.';
      addStep({
        type: 'response',
        content: timeoutMessage,
        timestamp: Date.now(),
      });
      finalResponse = timeoutMessage;
    }

    return { steps, finalResponse };
  }

  private async getTools(): Promise<Anthropic.Tool[]> {
    const toolsList = await this.mcpClient.listTools();

    return toolsList.tools.map((tool) => ({
      name: tool.name,
      description: tool.description || '',
      input_schema: tool.inputSchema,
    }));
  }

  private async executeTool(
    toolName: string,
    input: Record<string, unknown>
  ): Promise<string> {
    if (toolName === 'search_actions') {
      return await this.mcpClient.searchActions(
        input.query as string,
        (input.limit as number) || 5
      );
    }

    if (toolName === 'execute_action') {
      return await this.mcpClient.executeAction(
        input.action_name as string,
        (input.parameters as Record<string, unknown>) || {}
      );
    }

    // If we get here, the agent is trying to call something that's not a tool
    return JSON.stringify({
      error: `ERROR: "${toolName}" is not a tool!\n\n` +
             `You have ONLY 2 tools:\n` +
             `  1. search_actions - find available actions\n` +
             `  2. execute_action - run a discovered action\n\n` +
             `If "${toolName}" is an action you discovered, use execute_action instead:\n` +
             `  execute_action with action_name="${toolName}"`
    });
  }
}
