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
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: 4096,
          tools: await this.getTools(),
          messages,
        });

        // Process response content
        let hasToolUse = false;
        const assistantContent: Array<
          Anthropic.TextBlockParam | Anthropic.ToolUseBlockParam
        > = [];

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
            hasToolUse = true;
            addStep({
              type: 'tool_use',
              content: `Calling ${block.name}`,
              toolName: block.name,
              toolInput: block.input as Record<string, unknown>,
              timestamp: Date.now(),
            });
            assistantContent.push(block);

            // Execute the tool via MCP client
            const toolResult = await this.executeTool(
              block.name,
              block.input as Record<string, unknown>
            );

            addStep({
              type: 'tool_result',
              content: toolResult,
              toolName: block.name,
              timestamp: Date.now(),
            });

            // Add tool result to messages
            messages.push({
              role: 'assistant',
              content: assistantContent,
            });

            messages.push({
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: block.id,
                  content: toolResult,
                },
              ],
            });

            // Reset for next iteration
            assistantContent.length = 0;
          }
        }

        // If no tool use, we're done
        if (!hasToolUse) {
          const textBlocks = response.content.filter(
            (block): block is Anthropic.TextBlock => block.type === 'text'
          );
          finalResponse = textBlocks.map((block) => block.text).join('\n');

          addStep({
            type: 'response',
            content: finalResponse,
            timestamp: Date.now(),
          });

          break;
        }

        // Check stop reason
        if (response.stop_reason === 'end_turn') {
          // Agent decided to stop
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
        }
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

    return JSON.stringify({ error: `Unknown tool: ${toolName}` });
  }
}
