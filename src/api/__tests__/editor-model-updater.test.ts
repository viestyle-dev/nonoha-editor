import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  getEditorEdgeId,
  makeEditorModelUpdater,
} from "../editor-model-updater"

describe("getEditorEdgeId", () => {
  it("formats source:handle-target:handle", () => {
    expect(getEditorEdgeId("NodeA", "out", "NodeB", "in")).toBe(
      "NodeA:out-NodeB:in",
    )
  })

  it("omits handle separator when handle is null", () => {
    expect(getEditorEdgeId("NodeA", null, "NodeB", null)).toBe("NodeA-NodeB")
  })

  it("handles mixed null/non-null handles", () => {
    expect(getEditorEdgeId("NodeA", "out", "NodeB", null)).toBe(
      "NodeA:out-NodeB",
    )
    expect(getEditorEdgeId("NodeA", null, "NodeB", "in")).toBe(
      "NodeA-NodeB:in",
    )
  })

  it("handles $input/$output prefixes", () => {
    expect(getEditorEdgeId("$input:portA", null, "NodeB", "in")).toBe(
      "$input:portA-NodeB:in",
    )
  })

  it("handles $editor prefixed nodes", () => {
    expect(
      getEditorEdgeId("$editor:TriggerNode_abc", "trigger", "$input:test", null),
    ).toBe("$editor:TriggerNode_abc:trigger-$input:test")
  })

  it("does not contain dots (safe for JSON query paths)", () => {
    const id = getEditorEdgeId("NodeA", "out.0", "NodeB", "in.1")
    expect(id).toBe("NodeA:out:0-NodeB:in:1")
    expect(id).not.toContain(".")
  })
})

describe("makeEditorModelUpdater().addEditorEdge", () => {
  let modelCalls: [string, RequestInit][]

  beforeEach(() => {
    modelCalls = []
    // The engine wants no token (its capabilities: 404); the model's requests are recorded
    globalThis.fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/node-flow/capabilities")) return { ok: false, status: 404 }
      modelCalls.push([url, init])
      return { ok: true, status: 200 }
    }) as unknown as typeof fetch
  })

  it("defaults waypoints to [] when caller omits the argument", async () => {
    const updater = makeEditorModelUpdater("host:1", "g1")
    updater.addEditorEdge("NodeA:out-NodeB:in", "NodeA", "out", "NodeB", "in")
    await vi.waitFor(() => expect(modelCalls).toHaveLength(1))
    const [url, init] = modelCalls[0]
    expect(url).toContain("editor_edges.NodeA:out-NodeB:in")
    expect(init.method).toBe("PUT")
    const body = JSON.parse(init.body as string)
    expect(body).toEqual({
      source: "NodeA",
      sourceHandle: "out",
      target: "NodeB",
      targetHandle: "in",
      waypoints: [],
    })
  })

  it("persists waypoints array when provided", async () => {
    const updater = makeEditorModelUpdater("host:1", "g1")
    updater.addEditorEdge(
      "NodeA:out-NodeB:in",
      "NodeA",
      "out",
      "NodeB",
      "in",
      ["$wp:a", "$wp:b"],
    )
    await vi.waitFor(() => expect(modelCalls).toHaveLength(1))
    const body = JSON.parse(modelCalls[0][1].body as string)
    expect(body.waypoints).toEqual(["$wp:a", "$wp:b"])
  })

  it("leaves writes out when the layout is read-only (level use)", async () => {
    const updater = makeEditorModelUpdater("host:2", "g1", false)
    updater.addEditorEdge("NodeA:out-NodeB:in", "NodeA", "out", "NodeB", "in")
    updater.updateNodePosition("NodeA", 1, 2)
    const read = await updater.request("nodes")
    expect(read.ok).toBe(true) // a read still goes to the engine
    expect(modelCalls).toHaveLength(1)
    expect(modelCalls[0][0]).toContain("query=nodes")
  })
})
