import { z } from "zod";
import { FLOW_SCHEMA_VERSION, type FlowDocument } from "@wb/flow-core";
import {
  PRD_SCHEMA_VERSION,
  type PrdDocumentV1,
  type SequenceAlt,
  type SequenceLeaf,
  type SequenceLoop,
  type SequenceOpt,
  type SequenceStep,
} from "./types";

const s = (min: number, max: number) => z.string().trim().min(min).max(max);
const strList = (min: number, max: number, itemMin: number, itemMax: number) =>
  z.array(s(itemMin, itemMax)).min(min).max(max);

const prioritySchema = z.enum(["must", "should", "could"]);
const impactSchema = z.enum(["high", "medium", "low"]);
const nfrCategorySchema = z.enum([
  "performance",
  "security",
  "scalability",
  "reliability",
  "usability",
  "accessibility",
  "observability",
  "compliance",
  "other",
]);
const lifecycleStageSchema = z.enum([
  "discovery",
  "planning",
  "design",
  "implementation",
  "testing",
  "release",
  "operations",
  "iteration",
]);
const participantKindSchema = z.enum(["actor", "client", "service", "database", "external"]);

const flowNodeTypeSchema = z.enum([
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
]);

const flowIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscores, or hyphens only.");

const flowOutputSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(24)
      .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscores, or hyphens only."),
    label: s(1, 32),
  })
  .strict();

const flowConfigValueSchema = z.union([
  z.string().max(300),
  z.number(),
  z.boolean(),
  z.null(),
]);

const flowNodeSchema = z
  .object({
    id: flowIdSchema,
    type: flowNodeTypeSchema,
    position: z
      .object({
        x: z.number().min(-100000).max(100000),
        y: z.number().min(-100000).max(100000),
      })
      .strict(),
    data: z
      .object({
        title: s(1, 80),
        subtitle: s(1, 60).optional(),
        description: s(10, 1200),
        outputs: z.array(flowOutputSchema).min(2).max(4).optional(),
        config: z.object({}).catchall(flowConfigValueSchema).optional(),
      })
      .strict(),
  })
  .strict();

const flowEdgeSchema = z
  .object({
    id: flowIdSchema,
    source: flowIdSchema,
    target: flowIdSchema,
    sourceHandle: z
      .string()
      .trim()
      .min(1)
      .max(24)
      .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscores, or hyphens only.")
      .optional(),
  })
  .strict();

export const flowDocumentSchema: z.ZodType<FlowDocument> = z
  .object({
    schemaVersion: z.literal(FLOW_SCHEMA_VERSION),
    nodes: z.array(flowNodeSchema).min(1).max(30),
    edges: z.array(flowEdgeSchema).min(1).max(60),
  })
  .strict();

export const personaSchema = z
  .object({
    id: s(1, 32),
    name: s(2, 60),
    description: s(20, 320),
    painPoints: strList(1, 4, 5, 160),
    goals: strList(1, 4, 5, 160),
  })
  .strict();

export const userStorySchema = z
  .object({
    id: s(1, 32),
    personaId: s(1, 32).optional(),
    title: s(3, 100),
    story: s(20, 400),
    priority: prioritySchema,
    acceptanceCriteria: strList(2, 5, 5, 220),
  })
  .strict();

export const functionalRequirementSchema = z
  .object({
    id: s(1, 32),
    title: s(3, 100),
    description: s(20, 500),
    priority: prioritySchema,
    acceptanceCriteria: strList(1, 4, 5, 220),
  })
  .strict();

export const nonFunctionalRequirementSchema = z
  .object({
    id: s(1, 32),
    category: nfrCategorySchema,
    requirement: s(10, 300),
    target: s(3, 160),
  })
  .strict();

export const successMetricSchema = z
  .object({
    name: s(3, 80),
    definition: s(10, 240),
    target: s(3, 120),
    measurement: s(10, 240),
  })
  .strict();

export const architectureSchema = z
  .object({
    overview: s(60, 1400),
    techStack: z
      .array(
        z
          .object({
            layer: s(2, 40),
            choice: s(2, 80),
            reason: s(10, 200),
          })
          .strict(),
      )
      .min(3)
      .max(10),
    components: z
      .array(
        z
          .object({
            name: s(2, 60),
            responsibility: s(15, 300),
            interactsWith: strList(0, 6, 2, 60),
          })
          .strict(),
      )
      .min(3)
      .max(10),
    dataModel: z
      .array(
        z
          .object({
            entity: s(2, 60),
            description: s(15, 300),
            fields: z
              .array(
                z
                  .object({
                    name: s(1, 60),
                    type: s(1, 40),
                    notes: s(1, 160).optional(),
                  })
                  .strict(),
              )
              .min(2)
              .max(12),
            relationships: strList(0, 5, 5, 200),
          })
          .strict(),
      )
      .min(2)
      .max(8),
    apiEndpoints: z
      .array(
        z
          .object({
            method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
            path: s(1, 120),
            purpose: s(10, 220),
            auth: z.enum(["required", "public", "optional"]),
          })
          .strict(),
      )
      .min(3)
      .max(15),
    securityNotes: strList(1, 5, 10, 260),
    deploymentNotes: strList(1, 5, 10, 260),
  })
  .strict();

export const sequenceParticipantSchema = z
  .object({
    id: s(1, 32),
    name: s(2, 30),
    kind: participantKindSchema,
  })
  .strict();

const sequenceLeafSchema: z.ZodType<SequenceLeaf> = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("message"),
      from: s(1, 32),
      to: s(1, 32),
      label: s(2, 80),
      style: z.enum(["sync", "async", "return"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("note"),
      participant: s(1, 32),
      text: s(5, 200),
    })
    .strict(),
]);

const sequenceStepSchema: z.ZodType<SequenceStep> = z.lazy(() =>
  z.union([
    sequenceLeafSchema,
    z
      .object({
        kind: z.literal("alt"),
        label: s(5, 80),
        branches: z
          .array(
            z
              .object({
                condition: s(5, 120),
                steps: z.array(sequenceStepSchema).min(1).max(8),
              })
              .strict(),
          )
          .min(2)
          .max(3),
      })
      .strict() as z.ZodType<SequenceAlt>,
    z
      .object({
        kind: z.literal("opt"),
        label: s(5, 120),
        steps: z.array(sequenceStepSchema).min(1).max(8),
      })
      .strict() as z.ZodType<SequenceOpt>,
    z
      .object({
        kind: z.literal("loop"),
        label: s(5, 120),
        steps: z.array(sequenceStepSchema).min(1).max(8),
      })
      .strict() as z.ZodType<SequenceLoop>,
  ]),
);

export const sequenceDiagramSchema = z
  .object({
    id: s(1, 32),
    title: s(3, 80),
    description: s(20, 400),
    participants: z.array(sequenceParticipantSchema).min(2).max(7),
    steps: z.array(sequenceStepSchema).min(1).max(30),
  })
  .strict();

export const flowDiagramSchema = z
  .object({
    id: s(1, 32),
    title: s(3, 80),
    description: s(20, 400),
    kind: z.enum(["user_journey", "system_flow", "feature_flow"]),
    document: flowDocumentSchema,
  })
  .strict();

export const implementationTaskSchema = z
  .object({
    id: s(1, 32),
    title: s(3, 100),
    description: s(25, 500),
    deliverables: strList(1, 4, 3, 160),
    acceptanceCriteria: strList(1, 4, 5, 220),
    dependsOn: strList(0, 4, 1, 32).optional(),
    commands: strList(0, 3, 1, 300).optional(),
    estimate: z.enum(["S", "M", "L"]).optional(),
  })
  .strict();

export const implementationPlanSchema = z
  .object({
    overview: s(60, 1200),
    phases: z
      .array(
        z
          .object({
            id: s(1, 32),
            title: s(3, 80),
            goal: s(20, 300),
            tasks: z.array(implementationTaskSchema).min(2).max(6),
          })
          .strict(),
      )
      .min(4)
      .max(7),
  })
  .strict();

export const lifecyclePhaseSchema = z
  .object({
    id: s(1, 32),
    stage: lifecycleStageSchema,
    name: s(2, 60),
    purpose: s(20, 300),
    activities: strList(2, 5, 5, 160),
    deliverables: strList(2, 4, 3, 120),
    exitCriteria: strList(2, 4, 5, 180),
    owners: strList(1, 3, 2, 60),
    tools: strList(0, 5, 2, 40).optional(),
  })
  .strict();

export const technicalLifecycleSchema = z
  .object({
    overview: s(50, 1000),
    phases: z.array(lifecyclePhaseSchema).min(1).max(12),
  })
  .strict();

export const riskSchema = z
  .object({
    id: s(1, 32),
    risk: s(10, 240),
    impact: impactSchema,
    likelihood: impactSchema,
    mitigation: s(10, 300),
  })
  .strict();

export const prdDocumentSchema: z.ZodType<PrdDocumentV1> = z
  .object({
    schemaVersion: z.literal(PRD_SCHEMA_VERSION),
    meta: z
      .object({
        title: s(1, 80),
        oneLiner: s(20, 240),
        summary: s(80, 1200),
      })
      .strict(),
    overview: z
      .object({
        problemStatement: s(40, 1200),
        proposedSolution: s(40, 1200),
        goals: strList(2, 6, 5, 180),
        nonGoals: strList(1, 5, 5, 180),
        assumptions: strList(1, 8, 5, 180).optional(),
      })
      .strict(),
    personas: z.array(personaSchema).min(1).max(4),
    scope: z
      .object({
        inScope: strList(3, 10, 5, 180),
        outOfScope: strList(2, 8, 5, 180),
      })
      .strict(),
    userStories: z.array(userStorySchema).min(4).max(10),
    functionalRequirements: z.array(functionalRequirementSchema).min(4).max(12),
    nonFunctionalRequirements: z.array(nonFunctionalRequirementSchema).min(4).max(10),
    successMetrics: z.array(successMetricSchema).min(3).max(6),
    architecture: architectureSchema,
    sequenceDiagrams: z.array(sequenceDiagramSchema).min(1).max(2),
    flowDiagrams: z.array(flowDiagramSchema).min(1).max(2),
    implementationPlan: implementationPlanSchema,
    technicalLifecycle: technicalLifecycleSchema,
    risks: z.array(riskSchema).min(2).max(6),
    markdownContent: z.string().trim().min(100).max(48_000).optional(),
  })
  .strict();

export const proposePrdDocumentInputSchema = z
  .object({
    summary: s(1, 600),
    document: prdDocumentSchema,
  })
  .strict();

export type ProposePrdDocumentInput = z.infer<typeof proposePrdDocumentInputSchema>;
