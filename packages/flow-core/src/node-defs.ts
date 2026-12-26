import {
  BRANCH_LABEL_MAX,
  MIN_OUTPUTS,
  SINGLE_OUTPUT_KEY,
  type FlowConfigValue,
  type FlowNode,
  type FlowNodeData,
  type FlowNodeType,
  type FlowOutputSpec,
  type FlowPosition,
} from "./types";

export type NodeCategory = "start" | "steps" | "logic" | "advanced";

export interface SelectOption {
  label: string;
  value: string;
}

export type ConfigField =
  | {
      key: string;
      label: string;
      kind: "text";
      placeholder?: string;
      maxLength: number;
      optional?: boolean;
      help?: string;
    }
  | {
      key: string;
      label: string;
      kind: "select";
      options: SelectOption[];
      optional?: boolean;
      help?: string;
    }
  | {
      key: string;
      label: string;
      kind: "number";
      min: number;
      max: number;
      unit?: string;
      optional?: boolean;
      help?: string;
    };

export interface NodeDef {
  type: FlowNodeType;
  label: string;
  description: string;
  category: NodeCategory;
  defaultTitle: string;
  defaultSubtitle: string;
  /** Accent color used for the icon tile and handles. */
  accent: string;
  accentSoft: string;
  configFields: ConfigField[];
  configDefaults?: Record<string, FlowConfigValue>;
  /** Branch nodes expose multiple labeled outputs. */
  branches?: "conditional" | "parallel" | "decision";
  help?: string;
}

export const CATEGORY_LABELS: Record<NodeCategory, string> = {
  start: "Start",
  steps: "Steps",
  logic: "Logic",
  advanced: "Advanced",
};

export const NODE_DEFS: Record<FlowNodeType, NodeDef> = {
  trigger: {
    type: "trigger",
    label: "Trigger",
    description: "Initiate workflows",
    category: "start",
    defaultTitle: "Start Workflow",
    defaultSubtitle: "Trigger",
    accent: "#3B6FF5",
    accentSoft: "#EAF0FF",
    configFields: [
      {
        key: "triggerType",
        label: "Trigger type",
        kind: "select",
        options: [
          { label: "Manual", value: "manual" },
          { label: "Webhook", value: "webhook" },
          { label: "Schedule", value: "schedule" },
        ],
      },
    ],
    configDefaults: { triggerType: "manual" },
  },
  action: {
    type: "action",
    label: "Action",
    description: "Perform tasks",
    category: "steps",
    defaultTitle: "New action",
    defaultSubtitle: "Action",
    accent: "#0EA5A4",
    accentSoft: "#E1F7F5",
    configFields: [
      { key: "system", label: "System", kind: "text", placeholder: "e.g. HubSpot", maxLength: 80, optional: true },
      {
        key: "operation",
        label: "Operation",
        kind: "text",
        placeholder: "e.g. Create ticket",
        maxLength: 80,
        optional: true,
      },
    ],
  },
  notification: {
    type: "notification",
    label: "Notification",
    description: "Send alerts or notifications",
    category: "steps",
    defaultTitle: "Notify someone",
    defaultSubtitle: "Notification",
    accent: "#F59E0B",
    accentSoft: "#FEF3D7",
    configFields: [
      {
        key: "channel",
        label: "Channel",
        kind: "select",
        options: [
          { label: "Email", value: "email" },
          { label: "In-app", value: "in_app" },
          { label: "Slack", value: "slack" },
          { label: "Webhook", value: "webhook" },
        ],
      },
    ],
    configDefaults: { channel: "email" },
  },
  conditional: {
    type: "conditional",
    label: "Conditional",
    description: "Branch the workflow",
    category: "logic",
    defaultTitle: "Check condition",
    defaultSubtitle: "Conditional",
    accent: "#8B5CF6",
    accentSoft: "#F1EBFF",
    branches: "conditional",
    configFields: [
      {
        key: "expression",
        label: "Condition",
        kind: "text",
        placeholder: "e.g. Request is urgent",
        maxLength: 200,
        optional: true,
        help: "A label for readers. Nothing is evaluated.",
      },
    ],
  },
  delay: {
    type: "delay",
    label: "Delay",
    description: "Pause the workflow",
    category: "logic",
    defaultTitle: "Wait and proceed",
    defaultSubtitle: "Fixed Delay",
    accent: "#64748B",
    accentSoft: "#EEF2F7",
    configFields: [
      { key: "durationValue", label: "Duration", kind: "number", min: 1, max: 999 },
      {
        key: "durationUnit",
        label: "Unit",
        kind: "select",
        options: [
          { label: "Minutes", value: "minutes" },
          { label: "Hours", value: "hours" },
          { label: "Days", value: "days" },
        ],
      },
    ],
    configDefaults: { durationValue: 1, durationUnit: "hours" },
  },
  user_task: {
    type: "user_task",
    label: "User Task",
    description: "Assign tasks to users",
    category: "steps",
    defaultTitle: "Assign a task",
    defaultSubtitle: "User Task",
    accent: "#EC4899",
    accentSoft: "#FDEBF4",
    configFields: [
      {
        key: "assigneeRole",
        label: "Assignee role",
        kind: "text",
        placeholder: "e.g. Support lead",
        maxLength: 80,
        optional: true,
      },
    ],
  },
  loop: {
    type: "loop",
    label: "Loop",
    description: "Repeat a set of actions",
    category: "logic",
    defaultTitle: "Repeat steps",
    defaultSubtitle: "Loop",
    accent: "#06B6D4",
    accentSoft: "#E0F7FB",
    configFields: [
      { key: "maxIterations", label: "Max iterations", kind: "number", min: 2, max: 99 },
    ],
    configDefaults: { maxIterations: 3 },
    help: "Loop body editing is not available yet. The preview plays loops once.",
  },
  sub_process: {
    type: "sub_process",
    label: "Sub-process",
    description: "Embed another workflow within",
    category: "advanced",
    defaultTitle: "Run sub-process",
    defaultSubtitle: "Sub-process",
    accent: "#6366F1",
    accentSoft: "#ECEEFF",
    configFields: [
      {
        key: "ref",
        label: "Reference",
        kind: "text",
        placeholder: "e.g. Verification step",
        maxLength: 80,
        optional: true,
      },
    ],
    help: "Reference label only — nested editing is not available yet.",
  },
  parallel: {
    type: "parallel",
    label: "Parallel",
    description: "Run simultaneous branches",
    category: "logic",
    defaultTitle: "Run in parallel",
    defaultSubtitle: "Parallel",
    accent: "#14B8A6",
    accentSoft: "#DDF6F1",
    branches: "parallel",
    configFields: [],
  },
  decision: {
    type: "decision",
    label: "Decision",
    description: "Route the workflow",
    category: "logic",
    defaultTitle: "Decision",
    defaultSubtitle: "Decision",
    accent: "#F97316",
    accentSoft: "#FFEADB",
    branches: "decision",
    configFields: [
      {
        key: "expression",
        label: "Decision question",
        kind: "text",
        placeholder: "e.g. Is this a recurring customer?",
        maxLength: 200,
        optional: true,
        help: "A label for readers. Nothing is evaluated.",
      },
    ],
  },
  merge: {
    type: "merge",
    label: "Merge",
    description: "Combine multiple branches",
    category: "logic",
    defaultTitle: "Merge branches",
    defaultSubtitle: "Merge",
    accent: "#475569",
    accentSoft: "#EDF0F5",
    configFields: [],
  },
  exception: {
    type: "exception",
    label: "Exception",
    description: "Handle errors or exceptions",
    category: "advanced",
    defaultTitle: "Handle exception",
    defaultSubtitle: "Exception",
    accent: "#EF4444",
    accentSoft: "#FDE8E8",
    configFields: [
      {
        key: "handling",
        label: "Handling note",
        kind: "select",
        options: [
          { label: "Stop flow", value: "stop" },
          { label: "Continue flow", value: "continue" },
        ],
      },
    ],
    configDefaults: { handling: "stop" },
  },
};

export const NODE_TYPE_ORDER: FlowNodeType[] = [
  "trigger",
  "action",
  "notification",
  "user_task",
  "conditional",
  "decision",
  "parallel",
  "merge",
  "delay",
  "loop",
  "sub_process",
  "exception",
];

export function isBranchType(type: FlowNodeType): boolean {
  return type === "conditional" || type === "parallel" || type === "decision";
}

export function getNodeDef(type: FlowNodeType): NodeDef {
  return NODE_DEFS[type];
}

export function getDefaultOutputs(type: FlowNodeType): FlowOutputSpec[] | undefined {
  if (type === "decision") {
    return [
      { key: "true", label: "Yes" },
      { key: "false", label: "No" },
    ];
  }
  if (type === "conditional" || type === "parallel") {
    return [
      { key: "branch_1", label: "Branch 1" },
      { key: "branch_2", label: "Branch 2" },
    ];
  }
  return undefined;
}

export function makeOutputs(type: FlowNodeType, labels?: string[]): FlowOutputSpec[] | undefined {
  if (!isBranchType(type)) return undefined;
  if (type === "decision") {
    return [
      { key: "true", label: labels?.[0]?.trim() || "Yes" },
      { key: "false", label: labels?.[1]?.trim() || "No" },
    ];
  }
  const values = labels && labels.length >= MIN_OUTPUTS ? labels : ["Branch 1", "Branch 2"];
  return values.map((label, index) => ({
    key: `branch_${index + 1}`,
    label: label.slice(0, BRANCH_LABEL_MAX),
  }));
}

export function getOutputLabel(node: FlowNode, handleKey: string | undefined): string | undefined {
  if (!node.data.outputs || !handleKey) return undefined;
  return node.data.outputs.find((output) => output.key === handleKey)?.label;
}

export function getConfigDefaultValue(field: ConfigField): FlowConfigValue | undefined {
  if (field.kind === "number") return field.min;
  if (field.kind === "select") return field.options[0]?.value;
  return undefined;
}

export function makeDefaultNodeData(type: FlowNodeType): FlowNodeData {
  const def = NODE_DEFS[type];
  const data: FlowNodeData = {
    title: def.defaultTitle,
    subtitle: def.defaultSubtitle,
  };
  const outputs = getDefaultOutputs(type);
  if (outputs) data.outputs = outputs;
  if (def.configDefaults) data.config = { ...def.configDefaults };
  return data;
}

export function createFlowNode(
  type: FlowNodeType,
  position: FlowPosition,
  id: string,
  data?: Partial<FlowNodeData>,
): FlowNode {
  const defaults = makeDefaultNodeData(type);
  return {
    id,
    type,
    position,
    data: {
      ...defaults,
      ...data,
      outputs: data?.outputs ?? defaults.outputs,
      config: data?.config ?? defaults.config,
    },
  };
}

export function getSingleOutputHandle(): string {
  return SINGLE_OUTPUT_KEY;
}
