import {
  NODE_DEFS,
  canConnect,
  diffDocuments,
  isBranchType,
  layoutFlow,
  validateFlowStrict,
  type FlowConfigValue,
  type FlowDocument,
  type FlowEdge,
  type FlowNode,
  type FlowNodeData,
  type FlowNodeType,
  type ProposalDiff,
} from "@wb/flow-core";
import { describeFlow } from "./flow-describe";
import { buildGenericTemplate, findTemplate, suggestTitleFromPrompt } from "./templates";

export interface AiProposalPlan {
  summary: string;
  document: FlowDocument;
  diff: ProposalDiff;
}

export interface AiPlan {
  kind: "proposal" | "text";
  /** Full markdown text the assistant streams. */
  text: string;
  proposal?: AiProposalPlan;
  suggestedTitle?: string;
}

function cloneDocument(document: FlowDocument): FlowDocument {
  return {
    schemaVersion: 1,
    nodes: document.nodes.map((node) => ({
      ...node,
      position: { ...node.position },
      data: {
        ...node.data,
        outputs: node.data.outputs?.map((output) => ({ ...output })),
        config: node.data.config ? { ...node.data.config } : undefined,
      },
    })),
    edges: document.edges.map((edge) => ({ ...edge })),
  };
}

function makeNode(
  id: string,
  type: FlowNodeType,
  data: Partial<FlowNodeData> = {},
): FlowNode {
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

function makeEdge(id: string, source: string, target: string, sourceHandle?: string): FlowEdge {
  return sourceHandle ? { id, source, target, sourceHandle } : { id, source, target };
}

function nextNodeId(document: FlowDocument, base: string): string {
  const ids = new Set(document.nodes.map((node) => node.id));
  if (!ids.has(base)) return base;
  let index = 2;
  while (ids.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

function nextEdgeId(document: FlowDocument, base: string): string {
  const ids = new Set(document.edges.map((edge) => edge.id));
  const safe = base.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 54);
  if (!ids.has(safe)) return safe;
  let index = 2;
  while (ids.has(`${safe}_${index}`)) index += 1;
  return `${safe}_${index}`;
}

function titleCaseFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function terminalNodes(document: FlowDocument): FlowNode[] {
  const sources = new Set(document.edges.map((edge) => edge.source));
  return document.nodes.filter((node) => !sources.has(node.id));
}

function lastTerminal(document: FlowDocument): FlowNode | null {
  const terminals = terminalNodes(document);
  return terminals.length > 0 ? terminals[terminals.length - 1] : null;
}

function incomingEdges(document: FlowDocument, nodeId: string): FlowEdge[] {
  return document.edges.filter((edge) => edge.target === nodeId);
}

function outgoingEdges(document: FlowDocument, nodeId: string): FlowEdge[] {
  return document.edges.filter((edge) => edge.source === nodeId);
}

function finalize(
  candidate: FlowDocument,
): { ok: true; document: FlowDocument } | { ok: false; issues: string[] } {
  const laidOut = layoutFlow(candidate, { margin: 40 });
  const strict = validateFlowStrict(laidOut);
  if (!strict.ok) {
    return { ok: false, issues: strict.issues.map((issue) => issue.message) };
  }
  return { ok: true, document: laidOut };
}

function proposalPlan(
  previous: FlowDocument,
  candidate: FlowDocument,
  summary: string,
  intro: string,
  note?: string,
): AiPlan | { invalid: string[] } {
  const result = finalize(candidate);
  if (!result.ok) return { invalid: result.issues };
  const document = result.document;
  const text = describeFlow(document, { intro, note });
  return {
    kind: "proposal",
    text,
    proposal: {
      summary,
      document,
      diff: diffDocuments(previous, document),
    },
  };
}

function noChange(text: string): AiPlan {
  return { kind: "text", text };
}

function insertBeforeNode(
  document: FlowDocument,
  target: FlowNode,
  newNode: FlowNode,
  edgeBase: string,
): FlowDocument {
  const incoming = incomingEdges(document, target.id);
  if (incoming.length === 0) {
    // Target has no incoming connection (e.g. a lone trigger): append after it.
    const node = makeNode(newNode.id, newNode.type, newNode.data);
    const edge = makeEdge(nextEdgeId(document, edgeBase), target.id, node.id);
    return {
      ...document,
      nodes: [...document.nodes, node],
      edges: [...document.edges, edge],
    };
  }
  const rewired = document.edges.map((edge) =>
    edge.target === target.id ? { ...edge, target: newNode.id } : edge,
  );
  const outgoing = makeEdge(
    nextEdgeId({ ...document, edges: rewired }, edgeBase),
    newNode.id,
    target.id,
  );
  return {
    ...document,
    nodes: [...document.nodes, makeNode(newNode.id, newNode.type, newNode.data)],
    edges: [...rewired, outgoing],
  };
}

function appendAfterNode(
  document: FlowDocument,
  source: FlowNode,
  newNode: FlowNode,
  edgeBase: string,
): FlowDocument {
  const node = makeNode(newNode.id, newNode.type, newNode.data);
  const edge = makeEdge(nextEdgeId(document, edgeBase), source.id, node.id);
  return {
    ...document,
    nodes: [...document.nodes, node],
    edges: [...document.edges, edge],
  };
}

const NOTIFICATION_TARGETS: Array<{ pattern: RegExp; label: string; title: string }> = [
  { pattern: /\bcustomer|client|requester|submitter|user\b/i, label: "customer", title: "customer" },
  { pattern: /\bmanager\b/i, label: "manager", title: "manager" },
  { pattern: /\bsupport lead|team lead\b/i, label: "support lead", title: "support lead" },
  { pattern: /\bfinance\b/i, label: "finance", title: "finance" },
  { pattern: /\bhr\b/i, label: "HR", title: "HR" },
  { pattern: /\bteam\b/i, label: "team", title: "team" },
  { pattern: /\bauthor\b/i, label: "author", title: "author" },
  { pattern: /\brecruiter\b/i, label: "recruiter", title: "recruiter" },
  { pattern: /\bon-?call\b/i, label: "on-call agent", title: "on-call agent" },
  { pattern: /\bemployee\b/i, label: "employee", title: "employee" },
  { pattern: /\beditor\b/i, label: "editor", title: "editor" },
];

function buildNotificationTitle(text: string, channel: string): string {
  const target = NOTIFICATION_TARGETS.find((item) => item.pattern.test(text));
  const targetTitle = target?.title ?? "";
  if (channel === "slack") return titleCaseFirst(targetTitle ? `Slack ${targetTitle}` : "Send Slack update");
  if (channel === "in_app") return titleCaseFirst(targetTitle ? `Send in-app alert to ${targetTitle}` : "Send in-app alert");
  if (channel === "webhook") return "Trigger notification webhook";
  return titleCaseFirst(targetTitle ? `Email ${targetTitle}` : "Send email update");
}

function detectChannel(text: string): "email" | "slack" | "in_app" | "webhook" {
  const lower = text.toLowerCase();
  if (lower.includes("slack")) return "slack";
  if (lower.includes("in-app") || lower.includes("in app")) return "in_app";
  if (lower.includes("webhook")) return "webhook";
  return "email";
}

interface IntentContext {
  text: string;
  lower: string;
  document: FlowDocument;
}

function tryRename({ text, document }: IntentContext): AiPlan | null {
  const match = text.match(/rename\s+(?:the\s+)?(?:step\s+|node\s+)?(?:"([^"]+)"|([^\n]+?))\s+to\s+(?:"([^"]+)"|([^\n]+?))[.!]?\s*$/i);
  if (!match) return null;
  const source = (match[1] ?? match[2] ?? "").trim();
  const target = (match[3] ?? match[4] ?? "").trim();
  if (!source || !target) return null;
  if (/^(?:this\s+)?(?:flow|workflow|workspace|diagram)$/i.test(source)) {
    return noChange(
      "I can't rename the workspace from chat. Click the title in the top bar to rename it — or tell me which step to rename, like \"rename Check condition to Is it urgent?\".",
    );
  }
  if (target.length > 80) {
    return noChange("That title is a little long for a step. Keep it under 80 characters and I'll rename it.");
  }
  const lowerSource = source.toLowerCase();
  const candidates = document.nodes.filter(
    (node) =>
      node.data.title.toLowerCase() === lowerSource ||
      node.id.toLowerCase() === lowerSource ||
      node.data.title.toLowerCase().includes(lowerSource),
  );
  if (candidates.length === 0) {
    return noChange(
      `I couldn't find a step called "${source}". Current steps: ${document.nodes
        .map((node) => node.data.title)
        .join(", ")}.`,
    );
  }
  const node = candidates[0];
  const oldTitle = node.data.title;
  if (oldTitle === target) {
    return noChange(`That step is already called "${target}".`);
  }
  const candidate = cloneDocument(document);
  const targetNode = candidate.nodes.find((item) => item.id === node.id)!;
  targetNode.data.title = target;
  const result = proposalPlan(
    document,
    candidate,
    `Rename "${oldTitle}" to "${target}".`,
    `Renamed **${oldTitle}** to **${target}**.`,
  );
  if ("invalid" in result) return noChange("That name doesn't work for this step. Try a shorter title.");
  return result;
}

function tryRemove({ text, document }: IntentContext): AiPlan | null {
  const match = text.match(/\b(?:remove|delete|drop)\s+(?:the\s+)?(?:"([^"]+)"|([^\n]+?))(?:\s+(?:step|node))?[.!]?\s*$/i);
  if (!match) return null;
  const query = (match[1] ?? match[2] ?? "")
    .trim()
    .replace(/\s+(?:from|in)\s+the\s+(?:flow|workflow|diagram)\.?$/i, "")
    .toLowerCase();
  if (!query) return null;
  const candidates = document.nodes.filter(
    (node) =>
      node.type !== "trigger" &&
      (node.data.title.toLowerCase() === query ||
        node.id.toLowerCase() === query ||
        node.data.title.toLowerCase().includes(query)),
  );
  if (candidates.length === 0) {
    if (document.nodes.some((node) => node.type === "trigger" && node.data.title.toLowerCase().includes(query))) {
      return noChange("Every flow needs its Trigger step, so I can't remove that one.");
    }
    return noChange(
      `I couldn't find a step called "${query}". Current steps: ${document.nodes
        .map((node) => node.data.title)
        .join(", ")}.`,
    );
  }
  const node = candidates[0];
  const incoming = incomingEdges(document, node.id);
  const outgoing = outgoingEdges(document, node.id);

  const candidate = cloneDocument(document);
  const remainingNodes = candidate.nodes.filter((item) => item.id !== node.id);
  const remainingEdges = candidate.edges.filter(
    (edge) => edge.source !== node.id && edge.target !== node.id,
  );
  let bridgeNote = "";
  if (incoming.length === 1 && outgoing.length === 1) {
    const incomingEdge = incoming[0];
    const outgoingEdge = outgoing[0];
    const withoutNode: FlowDocument = {
      schemaVersion: 1,
      nodes: remainingNodes,
      edges: remainingEdges,
    };
    const check = canConnect(withoutNode, {
      source: incomingEdge.source,
      target: outgoingEdge.target,
      sourceHandle: incomingEdge.sourceHandle ?? null,
    });
    if (!check.ok) {
      return noChange(
        `Removing **${node.data.title}** would break the flow (${check.reason?.toLowerCase() ?? "the surrounding steps can't connect"}). Try reconnecting those steps first.`,
      );
    }
    remainingEdges.push(
      makeEdge(
        nextEdgeId(withoutNode, `e_bridge_${incomingEdge.source}_${outgoingEdge.target}`),
        incomingEdge.source,
        outgoingEdge.target,
        incomingEdge.sourceHandle,
      ),
    );
    bridgeNote = " and reconnected the surrounding steps";
  } else if (incoming.length > 1 || outgoing.length > 1) {
    return noChange(
      `**${node.data.title}** has multiple connections, so removing it would leave branches disconnected. Remove those connections first or ask me to replace the step instead.`,
    );
  }

  candidate.nodes = remainingNodes;
  candidate.edges = remainingEdges;
  const result = proposalPlan(
    document,
    candidate,
    `Remove "${node.data.title}".`,
    `Removed **${node.data.title}** from the flow${bridgeNote}.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) {
    return noChange(
      `I couldn't remove **${node.data.title}** without breaking the flow (${result.invalid[0] ?? "a branch would be left open"}). Try asking me to change it instead.`,
    );
  }
  return result;
}

function tryNotification({ text, lower, document }: IntentContext): AiPlan | null {
  const notificationIntent =
    /\b(notification|notify\w*|ping|remind)\b/i.test(lower) ||
    /\b(send|add|trigger)\s+(?:an?\s+)?(?:email|slack|message|alert|notification|update)\b/i.test(lower) ||
    /\b(email|slack|message)\s+(?:the|a|an|team|customer|client|manager|requester|author|finance|lead|hr|on-?call)\b/i.test(lower) ||
    /\balert\s+(?:the|a|an|someone|team|customer|manager)\b/i.test(lower);
  if (!notificationIntent) return null;
  if (/\b(remove|delete)\b/.test(lower)) return null;
  const channel = detectChannel(text);
  const title = buildNotificationTitle(text, channel);
  const terminals = terminalNodes(document);
  if (terminals.length === 0) return noChange("The flow has no open end to attach a notification to.");
  const terminal = terminals[terminals.length - 1];
  const newNode = makeNode(nextNodeId(document, "n_notify"), "notification", {
    title: title.slice(0, 60),
    subtitle: "Notification",
    config: { channel },
  });
  const candidate = appendAfterNode(document, terminal, newNode, `e_${terminal.id}_${newNode.id}`);
  const summary = `Add a notification step after "${terminal.data.title}".`;
  const result = proposalPlan(
    document,
    candidate,
    summary,
    `Added **${newNode.data.title}** after **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) return null;
  return result;
}

function tryDelay({ text, lower, document }: IntentContext): AiPlan | null {
  if (!/\b(delay|wait|pause|hold)\b/i.test(lower) && !/\b(after|in)\s+\d+\s*(minute|min|hour|hr|day)s?\b/i.test(lower)) {
    return null;
  }
  if (/\b(remove|delete)\b/.test(lower)) return null;
  let value = 1;
  let unit: "minutes" | "hours" | "days" = "hours";
  const match = lower.match(/(\d+)\s*(minute|min|hour|hr|day)s?/);
  if (match) {
    value = Math.min(999, Math.max(1, Number(match[1])));
    const rawUnit = match[2];
    unit = rawUnit.startsWith("min") ? "minutes" : rawUnit.startsWith("hour") || rawUnit === "hr" ? "hours" : "days";
  } else if (/\b(a|one)\s+day\b/.test(lower)) {
    value = 1;
    unit = "days";
  } else if (/\b(a|one)\s+week\b/.test(lower)) {
    value = 7;
    unit = "days";
  } else if (/\b(an|one)\s+hour\b/.test(lower)) {
    value = 1;
    unit = "hours";
  }
  const terminal = lastTerminal(document);
  if (!terminal) return noChange("The flow has no open end to attach a delay to.");
  const title = `Wait ${value} ${unit}`;
  const newNode = makeNode(nextNodeId(document, "n_delay"), "delay", {
    title,
    subtitle: "Fixed Delay",
    config: { durationValue: value, durationUnit: unit },
  });
  const candidate = insertBeforeNode(
    document,
    terminal,
    newNode,
    `e_${newNode.id}_${terminal.id}`,
  );
  const result = proposalPlan(
    document,
    candidate,
    `Add a ${value}-${unit.replace(/s$/, "")} delay before "${terminal.data.title}".`,
    `Added a delay of **${value} ${unit}** before **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) return null;
  return result;
}

function tryBranch({ text, lower, document }: IntentContext): AiPlan | null {
  if (!/\b(vip|urgent|high[- ]priority|priority|branch|split|route|routing|conditional)\b/i.test(lower)) {
    return null;
  }
  if (/\b(remove|delete)\b/.test(lower)) return null;
  const terminal = lastTerminal(document);
  if (!terminal) return null;
  const isVip = /\bvip\b/i.test(lower);
  const isUrgent = /\b(urgent|high[- ]priority|priority|escalat)/i.test(lower);
  const firstLabel = isVip ? "VIP" : isUrgent ? "Urgent" : "Special";
  const conditionTitle = isVip
    ? "Is the customer VIP?"
    : isUrgent
      ? "Is it urgent?"
      : "Does it need special handling?";
  const specialActionTitle = isVip
    ? "Route to priority queue"
    : isUrgent
      ? "Escalate to priority queue"
      : "Handle special path";
  const conditionId = nextNodeId(document, "n_branch");
  const actionId = nextNodeId(document, "n_priority");
  const condition = makeNode(conditionId, "conditional", {
    title: conditionTitle,
    subtitle: "Conditional",
    outputs: [
      { key: "branch_1", label: firstLabel },
      { key: "branch_2", label: "Standard" },
    ],
    config: { expression: isVip ? "Customer account is marked VIP" : isUrgent ? "Request is marked high priority" : "Request matches the special rule" },
  });
  const action = makeNode(actionId, "action", {
    title: specialActionTitle,
    subtitle: "Action",
    config: { operation: specialActionTitle },
  });

  const candidate = insertBeforeNode(document, terminal, condition, `e_${conditionId}_${terminal.id}`);
  // insertBeforeNode adds the condition with a single incoming/outgoing path
  // rewiring; now add the two branch outputs.
  candidate.nodes.push(action);
  const conditionInDoc = candidate.nodes.find((node) => node.id === conditionId)!;
  // Replace the auto-created condition -> terminal edge with branch handles.
  const existingEdge = candidate.edges.find(
    (edge) => edge.source === conditionId && edge.target === terminal.id,
  );
  if (existingEdge) {
    existingEdge.sourceHandle = "branch_2";
  } else {
    candidate.edges.push(
      makeEdge(nextEdgeId(candidate, `e_${conditionId}_${terminal.id}`), conditionId, terminal.id, "branch_2"),
    );
  }
  candidate.edges.push(
    makeEdge(nextEdgeId(candidate, `e_${conditionId}_${actionId}`), conditionId, actionId, "branch_1"),
  );
  void conditionInDoc;
  const result = proposalPlan(
    document,
    candidate,
    `Add ${firstLabel.toLowerCase()} routing before "${terminal.data.title}".`,
    `Added a branch at **${conditionTitle}** that sends ${firstLabel.toLowerCase()} requests to **${specialActionTitle}** and everything else to **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) return null;
  return result;
}

function tryApproval({ text, lower, document }: IntentContext): AiPlan | null {
  if (!/\b(approval|approve|sign[- ]?off|review)\b/i.test(lower)) return null;
  if (/\b(remove|delete)\b/.test(lower)) return null;
  const terminal = lastTerminal(document);
  if (!terminal) return null;
  const isManager = /\bmanager\b/i.test(lower);
  const isFinance = /\bfinance\b/i.test(lower);
  const title = isManager ? "Manager approval" : isFinance ? "Finance approval" : "Approve request";
  const role = isManager ? "Manager" : isFinance ? "Finance team" : "Reviewer";
  const newNode = makeNode(nextNodeId(document, "n_approval"), "user_task", {
    title,
    subtitle: "User Task",
    config: { assigneeRole: role },
  });
  const candidate = insertBeforeNode(document, terminal, newNode, `e_${newNode.id}_${terminal.id}`);
  const result = proposalPlan(
    document,
    candidate,
    `Add an approval step before "${terminal.data.title}".`,
    `Added **${title}** before **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) return null;
  return result;
}

function tryException({ lower, document }: IntentContext): AiPlan | null {
  if (!/\b(exception|error handling|handle errors?|failure|fallback|error)\b/i.test(lower)) return null;
  if (/\b(remove|delete)\b/.test(lower)) return null;
  const terminal = lastTerminal(document);
  if (!terminal) return null;
  const newNode = makeNode(nextNodeId(document, "n_exception"), "exception", {
    title: "Handle exception",
    subtitle: "Exception",
    config: { handling: "stop" },
  });
  const candidate = insertBeforeNode(document, terminal, newNode, `e_${newNode.id}_${terminal.id}`);
  const result = proposalPlan(
    document,
    candidate,
    `Add exception handling before "${terminal.data.title}".`,
    `Added **Handle exception** before **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) return null;
  return result;
}

const GENERIC_STOP = new Set([
  "a", "an", "the", "to", "for", "of", "and", "with", "that", "this", "please", "also", "then",
  "add", "append", "include", "insert", "put", "create", "new", "step", "task", "action", "after",
  "before", "when", "once", "it", "is", "are", "be", "on", "in", "at", "as", "so", "some", "our",
]);

function deriveStepTitle(text: string): string {
  const cleaned = text
    .replace(/^(please\s+)?(also\s+)?(add|append|include|insert|put|create)\s+/i, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const words = cleaned.filter((word) => !GENERIC_STOP.has(word.toLowerCase()));
  const picked = (words.length > 0 ? words : cleaned).slice(0, 5);
  if (picked.length === 0) return "Follow-up action";
  const joined = picked.join(" ");
  return titleCaseFirst(joined).slice(0, 60);
}

function tryGenericAppend({ text, lower, document }: IntentContext): AiPlan {
  const terminal = lastTerminal(document);
  if (!terminal) {
    return noChange("I couldn't find an open end in this flow to add a step to.");
  }
  const isTask = /\b(task|assign|owner|responsible|follow[- ]?up)\b/i.test(lower);
  const title = deriveStepTitle(text);
  const type: FlowNodeType = isTask ? "user_task" : "action";
  const data: Partial<FlowNodeData> =
    type === "user_task"
      ? {
          title: title === "Follow-up action" ? "Follow up on request" : title,
          subtitle: "User Task",
          config: { assigneeRole: "Team member" },
        }
      : {
          title: title === "Follow-up action" ? "Follow up on request" : title,
          subtitle: "Action",
          config: { operation: "Follow up" },
        };
  const newNode = makeNode(nextNodeId(document, "n_step"), type, data);
  const candidate = appendAfterNode(document, terminal, newNode, `e_${terminal.id}_${newNode.id}`);
  const result = proposalPlan(
    document,
    candidate,
    `Add "${newNode.data.title}" after "${terminal.data.title}".`,
    `Added **${newNode.data.title}** after **${terminal.data.title}**.`,
    "Apply the proposal to update the canvas; nothing changes until you do.",
  );
  if ("invalid" in result) {
    return noChange("I couldn't turn that into a valid step for this flow. Try describing the step in a few more words.");
  }
  return result;
}

function isSmallTalk(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return /^(hi|hello|hey|yo|thanks|thank you|help|what can you do)[\s!.?]*$/.test(lower);
}

function isExplainOnly(text: string): boolean {
  const lower = text.trim().toLowerCase();
  const changeVerbs = /\b(add|append|insert|remove|delete|drop|rename|change|update|modify|replace|rewrite|put|create|build|make|design|draft|generate|regenerate|move|connect|reconnect|split|route)\b/;
  if (changeVerbs.test(lower)) return false;
  if (/^(explain|summari[sz]e|describe|walk me through|tell me about|give me an overview|what does|what is|what happens|how does|how do|where does|who)\b/.test(lower)) {
    return true;
  }
  return lower.endsWith("?");
}

function describeCurrent(document: FlowDocument): string {
  if (document.nodes.length === 0) {
    return "There isn't a diagram yet. Describe the process you have in mind — who or what starts it, the steps, and how it ends — and I'll draw the first draft.";
  }
  return describeFlow(document, { intro: "Here's how the current flow runs." });
}

export function planAssistantResponse(input: {
  text: string;
  document: FlowDocument;
}): AiPlan {
  const text = input.text.trim();
  const lower = text.toLowerCase();
  const document = input.document;
  const empty = document.nodes.length === 0;

  if (isSmallTalk(text)) {
    return noChange(
      "I can turn a process description into a flow diagram, update this diagram when you ask for changes, or explain how the current flow runs. Try: \"Add a notification after the last step\" or \"Explain this flow.\"",
    );
  }

  if (isExplainOnly(text)) {
    return noChange(describeCurrent(document));
  }

  if (empty) {
    const template = findTemplate(text);
    if (template) {
      const built = template.build();
      const result = validateFlowStrict(built);
      if (result.ok) {
        return {
          kind: "proposal",
          text: describeFlow(built, {
            intro: template.summary,
            note: "Assumption: labels are descriptive — Preview only visualizes the flow.",
          }),
          suggestedTitle: template.title,
          proposal: {
            summary: template.summary,
            document: built,
            diff: diffDocuments(document, built),
          },
        };
      }
    }
    const generic = buildGenericTemplate(text);
    const title = suggestTitleFromPrompt(text);
    const summary = `Created a ${title} flow with a review branch.`;
    return {
      kind: "proposal",
      text: describeFlow(generic, {
        intro: summary,
        note: "Assumption: requests that need a closer look are reviewed by a person.",
      }),
      suggestedTitle: title,
      proposal: {
        summary,
        document: generic,
        diff: diffDocuments(document, generic),
      },
    };
  }

  const context: IntentContext = { text, lower, document };

  // Replace the whole flow when explicitly asked to create a known template.
  const wantsNewFromScratch =
    /^(?:please\s+)?(?:create|build|design|draft|generate|map)\b/i.test(text) &&
    !/\b(add|append|insert|include|remove|update|change)\b/i.test(lower);
  if (wantsNewFromScratch) {
    const template = findTemplate(text);
    if (template) {
      const built = template.build();
      const summary = `Rework the flow into a ${template.title.toLowerCase()} flow.`;
      const result = proposalPlan(
        document,
        built,
        summary,
        template.summary,
        "Apply the proposal to update the canvas; nothing changes until you do.",
      );
      if (!("invalid" in result)) return result;
    }
  }

  const rename = tryRename(context);
  if (rename) return rename;
  const remove = tryRemove(context);
  if (remove) return remove;
  const notificationFirst =
    /\b(notification|notify\w*|ping|remind|slack|alert)\b/i.test(lower) ||
    /^(?:please\s+)?(?:send|email|message)\b/i.test(text);
  if (notificationFirst) {
    const notification = tryNotification(context);
    if (notification) return notification;
  }
  const delay = tryDelay(context);
  if (delay) return delay;
  const branch = tryBranch(context);
  if (branch) return branch;
  const approval = tryApproval(context);
  if (approval) return approval;
  if (!notificationFirst) {
    const notification = tryNotification(context);
    if (notification) return notification;
  }
  const exception = tryException(context);
  if (exception) return exception;
  return tryGenericAppend(context);
}
