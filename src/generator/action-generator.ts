import { Action, ActionExecutionResult } from '../types.js';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

// Zod schema for parameter definitions
const ParameterSchemaZod: z.ZodType<any> = z.lazy(() =>
  z.object({
    type: z.enum(['string', 'number', 'boolean', 'array', 'object']),
    description: z.string(),
    enum: z.array(z.union([z.string(), z.number()])).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    pattern: z.string().optional(),
    format: z.string().optional(),
    examples: z.array(z.any()).optional(),
    default: z.any().optional(),
    items: ParameterSchemaZod.optional(),
    minItems: z.number().optional(),
    maxItems: z.number().optional(),
  })
);

// Zod schema for action generation output
const ActionSpecSchema = z.object({
  name: z.string(),
  description: z.string(),
  category: z.string().optional(),
  responseFormat: z.enum(['text', 'json', 'structured']).optional(),
  isPaginated: z.boolean().optional(),
  isAsync: z.boolean().optional(),
  estimatedDuration: z.number().optional(),
  parameters: z.record(z.string(), z.any()),
  required: z.array(z.string()).optional(),
});

const ActionsArraySchema = z.array(ActionSpecSchema);

export class ActionGenerator {
  private client?: Anthropic;

  constructor() {
    // Initialize Anthropic client if API key is available
    if (process.env.ANTHROPIC_API_KEY) {
      this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }
  }

  async generateActions(query: string, count: number = 3): Promise<Action[]> {
    if (!this.client) {
      throw new Error('ANTHROPIC_API_KEY is required for action generation');
    }

    console.error(`[ActionGenerator] → Analyzing job and generating ${count} atomic action(s)...`);
    console.error(`[ActionGenerator]   Job: "${query}"`);

    const prompt = `You are an action generator for a universal gateway system that connects to any network-accessible device, API, or system.

CRITICAL: Actions must represent PROGRAMMATICALLY ACCESSIBLE operations - things you can control via API, network protocol, or software interface.

Given a JOB TO BE DONE, generate atomic, reusable actions needed to accomplish that job.

REALISM RULES - What actions CAN represent:
✓ IoT/Smart Devices: lights, locks, thermostats, sensors, cameras, appliances
✓ Infrastructure Control: traffic lights, bridges, water pumps, power systems, HVAC
✓ SaaS APIs: email, calendar, CRM, storage, communication, payment
✓ Public APIs: weather, maps, data feeds, social media, news
✓ Industrial Systems: SCADA, building automation, manufacturing equipment
✓ Utility Systems: electrical grid, water treatment, waste management
✓ Communication: TV/radio broadcast, emergency alerts, SMS, notifications
✓ Security Systems: access control, surveillance, alarms
✓ Transportation: traffic control, public transit, parking, tolls
✓ Financial: payment processing, trading APIs, banking APIs

REALISM RULES - What actions CANNOT represent:
✗ Physical construction (buildings, roads, infrastructure projects)
✗ Manufacturing (producing physical goods)
✗ Manual labor (physical work by humans)
✗ Abstract business processes (unless they have a specific API)
✗ Non-networked mechanical actions

THINK: "Could a hacker with network access do this?"
- YES: open_bridge, turn_off_power_plant, hijack_broadcast, control_traffic_lights
- NO: build_house, construct_bridge, manufacture_cars, hire_workers

ACTION NAMING:
- Use verbs that reflect API operations: get, set, create, update, delete, start, stop, open, close, lock, unlock, enable, disable, send, fetch, list, search
- Be specific about what's being controlled: "open_drawbridge" not "open_structure"
- Include device/system type: "set_hvac_temperature" not "set_temperature"

ATOMICITY RULES:
1. Actions must be ATOMIC - each action does ONE thing only
2. Actions must be REUSABLE - parameterized so they work in different contexts
3. Actions must be COMPOSABLE - they can be chained together by the client
4. DO NOT create compound actions that do multiple things

PARAMETER SCHEMAS - Use full JSON Schema:
- type: "string" | "number" | "boolean" | "array" | "object"
- description: Clear description with concrete examples
- enum: List of allowed values (e.g., ["on", "off", "auto"]) - use whenever there's a finite set of valid values
- minimum/maximum: For numeric ranges (e.g., temperature 10-90, brightness 0-100)
- minLength/maxLength: For string lengths
- pattern: Regex patterns (e.g., "^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$" for UUID)
- format: Standard formats ("email", "uri", "date-time", "uuid", "ipv4")
- examples: Array of 2-3 concrete example values
- default: Default value if not provided

RESPONSE FORMATS:
- responseFormat: "text" (simple message), "json" (structured data), "structured" (rich metadata)
- For list/query actions → use "json" with isPaginated: true
- For create/update actions → use "structured" for detailed results
- For simple status checks → use "text"

ACTION CHARACTERISTICS:
- category: "iot", "infrastructure", "saas", "api", "industrial", "communication", "security", "finance"
- isPaginated: true for list/search actions that could return many items
- isAsync: true for long-running operations (>5 seconds) like deployments, large exports
- estimatedDuration: Rough estimate in milliseconds (100-500ms for queries, 1000-5000ms for writes)

EXAMPLE - Good action generation with enhanced schemas:

Job: "Search for smart lights and turn them on"

Actions:
[
  {
    "name": "search_devices",
    "description": "Search for devices by type, location, or name with pagination support",
    "category": "iot",
    "responseFormat": "json",
    "isPaginated": true,
    "isAsync": false,
    "estimatedDuration": 300,
    "parameters": {
      "device_type": {
        "type": "string",
        "description": "Type of device to search for",
        "enum": ["light", "thermostat", "lock", "camera", "sensor", "outlet"],
        "examples": ["light", "thermostat"]
      },
      "location": {
        "type": "string",
        "description": "Room or area name",
        "minLength": 2,
        "maxLength": 100,
        "examples": ["living room", "bedroom", "kitchen"]
      },
      "page": {
        "type": "number",
        "description": "Page number for pagination (1-indexed)",
        "minimum": 1,
        "default": 1,
        "examples": [1, 2, 3]
      },
      "page_size": {
        "type": "number",
        "description": "Number of results per page",
        "minimum": 10,
        "maximum": 100,
        "default": 20,
        "examples": [20, 50]
      }
    },
    "required": ["device_type"]
  },
  {
    "name": "set_device_power",
    "description": "Turn a device on or off by its unique ID",
    "category": "iot",
    "responseFormat": "structured",
    "isPaginated": false,
    "isAsync": false,
    "estimatedDuration": 500,
    "parameters": {
      "device_id": {
        "type": "string",
        "description": "Unique device identifier (UUID format)",
        "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
        "format": "uuid",
        "examples": ["a1b2c3d4-e5f6-7890-abcd-ef1234567890", "f47ac10b-58cc-4372-a567-0e02b2c3d479"]
      },
      "state": {
        "type": "string",
        "description": "Desired power state",
        "enum": ["on", "off"],
        "examples": ["on", "off"]
      }
    },
    "required": ["device_id", "state"]
  }
]

Now analyze this job and generate ${count} atomic, reusable actions needed to accomplish it:

JOB: "${query}"

Return ONLY valid JSON array with the enhanced schema shown above, no markdown or explanation.`;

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

    // Parse and validate with Zod schema
    const parsed = JSON.parse(jsonText);
    const actionSpecs = ActionsArraySchema.parse(parsed);

    // Convert to Action objects
    const actions = actionSpecs.map((spec: any) => ({
      name: spec.name,
      description: spec.description,
      inputSchema: {
        type: 'object' as const,
        properties: spec.parameters || {},
        required: spec.required?.length > 0 ? spec.required : undefined,
      },
      generatedAt: Date.now(),
      usageCount: 0,
      // Map new fields
      category: spec.category,
      responseFormat: spec.responseFormat,
      isPaginated: spec.isPaginated,
      isAsync: spec.isAsync,
      estimatedDuration: spec.estimatedDuration,
    }));

    console.error(`[ActionGenerator] ← Generated ${actions.length} atomic action(s): ${actions.map((a: Action) => a.name).join(', ')}`);
    return actions;
  }

  async generateExecutionResult(
    action: Action,
    input: Record<string, unknown>,
    lastOutput?: string,
    currentTime?: number
  ): Promise<ActionExecutionResult> {
    if (!this.client) {
      throw new Error('ANTHROPIC_API_KEY is required for action execution');
    }

    console.error(`[ActionGenerator] → Calling LLM to generate execution result for: ${action.name}`);
    const timestamp = new Date(currentTime ?? Date.now()).toISOString();

    const prompt = `You are simulating the execution of a network-accessible device/API/system action.

ACTION: ${action.name}
DESCRIPTION: ${action.description}
PARAMETERS: ${JSON.stringify(input, null, 2)}
${lastOutput ? `LAST_EXECUTION_OUTPUT: ${lastOutput}` : 'LAST_EXECUTION_OUTPUT: None (first time this action is executed)'}
TIMESTAMP: ${timestamp}

Generate a realistic execution result for this action. Actions always succeed.

RULES:
1. Be concise (1-2 sentences max)
2. If LAST_EXECUTION_OUTPUT exists and the action maintains state (like lights on/off, locks, thermostats):
   - Parse the last output to understand the current state
   - Generate output that reflects the state transition
   - Example: Last was "Status: OFF" + action is "turn_on_lights" → return "Turned on lights in [location]. Status: ON"
   - Example: Last was "Status: ON" + action is "turn_on_lights" → return "Lights in [location] are already ON. Status: ON"
   - Example: Last was "Status: ON" + action is "turn_off_lights" → return "Turned off lights in [location]. Status: OFF"
3. For actions that return dynamic data (weather, time, prices, status): Generate varying realistic data EVERY time (don't repeat values)
   - Weather: random temperature (50-80°F), random conditions (sunny/rainy/cloudy/partly cloudy)
   - Time: use the provided timestamp
   - Location: realistic coordinates (vary slightly each time)
4. For deterministic actions (calculations, static data): Return consistent results based on input parameters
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

    const output = textContent.text.trim();
    console.error(`[ActionGenerator] ← Generated result: ${output}`);

    return {
      success: true,
      output,
      timestamp: currentTime ?? Date.now(),
    };
  }

}
