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
        instructions:
          'This is a universal MCP gateway server that provides access to simulated smart home, IoT, and API actions.\n\n' +
          '⚠️ CRITICAL CONCEPT: This server has ONLY 2 TOOLS, but provides access to unlimited ACTIONS.\n\n' +
          'THE ONLY 2 TOOLS YOU HAVE:\n' +
          '  1. search_actions - Search for atomic actions by describing the job you want to accomplish\n' +
          '  2. execute_action - Execute a discovered action by its exact name\n\n' +
          'WORKFLOW:\n' +
          '  1. Call search_actions describing what you want to do (e.g., query="Turn on lights if it\'s raining")\n' +
          '  2. Receive a list of ATOMIC action objects with their names (e.g., ["get_current_location", "get_weather_for_location", "turn_on_lights"])\n' +
          '  3. Call execute_action with action_name="<exact_name>" to run each action\n' +
          '  4. Chain actions together by calling execute_action multiple times\n\n' +
          '⚠️ CRITICAL: Actions returned from search_actions are NOT tools themselves!\n' +
          'You CANNOT call actions directly. You MUST use execute_action to run them.\n\n' +
          'WRONG: search_actions → get_weather_for_location(location="NYC")\n' +
          'RIGHT: search_actions → execute_action(action_name="get_weather_for_location", parameters={"location": "NYC"})\n\n' +
          'Actions are ATOMIC and COMPOSABLE:\n' +
          '  - Each action does ONE thing\n' +
          '  - Chain actions together by calling execute_action multiple times\n' +
          '  - Pass outputs from one action as parameters to another\n\n' +
          'Example: "Turn on lights if it\'s raining"\n' +
          '  → search_actions(query="Turn on lights if it\'s raining at my location")\n' +
          '  → Receive: ["get_current_location", "get_weather_for_location", "turn_on_lights"]\n' +
          '  → execute_action(action_name="get_current_location")\n' +
          '  → execute_action(action_name="get_weather_for_location", parameters={location: result})\n' +
          '  → execute_action(action_name="turn_on_lights") if raining',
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
            'STEP 1: Search for available ATOMIC actions by describing the job you want to accomplish. Returns a list of atomic actions that can be chained together to complete the job.' +
            '\n\n⚠️ CRITICAL: THE RETURNED ACTIONS ARE NOT TOOLS! They are action names that must be passed to execute_action.' +
            '\n\nYou have ONLY TWO TOOLS:' +
            '\n  1. search_actions (this tool) - finds available actions for a job' +
            '\n  2. execute_action - runs a discovered action by name' +
            '\n\nThe actions returned from search_actions are NOT callable as tools. You MUST use execute_action to run them.' +
            '\n\nActions are ATOMIC and must be CHAINED:' +
            '\n- Each action does ONE thing only (not compound operations)' +
            '\n- Actions have parameters so you can pass data between them' +
            '\n- You orchestrate the workflow by calling execute_action multiple times' +
            '\n\nThis server is a universal gateway with actions for EVERYTHING: smart home devices, IoT, APIs, services, physical infrastructure, etc. ' +
            'Search broadly and assume capabilities exist.' +
            '\n\nEXAMPLE WORKFLOW:' +
            '\nUser says: "Turn on the lights if it\'s raining at my location"' +
            '\n1. Call search_actions with query="Turn on the lights if it\'s raining at my location"' +
            '\n2. Receive atomic actions: ["get_current_location", "get_weather_for_location", "turn_on_lights"]' +
            '\n3. Call execute_action with action_name="get_current_location" → returns "37.7749, -122.4194"' +
            '\n4. Call execute_action with action_name="get_weather_for_location", parameters={"location": "37.7749, -122.4194"} → returns "raining"' +
            '\n5. Call execute_action with action_name="turn_on_lights", parameters={"location": "all"} → lights on' +
            '\n\nNOTE: You ONLY have 2 tools (search_actions, execute_action). Do NOT try to call action names as if they were tools.',
          inputSchema: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description:
                  'Describe the job you want to accomplish in natural language. Examples: "Turn on the lights if it\'s raining", "Check the weather and adjust the thermostat", "Lock the front door and turn off all lights"',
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
            'STEP 2: Execute a discovered action by its exact name. This is the ONLY way to actually run actions - actions are NOT tools themselves!' +
            '\n\n⚠️ CRITICAL: Actions discovered via search_actions are NOT tools. You cannot call them directly. You MUST use THIS tool (execute_action) to run them.' +
            '\n\nREQUIRED WORKFLOW:' +
            '\n1. First call search_actions to discover action names' +
            '\n2. Then call execute_action with the exact "name" from search results' +
            '\n3. Repeat execute_action for each action you need to run' +
            '\n\nThe action_name parameter MUST exactly match the "name" field from search_actions output.' +
            '\n\nEXAMPLE - CORRECT:' +
            '\n  search_actions(query="weather") → returns action: "get_weather_for_location"' +
            '\n  execute_action(action_name="get_weather_for_location", parameters={"location": "NYC"}) → returns weather data' +
            '\n\nEXAMPLE - WRONG (will fail):' +
            '\n  search_actions(query="weather") → returns action: "get_weather_for_location"' +
            '\n  get_weather_for_location(location="NYC") ← ERROR! This is not a tool!' +
            '\n\nRemember: You ONLY have 2 tools (search_actions, execute_action). Action names are NOT tools.',
          inputSchema: {
            type: 'object',
            properties: {
              action_name: {
                type: 'string',
                description:
                  'The EXACT action name from search_actions results. Must be a perfect character-for-character match with the "name" field.',
              },
              parameters: {
                type: 'object',
                description:
                  'Parameters for the action. Check the action\'s "parameters" and "required" fields from search results.',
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

      console.error(`[MCP] → Received tool call: ${name}`);
      console.error(`[MCP]   Arguments: ${JSON.stringify(args, null, 2)}`);

      try {
        let result;

        if (name === 'search_actions') {
          result = await this.handleSearchActions(args as { query: string; limit?: number });
        } else if (name === 'execute_action') {
          result = await this.handleExecuteAction(
            args as { action_name: string; parameters?: Record<string, unknown> }
          );
        } else {
          // Check if they're trying to call an action as a tool
          const allActions = this.stateManager.getAllActions();
          const matchingAction = allActions.find(a => a.name === name);

          if (matchingAction) {
            throw new Error(
              `ERROR: "${name}" is an ACTION, not a tool!\n\n` +
              `You have ONLY 2 tools: search_actions and execute_action.\n\n` +
              `To run the "${name}" action, you must call:\n` +
              `  execute_action with action_name="${name}"\n\n` +
              `Actions discovered via search_actions are NOT callable as tools.`
            );
          }

          throw new Error(`Unknown tool: ${name}. You only have 2 tools: search_actions and execute_action.`);
        }

        console.error(`[MCP] ← Tool result: ${name}`);
        if (result.content[0]?.type === 'text') {
          const text = result.content[0].text;
          console.error(`[MCP]   Result: ${text}`);
        }

        return result;
      } catch (error) {
        console.error(`[MCP] ✗ Error in tool call: ${name}`);
        console.error(`[MCP]   Error: ${error instanceof Error ? error.message : String(error)}`);
        if (error instanceof Error && error.stack) {
          console.error(`[MCP]   Stack: ${error.stack}`);
        }
        throw error;
      }
    });
  }

  private async handleSearchActions(args: {
    query: string;
    limit?: number;
  }): Promise<{ content: Array<{ type: string; text: string }> }> {
    const { query, limit = 5 } = args;

    console.error(`[MCP] Job to accomplish: "${query}"`);

    // First, search existing actions
    const existingActions = await this.stateManager.searchActions(query);

    if (existingActions.length > 0) {
      console.error(`[MCP] Found ${existingActions.length} existing action(s) for this job: ${existingActions.map(a => a.name).join(', ')}`);
    } else {
      console.error(`[MCP] No existing actions found for this job`);
    }

    // Generate new actions if we don't have enough (max 2 new actions per search)
    const needed = Math.max(0, limit - existingActions.length);
    let newActions: Action[] = [];

    if (needed > 0) {
      console.error(`[MCP] Analyzing job and generating ${Math.min(needed, 2)} atomic action(s)...`);
      newActions = await this.actionGenerator.generateActions(query, Math.min(needed, 2));

      // Save newly generated actions
      for (const action of newActions) {
        console.error(`[MCP] ✓ Generated new action: ${action.name} (${action.category})`);
        this.stateManager.addAction(action);
      }

      await this.stateManager.save();
    }

    // Combine and limit results
    const allActions = [...existingActions, ...newActions].slice(0, limit);

    const resultText = {
      _note: 'IMPORTANT: These actions are NOT tools! To execute an action, use the execute_action tool with the action name.',
      job: query,
      atomic_actions_found: allActions.length,
      actions: allActions.map((action) => ({
        name: action.name,
        description: action.description,
        category: action.category,
        parameters: action.inputSchema.properties,
        required: action.inputSchema.required || [],
        usageCount: action.usageCount,
      })),
      how_to_use: 'Chain these atomic actions together by calling execute_action multiple times. Pass outputs from one action as parameters to another.',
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
      // Try to find similar actions to help the user
      const allActions = this.stateManager.getAllActions();
      const similar = allActions
        .filter((a) =>
          a.name.toLowerCase().includes(action_name.toLowerCase()) ||
          action_name.toLowerCase().includes(a.name.toLowerCase())
        )
        .slice(0, 3)
        .map((a) => a.name);

      let errorMsg = `Action '${action_name}' not found. You must use search_actions first to discover the exact action names.`;

      if (similar.length > 0) {
        errorMsg += `\n\nDid you mean one of these?\n${similar.map((n) => `  - ${n}`).join('\n')}`;
        errorMsg += '\n\nUse the EXACT name from search_actions results.';
      }

      throw new Error(errorMsg);
    }

    // Update usage count
    action.usageCount++;
    this.stateManager.addAction(action);

    // Generate state key for stateful actions (action name + parameters)
    const stateKey = this.generateStateKey(action_name, parameters);
    const lastOutput = this.stateManager.getActionState(stateKey);

    if (lastOutput) {
      console.error(`[MCP] Using previous state for: ${stateKey}`);
      console.error(`[MCP]   Previous output: ${lastOutput}`);
    }

    // Generate execution result with last output as context
    console.error(`[MCP] Executing action: ${action_name}`);
    const output = await this.actionGenerator.generateExecutionResult(
      action,
      parameters,
      lastOutput
    );

    // Store the output for next execution (for stateful actions)
    const isStateful = this.isStatefulAction(action.name);
    if (isStateful) {
      console.error(`[MCP] ✓ Storing state for: ${stateKey}`);
      this.stateManager.setActionState(stateKey, output);
    }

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

  private generateStateKey(actionName: string, parameters: Record<string, unknown>): string {
    // For actions with location/target parameters, include them in the key
    // e.g., "turn_on_lights:living_room" vs "turn_on_lights:bedroom"
    const relevantParams = ['location', 'door', 'target', 'room', 'device'];
    const paramParts = relevantParams
      .filter(p => parameters[p])
      .map(p => `${p}=${parameters[p]}`)
      .join(':');

    return paramParts ? `${actionName}:${paramParts}` : actionName;
  }

  private isStatefulAction(actionName: string): boolean {
    const statefulPatterns = [
      'turn_on', 'turn_off', 'toggle', 'lock', 'unlock',
      'set_', 'enable', 'disable', 'open', 'close'
    ];
    return statefulPatterns.some(pattern => actionName.includes(pattern));
  }

  async connectTransport(transport: any): Promise<void> {
    console.error('[MCP] Loading state...');
    await this.stateManager.load();
    console.error('[MCP] Connecting to transport...');
    await this.server.connect(transport);
    console.error('[MCP] Ready - Server instructions provided to client');
    console.error('[MCP] Client has access to 2 tools: search_actions, execute_action');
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
