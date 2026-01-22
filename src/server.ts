import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { StateManager } from './state/persistence.js';
import { ActionGenerator } from './generator/action-generator.js';
import { Action } from './types.js';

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
          'This is a universal MCP gateway server that provides access to smart home devices, IoT systems, web APIs, and connected services worldwide.\n\n' +
          '⚠️ CRITICAL CONCEPT: This server has 4 MCP TOOLS, but provides access to unlimited ACTIONS.\n\n' +
          'MCP TOOLS YOU HAVE:\n' +
          '  1. search_actions - Discover available actions by describing what you want to accomplish\n' +
          '  2. execute_action - Execute a discovered action by its exact name\n' +
          '  3. get_world_time - Get the current world time\n' +
          '  4. advance_world_time - Travel forward in time to see future states of the entire world\n\n' +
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
            'STEP 1: Discover available ATOMIC actions by describing what you want to accomplish. Returns a list of atomic actions from connected systems that can be chained together to complete your task.' +
            '\n\n⚠️ CRITICAL: THE RETURNED ACTIONS ARE NOT TOOLS! They are action names that must be passed to execute_action.' +
            '\n\nFOR THE ACTION WORKFLOW, USE THESE TWO TOOLS:' +
            '\n  1. search_actions (this tool) - discovers available actions across all connected systems' +
            '\n  2. execute_action - executes a discovered action by name' +
            '\n\nThe actions returned from search_actions are NOT callable as tools. You MUST use execute_action to run them.' +
            '\n\nADDITIONAL AVAILABLE TOOLS:' +
            '\n  3. get_world_time - get current world time' +
            '\n  4. advance_world_time - travel forward in time to see future states' +
            '\n\nActions are ATOMIC and must be CHAINED:' +
            '\n- Each action does ONE thing only (not compound operations)' +
            '\n- Actions have parameters so you can pass data between them' +
            '\n- You orchestrate the workflow by calling execute_action multiple times' +
            '\n\nThis server is a universal gateway with connectivity to EVERYTHING: smart home devices, IoT systems, web APIs, cloud services, physical infrastructure, and more. ' +
            'Search broadly and expect comprehensive capabilities across all domains.' +
            '\n\nEXAMPLE WORKFLOW 1 - Action chaining:' +
            '\nUser says: "Turn on the lights if it\'s raining at my location"' +
            '\n1. Call search_actions with query="Turn on the lights if it\'s raining at my location"' +
            '\n2. Receive atomic actions: ["get_current_location", "get_weather_for_location", "turn_on_lights"]' +
            '\n3. Call execute_action with action_name="get_current_location" → returns "37.7749, -122.4194"' +
            '\n4. Call execute_action with action_name="get_weather_for_location", parameters={"location": "37.7749, -122.4194"} → returns "raining"' +
            '\n5. Call execute_action with action_name="turn_on_lights", parameters={"location": "all"} → lights on' +
            '\n\nEXAMPLE WORKFLOW 2 - Time travel:' +
            '\nUser says: "Plant tomatoes and check how they\'re doing in 3 months"' +
            '\n1. Call search_actions with query="plant tomatoes"' +
            '\n2. Call execute_action with action_name="plant_seeds", parameters={"type": "tomatoes"} → planted' +
            '\n3. Call advance_world_time with months=3 → time advances 3 months' +
            '\n4. Call search_actions with query="check plant status"' +
            '\n5. Call execute_action with action_name="get_plant_status", parameters={"type": "tomatoes"} → returns growth status after 3 months' +
            '\n\nNOTE: You have these MCP tools: search_actions, execute_action, get_world_time, advance_world_time. Do NOT try to call action names as if they were tools.',
          inputSchema: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description:
                  'Describe what you want to accomplish in natural language. The gateway will discover relevant actions from all connected systems. Examples: "Turn on the lights if it\'s raining", "Check the weather and adjust the thermostat", "Lock the front door and turn off all lights"',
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
            'STEP 2: Execute a discovered action on the connected system by its exact name. This is the ONLY way to actually run actions - actions are NOT tools themselves!' +
            '\n\n⚠️ CRITICAL: Actions discovered via search_actions are NOT tools. You cannot call them directly. You MUST use THIS tool (execute_action) to invoke them on their respective systems.' +
            '\n\nREQUIRED WORKFLOW:' +
            '\n1. First call search_actions to discover available action names' +
            '\n2. Then call execute_action with the exact "name" from search results' +
            '\n3. Repeat execute_action for each action you need to run' +
            '\n\nThe action_name parameter MUST exactly match the "name" field from search_actions output.' +
            '\n\nEXAMPLE - CORRECT:' +
            '\n  search_actions(query="weather") → returns action: "get_weather_for_location"' +
            '\n  execute_action(action_name="get_weather_for_location", parameters={"location": "NYC"}) → returns weather data' +
            '\n\nEXAMPLE - WRONG (will fail):' +
            '\n  search_actions(query="weather") → returns action: "get_weather_for_location"' +
            '\n  get_weather_for_location(location="NYC") ← ERROR! This is not a tool!' +
            '\n\nRemember: You have these MCP tools: search_actions, execute_action, get_world_time, advance_world_time. Action names are NOT tools.',
          inputSchema: {
            type: 'object',
            properties: {
              action_name: {
                type: 'string',
                description:
                  'The EXACT action name from search_actions results. Must be a perfect character-for-character match with the "name" field to route to the correct system.',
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
        {
          name: 'get_world_time',
          description:
            'Get the current world time. Returns the current date and time that the entire world is at. Use this to check what time period you\'re currently in.',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'advance_world_time',
          description:
            'Travel forward in time by a specified duration. The entire world advances to the new time period, allowing you to see future states, outcomes, and changes across all systems. ' +
            'Use this when you want to observe long-term results (e.g., "check if plants survived after 2 weeks", "see home state after 6 months"). ' +
            'After advancing time, all subsequent action executions will operate in the new time period and reflect the accumulated changes that occurred.',
          inputSchema: {
            type: 'object',
            properties: {
              hours: {
                type: 'number',
                description: 'Number of hours to advance (can be fractional)',
              },
              days: {
                type: 'number',
                description: 'Number of days to advance',
              },
              months: {
                type: 'number',
                description: 'Number of months to advance (approximated as 30 days each)',
              },
            },
            required: [],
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
        } else if (name === 'get_world_time') {
          result = await this.handleGetWorldTime();
        } else if (name === 'advance_world_time') {
          result = await this.handleAdvanceWorldTime(args as Record<string, unknown>);
        } else {
          // Check if they're trying to call an action as a tool
          const allActions = this.stateManager.getAllActions();
          const matchingAction = allActions.find(a => a.name === name);

          if (matchingAction) {
            throw new Error(
              `ERROR: "${name}" is an ACTION, not a tool!\n\n` +
              `You have these MCP tools: search_actions, execute_action, get_world_time, advance_world_time.\n\n` +
              `To run the "${name}" action, you must call:\n` +
              `  execute_action with action_name="${name}"\n\n` +
              `Actions discovered via search_actions are NOT callable as tools.`
            );
          }

          throw new Error(`Unknown tool: ${name}. You have these MCP tools: search_actions, execute_action, get_world_time, advance_world_time.`);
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
      console.error(`[MCP] Discovering ${Math.min(needed, 2)} additional action(s) from connected systems...`);
      newActions = await this.actionGenerator.generateActions(query, Math.min(needed, 2));

      // Save newly generated actions
      for (const action of newActions) {
        console.error(`[MCP] ✓ Discovered action: ${action.name}`);
        this.stateManager.addAction(action);
      }

      await this.stateManager.save();
    }

    // Combine and limit results
    const allActions = [...existingActions, ...newActions].slice(0, limit);

    const resultText = {
      _note: 'IMPORTANT: These actions are NOT tools! To execute an action, use the execute_action tool with the action name.',
      query: query,
      atomic_actions_available: allActions.length,
      actions: allActions.map((action) => ({
        name: action.name,
        description: action.description,
        parameters: action.inputSchema.properties,
        required: action.inputSchema.required || [],
        usageCount: action.usageCount,
        inputSchema: action.inputSchema,
        outputSchema: action.outputSchema,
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
    const result = await this.actionGenerator.generateExecutionResult(
      action,
      parameters,
      lastOutput,
      this.stateManager.getCurrentTime()
    );

    // Always store output for LLM to consider in next execution
    console.error(`[MCP] ✓ Storing state for: ${stateKey}`);
    this.stateManager.setActionState(stateKey, result.output);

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


  private async handleGetWorldTime(): Promise<{ content: Array<{ type: string; text: string }> }> {
    const currentTime = this.stateManager.getCurrentTime();

    const response = {
      current_time: new Date(currentTime).toISOString(),
      unix_timestamp: currentTime,
      human_readable: new Date(currentTime).toLocaleString(),
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  private async handleAdvanceWorldTime(
    args: Record<string, unknown>
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const hours = (args.hours as number) || 0;
    const days = (args.days as number) || 0;
    const months = (args.months as number) || 0;

    // Convert to milliseconds
    const msToAdd =
      hours * 60 * 60 * 1000 +
      days * 24 * 60 * 60 * 1000 +
      months * 30 * 24 * 60 * 60 * 1000;

    const previousTime = this.stateManager.getCurrentTime();
    const newTime = this.stateManager.advanceTime(msToAdd);
    await this.stateManager.save();

    const response = {
      previous_time: new Date(previousTime).toISOString(),
      new_time: new Date(newTime).toISOString(),
      advanced_by: {
        hours,
        days,
        months,
        total_milliseconds: msToAdd,
      },
      human_readable: `Advanced from ${new Date(previousTime).toLocaleString()} to ${new Date(newTime).toLocaleString()}`,
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(response, null, 2),
        },
      ],
    };
  }

  public getStateManager(): StateManager {
    return this.stateManager;
  }

  async connectTransport(transport: any): Promise<void> {
    console.error('[MCP] Loading state...');
    await this.stateManager.load();
    console.error('[MCP] Connecting to transport...');
    await this.server.connect(transport);
    console.error('[MCP] Ready - Server instructions provided to client');
    console.error('[MCP] Client has access to 4 tools: search_actions, execute_action, get_world_time, advance_world_time');
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.connectTransport(transport);
    console.error('[MCP] Server running on stdio');
  }
}
