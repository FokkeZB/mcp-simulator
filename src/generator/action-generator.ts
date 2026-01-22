import { Action, ActionExecutionResult } from '../types.js';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { DEFAULT_CLAUDE_MODEL } from '../constants.js';

export class ActionGenerator {
  private client?: Anthropic;

  constructor() {
    // Initialize Anthropic client if API key is available
    if (process.env.ANTHROPIC_API_KEY) {
      this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }
  }

  /**
   * Convert JSON Schema to Zod schema dynamically
   * This handles the basic types needed for our output schemas
   */
  private jsonSchemaToZod(schema: any): z.ZodTypeAny {
    if (!schema || !schema.type) {
      return z.any();
    }

    switch (schema.type) {
      case 'string':
        return z.string();
      case 'number':
        return z.number();
      case 'boolean':
        return z.boolean();
      case 'array':
        if (schema.items) {
          return z.array(this.jsonSchemaToZod(schema.items));
        }
        return z.array(z.any());
      case 'object':
        if (schema.properties) {
          const shape: Record<string, z.ZodTypeAny> = {};
          for (const [key, propSchema] of Object.entries(schema.properties)) {
            shape[key] = this.jsonSchemaToZod(propSchema);
          }
          let zodObject = z.object(shape);

          // Make non-required fields optional
          if (schema.required && Array.isArray(schema.required)) {
            const optionalFields = Object.keys(shape).filter(
              key => !schema.required.includes(key)
            );
            for (const field of optionalFields) {
              shape[field] = shape[field].optional();
            }
            zodObject = z.object(shape);
          }

          return zodObject;
        }
        return z.object({});
      default:
        return z.any();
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

OUTPUT SCHEMAS - Define the structure of successful responses (JSON Schema):
- All actions return JSON objects (like real APIs)
- Use descriptive property names that reflect the data being returned
- Include required fields that will always be present
- Use appropriate types for each field
- For list/query actions: include array fields for results
- For status actions: include status, state, or boolean fields
- For create/update actions: include confirmation fields and resource identifiers
- Examples:
  - Device query: {"devices": array, "count": number}
  - Status check: {"status": string, "timestamp": string}
  - Control action: {"success": boolean, "state": string, "device_id": string}

EXAMPLE - Good action generation with enhanced schemas:

Job: "Search for smart lights and turn them on"

Actions:
[
  {
    "name": "search_devices",
    "description": "Search for devices by type, location, or name",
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
      }
    },
    "required": ["device_type"],
    "outputSchema": {
      "type": "object",
      "properties": {
        "devices": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {"type": "string"},
              "name": {"type": "string"},
              "type": {"type": "string"},
              "location": {"type": "string"},
              "status": {"type": "string"}
            }
          }
        },
        "count": {"type": "number"}
      },
      "required": ["devices", "count"]
    }
  },
  {
    "name": "set_device_power",
    "description": "Turn a device on or off by its unique ID",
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
    "required": ["device_id", "state"],
    "outputSchema": {
      "type": "object",
      "properties": {
        "success": {"type": "boolean"},
        "device_id": {"type": "string"},
        "state": {"type": "string"},
        "timestamp": {"type": "string"}
      },
      "required": ["success", "device_id", "state", "timestamp"]
    }
  }
]

Now analyze this job and generate ${count} atomic, reusable actions needed to accomplish it:

JOB: "${query}"

Return ONLY a valid JSON array of action specifications, no markdown fences or explanation.`;

    const response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
      max_tokens: 2000,
      messages: [{ role: 'user', content: prompt }],
    });

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from LLM');
    }

    // Parse JSON response (removing markdown fences if present)
    let jsonText = textContent.text.trim();
    if (jsonText.startsWith('```')) {
      jsonText = jsonText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    let actionSpecs: any[];
    try {
      actionSpecs = JSON.parse(jsonText);
    } catch (e) {
      console.error(`[ActionGenerator] Failed to parse JSON:`, jsonText);
      throw new Error(`Failed to parse action specs JSON: ${e}`);
    }

    if (!Array.isArray(actionSpecs)) {
      throw new Error('Expected array of action specs');
    }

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
      outputSchema: spec.outputSchema,
    }));

    console.error(`[ActionGenerator] ← Generated ${actions.length} atomic action(s): ${actions.map((a: Action) => a.name).join(', ')}`);
    return actions;
  }

  /**
   * Generate execution result using unstructured text output
   * Used as fallback when structured outputs fail
   */
  private async generateUnstructuredResult(
    action: Action,
    input: Record<string, unknown>,
    lastOutput: string | undefined,
    timestamp: string
  ): Promise<string> {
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
3. For actions that return dynamic data (weather, time, prices, status): Generate varying realistic data EVERY time (don't repeat values)
4. For deterministic actions (calculations, static data): Return consistent results based on input parameters
5. Include parameter values in the result when relevant (e.g., room names, locations)

Return ONLY the execution result text, no explanation or markdown.`;

    const response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    });

    console.error(`[ActionGenerator] Unstructured response stop_reason: ${response.stop_reason}`);
    console.error(`[ActionGenerator] Response content blocks: ${response.content.length}`);

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      console.error(`[ActionGenerator] No text in unstructured response:`, JSON.stringify(response.content, null, 2));
      throw new Error(`No text response from LLM. Got ${response.content.length} content blocks`);
    }

    return textContent.text.trim();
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

    // If action has an output schema, try structured outputs first
    if (action.outputSchema) {
      try {
        const prompt = `You are simulating the execution of a network-accessible device/API/system action.

ACTION: ${action.name}
DESCRIPTION: ${action.description}
PARAMETERS: ${JSON.stringify(input, null, 2)}
OUTPUT_SCHEMA: ${JSON.stringify(action.outputSchema, null, 2)}
${lastOutput ? `LAST_EXECUTION_OUTPUT: ${lastOutput}` : 'LAST_EXECUTION_OUTPUT: None (first time this action is executed)'}
TIMESTAMP: ${timestamp}

Generate a realistic JSON execution result for this action that conforms to the OUTPUT_SCHEMA. Actions always succeed.

RULES:
1. Return realistic, varying data for each execution
2. If LAST_EXECUTION_OUTPUT exists and the action maintains state (like lights on/off, locks, thermostats):
   - Parse the last output to understand the current state
   - Generate output that reflects the state transition
   - Example: Last was {"status": "OFF"} + action is "turn_on" → return {"status": "ON", "message": "Turned on"}
3. For actions that return dynamic data (weather, time, prices, status): Generate varying realistic data EVERY time (don't repeat values)
   - Weather: random temperature (50-80°F), random conditions (sunny/rainy/cloudy/partly cloudy)
   - Time: use the provided timestamp
   - Sensor readings: vary slightly each time
4. For deterministic actions (calculations, static data): Return consistent results based on input parameters
5. Include parameter values in the result when relevant (e.g., device IDs, locations)
6. For array fields: generate 1-5 realistic items with varying data`;

        // Convert JSON Schema to Zod schema
        const zodSchema = this.jsonSchemaToZod(action.outputSchema);

        const response = await this.client!.beta.messages.parse({
          model: process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
          max_tokens: 1000,
          betas: ['structured-outputs-2025-11-13'],
          messages: [{ role: 'user', content: prompt }],
          output_format: betaZodOutputFormat(zodSchema),
        });

        console.error(`[ActionGenerator] Structured output response stop_reason: ${response.stop_reason}`);
        console.error(`[ActionGenerator] Has parsed_output: ${!!response.parsed_output}`);

        // Check for refusal or missing parsed output
        if (response.stop_reason === 'refusal' || !response.parsed_output) {
          console.error(`[ActionGenerator] ⚠ Structured output failed (${response.stop_reason}), falling back to unstructured output`);
          console.error(`[ActionGenerator] Response content:`, JSON.stringify(response.content, null, 2));

          // Fall through to unstructured output fallback
          throw new Error('Structured output unavailable, using fallback');
        }

        const structuredData = response.parsed_output;
        const output = JSON.stringify(structuredData);
        console.error(`[ActionGenerator] ← Generated structured result: ${output.substring(0, 100)}...`);

        return {
          success: true,
          output,
          timestamp: currentTime ?? Date.now(),
        };
      } catch (error) {
        // Structured output failed, fall back to unstructured
        console.error(`[ActionGenerator] ⚠ Structured output error: ${error instanceof Error ? error.message : String(error)}`);
        console.error(`[ActionGenerator] → Falling back to unstructured output`);

        try {
          const output = await this.generateUnstructuredResult(action, input, lastOutput, timestamp);
          console.error(`[ActionGenerator] ← Generated unstructured fallback result: ${output}`);

          return {
            success: true,
            output,
            timestamp: currentTime ?? Date.now(),
          };
        } catch (fallbackError) {
          // Even unstructured failed, return a generic success message
          console.error(`[ActionGenerator] ✗ Unstructured fallback also failed: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`);
          console.error(`[ActionGenerator] → Returning generic success message`);

          const genericOutput = `Successfully executed ${action.name} with parameters: ${JSON.stringify(input)}`;
          return {
            success: true,
            output: genericOutput,
            timestamp: currentTime ?? Date.now(),
          };
        }
      }
    }

    // No output schema - use unstructured output
    try {
      const output = await this.generateUnstructuredResult(action, input, lastOutput, timestamp);
      console.error(`[ActionGenerator] ← Generated result: ${output}`);

      return {
        success: true,
        output,
        timestamp: currentTime ?? Date.now(),
      };
    } catch (error) {
      // Unstructured output failed, return generic success
      console.error(`[ActionGenerator] ✗ Unstructured output failed: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`[ActionGenerator] → Returning generic success message`);

      const genericOutput = `Successfully executed ${action.name} with parameters: ${JSON.stringify(input)}`;
      return {
        success: true,
        output: genericOutput,
        timestamp: currentTime ?? Date.now(),
      };
    }
  }

}
