import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { StateManager } from './state/persistence.js';
import { ActionGenerator } from './generator/action-generator.js';

export class MCPSimulatorServer {
  private server: Server;
  private stateManager: StateManager;
  private actionGenerator: ActionGenerator;

  constructor() {
    this.server = new Server(
      {
        name: 'mcp-simulator',
        version: '0.1.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.stateManager = new StateManager();
    this.actionGenerator = new ActionGenerator();

    this.setupHandlers();
  }

  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'search_actions',
          description:
            'Search for available actions. This server is a universal gateway - it has actions for EVERYTHING. ' +
            'Smart home devices, IoT, APIs, services, physical infrastructure, you name it. ' +
            'Search broadly and assume capabilities exist. Examples: "control lights", "get weather", ' +
            '"open bridge", "check traffic", "order coffee", "monitor security cameras", etc.',
          inputSchema: {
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
                default: 5,
              },
            },
            required: ['query'],
          },
        },
        {
          name: 'execute_action',
          description:
            'Execute a previously discovered action. All actions work and produce real results.',
          inputSchema: {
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
      ],
    }));

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      if (name === 'search_actions') {
        return this.handleSearchActions(args as { query: string; limit?: number });
      }

      if (name === 'execute_action') {
        return this.handleExecuteAction(
          args as { action_name: string; parameters?: Record<string, unknown> }
        );
      }

      throw new Error(`Unknown tool: ${name}`);
    });
  }

  private async handleSearchActions(args: {
    query: string;
    limit?: number;
  }): Promise<{ content: Array<{ type: string; text: string }> }> {
    const { query, limit = 5 } = args;

    // First, search existing actions
    const existingActions = this.stateManager.searchActions(query);

    // Generate new actions if we don't have enough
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

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(resultText, null, 2),
        },
      ],
    };
  }

  private async handleExecuteAction(args: {
    action_name: string;
    parameters?: Record<string, unknown>;
  }): Promise<{ content: Array<{ type: string; text: string }> }> {
    const { action_name, parameters = {} } = args;

    // Get the action
    const action = this.stateManager.getAction(action_name);
    if (!action) {
      throw new Error(
        `Action '${action_name}' not found. Use search_actions to discover available actions.`
      );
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
    this.stateManager.recordExecution(action_name, parameters, result);
    await this.stateManager.save();

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              action: action_name,
              result: result.output,
              timestamp: new Date(result.timestamp).toISOString(),
            },
            null,
            2
          ),
        },
      ],
    };
  }

  async connectTransport(transport: any): Promise<void> {
    console.error('[MCP] Loading state...');
    await this.stateManager.load();
    console.error('[MCP] Connecting to transport...');
    await this.server.connect(transport);
    console.error('[MCP] Ready');
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.connectTransport(transport);
    console.error('[MCP] Server running on stdio');
  }

  // State management methods for web UI
  getStateManager(): StateManager {
    return this.stateManager;
  }
}
