/**
 * Editor Model Updater
 *
 * Provides functions for updating editor-specific data (node positions, sizes,
 * editor edges, etc.) that are stored separately from the engine graph data.
 */

import { engineFetch } from "nonoha-client-js"

/**
 * Generates a unique edge ID for editor edges.
 *
 * Dots in handle names (e.g. indexed ports like `in.0`) are replaced with `:`
 * so that the resulting key never contains dots.  The engine settings API splits
 * query paths on `.`, so a dot inside the key would break persistence.
 */
export function getEditorEdgeId(
  source: string,
  sourceHandle: string | null,
  target: string,
  targetHandle: string | null
): string {
  const safeSourceHandle = sourceHandle?.replaceAll(".", ":") ?? null
  const safeTargetHandle = targetHandle?.replaceAll(".", ":") ?? null
  const sourceKey = safeSourceHandle
    ? `${source}:${safeSourceHandle}`
    : `${source}`
  const targetKey = safeTargetHandle
    ? `${target}:${safeTargetHandle}`
    : `${target}`
  return `${sourceKey}-${targetKey}`
}

/** A write left out because this client may not change the layout (level "use"). */
const READ_ONLY = () => new Response(null, { status: 403, statusText: "The layout is read-only here" })

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

/**
 * Creates an editor model updater: the one way this editor reads and writes
 * its layout of a graph (the engine keeps it as the editor's model
 * "settings"). Writes go one after another, in the order they were made.
 *
 * @param engineGatewayUrl - The URL of the engine gateway
 * @param groupName - The name of the graph group
 * @param writable - Whether this client may change the layout (level "full");
 *   otherwise writes are left out (a read-only view keeps what it moves to itself)
 * @returns An object with methods to update editor model data
 */
export function makeEditorModelUpdater(
  engineGatewayUrl: string,
  groupName: string,
  writable = true,
) {
  const modelPath = `/node-flow/graphs/${groupName}/editors/nonoha-editor/models/settings`

  let promiseChain = Promise.resolve()

  /** One request on the model: `query` is the dotted path inside it. */
  function request(query: string, init?: RequestInit): Promise<Response> {
    if (!writable && (init?.method ?? "GET") !== "GET") return Promise.resolve(READ_ONLY())
    return engineFetch(engineGatewayUrl, `${modelPath}?query=${query}`, init)
  }

  /** A write in turn after the earlier ones; a failure is logged. */
  function enqueue(query: string, init: RequestInit) {
    promiseChain = promiseChain
      .then(() => request(query, init))
      .then(() => {})
      .catch(error => {
        console.log(error)
      })
  }

  return {
    updateNodePosition(nodeName: string, x: number, y: number) {
      enqueue(`nodes.${nodeName}`, json("PATCH", { x, y }))
    },

    updateNodeSize(nodeName: string, width: number, height: number) {
      enqueue(`nodes.${nodeName}`, json("PATCH", { width, height }))
    },

    /** Output previewed inside an engine node (null = none). */
    setNodePreview(nodeName: string, port: string | null) {
      enqueue(`nodes.${nodeName}`, json("PATCH", { preview: port }))
    },

    /**
     * How a node's outputs are drawn against the rule (edge-drawing.ts):
     * output name ("" for a graph port) -> "line" | "reference"; null clears.
     * The stored map is replaced: a PATCH would merge into it and keep an
     * override that was dropped.
     */
    setNodeDrawAs(nodeName: string, drawAs: Record<string, "line" | "reference"> | null) {
      enqueue(`nodes.${nodeName}.drawAs`, drawAs ? json("PUT", drawAs) : { method: "DELETE" })
    },

    /** Set a display title for an editor node (shown instead of its id). */
    setNodeLabel(nodeName: string, label: string) {
      enqueue(`nodes.${nodeName}`, json("PATCH", { label }))
    },

    addEditorNode(nodeName: string, type: string, x: number, y: number) {
      enqueue(`nodes.${nodeName}`, json("PUT", { type, x, y }))
    },

    removeNode(nodeName: string) {
      enqueue(`nodes.${nodeName}`, { method: "DELETE" })
    },

    /** Store an editor edge (replaces one with the same id). */
    addEditorEdge(
      edgeId: string,
      source: string,
      sourceHandle: string | null,
      target: string,
      targetHandle: string | null,
      waypoints: string[] = []
    ) {
      enqueue(`editor_edges.${edgeId}`, json("PUT", { source, sourceHandle, target, targetHandle, waypoints }))
    },

    removeEditorEdge(edgeId: string) {
      enqueue(`editor_edges.${edgeId}`, { method: "DELETE" })
    },

    async getNodeData(nodeId: string): Promise<Record<string, unknown>> {
      return (promiseChain = promiseChain
        .then(() => request(`nodes.${nodeId}.data`))
        .then(response => response.json())
        .catch(error => {
          console.error(error)
          throw error
        }))
    },

    patchNodeData(nodeId: string, data: Record<string, unknown>) {
      // Convert undefined → null so JSON.stringify includes them.
      // Without this, cleared optional fields (e.g. yMin=undefined) are
      // silently dropped and the server's PATCH keeps the old value.
      const sanitized = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v ?? null])
      )
      enqueue(`nodes.${nodeId}.data`, json("PATCH", sanitized))
    },

    /**
     * Replace one key of a node's data with `value`. For a map kept as a
     * whole (a view's settings): patchNodeData merges maps, so a key removed
     * from one would stay stored.
     */
    replaceNodeData(nodeId: string, key: string, value: unknown) {
      enqueue(`nodes.${nodeId}.data.${key}`, json("PUT", value))
    },

    /** A request whose answer the caller reads (out of turn): `query` is the path in the model. */
    request,

    /** Whether this client may change the layout. */
    writable,
  }
}

export type EditorModelUpdater = ReturnType<typeof makeEditorModelUpdater>
