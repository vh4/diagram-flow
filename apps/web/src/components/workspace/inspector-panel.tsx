"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Input, InputNumber, Select } from "antd";
import {
  BRANCH_LABEL_MAX,
  DESCRIPTION_MAX,
  FLOW_SCHEMA_VERSION,
  MAX_OUTPUTS,
  NODE_DEFS,
  SUBTITLE_MAX,
  TITLE_MAX,
  isBranchType,
  validateFlowStrict,
  type ConfigField,
  type FlowConfigValue,
  type FlowDocument,
  type FlowNode,
  type FlowOutputSpec,
  type NodeDef,
} from "@wb/flow-core";
import {
  Check,
  ChevronDown,
  Copy,
  CornerDownRight,
  Ellipsis,
  FileText,
  Info,
  Lock,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { Menu, MenuItem } from "@/components/ui/menu";
import { NodeIconTile } from "@/components/flow/node-visuals";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { cn, pluralize } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function Section({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
      >
        <span className="text-[12.5px] font-bold tracking-[-0.005em] text-ink">{title}</span>
        <span className="flex items-center gap-2">
          {summary ? <span className="text-[10.5px] font-medium text-ink-muted">{summary}</span> : null}
          <ChevronDown
            className={cn("h-3.5 w-3.5 text-ink-muted transition-transform duration-200", open && "rotate-180")}
            aria-hidden="true"
          />
        </span>
      </button>
      {open ? <div className="anim-fade-in space-y-3 px-4 pb-4 pt-0.5">{children}</div> : null}
    </section>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  counter,
  counterOver,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  counter?: string;
  counterOver?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[11.5px] font-semibold text-ink">
          {label}
        </label>
        {counter ? (
          <span
            className={cn(
              "text-[10.5px] tabular-nums",
              counterOver ? "font-semibold text-danger" : "text-ink-muted",
            )}
          >
            {counter}
          </span>
        ) : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[11px] font-medium leading-snug text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[11px] leading-snug text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function ReadRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#98a2b3]">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
        {value ? value : <span className="text-ink-muted">—</span>}
      </dd>
    </div>
  );
}

function HelpNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-[10px] border border-line bg-muted px-3 py-2.5 text-[11.5px] leading-snug text-ink-muted">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function ReadOnlyRow() {
  return (
    <div className="mx-4 mt-1 flex items-center gap-2 rounded-[10px] border border-line bg-muted px-3 py-2 text-[11.5px] font-medium text-ink-muted">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Read-only. Switch to Edit to change node settings.</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Draft helpers
// ---------------------------------------------------------------------------

type NumberDraft = number | null;
type ConfigDrafts = Record<string, string | NumberDraft>;

function defaultNumberValue(field: Extract<ConfigField, { kind: "number" }>, def: NodeDef): NumberDraft {
  const fallback = def.configDefaults?.[field.key];
  if (typeof fallback === "number") return fallback;
  return field.optional ? null : field.min;
}

function initialConfigDrafts(node: FlowNode, def: NodeDef): ConfigDrafts {
  const drafts: ConfigDrafts = {};
  for (const field of def.configFields) {
    const value = node.data.config?.[field.key];
    if (field.kind === "text") {
      drafts[field.key] = typeof value === "string" ? value : "";
    } else if (field.kind === "number") {
      drafts[field.key] =
        typeof value === "number" ? value : defaultNumberValue(field, def);
    }
  }
  return drafts;
}

function initialBranchDrafts(node: FlowNode): Record<string, string> {
  const drafts: Record<string, string> = {};
  for (const output of node.data.outputs ?? []) drafts[output.key] = output.label;
  return drafts;
}

function selectValueFor(field: Extract<ConfigField, { kind: "select" }>, node: FlowNode, def: NodeDef): string {
  const value = node.data.config?.[field.key];
  if (typeof value === "string" && field.options.some((option) => option.value === value)) return value;
  const fallback = def.configDefaults?.[field.key];
  if (typeof fallback === "string" && field.options.some((option) => option.value === fallback)) return fallback;
  return field.options[0]?.value ?? "";
}

function selectLabelFor(field: Extract<ConfigField, { kind: "select" }>, value: string): string {
  return field.options.find((option) => option.value === value)?.label ?? value;
}

// ---------------------------------------------------------------------------
// Node inspector
// ---------------------------------------------------------------------------

function NodeInspector({ node }: { node: FlowNode }) {
  const mode = useWorkspaceStore((state) => state.mode);
  const edges = useWorkspaceStore((state) => state.edges);
  const updateNodeData = useWorkspaceStore((state) => state.updateNodeData);
  const beginEditGroup = useWorkspaceStore((state) => state.beginEditGroup);
  const endEditGroup = useWorkspaceStore((state) => state.endEditGroup);
  const duplicateNode = useWorkspaceStore((state) => state.duplicateNode);
  const deleteSelection = useWorkspaceStore((state) => state.deleteSelection);
  const addBranch = useWorkspaceStore((state) => state.addBranch);
  const removeBranch = useWorkspaceStore((state) => state.removeBranch);

  const isEdit = mode === "edit";
  const def = NODE_DEFS[node.type];
  const fields = def.configFields;
  const branching = isBranchType(node.type);
  const outputs = node.data.outputs ?? [];

  const nodeRef = useRef(node);
  nodeRef.current = node;

  const [titleDraft, setTitleDraft] = useState(node.data.title);
  const [subtitleDraft, setSubtitleDraft] = useState(node.data.subtitle ?? "");
  const [descriptionDraft, setDescriptionDraft] = useState(node.data.description ?? "");
  const [configDrafts, setConfigDrafts] = useState<ConfigDrafts>(() => initialConfigDrafts(node, def));
  const [branchDrafts, setBranchDrafts] = useState<Record<string, string>>(() => initialBranchDrafts(node));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [openSections, setOpenSections] = useState({ general: true, settings: true, branches: false });
  const [pendingRemoveKey, setPendingRemoveKey] = useState<string | null>(null);

  const focusedRef = useRef<string | null>(null);

  useEffect(() => {
    if (focusedRef.current !== "title") setTitleDraft(node.data.title);
    if (focusedRef.current !== "subtitle") setSubtitleDraft(node.data.subtitle ?? "");
    if (focusedRef.current !== "description") setDescriptionDraft(node.data.description ?? "");

    setConfigDrafts((previous) => {
      const next = { ...previous };
      for (const field of fields) {
        if (field.kind === "select") continue;
        if (focusedRef.current === `config.${field.key}`) continue;
        const value = node.data.config?.[field.key];
        if (field.kind === "text") {
          next[field.key] = typeof value === "string" ? value : "";
        } else if (typeof value === "number") {
          next[field.key] = value;
        } else {
          next[field.key] = defaultNumberValue(field, def);
        }
      }
      return next;
    });

    setBranchDrafts((previous) => {
      const next: Record<string, string> = {};
      for (const output of node.data.outputs ?? []) {
        next[output.key] =
          focusedRef.current === `branch.${output.key}`
            ? (previous[output.key] ?? output.label)
            : output.label;
      }
      return next;
    });

    setErrors((previous) => {
      const next: Record<string, string> = {};
      for (const [key, message] of Object.entries(previous)) {
        if (focusedRef.current === key) next[key] = message;
      }
      return next;
    });
  }, [node.data, fields, def]);

  function setFieldError(key: string, message: string | null) {
    setErrors((previous) => {
      if (!message) {
        if (!(key in previous)) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      }
      if (previous[key] === message) return previous;
      return { ...previous, [key]: message };
    });
  }

  function onFieldFocus(key: string) {
    focusedRef.current = key;
    beginEditGroup();
  }

  function patchConfig(key: string, value: FlowConfigValue | undefined) {
    const current = nodeRef.current;
    const config: Record<string, FlowConfigValue> = { ...(current.data.config ?? {}) };
    if (value === undefined) {
      delete config[key];
    } else {
      config[key] = value;
    }
    updateNodeData(current.id, { config: Object.keys(config).length > 0 ? config : undefined });
  }

  // ----- General fields -----------------------------------------------------

  function handleTitleChange(raw: string) {
    setTitleDraft(raw);
    const length = raw.trim().length;
    if (length === 0) {
      setFieldError("title", "A title is required.");
      return;
    }
    if (length > TITLE_MAX) {
      setFieldError("title", `Title must be ${TITLE_MAX} characters or fewer.`);
      return;
    }
    setFieldError("title", null);
    updateNodeData(nodeRef.current.id, { title: raw });
  }

  function handleTitleBlur(raw: string) {
    focusedRef.current = null;
    const current = nodeRef.current;
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > TITLE_MAX) {
      setTitleDraft(current.data.title);
      setFieldError("title", null);
      endEditGroup();
      return;
    }
    if (trimmed !== raw) {
      setTitleDraft(trimmed);
      updateNodeData(current.id, { title: trimmed });
    }
    setFieldError("title", null);
    endEditGroup();
  }

  function handleSubtitleChange(raw: string) {
    setSubtitleDraft(raw);
    if (raw.trim().length > SUBTITLE_MAX) {
      setFieldError("subtitle", `Subtitle must be ${SUBTITLE_MAX} characters or fewer.`);
      return;
    }
    setFieldError("subtitle", null);
    updateNodeData(nodeRef.current.id, { subtitle: raw });
  }

  function handleSubtitleBlur(raw: string) {
    focusedRef.current = null;
    const current = nodeRef.current;
    if (raw.trim().length > SUBTITLE_MAX) {
      setSubtitleDraft(current.data.subtitle ?? "");
      setFieldError("subtitle", null);
      endEditGroup();
      return;
    }
    const trimmed = raw.trim();
    if (trimmed !== raw) {
      setSubtitleDraft(trimmed);
      updateNodeData(current.id, { subtitle: trimmed });
    }
    setFieldError("subtitle", null);
    endEditGroup();
  }

  function handleDescriptionChange(raw: string) {
    setDescriptionDraft(raw);
    if (raw.length > DESCRIPTION_MAX) {
      setFieldError("description", `Description must be ${DESCRIPTION_MAX} characters or fewer.`);
      return;
    }
    setFieldError("description", null);
    updateNodeData(nodeRef.current.id, { description: raw });
  }

  function handleDescriptionBlur(raw: string) {
    focusedRef.current = null;
    const current = nodeRef.current;
    if (raw.length > DESCRIPTION_MAX) {
      setDescriptionDraft(current.data.description ?? "");
      setFieldError("description", null);
      endEditGroup();
      return;
    }
    setFieldError("description", null);
    endEditGroup();
  }

  // ----- Config fields ------------------------------------------------------

  function handleConfigTextChange(field: Extract<ConfigField, { kind: "text" }>, raw: string) {
    const errorKey = `config.${field.key}`;
    setConfigDrafts((previous) => ({ ...previous, [field.key]: raw }));
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      setFieldError(errorKey, null);
      patchConfig(field.key, undefined);
      return;
    }
    if (trimmed.length > field.maxLength) {
      setFieldError(errorKey, `${field.label} must be ${field.maxLength} characters or fewer.`);
      return;
    }
    setFieldError(errorKey, null);
    patchConfig(field.key, trimmed);
  }

  function handleConfigTextBlur(field: Extract<ConfigField, { kind: "text" }>, raw: string) {
    focusedRef.current = null;
    const errorKey = `config.${field.key}`;
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      setConfigDrafts((previous) => ({ ...previous, [field.key]: "" }));
      setFieldError(errorKey, null);
      endEditGroup();
      return;
    }
    if (trimmed.length > field.maxLength) {
      const stored = nodeRef.current.data.config?.[field.key];
      setConfigDrafts((previous) => ({
        ...previous,
        [field.key]: typeof stored === "string" ? stored : "",
      }));
      setFieldError(errorKey, null);
      endEditGroup();
      return;
    }
    setConfigDrafts((previous) => ({ ...previous, [field.key]: trimmed }));
    setFieldError(errorKey, null);
    endEditGroup();
  }

  function handleConfigNumberChange(field: Extract<ConfigField, { kind: "number" }>, value: NumberDraft) {
    const errorKey = `config.${field.key}`;
    setConfigDrafts((previous) => ({ ...previous, [field.key]: value }));
    if (value === null) {
      if (field.optional) {
        setFieldError(errorKey, null);
        patchConfig(field.key, undefined);
      } else {
        setFieldError(errorKey, `Enter a whole number between ${field.min} and ${field.max}.`);
      }
      return;
    }
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      setFieldError(errorKey, `Enter a whole number between ${field.min} and ${field.max}.`);
      return;
    }
    setFieldError(errorKey, null);
    patchConfig(field.key, value);
  }

  function handleConfigNumberBlur(field: Extract<ConfigField, { kind: "number" }>) {
    focusedRef.current = null;
    const errorKey = `config.${field.key}`;
    const stored = nodeRef.current.data.config?.[field.key];
    if (typeof stored === "number") {
      setConfigDrafts((previous) => ({ ...previous, [field.key]: stored }));
    } else {
      setConfigDrafts((previous) => ({ ...previous, [field.key]: defaultNumberValue(field, def) }));
    }
    setFieldError(errorKey, null);
    endEditGroup();
  }

  // ----- Branches -----------------------------------------------------------

  function handleBranchChange(key: string, raw: string) {
    const errorKey = `branch.${key}`;
    setBranchDrafts((previous) => ({ ...previous, [key]: raw }));
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      setFieldError(errorKey, "Branch label is required.");
      return;
    }
    if (trimmed.length > BRANCH_LABEL_MAX) {
      setFieldError(errorKey, `Branch label must be ${BRANCH_LABEL_MAX} characters or fewer.`);
      return;
    }
    setFieldError(errorKey, null);
    const current = nodeRef.current;
    const currentOutputs = current.data.outputs ?? [];
    const target = currentOutputs.find((output) => output.key === key);
    if (!target || target.label === trimmed) return;
    const nextOutputs: FlowOutputSpec[] = currentOutputs.map((output) =>
      output.key === key ? { ...output, label: trimmed } : output,
    );
    updateNodeData(current.id, { outputs: nextOutputs });
  }

  function handleBranchBlur(key: string, raw: string) {
    focusedRef.current = null;
    const errorKey = `branch.${key}`;
    const current = nodeRef.current;
    const currentOutputs = current.data.outputs ?? [];
    const target = currentOutputs.find((output) => output.key === key);
    const trimmed = raw.trim();
    if (!target || trimmed.length === 0 || trimmed.length > BRANCH_LABEL_MAX) {
      setBranchDrafts((previous) => ({ ...previous, [key]: target?.label ?? "" }));
      setFieldError(errorKey, null);
      endEditGroup();
      return;
    }
    if (trimmed !== raw) {
      setBranchDrafts((previous) => ({ ...previous, [key]: trimmed }));
    }
    if (target.label !== trimmed) {
      const nextOutputs = currentOutputs.map((output) =>
        output.key === key ? { ...output, label: trimmed } : output,
      );
      updateNodeData(current.id, { outputs: nextOutputs });
    }
    setFieldError(errorKey, null);
    endEditGroup();
  }

  function requestRemoveBranch(output: FlowOutputSpec) {
    const connected = edges.some((edge) => edge.source === node.id && edge.sourceHandle === output.key);
    if (connected) {
      setPendingRemoveKey(output.key);
    } else {
      removeBranch(node.id, output.key);
    }
  }

  const pendingRemoveOutput = pendingRemoveKey
    ? outputs.find((output) => output.key === pendingRemoveKey) ?? null
    : null;

  const titlePreview = isEdit
    ? titleDraft.trim() || def.defaultTitle
    : node.data.title || def.defaultTitle;

  const subtitleLength = subtitleDraft.length;
  const descriptionLength = descriptionDraft.length;
  const titleLength = titleDraft.length;

  return (
    <>
      <div className="scroll-thin h-full min-h-0 overflow-y-auto pb-6">
        {/* Identity header */}
        <div className="flex items-start gap-3 px-4 pb-3.5 pt-4">
          <NodeIconTile type={node.type} size={38} iconSize={18} radius={11} />
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="truncate text-[14px] font-bold leading-tight tracking-[-0.01em] text-ink">
              {titlePreview}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: def.accent }}
                aria-hidden="true"
              />
              <span className="truncate">{def.label} node</span>
            </div>
          </div>
          {isEdit ? (
            <Menu
              align="end"
              className="-mr-1 -mt-1 shrink-0"
              trigger={(props) => (
                <button
                  type="button"
                  {...props}
                  aria-label="Node actions"
                  title="Node actions"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
                >
                  <Ellipsis className="h-4 w-4" />
                </button>
              )}
            >
              {(close) => (
                <div className="w-[184px]">
                  <MenuItem
                    icon={<Copy />}
                    onClick={() => duplicateNode(node.id)}
                    close={close}
                  >
                    Duplicate
                  </MenuItem>
                  <MenuItem
                    icon={<Trash2 />}
                    danger
                    onClick={() => deleteSelection()}
                    close={close}
                  >
                    Delete
                  </MenuItem>
                </div>
              )}
            </Menu>
          ) : null}
        </div>

        {!isEdit ? <ReadOnlyRow /> : null}

        {!isEdit ? (
          <div className="mx-4 mt-3 rounded-xl border border-line bg-[#f8faff] px-3.5 py-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#98a2b3]">
              Description
            </div>
            {node.data.description?.trim() ? (
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
                {node.data.description}
              </p>
            ) : (
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-muted">
                No description provided for this node yet.
              </p>
            )}
          </div>
        ) : null}

        {/* General information */}
        <div className={cn(!isEdit && "mt-3")}>
          <Section
            title="General information"
            open={isEdit ? openSections.general : true}
            onToggle={() => setOpenSections((s) => ({ ...s, general: !s.general }))}
          >
            {isEdit ? (
              <>
                <Field
                  id={`insp-${node.id}-title`}
                  label="Title"
                  error={errors.title}
                  counter={`${titleLength}/${TITLE_MAX}`}
                  counterOver={titleLength > TITLE_MAX}
                >
                  <Input
                    id={`insp-${node.id}-title`}
                    value={titleDraft}
                    onChange={(event) => handleTitleChange(event.target.value)}
                    onFocus={() => onFieldFocus("title")}
                    onBlur={(event) => handleTitleBlur(event.currentTarget.value)}
                    placeholder={def.defaultTitle}
                    status={errors.title ? "error" : undefined}
                    aria-invalid={errors.title ? true : undefined}
                    aria-describedby={errors.title ? `insp-${node.id}-title-error` : undefined}
                    autoComplete="off"
                  />
                </Field>

                <Field
                  id={`insp-${node.id}-subtitle`}
                  label="Subtitle"
                  error={errors.subtitle}
                  hint={!errors.subtitle ? `Defaults to “${def.defaultSubtitle}” when left empty.` : undefined}
                  counter={`${subtitleLength}/${SUBTITLE_MAX}`}
                  counterOver={subtitleLength > SUBTITLE_MAX}
                >
                  <Input
                    id={`insp-${node.id}-subtitle`}
                    value={subtitleDraft}
                    onChange={(event) => handleSubtitleChange(event.target.value)}
                    onFocus={() => onFieldFocus("subtitle")}
                    onBlur={(event) => handleSubtitleBlur(event.currentTarget.value)}
                    placeholder={def.defaultSubtitle}
                    status={errors.subtitle ? "error" : undefined}
                    aria-invalid={errors.subtitle ? true : undefined}
                    aria-describedby={
                      errors.subtitle
                        ? `insp-${node.id}-subtitle-error`
                        : `insp-${node.id}-subtitle-hint`
                    }
                    autoComplete="off"
                  />
                </Field>

                <Field
                  id={`insp-${node.id}-description`}
                  label="Description"
                  error={errors.description}
                  hint={!errors.description ? "Optional. Full details shown when the node is selected." : undefined}
                  counter={`${descriptionLength}/${DESCRIPTION_MAX}`}
                  counterOver={descriptionLength > DESCRIPTION_MAX}
                >
                  <Input.TextArea
                    id={`insp-${node.id}-description`}
                    value={descriptionDraft}
                    onChange={(event) => handleDescriptionChange(event.target.value)}
                    onFocus={() => onFieldFocus("description")}
                    onBlur={(event) => handleDescriptionBlur(event.currentTarget.value)}
                    placeholder="What happens at this step?"
                    autoSize={{ minRows: 4, maxRows: 12 }}
                    status={errors.description ? "error" : undefined}
                    aria-invalid={errors.description ? true : undefined}
                    aria-describedby={
                      errors.description
                        ? `insp-${node.id}-description-error`
                        : `insp-${node.id}-description-hint`
                    }
                  />
                </Field>
              </>
            ) : (
              <dl className="space-y-3">
                <ReadRow label="Title" value={node.data.title} />
                <ReadRow label="Subtitle" value={node.data.subtitle ?? ""} />
              </dl>
            )}
          </Section>
        </div>

        {/* Type settings */}
        {fields.length > 0 ? (
          <Section
            title="Type settings"
            summary={`${def.label}`}
            open={isEdit ? openSections.settings : true}
            onToggle={() => setOpenSections((s) => ({ ...s, settings: !s.settings }))}
          >
            {isEdit ? (
              <>
                {fields.map((field) => {
                  const errorKey = `config.${field.key}`;
                  const error = errors[errorKey];
                  const inputId = `insp-${node.id}-config-${field.key}`;

                  if (field.kind === "text") {
                    const raw = configDrafts[field.key];
                    const value = typeof raw === "string" ? raw : "";
                    return (
                      <Field
                        key={field.key}
                        id={inputId}
                        label={field.optional ? field.label : `${field.label}`}
                        error={error}
                        hint={
                          !error ? field.help ?? (field.optional ? "Optional." : undefined) : undefined
                        }
                        counter={`${value.length}/${field.maxLength}`}
                        counterOver={value.trim().length > field.maxLength}
                      >
                        <Input
                          id={inputId}
                          value={value}
                          onChange={(event) => handleConfigTextChange(field, event.target.value)}
                          onFocus={() => onFieldFocus(errorKey)}
                          onBlur={(event) => handleConfigTextBlur(field, event.currentTarget.value)}
                          placeholder={field.placeholder}
                          status={error ? "error" : undefined}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${inputId}-error` : field.help ? `${inputId}-hint` : undefined}
                          autoComplete="off"
                        />
                      </Field>
                    );
                  }

                  if (field.kind === "number") {
                    const raw = configDrafts[field.key];
                    const value: NumberDraft =
                      typeof raw === "number" ? raw : raw === null ? null : defaultNumberValue(field, def);
                    return (
                      <Field
                        key={field.key}
                        id={inputId}
                        label={field.optional ? field.label : `${field.label}`}
                        error={error}
                        hint={
                          !error
                            ? field.help ??
                              (field.optional
                                ? `Optional. Whole number from ${field.min} to ${field.max}.`
                                : `Whole number from ${field.min} to ${field.max}.`)
                            : undefined
                        }
                      >
                        <InputNumber
                          id={inputId}
                          value={value}
                          onChange={(next) => handleConfigNumberChange(field, next)}
                          onFocus={() => onFieldFocus(errorKey)}
                          onBlur={() => handleConfigNumberBlur(field)}
                          min={field.min}
                          max={field.max}
                          precision={0}
                          step={1}
                          placeholder={field.optional ? "Optional" : String(field.min)}
                          status={error ? "error" : undefined}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${inputId}-error` : `${inputId}-hint`}
                          style={{ width: "100%" }}
                        />
                      </Field>
                    );
                  }

                  const value = selectValueFor(field, node, def);
                  return (
                    <Field
                      key={field.key}
                      id={inputId}
                      label={field.label}
                      error={error}
                      hint={!error ? field.help : undefined}
                    >
                      <Select
                        id={inputId}
                        value={value}
                        options={field.options}
                        onChange={(next) => {
                          setFieldError(errorKey, null);
                          patchConfig(field.key, String(next));
                        }}
                        onFocus={() => onFieldFocus(errorKey)}
                        onBlur={() => {
                          focusedRef.current = null;
                          endEditGroup();
                        }}
                        aria-describedby={field.help ? `${inputId}-hint` : undefined}
                        style={{ width: "100%" }}
                      />
                    </Field>
                  );
                })}
                {def.help ? <HelpNote>{def.help}</HelpNote> : null}
              </>
            ) : (
              <dl className="space-y-3">
                {fields.map((field) => {
                  let value = "";
                  if (field.kind === "text") {
                    const raw = node.data.config?.[field.key];
                    value = typeof raw === "string" ? raw : "";
                  } else if (field.kind === "number") {
                    const raw = node.data.config?.[field.key];
                    const number = typeof raw === "number" ? raw : defaultNumberValue(field, def);
                    value = number === null ? "" : `${number}${field.unit ? ` ${field.unit}` : ""}`;
                  } else {
                    const current = selectValueFor(field, node, def);
                    value = current ? selectLabelFor(field, current) : "";
                  }
                  return <ReadRow key={field.key} label={field.label} value={value} />;
                })}
                {def.help ? <HelpNote>{def.help}</HelpNote> : null}
              </dl>
            )}
          </Section>
        ) : def.help ? (
          <div className="border-t border-line px-4 py-3.5">
            <HelpNote>{def.help}</HelpNote>
          </div>
        ) : null}

        {/* Branches */}
        {branching ? (
          <Section
            title="Branches"
            summary={pluralize(outputs.length, "branch", "branches")}
            open={isEdit ? openSections.branches : true}
            onToggle={() => setOpenSections((s) => ({ ...s, branches: !s.branches }))}
          >
            {isEdit ? (
              <>
                <div className="space-y-2.5">
                  {outputs.map((output) => {
                    const inputId = `insp-${node.id}-branch-${output.key}`;
                    const errorKey = `branch.${output.key}`;
                    const error = errors[errorKey];
                    const raw = branchDrafts[output.key] ?? output.label;
                    const connected = edges.some(
                      (edge) => edge.source === node.id && edge.sourceHandle === output.key,
                    );
                    const isDecision = node.type === "decision";
                    const isTrue = isDecision && output.key === "true";
                    const isFalse = isDecision && output.key === "false";
                    const removable = !isDecision && outputs.length > 2;
                    return (
                      <div key={output.key}>
                        <div className="flex items-start gap-1.5">
                          <span className="flex h-9 w-6 shrink-0 items-center justify-center" aria-hidden="true">
                            {isDecision ? (
                              <span
                                className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-white"
                                style={{ backgroundColor: isTrue ? "#16A36A" : isFalse ? "#D93D42" : def.accent }}
                              >
                                {isTrue ? (
                                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                ) : (
                                  <X className="h-2.5 w-2.5" strokeWidth={3} />
                                )}
                              </span>
                            ) : (
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: def.accent }}
                              />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <label htmlFor={inputId} className="sr-only">
                              {isDecision
                                ? `${output.key === "true" ? "Yes" : "No"} branch label`
                                : "Branch label"}
                            </label>
                            <Input
                              id={inputId}
                              value={raw}
                              onChange={(event) => handleBranchChange(output.key, event.target.value)}
                              onFocus={() => onFieldFocus(errorKey)}
                              onBlur={(event) => handleBranchBlur(output.key, event.currentTarget.value)}
                              placeholder={isTrue ? "Yes" : isFalse ? "No" : "Branch label"}
                              size="small"
                              status={error ? "error" : undefined}
                              aria-invalid={error ? true : undefined}
                              aria-describedby={error ? `${inputId}-error` : undefined}
                              autoComplete="off"
                              className="wb-branch-input"
                            />
                            {error ? (
                              <p
                                id={`${inputId}-error`}
                                role="alert"
                                className="mt-1 text-[11px] font-medium leading-snug text-danger"
                              >
                                {error}
                              </p>
                            ) : null}
                            {connected ? (
                              <p className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-ink-muted">
                                <CornerDownRight className="h-3 w-3" aria-hidden="true" />
                                Connected to a next step
                              </p>
                            ) : null}
                          </div>
                          {removable ? (
                            <button
                              type="button"
                              onClick={() => requestRemoveBranch(output)}
                              aria-label={`Remove ${raw.trim() || "branch"} branch`}
                              title="Remove branch"
                              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:ring-2 focus-visible:ring-danger/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {node.type !== "decision" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    disabled={outputs.length >= MAX_OUTPUTS}
                    onClick={() => addBranch(node.id)}
                    title={
                      outputs.length >= MAX_OUTPUTS
                        ? `A branch step can have up to ${MAX_OUTPUTS} branches.`
                        : "Add another branch"
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add branch
                  </Button>
                ) : null}

                <HelpNote>
                  Each branch can lead to one next step. Use a Merge node when branches rejoin.
                </HelpNote>
              </>
            ) : (
              <div className="space-y-3">
                <ul className="space-y-2">
                  {outputs.map((output) => {
                    const isDecision = node.type === "decision";
                    const isTrue = isDecision && output.key === "true";
                    const isFalse = isDecision && output.key === "false";
                    const connected = edges.some(
                      (edge) => edge.source === node.id && edge.sourceHandle === output.key,
                    );
                    return (
                      <li key={output.key} className="flex items-center gap-2 text-[13px]">
                        {isDecision ? (
                          <span
                            className="flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full text-white"
                            style={{ backgroundColor: isTrue ? "#16A36A" : isFalse ? "#D93D42" : def.accent }}
                            aria-hidden="true"
                          >
                            {isTrue ? (
                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                            ) : (
                              <X className="h-2.5 w-2.5" strokeWidth={3} />
                            )}
                          </span>
                        ) : (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: def.accent }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate font-medium text-ink">{output.label}</span>
                        <span
                          className={cn(
                            "shrink-0 text-[10.5px] font-medium",
                            connected ? "text-ink-muted" : "text-[#98a2b3]",
                          )}
                        >
                          {connected ? "Connected" : "Not connected"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <HelpNote>
                  Each branch can lead to one next step. Use a Merge node when branches rejoin.
                </HelpNote>
              </div>
            )}
          </Section>
        ) : null}
      </div>

      <ConfirmDialog
        open={pendingRemoveKey !== null}
        onClose={() => setPendingRemoveKey(null)}
        onConfirm={() => {
          if (pendingRemoveKey) removeBranch(node.id, pendingRemoveKey);
          setPendingRemoveKey(null);
        }}
        title={`Remove “${pendingRemoveOutput?.label ?? "this"}” branch?`}
        description="A connection starts from this branch. Removing the branch also removes that connection. You can undo this."
        confirmLabel="Remove branch"
        danger
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Edge inspector
// ---------------------------------------------------------------------------

function EdgeInspector() {
  const mode = useWorkspaceStore((state) => state.mode);
  const nodes = useWorkspaceStore((state) => state.nodes);
  const selectedEdgeId = useWorkspaceStore((state) => state.selectedEdgeId);
  const deleteSelection = useWorkspaceStore((state) => state.deleteSelection);

  const edge = useWorkspaceStore((state) =>
    state.selectedEdgeId ? state.edges.find((item) => item.id === state.selectedEdgeId) ?? null : null,
  );

  if (!edge || !selectedEdgeId) return null;

  const source = nodes.find((node) => node.id === edge.source);
  const target = nodes.find((node) => node.id === edge.target);
  const isEdit = mode === "edit";
  const branchLabel = source?.data.outputs?.find((output) => output.key === edge.sourceHandle)?.label;

  return (
    <div className="scroll-thin h-full min-h-0 overflow-y-auto p-4">
      <div className="rounded-[14px] border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
            <CornerDownRight className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[13.5px] font-bold tracking-[-0.01em] text-ink">Connection selected</h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">A single link between two steps.</p>
          </div>
        </div>

        <div className="mt-3.5 rounded-[10px] border border-line bg-muted px-3 py-2.5">
          <div className="min-w-0 truncate text-[12.5px] font-semibold text-ink">
            {source?.data.title ?? "Source step"}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[10.5px] font-medium text-ink-muted">
            <CornerDownRight className="h-3 w-3" aria-hidden="true" />
            {branchLabel ? `“${branchLabel}” branch` : "Next step"}
          </div>
          <div className="mt-1 min-w-0 truncate text-[12.5px] font-semibold text-ink">
            {target?.data.title ?? "Target step"}
          </div>
        </div>

        {isEdit ? (
          <>
            <p className="mt-3.5 text-[11.5px] leading-snug text-ink-muted">
              Press Delete or Backspace to remove this connection, or use the button below. You can undo this.
            </p>
            <Button
              variant="dangerSoft"
              size="sm"
              className="mt-3 w-full"
              onClick={() => deleteSelection()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete connection
            </Button>
          </>
        ) : (
          <div className="mt-3.5 flex items-center gap-2 rounded-[10px] border border-line bg-muted px-3 py-2 text-[11.5px] font-medium text-ink-muted">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Read-only. Switch to Edit to remove connections.</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workspace overview (no selection)
// ---------------------------------------------------------------------------

function WorkspaceOverview() {
  const workspace = useWorkspaceStore((state) => state.workspace);
  const title = useWorkspaceStore((state) => state.title);
  const mode = useWorkspaceStore((state) => state.mode);
  const nodes = useWorkspaceStore((state) => state.nodes);
  const edges = useWorkspaceStore((state) => state.edges);
  const startPlayback = useWorkspaceStore((state) => state.startPlayback);
  const openValidation = useWorkspaceStore((state) => state.openValidation);

  const { previewable, blockingIssues } = useMemo(() => {
    const doc: FlowDocument = { schemaVersion: FLOW_SCHEMA_VERSION, nodes, edges };
    const result = validateFlowStrict(doc);
    const blocking = result.issues.filter((issue) => issue.blocking !== false);
    return {
      previewable: result.ok,
      blockingIssues: blocking.length > 0 ? blocking : result.issues,
    };
  }, [nodes, edges]);

  const isEdit = mode === "edit";
  const source = workspace?.creationSource ?? "ai";

  function handlePreview() {
    if (previewable) {
      startPlayback();
    } else {
      openValidation(blockingIssues);
    }
  }

  return (
    <div className="scroll-thin h-full min-h-0 overflow-y-auto p-4">
      <div className="rounded-[14px] border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)]">
        <div className="text-[10px] font-bold uppercase tracking-[0.11em] text-[#98a2b3]">
          Workspace overview
        </div>
        <h2 className="mt-1.5 break-words text-[17px] font-bold leading-snug tracking-[-0.015em] text-ink">
          {title || "Untitled workflow"}
        </h2>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {source === "ai" ? (
            <Badge variant="primary" icon={<Sparkles className="h-3 w-3" />}>
              AI draft
            </Badge>
          ) : (
            <Badge variant="muted" icon={<FileText className="h-3 w-3" />}>
              Blank canvas
            </Badge>
          )}
          {isEdit ? (
            <Badge variant="amber" icon={<Pencil className="h-3 w-3" />}>
              Edit mode
            </Badge>
          ) : (
            <Badge variant="primary" icon={<Lock className="h-3 w-3" />}>
              Read mode
            </Badge>
          )}
        </div>

        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-muted">
          {source === "ai"
            ? "Created with AI from a short description. Review the flow, preview it, or ask the Assistant for changes."
            : "Started from a blank canvas and built by hand. Select a step to edit its settings."}
        </p>

        <div className="mt-3 flex items-start gap-2 rounded-[10px] border border-line bg-muted px-3 py-2.5 text-[11.5px] leading-snug text-ink-muted">
          {isEdit ? (
            <>
              <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#b45309]" aria-hidden="true" />
              <span>
                Direct editing is on. Select a step to edit it, or drag a card from the Nodes Library onto
                the canvas. Changes save automatically.
              </span>
            </>
          ) : (
            <>
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Read mode keeps the canvas locked so nothing changes by accident. Switch to Edit to change
                steps and connections.
              </span>
            </>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-[10px] border border-line bg-white px-3 py-2.5">
            <div className="text-[20px] font-bold leading-none tracking-[-0.02em] text-ink">
              {nodes.length}
            </div>
            <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
              {nodes.length === 1 ? "Node" : "Nodes"}
            </div>
          </div>
          <div className="rounded-[10px] border border-line bg-white px-3 py-2.5">
            <div className="text-[20px] font-bold leading-none tracking-[-0.02em] text-ink">
              {edges.length}
            </div>
            <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
              {edges.length === 1 ? "Connection" : "Connections"}
            </div>
          </div>
        </div>

        <Button
          variant="primary"
          className="mt-4 w-full"
          onClick={handlePreview}
          aria-disabled={!previewable}
          title={previewable ? "Preview the flow" : "Fix blocking errors to preview"}
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          Preview flow
        </Button>
        <p className="mt-2 text-center text-[11px] leading-snug text-ink-muted">
          {previewable
            ? "Watch the animation move through every branch from start to end."
            : "Some steps need attention before the flow can be previewed."}
        </p>

        <div className="mt-3.5 border-t border-line pt-3 text-[11.5px] leading-snug text-ink-muted">
          {isEdit
            ? "Click a node on the canvas to edit its details. Click an empty area to clear the selection."
            : "Click a node on the canvas to view its details. Click an empty area to clear the selection."}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inspector panel wrapper
// ---------------------------------------------------------------------------

export function InspectorPanel() {
  const selectedNodeId = useWorkspaceStore((state) => state.selectedNodeId);
  const selectedEdgeId = useWorkspaceStore((state) => state.selectedEdgeId);

  const selectedNode = useWorkspaceStore((state) =>
    state.selectedNodeId ? state.nodes.find((node) => node.id === state.selectedNodeId) ?? null : null,
  );

  if (selectedNode && selectedNodeId) {
    return <NodeInspector key={selectedNode.id} node={selectedNode} />;
  }
  if (selectedEdgeId) {
    return <EdgeInspector />;
  }
  return <WorkspaceOverview />;
}
