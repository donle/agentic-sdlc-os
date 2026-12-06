/**
 * @file schemaValidator.ts
 * @description 零外部依赖的轻量递归 JSON Schema 校验器，用于动态契约 (`DynamicJsonArtifactContract`)、
 * 自定义 Agent 输出校验与 Playground 上岗评测断言。
 */

export interface JsonSchemaNode {
  readonly type?: string | ReadonlyArray<string>;
  readonly required?: ReadonlyArray<string>;
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  readonly items?: JsonSchemaNode;
  readonly minItems?: number;
  readonly minLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly enum?: ReadonlyArray<unknown>;
  readonly additionalProperties?: boolean | JsonSchemaNode;
}

function matchesSingleType(value: unknown, expectedType: string): boolean {
  switch (expectedType) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    default:
      return true;
  }
}

function validateNode(
  value: unknown,
  schema: JsonSchemaNode,
  path: string,
  violations: string[],
): void {
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = allowed.some((t) => matchesSingleType(value, t));
    if (!ok) {
      violations.push(
        `字段 [${path}] 类型不匹配：期望 ${allowed.join('|')}，实际为 ${describeType(value)}`,
      );
      return;
    }
  }

  if (schema.enum !== undefined && schema.enum.length > 0) {
    if (!schema.enum.some((allowed) => Object.is(allowed, value))) {
      violations.push(
        `字段 [${path}] 取值不在允许枚举内（允许：${schema.enum.map(String).join(', ')}）`,
      );
    }
  }

  if (typeof value === 'string' && schema.minLength !== undefined) {
    if (value.trim().length < schema.minLength) {
      violations.push(`字段 [${path}] 长度不足（至少 ${schema.minLength} 字符）`);
    }
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (schema.minimum !== undefined && value < schema.minimum) {
      violations.push(`字段 [${path}] 数值 ${value} 小于下限 ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      violations.push(`字段 [${path}] 数值 ${value} 大于上限 ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      violations.push(
        `数组 [${path}] 元素数量不足（至少 ${schema.minItems} 项，当前 ${value.length} 项）`,
      );
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i += 1) {
        validateNode(value[i], schema.items, `${path}[${i}]`, violations);
      }
    }
    return;
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (record[reqKey] === undefined) {
          violations.push(`缺少必填字段 [${path === '$' ? reqKey : `${path}.${reqKey}`}]`);
        }
      }
    }
    const props = schema.properties ?? {};
    for (const [key, propSchema] of Object.entries(props)) {
      if (record[key] !== undefined) {
        validateNode(record[key], propSchema, path === '$' ? key : `${path}.${key}`, violations);
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) {
        if (!(key in props)) {
          violations.push(
            `存在 Schema 未允许的额外字段 [${path === '$' ? key : `${path}.${key}`}]`,
          );
        }
      }
    } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      for (const [key, val] of Object.entries(record)) {
        if (!(key in props)) {
          validateNode(
            val,
            schema.additionalProperties,
            path === '$' ? key : `${path}.${key}`,
            violations,
          );
        }
      }
    }
  }
}

function describeType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

/**
 * 校验任意数据是否满足 JSON Schema 约束，返回违规说明数组（空数组 = 校验通过）。
 */
export function validateJsonSchema(
  data: unknown,
  schema: Record<string, unknown> | JsonSchemaNode,
  rootLabel = '$',
): ReadonlyArray<string> {
  const violations: string[] = [];
  validateNode(data, schema as JsonSchemaNode, rootLabel, violations);
  return violations;
}
