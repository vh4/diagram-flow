import { z } from "zod";
import { DESCRIPTION_MAX } from "@wb/flow-core";

const NODE_TYPES = [
  "trigger",
  "action",
  "notification",
  "conditional",
  "delay",
  "user_task",
  "loop",
  "sub_process",
  "parallel",
  "decision",
  "merge",
  "exception",
] as const;

export const NODE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const BRANCH_KEY_REGEX = /^[a-zA-Z0-9_-]+$/;

const nodeIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(NODE_ID_REGEX, "Node ids may only use letters, numbers, underscores and hyphens.");

const branchSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(24)
      .regex(BRANCH_KEY_REGEX, "Branch keys may only use letters, numbers, underscores and hyphens."),
    label: z.string().trim().min(1).max(32),
  })
  .strict();

const configValueSchema = z.union([
  z.string().max(200),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const nodeSchema = z
  .object({
    id: nodeIdSchema.describe(
      "Stable node id using letters, numbers, underscores or hyphens. Reuse ids from the current diagram when keeping a node.",
    ),
    type: z.enum(NODE_TYPES).describe("One of the 12 supported node types."),
    data: z
      .object({
        title: z.string().trim().min(1).max(80).describe("Short step name shown on the card."),
        subtitle: z
          .string()
          .trim()
          .max(60)
          .nullish()
          .describe("Optional short subtitle. Omit to use the type default."),
        description: z
          .string()
          .trim()
          .max(DESCRIPTION_MAX)
          .nullish()
          .describe("Optional complete plain-text detail for the step; include concrete features, rules and outcomes."),
        outputs: z
          .array(branchSchema)
          .min(2)
          .max(4)
          .nullish()
          .describe(
            'Only for conditional, parallel and decision nodes. 2-4 {key,label} pairs. Decision must be keys "true" then "false". Omit for all other node types.',
          ),
        config: z
          .object({})
          .catchall(configValueSchema)
          .nullish()
          .describe(
            "Optional settings using only the documented config keys for this node type. Omit empty or unused settings.",
          ),
      })
      .strict(),
  })
  .strict();

const edgeSchema = z
  .object({
    source: nodeIdSchema.describe("Id of the node the connection leaves from."),
    target: nodeIdSchema.describe("Id of the node the connection enters."),
    sourceHandle: z
      .string()
      .trim()
      .min(1)
      .max(24)
      .nullish()
      .describe(
        "Required for edges leaving a conditional, parallel or decision node: must equal one of that node's output keys. Omit for all other node types.",
      ),
  })
  .strict();

export const proposeFlowInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .describe("Short workflow title, used only when the workspace still has its default title."),
    summary: z
      .string()
      .trim()
      .min(3)
      .max(280)
      .describe("One sentence describing what changed in this complete diagram."),
    diagram: z
      .object({
        nodes: z.array(nodeSchema).min(1).max(30).describe("The complete set of workflow nodes."),
        edges: z
          .array(edgeSchema)
          .max(60)
          .describe("The complete set of directed connections between nodes."),
      })
      .strict(),
  })
  .strict();

export type ProposeFlowInput = z.infer<typeof proposeFlowInputSchema>;
