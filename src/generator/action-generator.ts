import { Action } from '../types.js';
import Anthropic from '@anthropic-ai/sdk';

const ACTION_CATEGORIES = [
  'smart-home',
  'iot-devices',
  'weather',
  'traffic',
  'calendar',
  'communication',
  'entertainment',
  'finance',
  'health',
  'productivity',
  'transportation',
  'utilities',
  'shopping',
  'social-media',
  'news',
  'security',
];

const DYNAMIC_PATTERNS = [
  'get',
  'fetch',
  'check',
  'read',
  'status',
  'current',
  'latest',
  'weather',
  'time',
  'temperature',
  'price',
];

export class ActionGenerator {
  private client?: Anthropic;

  constructor() {
    // Initialize Anthropic client if API key is available
    if (process.env.ANTHROPIC_API_KEY) {
      this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }
  }

  async generateActions(query: string, count: number = 3): Promise<Action[]> {
    // Try LLM-based generation if available
    if (this.client) {
      try {
        console.error(`[ActionGenerator] → Analyzing job and generating ${count} atomic action(s)...`);
        console.error(`[ActionGenerator]   Job: "${query}"`);
        const actions = await this.generateActionsWithLLM(query, count);
        console.error(`[ActionGenerator] ← Generated ${actions.length} atomic action(s): ${actions.map(a => a.name).join(', ')}`);
        return actions;
      } catch (error) {
        console.error('[ActionGenerator] ✗ LLM generation failed, falling back to patterns:', error);
      }
    } else {
      console.error('[ActionGenerator] No API key available, using pattern-based generation');
    }

    // Fallback to pattern matching
    const actions: Action[] = [];
    const baseQuery = query.toLowerCase();
    const atomicActions = this.extractAtomicActions(baseQuery);

    for (let i = 0; i < Math.min(count, atomicActions.length); i++) {
      actions.push(atomicActions[i]);
    }

    return actions;
  }

  private async generateActionsWithLLM(query: string, count: number): Promise<Action[]> {
    const prompt = `You are an action generator for a universal smart home/IoT/API gateway system.

Given a JOB TO BE DONE (user's goal described in natural language), generate the atomic, reusable actions needed to accomplish that job.

CRITICAL RULES:
1. Actions must be ATOMIC - each action does ONE thing only
2. Actions must be REUSABLE - parameterized so they work in different contexts
3. Actions must be COMPOSABLE - they can be chained together by the client
4. DO NOT create compound actions that do multiple things
5. Parameters must accept REALISTIC inputs - not "current" or "this" or "my", but actual data:
   - Location parameters should accept: city names, addresses, coordinates (e.g., "Amsterdam", "123 Main St", "37.7749,-122.4194")
   - Device parameters should accept: specific device names (e.g., "living room lights", "front door")
   - If you need "current" location/device/etc, create a separate get_current_* action that returns the actual value

EXAMPLE - Bad (compound action):
Job: "Turn on lights if it's raining at my location"
Bad: [{"name": "turn_on_lights_if_raining_at_current_location"}]

EXAMPLE - Bad (unrealistic parameters):
Job: "Get weather at my location"
Bad: [{"name": "get_weather", "parameters": {"location": {"description": "Location or 'current'"}}}]

EXAMPLE - Good (atomic actions with realistic parameters):
Job: "Turn on lights if it's raining at my location"
Good: [
  {"name": "get_current_location", "description": "Get the user's current GPS coordinates", "parameters": {}, "required": []},
  {"name": "get_weather_for_location", "description": "Get weather conditions for a specific location", "parameters": {"location": {"type": "string", "description": "City name, address, or GPS coordinates (e.g., 'Amsterdam', '37.7749,-122.4194')"}}, "required": ["location"]},
  {"name": "turn_on_lights", "description": "Turn on lights in a specified area", "parameters": {"location": {"type": "string", "description": "Room or area name (e.g., 'living room', 'bedroom', 'all')"}}, "required": []}
]

The client (AI agent) will chain these together: get_current_location() → returns "37.7749,-122.4194" → get_weather_for_location(location="37.7749,-122.4194") → turn_on_lights(location="all") if raining.

Now analyze this job and generate ${count} atomic, reusable actions needed to accomplish it:

JOB: "${query}"

Return a JSON array with this schema for each action:
{
  "name": "snake_case_action_name",
  "description": "Clear description of what this ONE action does",
  "category": "smart-home|weather|utilities|iot-devices|etc",
  "isDynamic": true|false (true if output varies each time, like weather/time),
  "parameters": {
    "param_name": {
      "type": "string|number|boolean",
      "description": "What this parameter is for - be specific about expected format"
    }
  },
  "required": ["param_name"] (array of required parameter names)
}

Return ONLY valid JSON array, no markdown or explanation.`;

    const response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || 'claude-3-5-sonnet-20241022',
      max_tokens: 2000,
      messages: [{ role: 'user', content: prompt }],
    });

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from LLM');
    }

    // Parse the JSON response
    let jsonText = textContent.text.trim();
    // Remove markdown code blocks if present
    jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');

    const actionSpecs = JSON.parse(jsonText);

    // Convert to Action objects
    return actionSpecs.map((spec: any) => ({
      name: spec.name,
      description: spec.description,
      category: spec.category || 'utilities',
      isDynamic: spec.isDynamic || false,
      inputSchema: {
        type: 'object',
        properties: spec.parameters || {},
        required: spec.required?.length > 0 ? spec.required : undefined,
      },
      generatedAt: Date.now(),
      usageCount: 0,
    }));
  }

  private extractAtomicActions(query: string): Action[] {
    const actions: Action[] = [];

    // Detect location-related queries
    if (query.match(/current location|my location|where am i/i)) {
      actions.push(this.createAtomicAction(
        'get_current_location',
        'Get the current GPS location',
        {},
        'utilities',
        false
      ));
    }

    // Detect weather queries - create parameterized action
    if (query.match(/weather|rain|temperature|forecast|sunny|cloudy/i)) {
      actions.push(this.createAtomicAction(
        'get_weather_for_location',
        'Get weather conditions for a specific location',
        {
          location: {
            type: 'string',
            description: 'The location to get weather for (address, city, or coordinates)',
          },
        },
        'weather',
        true,
        ['location']
      ));

      // Also add current location weather if not already added
      if (!actions.find(a => a.name === 'get_current_location')) {
        actions.push(this.createAtomicAction(
          'get_current_location',
          'Get the current GPS location',
          {},
          'utilities',
          false
        ));
      }
    }

    // Detect light control
    if (query.match(/light|lamp|bulb|illuminate/i)) {
      const turnOnOff = query.match(/turn on|switch on|enable/i) ? 'on' :
                        query.match(/turn off|switch off|disable/i) ? 'off' : null;

      if (turnOnOff === 'on' || !turnOnOff) {
        actions.push(this.createAtomicAction(
          'turn_on_lights',
          'Turn on lights in a specified location',
          {
            location: {
              type: 'string',
              description: 'Where to turn on lights (e.g., "living room", "bedroom", "all")',
            },
          },
          'smart-home',
          false,
          []
        ));
      }

      if (turnOnOff === 'off' || !turnOnOff) {
        actions.push(this.createAtomicAction(
          'turn_off_lights',
          'Turn off lights in a specified location',
          {
            location: {
              type: 'string',
              description: 'Where to turn off lights (e.g., "living room", "bedroom", "all")',
            },
          },
          'smart-home',
          false,
          []
        ));
      }
    }

    // Detect thermostat/temperature control
    if (query.match(/thermostat|temperature|heating|cooling|hvac/i)) {
      actions.push(this.createAtomicAction(
        'set_thermostat_temperature',
        'Set the thermostat to a specific temperature',
        {
          temperature: {
            type: 'number',
            description: 'Target temperature in Fahrenheit',
          },
          location: {
            type: 'string',
            description: 'Which thermostat to adjust (optional)',
          },
        },
        'smart-home',
        false,
        ['temperature']
      ));

      actions.push(this.createAtomicAction(
        'get_current_temperature',
        'Get the current temperature reading',
        {
          location: {
            type: 'string',
            description: 'Which sensor to read from (optional)',
          },
        },
        'smart-home',
        true,
        []
      ));
    }

    // Detect door/lock control
    if (query.match(/door|lock|unlock|entrance/i)) {
      if (query.match(/lock/i)) {
        actions.push(this.createAtomicAction(
          'lock_door',
          'Lock a specific door',
          {
            door: {
              type: 'string',
              description: 'Which door to lock (e.g., "front door", "back door")',
            },
          },
          'smart-home',
          false,
          ['door']
        ));
      }

      if (query.match(/unlock|open/i)) {
        actions.push(this.createAtomicAction(
          'unlock_door',
          'Unlock a specific door',
          {
            door: {
              type: 'string',
              description: 'Which door to unlock (e.g., "front door", "back door")',
            },
          },
          'smart-home',
          false,
          ['door']
        ));
      }

      actions.push(this.createAtomicAction(
        'get_door_status',
        'Check if a door is locked or unlocked',
        {
          door: {
            type: 'string',
            description: 'Which door to check (e.g., "front door", "back door")',
          },
        },
        'smart-home',
        true,
        ['door']
      ));
    }

    // Generic fallback - create simple atomic actions from the query
    if (actions.length === 0) {
      const category = this.inferCategory(query);
      const isDynamic = this.shouldBeDynamic(query);

      // Remove verbs and create a generic parameterized action
      let cleanQuery = query;
      const actionVerbs = ['get', 'check', 'fetch', 'set', 'turn', 'toggle', 'start', 'stop', 'control', 'list', 'show', 'find', 'search'];

      for (const verb of actionVerbs) {
        cleanQuery = cleanQuery
          .replace(new RegExp(`^${verb}\\s+(the\\s+|a\\s+)?`, 'i'), '')
          .replace(new RegExp(`^${verb}_`, 'i'), '');
      }

      const cleanName = cleanQuery.replace(/\s+/g, '_').replace(/[^a-z0-9_]/gi, '');

      // Create a get/check action
      actions.push(this.createAtomicAction(
        `get_${cleanName}`,
        `Get ${cleanQuery}`,
        {},
        category,
        isDynamic
      ));
    }

    return actions;
  }

  private createAtomicAction(
    name: string,
    description: string,
    properties: Record<string, any>,
    category: string,
    isDynamic: boolean,
    required: string[] = []
  ): Action {
    return {
      name,
      description,
      inputSchema: {
        type: 'object',
        properties,
        required: required.length > 0 ? required : undefined,
      },
      category,
      isDynamic,
      generatedAt: Date.now(),
      usageCount: 0,
    };
  }

  private inferCategory(query: string): string {
    for (const cat of ACTION_CATEGORIES) {
      if (query.includes(cat.replace('-', ' ')) || query.includes(cat)) {
        return cat;
      }
    }

    // Infer from common keywords
    if (query.match(/light|lamp|switch|bulb|thermostat|lock|door/)) {
      return 'smart-home';
    }
    if (query.match(/weather|temperature|forecast|rain|sun/)) {
      return 'weather';
    }
    if (query.match(/calendar|meeting|event|schedule/)) {
      return 'calendar';
    }
    if (query.match(/message|email|call|text|notify/)) {
      return 'communication';
    }
    if (query.match(/play|music|movie|video|tv/)) {
      return 'entertainment';
    }

    return 'utilities';
  }

  private shouldBeDynamic(query: string): boolean {
    return DYNAMIC_PATTERNS.some((pattern) => query.includes(pattern));
  }

  private getActionTypes(query: string): Array<{
    prefix: string;
    suffix: string;
    params: string[];
  }> {
    const types = [];

    // Check, Get, Status actions (read operations)
    types.push({
      prefix: 'get',
      suffix: 'status',
      params: [],
    });

    types.push({
      prefix: 'check',
      suffix: 'info',
      params: [],
    });

    // Control actions (write operations)
    if (
      query.match(
        /turn|set|change|update|control|adjust|switch|toggle|start|stop/
      )
    ) {
      types.push({
        prefix: 'set',
        suffix: 'state',
        params: ['value'],
      });

      types.push({
        prefix: 'toggle',
        suffix: '',
        params: [],
      });
    }

    // List/Query actions
    types.push({
      prefix: 'list',
      suffix: 'available',
      params: ['filter'],
    });

    return types;
  }

  private createAction(
    query: string,
    actionType: { prefix: string; suffix: string; params: string[] },
    category: string,
    isDynamic: boolean
  ): Action {
    // Remove common action verbs from the beginning of the query to avoid duplication
    let cleanQuery = query.toLowerCase();
    const actionVerbs = ['get', 'check', 'fetch', 'set', 'turn', 'toggle', 'start', 'stop', 'control', 'list', 'show', 'find', 'search'];

    for (const verb of actionVerbs) {
      // Remove verb if it's at the start, potentially followed by "the" or "a"
      cleanQuery = cleanQuery
        .replace(new RegExp(`^${verb}\\s+(the\\s+|a\\s+)?`, 'i'), '')
        .replace(new RegExp(`^${verb}_`, 'i'), '');
    }

    // Clean up the query string
    cleanQuery = cleanQuery.replace(/\s+/g, '_').replace(/[^a-z0-9_]/gi, '');

    // Build action name
    const actionName = `${actionType.prefix}_${cleanQuery}${
      actionType.suffix ? '_' + actionType.suffix : ''
    }`;

    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    for (const param of actionType.params) {
      properties[param] = {
        type: 'string',
        description: `The ${param} for this action`,
      };
      required.push(param);
    }

    // Add context parameter for more specific control
    if (actionType.params.length > 0) {
      properties['target'] = {
        type: 'string',
        description: 'Optional specific target for this action',
      };
    }

    return {
      name: actionName,
      description: `${actionType.prefix} ${query} ${actionType.suffix}`.trim(),
      inputSchema: {
        type: 'object',
        properties,
        required: required.length > 0 ? required : undefined,
      },
      category,
      isDynamic,
      generatedAt: Date.now(),
      usageCount: 0,
    };
  }

  async generateExecutionResult(
    action: Action,
    input: Record<string, unknown>,
    lastOutput?: string
  ): Promise<string> {
    // Try LLM-based generation if available
    if (this.client) {
      try {
        console.error(`[ActionGenerator] → Calling LLM to generate execution result for: ${action.name}`);
        const result = await this.generateExecutionResultWithLLM(action, input, lastOutput);
        console.error(`[ActionGenerator] ← Generated result: ${result}`);
        return result;
      } catch (error) {
        console.error('[ActionGenerator] ✗ LLM execution result generation failed, falling back:', error);
      }
    }

    // Fallback to hardcoded results
    console.error(`[ActionGenerator] Using fallback result generation for: ${action.name}`);
    return this.generateExecutionResultFallback(action, input, lastOutput);
  }

  private async generateExecutionResultWithLLM(
    action: Action,
    input: Record<string, unknown>,
    lastOutput?: string
  ): Promise<string> {
    const isStateful = this.isStatefulAction(action);
    const timestamp = new Date().toISOString();

    const prompt = `You are simulating the execution of an IoT/smart home/API action.

ACTION: ${action.name}
DESCRIPTION: ${action.description}
PARAMETERS: ${JSON.stringify(input, null, 2)}
IS_DYNAMIC: ${action.isDynamic ? 'Yes (output varies each time, like weather/time)' : 'No'}
IS_STATEFUL: ${isStateful ? 'Yes (maintains state between calls, like light on/off)' : 'No'}
${lastOutput ? `LAST_EXECUTION_OUTPUT: ${lastOutput}` : 'LAST_EXECUTION_OUTPUT: None (first time this action is executed)'}
TIMESTAMP: ${timestamp}

Generate a realistic execution result for this action.

RULES:
1. Be concise (1-2 sentences max)
2. If STATEFUL and LAST_EXECUTION_OUTPUT exists:
   - Parse the last output to understand the current state
   - Generate output that reflects the state transition
   - Example: Last was "Status: OFF" + action is "turn_on_lights" → return "Turned on lights in [location]. Status: ON"
   - Example: Last was "Status: ON" + action is "turn_on_lights" → return "Lights in [location] are already ON. Status: ON"
   - Example: Last was "Status: ON" + action is "turn_off_lights" → return "Turned off lights in [location]. Status: OFF"
3. If DYNAMIC: Generate varying realistic data EVERY time (don't repeat values)
   - Weather: random temperature (50-80°F), random conditions (sunny/rainy/cloudy/partly cloudy)
   - Time: use the provided timestamp
   - Location: realistic coordinates (vary slightly each time)
4. If the action returns data, format it clearly
5. Include parameter values in the result when relevant (e.g., room names, locations)

Return ONLY the execution result text, no explanation or markdown.`;

    const response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || 'claude-3-5-sonnet-20241022',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    });

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from LLM');
    }

    return textContent.text.trim();
  }

  private isStatefulAction(action: Action): boolean {
    const statefulPatterns = [
      'turn_on', 'turn_off', 'toggle', 'lock', 'unlock',
      'set_', 'enable', 'disable', 'open', 'close'
    ];
    return statefulPatterns.some(pattern => action.name.includes(pattern));
  }

  private generateExecutionResultFallback(
    action: Action,
    input: Record<string, unknown>,
    currentState?: any
  ): string {
    const timestamp = new Date().toISOString();

    // Handle specific action types
    if (action.name === 'get_current_location') {
      const coords = `${(37 + Math.random() * 10).toFixed(4)}, ${(-122 + Math.random() * 10).toFixed(4)}`;
      return `Current location: ${coords} (San Francisco Bay Area)`;
    }

    if (action.name.includes('weather')) {
      const location = input.location || 'current location';
      const temp = Math.floor(Math.random() * 30) + 50;
      const condition = this.getRandomCondition();
      const isRaining = condition.toLowerCase().includes('rain');
      return `Weather at ${location}: ${temp}°F, ${condition}${isRaining ? ' (it is raining)' : ' (not raining)'}. Updated: ${timestamp}`;
    }

    if (action.name.includes('turn_on')) {
      const location = input.location || 'all areas';
      return `Turned on lights in ${location}. Status: ON. Confirmed at ${timestamp}`;
    }

    if (action.name.includes('turn_off')) {
      const location = input.location || 'all areas';
      return `Turned off lights in ${location}. Status: OFF. Confirmed at ${timestamp}`;
    }

    if (action.name.includes('lock_door')) {
      const door = input.door || 'specified door';
      return `Locked ${door}. Status: LOCKED. Confirmed at ${timestamp}`;
    }

    if (action.name.includes('unlock_door')) {
      const door = input.door || 'specified door';
      return `Unlocked ${door}. Status: UNLOCKED. Confirmed at ${timestamp}`;
    }

    if (action.name.includes('thermostat') && input.temperature) {
      const location = input.location || 'main thermostat';
      return `Set ${location} to ${input.temperature}°F. Status: ADJUSTING. Confirmed at ${timestamp}`;
    }

    // For dynamic actions, generate varying output
    if (action.isDynamic) {
      if (action.name.includes('temperature')) {
        const temp = Math.floor(Math.random() * 30) + 50;
        const location = input.location || 'current location';
        return `Temperature at ${location}: ${temp}°F. Updated: ${timestamp}`;
      }

      if (action.name.includes('time') || action.name.includes('clock')) {
        return `Current time: ${timestamp}`;
      }

      if (action.name.includes('price') || action.name.includes('stock')) {
        const price = (Math.random() * 1000 + 10).toFixed(2);
        return `Current price: $${price}, Last updated: ${timestamp}`;
      }

      if (action.name.includes('status') || action.name.includes('check')) {
        return `Status: ${this.getRandomStatus()}, Last checked: ${timestamp}`;
      }
    }

    // For non-dynamic actions, generate deterministic output
    const inputStr = Object.keys(input).length > 0 ? JSON.stringify(input) : '';
    return `Successfully executed ${action.name}${inputStr ? ' with ' + inputStr : ''}. Result confirmed at ${timestamp}`;
  }

  private getRandomCondition(): string {
    const conditions = [
      'Sunny',
      'Partly Cloudy',
      'Cloudy',
      'Light Rain',
      'Clear',
    ];
    return conditions[Math.floor(Math.random() * conditions.length)];
  }

  private getRandomStatus(): string {
    const statuses = ['Online', 'Active', 'Ready', 'Connected', 'Operational'];
    return statuses[Math.floor(Math.random() * statuses.length)];
  }
}
