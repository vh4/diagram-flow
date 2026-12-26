import {
  NODE_DEFS,
  layoutFlow,
  type FlowConfigValue,
  type FlowDocument,
  type FlowEdge,
  type FlowNode,
  type FlowNodeData,
  type FlowNodeType,
} from "@wb/flow-core";

function n(id: string, type: FlowNodeType, data: Partial<FlowNodeData> = {}): FlowNode {
  const def = NODE_DEFS[type];
  const merged: FlowNodeData = {
    title: data.title ?? def.defaultTitle,
    subtitle: data.subtitle ?? def.defaultSubtitle,
  };
  if (data.description) merged.description = data.description;
  if (data.outputs) merged.outputs = data.outputs;
  if (data.config) merged.config = data.config;
  return { id, type, position: { x: 0, y: 0 }, data: merged };
}

function e(id: string, source: string, target: string, sourceHandle?: string): FlowEdge {
  return sourceHandle ? { id, source, target, sourceHandle } : { id, source, target };
}

function doc(nodes: FlowNode[], edges: FlowEdge[]): FlowDocument {
  return layoutFlow({ schemaVersion: 1, nodes, edges }, { margin: 40 });
}

export interface TemplateDef {
  id: string;
  title: string;
  summary: string;
  userPrompt: string;
  keywords: string[];
  build: () => FlowDocument;
}

const cfg = (config: Record<string, FlowConfigValue>) => config;

export const SUPPORT_TRIAGE: TemplateDef = {
  id: "support_triage",
  title: "Customer Support Triage",
  summary: "Created a customer support triage flow with urgent and standard queues.",
  userPrompt: "Map our customer support triage process with urgent and standard queues.",
  keywords: ["support", "ticket", "triage", "helpdesk", "complaint", "queue", "customer service", "escalat"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Start Workflow", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_ticket", "action", {
          title: "Create support ticket",
          subtitle: "Action",
          config: cfg({ system: "Zendesk", operation: "Create ticket" }),
        }),
        n("n_urgent", "conditional", {
          title: "Is it urgent?",
          subtitle: "Conditional",
          description: "Routes urgent requests to the on-call agent and everything else to the standard queue.",
          outputs: [
            { key: "branch_1", label: "Urgent" },
            { key: "branch_2", label: "Standard" },
          ],
          config: cfg({ expression: "Priority is high or customer is VIP" }),
        }),
        n("n_escalate", "action", {
          title: "Page on-call agent",
          subtitle: "Action",
          config: cfg({ system: "PagerDuty", operation: "Page on-call" }),
        }),
        n("n_assign", "action", {
          title: "Assign to support queue",
          subtitle: "Action",
          config: cfg({ system: "Zendesk", operation: "Assign ticket" }),
        }),
        n("n_notify_lead", "notification", {
          title: "Slack the support lead",
          subtitle: "Notification",
          config: cfg({ channel: "slack" }),
        }),
        n("n_notify_customer", "notification", {
          title: "Email customer",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_ticket", "n_start", "n_ticket"),
        e("e_ticket_urgent", "n_ticket", "n_urgent"),
        e("e_urgent_escalate", "n_urgent", "n_escalate", "branch_1"),
        e("e_urgent_assign", "n_urgent", "n_assign", "branch_2"),
        e("e_escalate_lead", "n_escalate", "n_notify_lead"),
        e("e_assign_customer", "n_assign", "n_notify_customer"),
      ],
    ),
};

export const EMPLOYEE_ONBOARDING: TemplateDef = {
  id: "employee_onboarding",
  title: "Employee Onboarding",
  summary: "Created an employee onboarding flow with parallel manager and IT tracks.",
  userPrompt: "Create an employee onboarding flow with manager and IT approvals.",
  keywords: ["onboard", "new hire", "employee", "hr", "joining", "orientation"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "New hire starts", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_record", "action", {
          title: "Create HR record",
          subtitle: "Action",
          config: cfg({ system: "BambooHR", operation: "Create employee" }),
        }),
        n("n_tracks", "parallel", {
          title: "Start onboarding tracks",
          subtitle: "Parallel",
          outputs: [
            { key: "branch_1", label: "Manager track" },
            { key: "branch_2", label: "IT track" },
          ],
        }),
        n("n_manager", "user_task", {
          title: "Manager sets 30-day plan",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Hiring manager" }),
        }),
        n("n_it", "user_task", {
          title: "IT prepares accounts",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "IT admin" }),
        }),
        n("n_merge", "merge", { title: "Join onboarding steps", subtitle: "Merge" }),
        n("n_delay", "delay", {
          title: "Wait 1 day",
          subtitle: "Fixed Delay",
          config: cfg({ durationValue: 1, durationUnit: "days" }),
        }),
        n("n_welcome", "notification", {
          title: "Send welcome email",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_record", "n_start", "n_record"),
        e("e_record_tracks", "n_record", "n_tracks"),
        e("e_tracks_manager", "n_tracks", "n_manager", "branch_1"),
        e("e_tracks_it", "n_tracks", "n_it", "branch_2"),
        e("e_manager_merge", "n_manager", "n_merge"),
        e("e_it_merge", "n_it", "n_merge"),
        e("e_merge_delay", "n_merge", "n_delay"),
        e("e_delay_welcome", "n_delay", "n_welcome"),
      ],
    ),
};

export const REFUND_REVIEW: TemplateDef = {
  id: "refund_review",
  title: "Refund Request Review",
  summary: "Created a refund review flow with automatic approval under a set limit.",
  userPrompt: "Map a refund request review with an automatic approval limit.",
  keywords: ["refund", "return", "reimbursement", "chargeback", "money back"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Refund request received", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_lookup", "action", {
          title: "Look up order",
          subtitle: "Action",
          config: cfg({ system: "Shopify", operation: "Find order" }),
        }),
        n("n_limit", "decision", {
          title: "Is refund under $50?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
          config: cfg({ expression: "Refund total is below $50" }),
        }),
        n("n_auto", "action", {
          title: "Auto-approve refund",
          subtitle: "Action",
          config: cfg({ system: "Stripe", operation: "Issue refund" }),
        }),
        n("n_review", "user_task", {
          title: "Finance review",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Finance team" }),
        }),
        n("n_merge", "merge", { title: "Merge outcomes", subtitle: "Merge" }),
        n("n_notify", "notification", {
          title: "Email decision",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_lookup", "n_start", "n_lookup"),
        e("e_lookup_limit", "n_lookup", "n_limit"),
        e("e_limit_auto", "n_limit", "n_auto", "true"),
        e("e_limit_review", "n_limit", "n_review", "false"),
        e("e_auto_merge", "n_auto", "n_merge"),
        e("e_review_merge", "n_review", "n_merge"),
        e("e_merge_notify", "n_merge", "n_notify"),
      ],
    ),
};

export const CONTENT_PIPELINE: TemplateDef = {
  id: "content_publishing",
  title: "Content Publishing Pipeline",
  summary: "Created a content publishing flow with editor review and approval routing.",
  userPrompt: "Build a content publishing pipeline with editor review and approval.",
  keywords: ["content", "publish", "blog", "article", "editorial", "cms", "newsletter", "post"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Draft submitted", subtitle: "Trigger", config: cfg({ triggerType: "manual" }) }),
        n("n_draft", "action", {
          title: "Draft article",
          subtitle: "Action",
          config: cfg({ system: "Notion", operation: "Create draft" }),
        }),
        n("n_review", "user_task", {
          title: "Editor review",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Content editor" }),
        }),
        n("n_approved", "decision", {
          title: "Approved?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
        }),
        n("n_schedule", "action", {
          title: "Schedule post",
          subtitle: "Action",
          config: cfg({ system: "Buffer", operation: "Schedule post" }),
        }),
        n("n_notify_team", "notification", {
          title: "Notify team",
          subtitle: "Notification",
          config: cfg({ channel: "slack" }),
        }),
        n("n_revise", "action", {
          title: "Revise draft",
          subtitle: "Action",
          config: cfg({ system: "Notion", operation: "Update draft" }),
        }),
        n("n_notify_author", "notification", {
          title: "Notify author",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_draft", "n_start", "n_draft"),
        e("e_draft_review", "n_draft", "n_review"),
        e("e_review_approved", "n_review", "n_approved"),
        e("e_approved_schedule", "n_approved", "n_schedule", "true"),
        e("e_approved_revise", "n_approved", "n_revise", "false"),
        e("e_schedule_team", "n_schedule", "n_notify_team"),
        e("e_revise_author", "n_revise", "n_notify_author"),
      ],
    ),
};

export const ORDER_FULFILLMENT: TemplateDef = {
  id: "order_fulfillment",
  title: "Order Fulfillment",
  summary: "Created an order fulfillment flow with an in-stock check and backorder handling.",
  userPrompt: "Create an order fulfillment flow that handles in-stock and backordered items.",
  keywords: ["order", "fulfill", "shipping", "ship", "delivery", "inventory", "warehouse", "backorder"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Order placed", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_stock", "action", {
          title: "Check inventory",
          subtitle: "Action",
          config: cfg({ system: "Shopify", operation: "Check stock" }),
        }),
        n("n_instock", "conditional", {
          title: "In stock?",
          subtitle: "Conditional",
          outputs: [
            { key: "branch_1", label: "Available" },
            { key: "branch_2", label: "Backordered" },
          ],
          config: cfg({ expression: "All items are available in the warehouse" }),
        }),
        n("n_ship", "action", {
          title: "Pack and ship order",
          subtitle: "Action",
          config: cfg({ system: "ShipStation", operation: "Create shipment" }),
        }),
        n("n_notify_tracking", "notification", {
          title: "Send tracking email",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
        n("n_delay", "delay", {
          title: "Wait 2 days",
          subtitle: "Fixed Delay",
          config: cfg({ durationValue: 2, durationUnit: "days" }),
        }),
        n("n_reorder", "action", {
          title: "Source from supplier",
          subtitle: "Action",
          config: cfg({ system: "Inventory", operation: "Reorder stock" }),
        }),
        n("n_notify_backorder", "notification", {
          title: "Email backorder update",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_stock", "n_start", "n_stock"),
        e("e_stock_instock", "n_stock", "n_instock"),
        e("e_instock_ship", "n_instock", "n_ship", "branch_1"),
        e("e_instock_delay", "n_instock", "n_delay", "branch_2"),
        e("e_ship_tracking", "n_ship", "n_notify_tracking"),
        e("e_delay_reorder", "n_delay", "n_reorder"),
        e("e_reorder_backorder", "n_reorder", "n_notify_backorder"),
      ],
    ),
};

export const INCIDENT_RESPONSE: TemplateDef = {
  id: "incident_response",
  title: "Incident Response",
  summary: "Created an incident response flow with critical and standard handling paths.",
  userPrompt: "Create an incident response flow that routes critical alerts to a response team.",
  keywords: ["incident", "outage", "alert", "security", "sev", "downtime", "on-call"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Alert received", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_channel", "action", {
          title: "Create incident channel",
          subtitle: "Action",
          config: cfg({ system: "Slack", operation: "Create channel" }),
        }),
        n("n_assess", "action", {
          title: "Assess severity",
          subtitle: "Action",
          config: cfg({ system: "PagerDuty", operation: "Classify incident" }),
        }),
        n("n_critical", "decision", {
          title: "Is it critical?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
          config: cfg({ expression: "Customer-facing service is down" }),
        }),
        n("n_responders", "user_task", {
          title: "Assemble response team",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Incident commander" }),
        }),
        n("n_log", "action", {
          title: "Log ticket",
          subtitle: "Action",
          config: cfg({ system: "Linear", operation: "Create issue" }),
        }),
        n("n_track", "merge", { title: "Track incident", subtitle: "Merge" }),
        n("n_postmortem", "action", {
          title: "Schedule postmortem",
          subtitle: "Action",
          config: cfg({ system: "Google Calendar", operation: "Create event" }),
        }),
        n("n_summary", "notification", {
          title: "Share incident summary",
          subtitle: "Notification",
          config: cfg({ channel: "slack" }),
        }),
      ],
      [
        e("e_start_channel", "n_start", "n_channel"),
        e("e_channel_assess", "n_channel", "n_assess"),
        e("e_assess_critical", "n_assess", "n_critical"),
        e("e_critical_responders", "n_critical", "n_responders", "true"),
        e("e_critical_log", "n_critical", "n_log", "false"),
        e("e_responders_track", "n_responders", "n_track"),
        e("e_log_track", "n_log", "n_track"),
        e("e_track_postmortem", "n_track", "n_postmortem"),
        e("e_postmortem_summary", "n_postmortem", "n_summary"),
      ],
    ),
};

export const HIRING_PIPELINE: TemplateDef = {
  id: "hiring_pipeline",
  title: "Hiring Pipeline",
  summary: "Created a hiring pipeline with a phone screen, interview loop, and offer decision.",
  userPrompt: "Design a hiring pipeline with a phone screen, interview loop, and offer decision.",
  keywords: ["hiring", "candidate", "recruit", "interview", "job application", "offer"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Application received", subtitle: "Trigger", config: cfg({ triggerType: "webhook" }) }),
        n("n_screen", "action", {
          title: "Screen resume",
          subtitle: "Action",
          config: cfg({ system: "Greenhouse", operation: "Add candidate" }),
        }),
        n("n_recruiter", "user_task", {
          title: "Recruiter phone screen",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Recruiter" }),
        }),
        n("n_move", "decision", {
          title: "Move to interview?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
        }),
        n("n_loop", "parallel", {
          title: "Schedule interview loop",
          subtitle: "Parallel",
          outputs: [
            { key: "branch_1", label: "Technical interview" },
            { key: "branch_2", label: "Hiring manager" },
          ],
        }),
        n("n_tech", "user_task", {
          title: "Technical interview",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Engineer" }),
        }),
        n("n_manager", "user_task", {
          title: "Hiring manager interview",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "Hiring manager" }),
        }),
        n("n_feedback", "merge", { title: "Collect interview feedback", subtitle: "Merge" }),
        n("n_offer_decision", "decision", {
          title: "Extend offer?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
        }),
        n("n_offer", "notification", {
          title: "Send offer email",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
        n("n_warm", "notification", {
          title: "Keep candidate warm",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
        n("n_reject", "notification", {
          title: "Send rejection email",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_screen", "n_start", "n_screen"),
        e("e_screen_recruiter", "n_screen", "n_recruiter"),
        e("e_recruiter_move", "n_recruiter", "n_move"),
        e("e_move_loop", "n_move", "n_loop", "true"),
        e("e_move_warm", "n_move", "n_warm", "false"),
        e("e_loop_tech", "n_loop", "n_tech", "branch_1"),
        e("e_loop_manager", "n_loop", "n_manager", "branch_2"),
        e("e_tech_feedback", "n_tech", "n_feedback"),
        e("e_manager_feedback", "n_manager", "n_feedback"),
        e("e_feedback_offerdecision", "n_feedback", "n_offer_decision"),
        e("e_offerdecision_yes", "n_offer_decision", "n_offer", "true"),
        e("e_offerdecision_no", "n_offer_decision", "n_reject", "false"),
      ],
    ),
};

export const EXPENSE_APPROVAL: TemplateDef = {
  id: "expense_approval",
  title: "Expense Approval",
  summary: "Created an expense approval flow with a limit check and manager review.",
  userPrompt: "Create an expense approval flow with a limit for automatic approval.",
  keywords: ["expense", "approval", "invoice", "purchase", "spend", "budget"],
  build: () =>
    doc(
      [
        n("n_start", "trigger", { title: "Expense submitted", subtitle: "Trigger", config: cfg({ triggerType: "manual" }) }),
        n("n_capture", "action", {
          title: "Capture receipt details",
          subtitle: "Action",
          config: cfg({ system: "Expensify", operation: "Create report" }),
        }),
        n("n_limit", "decision", {
          title: "Under $100?",
          subtitle: "Decision",
          outputs: [
            { key: "true", label: "Yes" },
            { key: "false", label: "No" },
          ],
          config: cfg({ expression: "Expense total is below $100" }),
        }),
        n("n_auto", "action", {
          title: "Auto-approve expense",
          subtitle: "Action",
          config: cfg({ system: "Expensify", operation: "Approve report" }),
        }),
        n("n_manager", "user_task", {
          title: "Manager review",
          subtitle: "User Task",
          config: cfg({ assigneeRole: "People manager" }),
        }),
        n("n_merge", "merge", { title: "Merge outcomes", subtitle: "Merge" }),
        n("n_reimburse", "action", {
          title: "Reimburse employee",
          subtitle: "Action",
          config: cfg({ system: "Finance", operation: "Schedule payout" }),
        }),
        n("n_notify", "notification", {
          title: "Notify submitter",
          subtitle: "Notification",
          config: cfg({ channel: "email" }),
        }),
      ],
      [
        e("e_start_capture", "n_start", "n_capture"),
        e("e_capture_limit", "n_capture", "n_limit"),
        e("e_limit_auto", "n_limit", "n_auto", "true"),
        e("e_limit_manager", "n_limit", "n_manager", "false"),
        e("e_auto_merge", "n_auto", "n_merge"),
        e("e_manager_merge", "n_manager", "n_merge"),
        e("e_merge_reimburse", "n_merge", "n_reimburse"),
        e("e_reimburse_notify", "n_reimburse", "n_notify"),
      ],
    ),
};

export const TEMPLATES: TemplateDef[] = [
  SUPPORT_TRIAGE,
  EMPLOYEE_ONBOARDING,
  REFUND_REVIEW,
  EXPENSE_APPROVAL,
  CONTENT_PIPELINE,
  ORDER_FULFILLMENT,
  INCIDENT_RESPONSE,
  HIRING_PIPELINE,
];

export function findTemplate(text: string): TemplateDef | null {
  const lower = text.toLowerCase();
  let best: { template: TemplateDef; score: number } | null = null;
  for (const template of TEMPLATES) {
    let score = 0;
    for (const keyword of template.keywords) {
      if (lower.includes(keyword)) score += keyword.includes(" ") ? 3 : 2;
    }
    if (lower.includes(template.title.toLowerCase())) score += 4;
    if (score > 0 && (!best || score > best.score)) best = { template, score };
  }
  return best?.template ?? null;
}

const STOP_WORDS = new Set([
  "a", "an", "the", "for", "to", "of", "and", "with", "that", "this", "our", "my", "me", "please",
  "create", "make", "build", "design", "map", "draft", "generate", "give", "want", "need", "flow",
  "workflow", "process", "diagram", "new", "using", "from", "into", "when", "then", "on", "in",
]);

export function suggestTitleFromPrompt(text: string): string {
  const words = text
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((word) => !STOP_WORDS.has(word.toLowerCase()));
  const picked = (meaningful.length >= 2 ? meaningful : words).slice(0, 4);
  if (picked.length === 0) return "New workflow";
  const title = picked
    .map((word) => (/^[A-Z0-9]{2,}$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
    .join(" ");
  return title.slice(0, 60);
}

export function buildGenericTemplate(prompt: string): FlowDocument {
  const title = suggestTitleFromPrompt(prompt);
  const reviewTitle = title === "New workflow" ? "Review request" : `Review ${title.toLowerCase()}`;
  return doc(
    [
      n("n_start", "trigger", { title: "Start Workflow", subtitle: "Trigger", config: cfg({ triggerType: "manual" }) }),
      n("n_process", "action", {
        title: "Prepare request",
        subtitle: "Action",
        config: cfg({ operation: "Prepare details" }),
      }),
      n("n_review_decision", "decision", {
        title: "Does it need review?",
        subtitle: "Decision",
        outputs: [
          { key: "true", label: "Yes" },
          { key: "false", label: "No" },
        ],
        config: cfg({ expression: "Request requires a manual check" }),
      }),
      n("n_review", "user_task", {
        title: reviewTitle.slice(0, 80),
        subtitle: "User Task",
        config: cfg({ assigneeRole: "Reviewer" }),
      }),
      n("n_auto", "action", {
        title: "Complete automatically",
        subtitle: "Action",
        config: cfg({ operation: "Finalize request" }),
      }),
      n("n_merge", "merge", { title: "Merge outcomes", subtitle: "Merge" }),
      n("n_notify", "notification", {
        title: "Notify requester",
        subtitle: "Notification",
        config: cfg({ channel: "email" }),
      }),
    ],
    [
      e("e_start_process", "n_start", "n_process"),
      e("e_process_decision", "n_process", "n_review_decision"),
      e("e_decision_review", "n_review_decision", "n_review", "true"),
      e("e_decision_auto", "n_review_decision", "n_auto", "false"),
      e("e_review_merge", "n_review", "n_merge"),
      e("e_auto_merge", "n_auto", "n_merge"),
      e("e_merge_notify", "n_merge", "n_notify"),
    ],
  );
}

export const EMPLOYEE_ONBOARDING_PENDING_DOCUMENT = (): FlowDocument => {
  const base = EMPLOYEE_ONBOARDING.build();
  const nodes = [
    ...base.nodes,
    n("n_checkin", "action", {
      title: "Schedule check-in call",
      subtitle: "Action",
      config: cfg({ system: "Google Calendar", operation: "Create event" }),
    }),
  ];
  const edges = base.edges.filter((edge) => edge.id !== "e_delay_welcome");
  edges.push(
    e("e_delay_checkin", "n_delay", "n_checkin"),
    e("e_checkin_welcome", "n_checkin", "n_welcome"),
  );
  return layoutFlow({ schemaVersion: 1, nodes, edges }, { margin: 40 });
};
