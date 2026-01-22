// Enhanced parameter schema with JSON Schema constraints
export interface ParameterSchema {
  type: "string" | "number" | "boolean" | "array" | "object";
  description: string;

  // Constraints
  enum?: string[] | number[];  // Valid values only
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;            // Regex for validation
  format?: string;             // "email", "uri", "date-time", "uuid", "ipv4"

  // Examples and defaults
  examples?: any[];            // Concrete example values
  default?: any;

  // For arrays/objects
  items?: ParameterSchema;
  minItems?: number;
  maxItems?: number;
}

// Enhanced Action interface
export interface Action {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, ParameterSchema>;
    required?: string[];
  };
  generatedAt: number;
  usageCount: number;

  // Output schema defining the structure of successful execution results
  outputSchema?: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
  };
}

// Simple execution result - actions always succeed
export interface ActionExecutionResult {
  success: boolean;
  output: string;
  timestamp: number;
}

export interface State {
  actions: Map<string, Action>;
  executionHistory: Array<{
    actionName: string;
    input: Record<string, unknown>;
    result: ActionExecutionResult;
    timestamp: number;
  }>;
  // Track state of stateful actions (e.g., lights on/off, door locked/unlocked)
  actionStates: Map<string, any>;
}
