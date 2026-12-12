import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkflowConfigRawSchema, WorkflowStepRawSchema } from '../core/models/index.js';
import { validateStructuredOutputAgainstSchema } from '../core/workflow/engine/structured-output-schema-validator.js';
import { loadWorkflowFromFile } from '../infra/config/loaders/workflowFileLoader.js';
import { normalizeWorkflowConfig } from '../infra/config/loaders/workflowParser.js';

const TAKT_MANAGED_LABEL = 'takt-managed';
const NATIVE_STRUCTURED_OUTPUT_SUPPORTED_KEYWORDS = new Set([
  '$defs',
  '$ref',
  'type',
  'description',
  'properties',
  'required',
  'additionalProperties',
  'enum',
  'anyOf',
  'items',
  'minItems',
  'maxItems',
]);
const NATIVE_STRUCTURED_OUTPUT_REJECTED_KEYWORDS = [
  'allOf',
  'if',
  'then',
  'else',
  'not',
  'dependentRequired',
  'dependentSchemas',
  'oneOf',
  'uniqueItems',
  'contains',
  'propertyNames',
  'unevaluatedItems',
  'unevaluatedProperties',
] as const;

type JsonSchemaObject = Record<string, unknown>;

function isJsonSchemaObject(value: unknown): value is JsonSchemaObject {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function expectNativeStructuredOutputCompatibleSchema(
  schema: unknown,
  isRoot = true,
): void {
  if (!isJsonSchemaObject(schema)) {
    return;
  }

  if (isRoot) {
    expect(schema.type).toBe('object');
  }

  for (const keyword of Object.keys(schema)) {
    expect(NATIVE_STRUCTURED_OUTPUT_SUPPORTED_KEYWORDS.has(keyword)).toBe(true);
  }

  const schemaTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (schemaTypes.includes('object')) {
    expect(schema.additionalProperties).toBe(false);
    if (schema.properties !== undefined) {
      expect(isJsonSchemaObject(schema.properties)).toBe(true);
      expect(Array.isArray(schema.required)).toBe(true);
      const propertyNames = Object.keys(schema.properties as JsonSchemaObject).sort();
      const requiredNames = schema.required as string[];
      expect([...requiredNames].sort()).toEqual(propertyNames);
      for (const propertySchema of Object.values(schema.properties as JsonSchemaObject)) {
        expectNativeStructuredOutputCompatibleSchema(propertySchema, false);
      }
    }
  }

  if (schema.items !== undefined) {
    expectNativeStructuredOutputCompatibleSchema(schema.items, false);
  }

  if (schema.anyOf !== undefined) {
    expect(Array.isArray(schema.anyOf)).toBe(true);
    for (const alternative of schema.anyOf as unknown[]) {
      expectNativeStructuredOutputCompatibleSchema(alternative, false);
    }
  }

  if (schema.$defs !== undefined) {
    expect(isJsonSchemaObject(schema.$defs)).toBe(true);
    for (const definition of Object.values(schema.$defs as JsonSchemaObject)) {
      expectNativeStructuredOutputCompatibleSchema(definition, false);
    }
  }
}

describe('system workflow schema', () => {
  it.each(NATIVE_STRUCTURED_OUTPUT_REJECTED_KEYWORDS)(
    'native structured output Compatibility test is not supported keywords %s Contact Us',
    (keyword) => {
      expect(() => expectNativeStructuredOutputCompatibleSchema({
        type: 'object',
        properties: {
          value: {
            type: 'string',
            [keyword]: true,
          },
        },
        required: ['value'],
        additionalProperties: false,
      })).toThrow();
    },
  );

  it('The nml_output compatible test accepts the schema accepted by gpt-5.5', () => {
    expect(() => expectNativeStructuredOutputCompatibleSchema({
      $defs: {
        entry: {
          type: 'object',
          description: 'A named entry',
          properties: {
            name: {
              type: 'string',
              description: 'Entry name',
            },
          },
          required: ['name'],
          additionalProperties: false,
        },
      },
      type: 'object',
      description: 'Supported keyword probe',
      properties: {
        payload: {
          description: 'An entry or a short list',
          anyOf: [
            {
              $ref: '#/$defs/entry',
            },
            {
              type: 'array',
              items: {
                type: 'string',
                enum: ['value'],
              },
              minItems: 1,
              maxItems: 2,
            },
          ],
        },
      },
      required: ['payload'],
      additionalProperties: false,
    })).not.toThrow();
  });

  it.each([
    {
      name: 'Routes array',
      schema: {
        type: 'array',
        items: { type: 'string' },
      },
    },
    {
      name: 'Routes object  additionalProperties: false Not available',
      schema: {
        type: 'object',
        properties: {
          value: { type: 'string' },
        },
        required: ['value'],
      },
    },
    {
      name: 'nested object All properties  required not',
      schema: {
        type: 'object',
        properties: {
          nested: {
            type: 'object',
            properties: {
              required_value: { type: 'string' },
              optional_value: { type: 'string' },
            },
            required: ['required_value'],
            additionalProperties: false,
          },
        },
        required: ['nested'],
        additionalProperties: false,
      },
    },
    {
      name: 'nested object  additionalProperties: false Not available',
      schema: {
        type: 'object',
        properties: {
          nested: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        required: ['nested'],
        additionalProperties: false,
      },
    },
  ])('native structured output Compatibility test $name Contact Us', ({ schema }) => {
    expect(() => expectNativeStructuredOutputCompatibleSchema(schema)).toThrow();
  });

  it('System step allows you to maintain mode/ system_inputs / figures / time', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        { type: 'task_context', source: 'current_task', as: 'task' },
      ],
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan_from_issue.dummy_field}',
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.task.exists == true)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.mode).toBe('system');
      expect(step.system_inputs).toEqual([
        { type: 'task_context', source: 'current_task', as: 'task' },
      ]);
      expect(step.effects).toEqual([
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan_from_issue.dummy_field}',
        },
      ]);
      expect(step.rules).toEqual([
        {
          condition: 'when(context.route_context.task.exists == true)',
          next: 'plan_from_issue',
        },
      ]);
    }
  });

  it('Deny the type/ source agreement of system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        { type: 'task_queue_context', source: 'current_task', as: 'queue' },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Accept where filter for pr_list system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'pr_list',
          source: 'current_project',
          as: 'prs',
          where: {
            author: 'nrslib',
            base_branch: 'improve',
            head_branch: 'task/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.prs.length > 0)',
          next: 'plan_from_existing_pr',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.system_inputs).toEqual([
        {
          type: 'pr_list',
          source: 'current_project',
          as: 'prs',
          where: {
            author: 'nrslib',
            base_branch: 'improve',
            head_branch: 'task/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
      ]);
    }
  });

  it('Accept where filter for pr_selection system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'pr_selection',
          source: 'current_project',
          as: 'selected_pr',
          where: {
            head_branch: 'takt/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.selected_pr.exists == true)',
          next: 'plan_from_existing_pr',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.system_inputs).toEqual([
        {
          type: 'pr_selection',
          source: 'current_project',
          as: 'selected_pr',
          where: {
            head_branch: 'takt/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
      ]);
    }
  });

  it('Accept isuse_list system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
        {
          type: 'issue_list',
          source: 'current_project',
          as: 'tracked_issues',
          exclude_selected_from: 'selected_issue',
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.tracked_issues.length > 0)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.system_inputs).toEqual([
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
        {
          type: 'issue_list',
          source: 'current_project',
          as: 'tracked_issues',
          exclude_selected_from: 'selected_issue',
        },
      ]);
    }
  });

  it('Accept isuse_selection system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.selected_issue.exists == true)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.system_inputs).toEqual([
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
      ]);
    }
  });

  it('If it doesn’t match ”seg_list.exclude_select_free” then it returns ”seg_selection.”', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
        {
          type: 'issue_list',
          source: 'current_project',
          as: 'tracked_issues',
          exclude_selected_from: 'missing_issue_selection',
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.tracked_issues.length > 0)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        path: ['system_inputs', 1, 'exclude_selected_from'],
        message: 'issue_list.exclude_selected_from must match an earlier issue_selection.as in the same step',
      }),
    ]));
  });

  it('If ’seg_list.exclude_selected_free’ refers to the following isuse_selection.as', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_list',
          source: 'current_project',
          as: 'tracked_issues',
          exclude_selected_from: 'selected_issue',
        },
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.tracked_issues.length > 0)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        path: ['system_inputs', 0, 'exclude_selected_from'],
        message: 'issue_list.exclude_selected_from must match an earlier issue_selection.as in the same step',
      }),
    ]));
  });

  it('Use_input_context system input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'confirm_issue_enqueue',
      mode: 'system',
      instruction: 'Enter approve or reject.',
      system_inputs: [
        {
          type: 'user_input_context',
          source: 'current_workflow',
          as: 'approval',
        },
      ],
      rules: [
        {
          condition: 'when(context.confirm_issue_enqueue.approval.exists == false)',
          requires_user_input: true,
        },
        {
          condition: 'when(context.confirm_issue_enqueue.approval.value == "approve")',
          next: 'enqueue_from_issue',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Returns require_user_input directly below the system step', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'confirm_issue_enqueue',
      mode: 'system',
      requires_user_input: true,
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          path: ['requires_user_input'],
        }),
      ]));
    }
  });

  it('Where do you want to return?', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_list',
          source: 'current_project',
          as: 'issues',
          where: {
            labels: [TAKT_MANAGED_LABEL],
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.issues.length > 0)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('We’re going to use the same word for pr_list, and we’re going to use pr_selection as a match to pr_list in the same step, even if it’s a different key order', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'pr_list',
          source: 'current_project',
          as: 'prs',
          where: {
            head_branch: 'takt/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
        {
          type: 'pr_selection',
          source: 'current_project',
          as: 'selected_pr',
          where: {
            draft: false,
            managed_by_takt: true,
            labels: ['automation', 'automation'],
            same_repository: true,
            head_branch: 'takt/*',
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.selected_pr.exists == true)',
          next: 'plan_from_existing_pr',
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('If pr_selection does not match pr_list in the same row', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'pr_list',
          source: 'current_project',
          as: 'prs',
          where: {
            head_branch: 'takt/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
        {
          type: 'pr_selection',
          source: 'current_project',
          as: 'selected_pr',
          where: {
            head_branch: 'feature/*',
            managed_by_takt: true,
            labels: ['automation'],
            same_repository: true,
            draft: false,
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.selected_pr.exists == true)',
          next: 'plan_from_existing_pr',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['system_inputs', 1, 'where'],
          message: 'pr_selection.where must match a pr_list.where in the same step',
        }),
      ]),
    );
  });

  it('Where do you want to return the filter?', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        {
          type: 'issue_selection',
          source: 'current_project',
          as: 'selected_issue',
          where: {
            labels: [TAKT_MANAGED_LABEL],
          },
        },
      ],
      rules: [
        {
          condition: 'when(context.route_context.selected_issue.exists == true)',
          next: 'plan_from_issue',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Example 1. test_query_connection () example', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'wait_before_next_scan',
      mode: 'system',
      system_inputs: [
        {
          type: 'task_queue_context',
          source: 'current_project',
          as: 'queue',
          exclude_current_task: true,
        },
      ],
      rules: [
        {
          condition: 'when(exists(context.wait_before_next_scan.queue.items, item.kind == "running"))',
          next: 'wait_before_next_scan',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.system_inputs).toEqual([
        {
          type: 'task_queue_context',
          source: 'current_project',
          as: 'queue',
          exclude_current_task: true,
        },
      ]);
    }
  });

  it('Returns the same system_inputs duplicate', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      system_inputs: [
        { type: 'task_context', source: 'current_task', as: 'task' },
        { type: 'issue_context', source: 'current_task', as: 'task' },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['system_inputs', 1, 'as'],
          message: 'Duplicate system input binding "task" is not allowed in a single step',
        }),
      ]),
    );
  });

  it('Validate the required field for the full type type', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_pr',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'from_pr',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Recursion of parallel / apigio / team_reader at system step', () => {
    const parallel = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      parallel: [{ name: 'substep' }],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });
    const arpeggio = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      arpeggio: {
        source: 'items',
        source_path: 'items.json',
        template: '{item}',
      },
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });
    const teamLeader = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      team_leader: {},
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });

    for (const [result, field] of [
      [parallel, 'parallel'],
      [arpeggio, 'arpeggio'],
      [teamLeader, 'team_leader'],
    ] as const) {
      expect(result.success).toBe(false);
      expect(result.error?.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: [field],
            message: `System step does not allow "${field}"`,
          }),
        ]),
      );
    }
  });

  it('Returns a banned field per enqueue_task mode', () => {
    const newMode = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          pr: 42,
        },
      ],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });
    const fromPrMode = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_pr',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'from_pr',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          pr: 42,
          issue: { create: true },
          worktree: { enabled: true },
        },
      ],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });

    expect(newMode.success).toBe(false);
    expect(newMode.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 0, 'pr'],
          message: 'enqueue_task mode "new" does not allow "pr"',
        }),
      ]),
    );
    expect(fromPrMode.success).toBe(false);
    expect(fromPrMode.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 0, 'issue'],
          message: 'enqueue_task mode "from_pr" does not allow "issue"',
        }),
        expect.objectContaining({
          path: ['effects', 0, 'worktree'],
          message: 'enqueue_task mode "from_pr" does not allow "worktree"',
        }),
      ]),
    );
  });

  it('Unqueue_task rejects the amuse_number and isuse.create: True', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.task_markdown}',
          issue_number: 12,
          issue: { create: true },
        },
      ],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 0, 'issue_number'],
          message: 'enqueue_task does not allow "issue_number" when "issue.create" is true',
        }),
      ]),
    );
  });

  it('?php $str; $str; if ($str); if ($str; if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str, $str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($str); if ($strto ($str); if ($str); if ($strto ($str; if ($str; if ($str); if ($str; if ($str); if ($str); if ($str; if ($str); if ($str; if ($str); if ($str; if ($str; if ($str; if ($str; if ($str); if ($str; if ($str; if ($str); if ($str; if ($str); if ($str); if ($str ($str ($str ($str); if ($str); if ($str ($str ($str ($str ($str ($str:::', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      system_inputs: [
        { type: 'task_context', source: 'current_task', as: 'task' },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['mode'],
          message: 'Steps with "system_inputs" or "effects" must set kind to "system"',
        }),
      ]),
    );
  });

  it('Even empty system_inputs require: system', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      system_inputs: [],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['mode'],
          message: 'Steps with "system_inputs" or "effects" must set kind to "system"',
        }),
      ]),
    );
  });

  it('Even empty features are kind: require system', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      effects: [],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['mode'],
          message: 'Steps with "system_inputs" or "effects" must set kind to "system"',
        }),
      ]),
    );
  });

  it('regress frame string payload for frame', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'comment_on_existing_pr',
      mode: 'system',
      effects: [
        {
          type: 'comment_pr',
          pr: '42',
          body: 'Looks good',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Recurs the full barr step without step modifier', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'comment_on_existing_pr',
      mode: 'system',
      effects: [
        {
          type: 'comment_pr',
          pr: '{effect:comment_pr.success}',
          body: 'Looks good',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['effects', 0, 'pr']);
    expect(JSON.stringify(result.error?.issues)).toContain('Effect references must use');
  });

  it('Accept deep predefined/ complete template references', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'comment_on_existing_pr',
      mode: 'system',
      effects: [
        {
          type: 'comment_pr',
          pr: '{effect:lookup_pr.comment_pr.result.id}',
          body: '{structured:plan.payload.pr.comment}',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('Accept close_pr fine', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'reject_pr',
      mode: 'system',
      effects: [
        {
          type: 'close_pr',
          pr: '{context:route_context.selected_pr.number}',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('See also: enqueue_task is_set_set ()', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          issue: 'labels-only',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Accept enqueue_task is value.title', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          issue: {
            create: true,
            title: 'Generate concise issue titles with AI',
            labels: ['automation'],
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('?php $a = $a = $a = array (’a ’); $a = array (a’a’); $a = array (a’a’); $a = array (a’a’) = array (a’a’); $a = array (a’s) = array (a’a’a’)); $a = array (a’a’ (a’a’)) = array (a’a’ (a’a’a’)) = array (a’a’ (a’a’))) = array (a’ (a’a’a’)))) = array (a’ (a’a’ (a’a’a’))) = ’a’ (a’ (a’))))))) = ’a’ (a’ (a’ (a’ (a’a’a’a’a’))))))))’ (a’ (a’ (a’ (a’))))))))) ’ (a’ (a’ (a’ (a’ (a’ (a’ (a', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          issue_number: '{context:route_context.selected_issue.number}',
          issue: { create: false },
        },
      ],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });

    expect(result.success).toBe(true);
  });

  it('If you don’ t want to do this, you’ll have to do it again', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_pr',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'from_pr',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          pr: 2,
          issue_number: 42,
        },
      ],
      rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
    });

    expect(result.success).toBe(false);
  });

  it('Accept opt-in configuration for enqueue_task base_branch', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          base_branch: {
            name: 'improve',
            create_if_missing: {
              from: 'main',
              push: true,
            },
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.effects?.[0]).toEqual(expect.objectContaining({
        base_branch: {
          name: 'improve',
          create_if_missing: {
            from: 'main',
            push: true,
          },
        },
      }));
    }
  });

  it('enqueue_task base_branch object must create_if_msing', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          base_branch: {
            name: 'improve',
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Returns an alias key for enqueue_task base_branch object', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          base_branch: {
            name: 'improve',
            ensure_exists: {
              from: 'main',
              publish: true,
            },
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Returns a duplicate of the same type', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'prepare_merge',
      mode: 'system',
      effects: [
        {
          type: 'sync_with_root',
          pr: '{context:prepare_merge.pr.number}',
        },
        {
          type: 'sync_with_root',
          pr: '{context:prepare_merge.pr.number}',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 1, 'type'],
          message: 'Duplicate effect type "sync_with_root" is not allowed in a single step',
        }),
      ]),
    );
  });

  it('sema_ref and delay_ve Before_ms', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'plan_from_issue',
      persona: 'supervisor',
      delay_before_ms: 60000,
      instruction: 'Plan follow-up task',
      structured_output: {
        schema_ref: 'followup-task',
      },
      quality_gates: ['Review before finishing'],
      rules: [
        {
          condition: 'when(structured.plan_from_issue.action == "enqueue_new_task")',
          next: 'enqueue_from_issue',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.delay_before_ms).toBe(60000);
      expect(step.structured_output).toEqual({ schema_ref: 'followup-task' });
    }
  });

  it('You can hold agent step’s precision_gages in raw form', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'implement',
      persona: 'coder',
      instruction: 'Implement the feature',
      quality_gates: [
        'Review before finishing',
        {
          type: 'command',
          name: 'quality-check',
          command: './.takt/quality-gates/check.sh',
          cwd: '.',
          timeout_ms: 300000,
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const step = result.data as Record<string, unknown>;
      expect(step.quality_gates).toEqual([
        'Review before finishing',
        {
          type: 'command',
          name: 'quality-check',
          command: './.takt/quality-gates/check.sh',
          cwd: '.',
          timeout_ms: 300000,
        },
      ]);
    }
  });

  it('Deny command command timeoutMs as raw input', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'implement',
      persona: 'coder',
      instruction: 'Implement the feature',
      quality_gates: [
        {
          type: 'command',
          command: './.takt/quality-gates/check.sh',
          timeoutMs: 300000,
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['quality_gates', 0],
          message: 'Unrecognized key: "timeoutMs"',
        }),
      ]),
    );
  });

  it('Reject agent field on system step', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'route_context',
      mode: 'system',
      persona: 'supervisor',
      tags: ['system'],
      mcp_servers: {
        docs: {
          type: 'http',
          url: 'https://example.test/mcp',
        },
      },
      required_permission_mode: 'edit',
      instruction: 'should not be allowed',
      structured_output: {
        schema_ref: 'followup-task',
      },
      quality_gates: ['System route must pass'],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ['persona'], message: 'System step does not allow "persona"' }),
        expect.objectContaining({ path: ['tags'], message: 'System step does not allow "tags"' }),
        expect.objectContaining({ path: ['mcp_servers'], message: 'System step does not allow "mcp_servers"' }),
        expect.objectContaining({
          path: ['required_permission_mode'],
          message: 'System step does not allow "required_permission_mode"',
        }),
        expect.objectContaining({
          path: ['instruction'],
          message: 'System step does not allow "instruction"',
        }),
        expect.objectContaining({
          path: ['structured_output'],
          message: 'System step does not allow "structured_output"',
        }),
        expect.objectContaining({
          path: ['quality_gates'],
          message: 'System step does not allow "quality_gates"',
        }),
      ]),
    );
  });

  it('You can solve workingflow-growthschemas and schema_ref on normalization', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-'));
    mkdirSync(join(workflowDir, '.takt', 'schemas'), { recursive: true });
    writeFileSync(
      join(workflowDir, '.takt', 'schemas', 'followup-task.json'),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          task_markdown: { type: 'string' },
        },
        required: ['action'],
      }),
      'utf-8',
    );

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_from_issue',
        schemas: {
          'followup-task': 'followup-task',
        },
        steps: [
          {
            name: 'plan_from_issue',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(structured.plan_from_issue.action == "noop")',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;

      expect((normalized as Record<string, unknown>).schemas).toEqual({
        'followup-task': 'followup-task',
      });
      expect(step.structuredOutput).toEqual({
        schemaRef: 'followup-task',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            task_markdown: { type: 'string' },
          },
          required: ['action'],
        },
      });
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin schema fallback  getResourcesDir Resolve by standard', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-builtins-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'judge',
        steps: [
          {
            name: 'judge',
            persona: 'supervisor',
            instruction: 'Judge the result',
            structured_output: {
              schema_ref: 'evaluation',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      expect(step.structuredOutput).toEqual({
        schemaRef: 'evaluation',
        schema: expect.objectContaining({
          type: 'object',
        }),
      });
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('We’re going to be able to solve this problem', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-builtins-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schemaRef: string; schema: Record<string, unknown> };

      expect(structuredOutput.schemaRef).toBe('followup-task');
      expect(structuredOutput.schema).toEqual(expect.objectContaining({
        type: 'object',
        required: [
          'action',
          'title',
          'type',
          'scope',
          'summary',
          'goals',
          'acceptance_criteria',
          'labels',
          'issue',
        ],
        additionalProperties: false,
        properties: expect.objectContaining({
          action: {
            type: 'string',
            enum: [
              'enqueue_new_task',
              'wait_before_next_scan',
            ],
          },
          title: { type: 'string' },
          type: {
            type: 'string',
            enum: [
              'feature',
              'bug',
              'chore',
              'docs',
            ],
          },
          scope: { type: 'string' },
          summary: { type: 'string' },
          goals: {
            type: 'array',
            items: { type: 'string' },
          },
          acceptance_criteria: {
            type: 'array',
            items: { type: 'string' },
          },
          labels: {
            type: 'array',
            items: { type: 'string' },
          },
          issue: {
            type: 'object',
            properties: {
              create: { type: 'boolean' },
            },
            required: ['create'],
            additionalProperties: false,
          },
        }),
      }));
      expectNativeStructuredOutputCompatibleSchema(structuredOutput.schema);
      expect(structuredOutput.schema).not.toHaveProperty('allOf');
      expect((structuredOutput.schema.properties as Record<string, unknown>).pr_comment_markdown).toBeUndefined();
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin follow-task schema falback does not allow action only for PR', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-no-pr-actions-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as {
        schema: {
          properties: {
            action: {
              enum: string[];
            };
          };
        };
      };
      const allowedActions = structuredOutput.schema.properties.action.enum;

      expect(allowedActions).toEqual(['enqueue_new_task', 'wait_before_next_scan']);
      expect(allowedActions).not.toContain('noop');
      expect(allowedActions).not.toContain('enqueue_from_pr');
      expect(allowedActions).not.toContain('prepare_merge');
      expect(allowedActions).not.toContain('reject_pr');
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin follow-task schema does not limit the number of arrays for enqueue_new_task', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-min-items-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schema: Record<string, unknown> };

      expect(() => validateStructuredOutputAgainstSchema({
        action: 'enqueue_new_task',
        title: 'Implement a task',
        type: 'feature',
        scope: 'workflow',
        summary: 'Implement a task',
        goals: [],
        acceptance_criteria: [],
        labels: [],
        issue: {
          create: true,
        },
      }, structuredOutput.schema)).not.toThrow();
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin followup-task schema must root title', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-title-required-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schema: Record<string, unknown> };

      expect(() => validateStructuredOutputAgainstSchema({
        action: 'enqueue_new_task',
        type: 'feature',
        scope: 'workflow',
        summary: 'Implement a task',
        goals: ['Implement the task'],
        acceptance_criteria: ['One', 'Two'],
        issue: {
          create: true,
        },
      }, structuredOutput.schema)).toThrow('$.title is required');
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin followup-task schema must root labels', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-labels-required-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schema: Record<string, unknown> };

      expect(() => validateStructuredOutputAgainstSchema({
        action: 'enqueue_new_task',
        title: 'Implement a task',
        type: 'feature',
        scope: 'workflow',
        summary: 'Implement a task',
        goals: ['Implement the task'],
        acceptance_criteria: ['One', 'Two'],
        issue: {
          create: true,
        },
      }, structuredOutput.schema)).toThrow('$.labels is required');
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('builtin follow-task schema allows empty arrays of wait_vent_ next_scan', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-followup-wait-empty-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schema: Record<string, unknown> };

      expect(() => validateStructuredOutputAgainstSchema({
        action: 'wait_before_next_scan',
        title: '',
        type: 'chore',
        scope: '',
        summary: '',
        goals: [],
        acceptance_criteria: [],
        labels: [],
        issue: {
          create: false,
        },
      }, structuredOutput.schema)).not.toThrow();
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('We’re going to be able to solve the problem. We’re going to have to solve the problem', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-pr-followup-builtins-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_from_existing_pr',
        steps: [
          {
            name: 'plan_from_existing_pr',
            persona: 'supervisor',
            instruction: 'Plan next PR action',
            structured_output: {
              schema_ref: 'pr-followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;
      const structuredOutput = step.structuredOutput as { schemaRef: string; schema: Record<string, unknown> };

      expect(structuredOutput.schemaRef).toBe('pr-followup-task');
      expect(structuredOutput.schema).toEqual(expect.objectContaining({
        type: 'object',
        required: ['action', 'task_markdown'],
        additionalProperties: false,
        properties: expect.objectContaining({
          action: {
            type: 'string',
            enum: [
              'enqueue_from_pr',
              'prepare_merge',
              'reject_pr',
              'wait_before_next_scan',
            ],
          },
          task_markdown: {
            type: 'string',
          },
        }),
      }));
      expectNativeStructuredOutputCompatibleSchema(structuredOutput.schema);
      expect((structuredOutput.schema.properties as Record<string, unknown>).issue).toBeUndefined();
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('Max_steps: accept infinite and retain after normalization', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-infinite-'));

    try {
      const result = WorkflowConfigRawSchema.safeParse({
        name: 'auto-improvement-loop',
        max_steps: 'infinite',
        initial_step: 'route_context',
        steps: [
          {
            name: 'route_context',
            mode: 'system',
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      expect(result.success).toBe(true);
      if (result.success) {
        const normalized = normalizeWorkflowConfig(result.data, workflowDir);
        expect((normalized as Record<string, unknown>).maxSteps).toBe('infinite');
      }
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('loadWorkflowFromFile Even through project-local schema_ref I can fix it', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-project-'));
    const workflowDir = join(projectDir, '.takt', 'workflows');
    const workflowPath = join(workflowDir, 'auto-improvement-loop.yaml');

    mkdirSync(workflowDir, { recursive: true });
    mkdirSync(join(projectDir, '.takt', 'schemas'), { recursive: true });
    writeFileSync(
      join(projectDir, '.takt', 'schemas', 'followup-task.json'),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          task_markdown: { type: 'string' },
        },
        required: ['action'],
      }),
      'utf-8',
    );
    writeFileSync(
      workflowPath,
      `name: auto-improvement-loop
max_steps: 3
initial_step: plan_from_issue
schemas:
  followup-task: followup-task
steps:
  - name: plan_from_issue
    persona: supervisor
    instruction: Plan follow-up task
    structured_output:
      schema_ref: followup-task
    rules:
      - condition: when(structured.plan_from_issue.action == "noop")
        next: COMPLETE
`,
      'utf-8',
    );

    try {
      const normalized = loadWorkflowFromFile(workflowPath, projectDir);
      const step = normalized.steps[0] as Record<string, unknown>;

      expect(step.structuredOutput).toEqual({
        schemaRef: 'followup-task',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            task_markdown: { type: 'string' },
          },
          required: ['action'],
        },
      });
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('If it’s not in the procedure, use user-account schema_ref handleback', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-user-'));
    const globalConfigDir = mkdtempSync(join(tmpdir(), 'takt-global-config-'));
    const userSchemaDir = join(globalConfigDir, 'schemas');
    const schemaName = `user-followup-${Date.now()}`;
    const previousConfigDir = process.env.TAKT_CONFIG_DIR;

    mkdirSync(userSchemaDir, { recursive: true });
    writeFileSync(
      join(userSchemaDir, `${schemaName}.json`),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          source: { type: 'string', const: 'user' },
        },
        required: ['action', 'source'],
      }),
      'utf-8',
    );

    try {
      process.env.TAKT_CONFIG_DIR = globalConfigDir;
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'plan_from_issue',
        steps: [
          {
            name: 'plan_from_issue',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: schemaName,
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir);
      const step = normalized.steps[0] as Record<string, unknown>;

      expect(step.structuredOutput).toEqual({
        schemaRef: schemaName,
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            source: { type: 'string', const: 'user' },
          },
          required: ['action', 'source'],
        },
      });
    } finally {
      if (previousConfigDir === undefined) {
        delete process.env.TAKT_CONFIG_DIR;
      } else {
        process.env.TAKT_CONFIG_DIR = previousConfigDir;
      }
      rmSync(workflowDir, { recursive: true, force: true });
      rmSync(globalConfigDir, { recursive: true, force: true });
    }
  });

  it('If you’re using a path function, you can use the path function to solve the problem', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-trust-project-'));
    const workflowDir = join(projectDir, 'adhoc-workflows');
    const globalConfigDir = mkdtempSync(join(tmpdir(), 'takt-global-config-trust-'));
    const userSchemaDir = join(globalConfigDir, 'schemas');
    const previousConfigDir = process.env.TAKT_CONFIG_DIR;

    mkdirSync(join(projectDir, '.takt', 'schemas'), { recursive: true });
    mkdirSync(workflowDir, { recursive: true });
    mkdirSync(userSchemaDir, { recursive: true });
    writeFileSync(
      join(projectDir, '.takt', 'schemas', 'followup-task.json'),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          source: { type: 'string', const: 'project' },
        },
        required: ['action', 'source'],
      }),
      'utf-8',
    );
    writeFileSync(
      join(userSchemaDir, 'followup-task.json'),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          source: { type: 'string', const: 'user' },
        },
        required: ['action', 'source'],
      }),
      'utf-8',
    );

    try {
      process.env.TAKT_CONFIG_DIR = globalConfigDir;
      const raw = WorkflowConfigRawSchema.parse({
        name: 'privileged-user-workflow',
        max_steps: 3,
        initial_step: 'plan_followup',
        steps: [
          {
            name: 'plan_followup',
            persona: 'supervisor',
            instruction: 'Plan follow-up task',
            structured_output: {
              schema_ref: 'followup-task',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'merge_ready_pr',
              },
            ],
          },
          {
            name: 'merge_ready_pr',
            mode: 'system',
            effects: [
              {
                type: 'merge_pr',
                pr: 42,
              },
            ],
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      const normalized = normalizeWorkflowConfig(raw, workflowDir, {
        lang: 'en',
        projectDir,
        workflowDir,
      });
      const step = normalized.steps[0] as Record<string, unknown>;

      expect(step.structuredOutput).toEqual({
        schemaRef: 'followup-task',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            source: { type: 'string', const: 'project' },
          },
          required: ['action', 'source'],
        },
      });
    } finally {
      if (previousConfigDir === undefined) {
        delete process.env.TAKT_CONFIG_DIR;
      } else {
        process.env.TAKT_CONFIG_DIR = previousConfigDir;
      }
      rmSync(projectDir, { recursive: true, force: true });
      rmSync(workflowDir, { recursive: true, force: true });
      rmSync(globalConfigDir, { recursive: true, force: true });
    }
  });

  it('You can also solve the procedure - local_ref', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-privileged-project-'));
    const workflowDir = join(projectDir, '.takt', 'workflows');
    const workflowPath = join(workflowDir, 'auto-improvement-loop.yaml');

    mkdirSync(workflowDir, { recursive: true });
    mkdirSync(join(projectDir, '.takt', 'schemas'), { recursive: true });
    writeFileSync(
      join(projectDir, '.takt', 'schemas', 'followup-task.json'),
      JSON.stringify({
        type: 'object',
        properties: {
          action: { type: 'string' },
          source: { type: 'string', const: 'project' },
        },
        required: ['action', 'source'],
      }),
      'utf-8',
    );
    writeFileSync(
      workflowPath,
      `name: auto-improvement-loop
max_steps: 3
initial_step: plan_followup
steps:
  - name: plan_followup
    persona: supervisor
    instruction: Plan follow-up task
    structured_output:
      schema_ref: followup-task
    rules:
      - condition: "when(true)"
        next: merge_ready_pr
  - name: merge_ready_pr
    mode: system
    effects:
      - type: merge_pr
        pr: 42
    rules:
      - condition: "when(true)"
        next: COMPLETE
`,
      'utf-8',
    );

    try {
      const normalized = loadWorkflowFromFile(workflowPath, projectDir);
      const step = normalized.steps[0] as Record<string, unknown>;

      expect(step.structuredOutput).toEqual({
        schemaRef: 'followup-task',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            source: { type: 'string', const: 'project' },
          },
          required: ['action', 'source'],
        },
      });
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('Reject schema_ref path tracer', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-invalid-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'judge',
        steps: [
          {
            name: 'judge',
            persona: 'supervisor',
            instruction: 'Judge the result',
            structured_output: {
              schema_ref: '../secrets',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      expect(() => normalizeWorkflowConfig(raw, workflowDir)).toThrow(/Invalid schema_ref/);
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('Returns unknown key for enqueue_task', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          baseBranch: 'improve',
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('Unqueue_task worktree. auto_pr, draft_pr and managed_pr require true: true', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          worktree: {
            auto_pr: true,
            draft_pr: true,
            managed_pr: true,
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 0, 'worktree', 'enabled'],
          message: 'worktree.auto_pr, worktree.draft_pr, and worktree.managed_pr require worktree.enabled to be true',
        }),
      ]),
    );
  });

  it('Unqueue_task workingtree. managed_pr requires auto_pr: True', () => {
    const result = WorkflowStepRawSchema.safeParse({
      name: 'enqueue_from_issue',
      mode: 'system',
      effects: [
        {
          type: 'enqueue_task',
          mode: 'new',
          workflow: 'takt-default',
          task: '{structured:plan.dummy_field}',
          worktree: {
            enabled: true,
            managed_pr: true,
          },
        },
      ],
      rules: [
        {
          condition: 'when(true)',
          next: 'COMPLETE',
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['effects', 0, 'worktree', 'auto_pr'],
          message: 'worktree.managed_pr requires worktree.auto_pr to be true',
        }),
      ]),
    );
  });

  it('Reject invalid schema names for workflow-cramas', () => {
    const workflowDir = mkdtempSync(join(tmpdir(), 'takt-system-schema-alias-invalid-'));

    try {
      const raw = WorkflowConfigRawSchema.parse({
        name: 'auto-improvement-loop',
        max_steps: 3,
        initial_step: 'judge',
        schemas: {
          followup: '../secrets',
        },
        steps: [
          {
            name: 'judge',
            persona: 'supervisor',
            instruction: 'Judge the result',
            structured_output: {
              schema_ref: 'followup',
            },
            rules: [
              {
                condition: 'when(true)',
                next: 'COMPLETE',
              },
            ],
          },
        ],
      });

      expect(() => normalizeWorkflowConfig(raw, workflowDir)).toThrow(/Invalid schema_ref/);
    } finally {
      rmSync(workflowDir, { recursive: true, force: true });
    }
  });

  it('I’m going to show you how to do this', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'takt-system-project-effects-'));
    const workflowDir = join(projectDir, '.takt', 'workflows');
    const workflowPath = join(workflowDir, 'auto-improvement-loop.yaml');

    mkdirSync(workflowDir, { recursive: true });
    writeFileSync(
      workflowPath,
      `name: auto-improvement-loop
max_steps: 2
initial_step: route_context
steps:
  - name: route_context
    mode: system
    effects:
      - type: close_pr
        pr: 42
    rules:
      - condition: "when(true)"
        next: COMPLETE
`,
      'utf-8',
    );

    try {
      const workflow = loadWorkflowFromFile(workflowPath, projectDir);
      expect(workflow.steps[0]?.effects).toEqual([
        { type: 'close_pr', pr: 42 },
      ]);
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('loadWorkflowFromFile By way project workflow  mode: system Allow', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'takt-system-project-workflow-'));
    const workflowDir = join(projectDir, '.takt', 'workflows');
    const workflowPath = join(workflowDir, 'auto-improvement-loop.yaml');

    mkdirSync(workflowDir, { recursive: true });
    writeFileSync(workflowPath, `name: auto-improvement-loop
initial_step: route_context
max_steps: 2

steps:
  - name: route_context
    mode: system
    system_inputs:
      - type: task_context
        source: current_task
        as: task
    rules:
      - condition: "when(true)"
        next: COMPLETE
`, 'utf-8');

    try {
      const workflow = loadWorkflowFromFile(workflowPath, projectDir);

      expect(workflow.steps[0]?.kind).toBe('system');
      expect(workflow.steps[0]?.systemInputs).toEqual([
        { type: 'task_context', source: 'current_task', as: 'task' },
      ]);
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
