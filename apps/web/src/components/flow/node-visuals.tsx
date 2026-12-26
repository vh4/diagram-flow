import {
  Activity,
  AlertTriangle,
  Bell,
  Boxes,
  Clock,
  GitBranch,
  GitFork,
  GitMerge,
  Repeat,
  Route,
  UserCheck,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { FlowNodeType } from "@wb/flow-core";
import { cn } from "@/lib/utils";

export const NODE_ICONS: Record<FlowNodeType, LucideIcon> = {
  trigger: Zap,
  action: Activity,
  notification: Bell,
  conditional: GitBranch,
  delay: Clock,
  user_task: UserCheck,
  loop: Repeat,
  sub_process: Boxes,
  parallel: GitFork,
  decision: Route,
  merge: GitMerge,
  exception: AlertTriangle,
};

export function NodeIcon({
  type,
  size = 18,
  className,
  strokeWidth = 2,
}: {
  type: FlowNodeType;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = NODE_ICONS[type] ?? Activity;
  return <Icon size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
}

export function NodeIconTile({
  type,
  size = 32,
  iconSize = 16,
  radius = 9,
  className,
}: {
  type: FlowNodeType;
  size?: number;
  iconSize?: number;
  radius?: number;
  className?: string;
}) {
  const tile = NODE_VISUALS[type];
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center", className)}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: tile.soft,
        color: tile.accent,
      }}
    >
      <NodeIcon type={type} size={iconSize} />
    </span>
  );
}

export const NODE_VISUALS: Record<FlowNodeType, { accent: string; soft: string }> = {
  trigger: { accent: "#3B6FF5", soft: "#EAF0FF" },
  action: { accent: "#0EA5A4", soft: "#E1F7F5" },
  notification: { accent: "#F59E0B", soft: "#FEF3D7" },
  conditional: { accent: "#8B5CF6", soft: "#F1EBFF" },
  delay: { accent: "#64748B", soft: "#EEF2F7" },
  user_task: { accent: "#EC4899", soft: "#FDEBF4" },
  loop: { accent: "#06B6D4", soft: "#E0F7FB" },
  sub_process: { accent: "#6366F1", soft: "#ECEEFF" },
  parallel: { accent: "#14B8A6", soft: "#DDF6F1" },
  decision: { accent: "#F97316", soft: "#FFEADB" },
  merge: { accent: "#475569", soft: "#EDF0F5" },
  exception: { accent: "#EF4444", soft: "#FDE8E8" },
};
