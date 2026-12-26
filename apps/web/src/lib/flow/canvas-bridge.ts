import type { FlowNodeType } from "@wb/flow-core";

export interface CanvasBridge {
  /** Adds a node at the center of the visible viewport. */
  addNodeAtCenter: (type: FlowNodeType) => void;
  /** Fit the viewport to the whole diagram. */
  fitAll: (options?: { duration?: number }) => void;
}

let currentBridge: CanvasBridge | null = null;

export function registerCanvasBridge(bridge: CanvasBridge): () => void {
  currentBridge = bridge;
  return () => {
    if (currentBridge === bridge) currentBridge = null;
  };
}

export function getCanvasBridge(): CanvasBridge | null {
  return currentBridge;
}
