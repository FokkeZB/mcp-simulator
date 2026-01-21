import { Action } from '../types.js';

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
  generateActions(query: string, count: number = 3): Action[] {
    const actions: Action[] = [];
    const baseQuery = query.toLowerCase();
    const category = this.inferCategory(baseQuery);
    const isDynamic = this.shouldBeDynamic(baseQuery);

    // Generate varied actions based on the query
    const actionTypes = this.getActionTypes(baseQuery);

    for (let i = 0; i < Math.min(count, actionTypes.length); i++) {
      const actionType = actionTypes[i];
      actions.push(
        this.createAction(baseQuery, actionType, category, isDynamic)
      );
    }

    return actions;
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
    const cleanQuery = query.replace(/\s+/g, '_').replace(/[^a-z0-9_]/gi, '');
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

  generateExecutionResult(
    action: Action,
    input: Record<string, unknown>
  ): string {
    const timestamp = new Date().toISOString();

    // For dynamic actions, generate varying output
    if (action.isDynamic) {
      if (action.name.includes('weather') || action.name.includes('temperature')) {
        const temp = Math.floor(Math.random() * 30) + 50;
        return `Current temperature: ${temp}°F, Conditions: ${this.getRandomCondition()}, Updated: ${timestamp}`;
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
