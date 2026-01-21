export interface Action {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  category?: string;
  isDynamic?: boolean;
  generatedAt: number;
  usageCount: number;
}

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
