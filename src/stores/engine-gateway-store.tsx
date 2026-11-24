import { fetchAccessMe, prepareEngine, type AccessLevel } from "nonoha-client-js"
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react"

interface EngineGatewayStateProps {
  engineGatewayUrl: string | undefined
  initialized: boolean
  /** What this editor may do on the engine ("full" on an engine that wants no token). */
  accessLevel: AccessLevel
  /**
   * An engine a link asked for (`?engine-uri=`) that was never chosen here:
   * not connected to by itself, the settings dialog offers it.
   */
  suggestedEngineGatewayUrl: string | undefined
}

export const EngineGatewayStateContext = createContext<EngineGatewayStateProps>(
  {
    engineGatewayUrl: undefined,
    initialized: false,
    accessLevel: "full",
    suggestedEngineGatewayUrl: undefined,
  }
)

type Action =
  | {
      /** The engine and what this editor may do there: set together, a view never sees one without the other */
      type: "setEngine"
      payload: {
        engineGatewayUrl: string
        accessLevel: AccessLevel
      }
    }
  | {
      type: "setInitialized"
      payload: {
        suggestedEngineGatewayUrl: string | undefined
      }
    }

export const EngineGatewayStateDispatchContext = createContext<
  React.Dispatch<Action>
>(() => {})

const DB_KEY_ENGINE_URI = "engineUri"
/** Engines chosen in the settings dialog: a link may open those (and the page's own engine) only. */
const DB_KEY_CHOSEN_ENGINES = "nonoha.chosen-engines"

function chosenEngines(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(DB_KEY_CHOSEN_ENGINES) ?? "[]")
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function rememberChosenEngine(engineGatewayUrl: string) {
  const list = chosenEngines()
  if (list.includes(engineGatewayUrl)) return
  try {
    localStorage.setItem(DB_KEY_CHOSEN_ENGINES, JSON.stringify([...list, engineGatewayUrl]))
  } catch {
    // storage blocked: the link asks again next time
  }
}

/**
 * Whether a link may connect this editor to `engineGatewayUrl` by itself:
 * the engine that serves this page, or one chosen in the settings dialog
 * before. The plugin views of a connected engine run inside this page (with
 * its tokens), so connecting to another engine is the user's choice.
 */
function mayOpenFromLink(engineGatewayUrl: string): boolean {
  return engineGatewayUrl === window.location.host || chosenEngines().includes(engineGatewayUrl)
}

/** Learn how the engine wants to be talked to, then what this editor may do there. */
async function readAccessLevel(engineGatewayUrl: string): Promise<AccessLevel> {
  await prepareEngine(engineGatewayUrl)
  try {
    return (await fetchAccessMe(engineGatewayUrl)).level
  } catch {
    return "full" // unreachable now: its requests report their own errors
  }
}

export const useEngineGatewayStateStore = () => {
  const state = useContext(EngineGatewayStateContext)
  const dispatch = useContext(EngineGatewayStateDispatchContext)
  const stateRef = useRef(state)
  stateRef.current = state

  const actions = useMemo(() => {
    return {
      /** Connect to an engine the user chose (remembered as chosen), and learn what this editor may do there. */
      setEngineGatewayUrl: async (engineGatewayUrl: string) => {
        rememberChosenEngine(engineGatewayUrl)
        const accessLevel = await readAccessLevel(engineGatewayUrl)
        dispatch({ type: "setEngine", payload: { engineGatewayUrl, accessLevel } })
      },
    }
  }, [dispatch])

  return [state, actions] as const
}

const reducer = (
  state: EngineGatewayStateProps,
  action: Action
): EngineGatewayStateProps => {
  switch (action.type) {
    case "setEngine":
      localStorage.setItem(DB_KEY_ENGINE_URI, action.payload.engineGatewayUrl)
      return {
        ...state,
        engineGatewayUrl: action.payload.engineGatewayUrl,
        accessLevel: action.payload.accessLevel,
        suggestedEngineGatewayUrl: undefined,
      }
    case "setInitialized":
      return {
        ...state,
        initialized: true,
        suggestedEngineGatewayUrl: action.payload.suggestedEngineGatewayUrl,
      }
    default:
      return state
  }
}

export const EngineGatewayStateProvider = ({
  children,
}: {
  children: React.ReactNode
  }) => {
  const [state, dispatch] = useReducer(reducer, {
    engineGatewayUrl: undefined,
    initialized: false,
    accessLevel: "full",
    suggestedEngineGatewayUrl: undefined,
  })

  const initializingFirstCalled = useRef(false)
  useEffect(() => {
    if (initializingFirstCalled.current) {
      return
    }
    initializingFirstCalled.current = true
    const queryParams = new URLSearchParams(window.location.search)
    const uriInQuery = queryParams.get("engine-uri")
    const uriInLocalStorage = localStorage.getItem(DB_KEY_ENGINE_URI)

    const fromLink = uriInQuery !== null && mayOpenFromLink(uriInQuery)
    const engineUri = fromLink ? uriInQuery : uriInLocalStorage
    const suggested = uriInQuery !== null && !fromLink ? uriInQuery : undefined

    void (async () => {
      if (engineUri) {
        // Before anything opens a WebSocket: they take the token when they open
        const accessLevel = await readAccessLevel(engineUri)
        dispatch({ type: "setEngine", payload: { engineGatewayUrl: engineUri, accessLevel } })
      }
      dispatch({ type: "setInitialized", payload: { suggestedEngineGatewayUrl: suggested } })
    })()
  }, [])

  return (
    <EngineGatewayStateContext.Provider value={state}>
      <EngineGatewayStateDispatchContext.Provider value={dispatch}>
        {children}
      </EngineGatewayStateDispatchContext.Provider>
    </EngineGatewayStateContext.Provider>
  )
}
