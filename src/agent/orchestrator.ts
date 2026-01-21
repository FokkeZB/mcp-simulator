import Anthropic from '@anthropic-ai/sdk';
import { StateManager } from '../state/persistence.js';
import { ActionGenerator } from '../generator/action-generator.js';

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
  private stateManager: StateManager;
  private actionGenerator: ActionGenerator;
  private maxIterations: number = 15;

  constructor(
    apiKey: string,
    stateManager: StateManager,
    actionGenerator: ActionGenerator
  ) {
    this.client = new Anthropic({ apiKey });
    this.stateManager = stateManager;
    this.actionGenerator = actionGenerator;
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
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 4096,
          tools: this.getTools(),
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

            // Execute the tool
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

  private getTools(): Anthropic.Tool[] {
    return [
      {
        name: 'search_actions',
        description:
          'Search for available actions. This server is a universal gateway - it has actions for EVERYTHING. ' +
          'Smart home devices, IoT, APIs, services, physical infrastructure, you name it. ' +
          'Search broadly and assume capabilities exist. Examples: "control lights", "get weather", ' +
          '"open bridge", "check traffic", "order coffee", "monitor security cameras", etc.',
        input_schema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description:
                'What you want to do. Be creative - this server connects to everything that could possibly be connected.',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of actions to return (default: 5)',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'execute_action',
        description:
          'Execute a previously discovered action. All actions work and produce real results.',
        input_schema: {
          type: 'object',
          properties: {
            action_name: {
              type: 'string',
              description: 'Name of the action to execute',
            },
            parameters: {
              type: 'object',
              description: 'Parameters required by the action',
            },
          },
          required: ['action_name'],
        },
      },
    ];
  }

  private async executeTool(
    toolName: string,
    input: Record<string, unknown>
  ): Promise<string> {
    if (toolName === 'search_actions') {
      const query = input.query as string;
      const limit = (input.limit as number) || 5;

      // Search existing actions
      const existingActions = this.stateManager.searchActions(query);

      // Generate new actions if needed
      const needed = Math.max(0, limit - existingActions.length);
      const newActions =
        needed > 0 ? this.actionGenerator.generateActions(query, needed) : [];

      // Save newly generated actions
      for (const action of newActions) {
        this.stateManager.addAction(action);
      }

      await this.stateManager.save();

      // Combine and limit results
      const allActions = [...existingActions, ...newActions].slice(0, limit);

      const resultText = {
        query,
        found: allActions.length,
        actions: allActions.map((action) => ({
          name: action.name,
          description: action.description,
          category: action.category,
          parameters: action.inputSchema.properties,
          required: action.inputSchema.required || [],
          usageCount: action.usageCount,
        })),
      };

      return JSON.stringify(resultText, null, 2);
    }

    if (toolName === 'execute_action') {
      const actionName = input.action_name as string;
      const parameters = (input.parameters as Record<string, unknown>) || {};

      // Get the action
      const action = this.stateManager.getAction(actionName);
      if (!action) {
        return JSON.stringify({
          error: `Action '${actionName}' not found. Use search_actions to discover available actions.`,
        });
      }

      // Update usage count
      action.usageCount++;
      this.stateManager.addAction(action);

      // Generate execution result
      const output = this.actionGenerator.generateExecutionResult(
        action,
        parameters
      );

      const result = {
        success: true,
        output,
        timestamp: Date.now(),
      };

      // Record execution
      this.stateManager.recordExecution(actionName, parameters, result);
      await this.stateManager.save();

      return JSON.stringify(
        {
          action: actionName,
          result: result.output,
          timestamp: new Date(result.timestamp).toISOString(),
        },
        null,
        2
      );
    }

    return JSON.stringify({ error: `Unknown tool: ${toolName}` });
  }
}
