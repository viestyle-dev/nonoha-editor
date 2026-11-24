import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  TextField,
  Typography,
} from "@mui/material"
import { useEffect, useMemo, useState } from "react"
import { useEngineGatewayStateStore } from "../stores/engine-gateway-store"
import { enqueueSnackbar } from "notistack"
import { css } from "@emotion/react"
import { engineFetch, fetchAccessMe, prepareEngine, setEngineToken } from "nonoha-client-js"

export type EngineGatewaySettingsDialogProps = {
  open: boolean
  onClose: () => void
}

export const EngineGatewaySettingsDialog = (
  props: EngineGatewaySettingsDialogProps
) => {
  const [engineGatewayState, engineGatewayStateActions] =
    useEngineGatewayStateStore()
  const [engineGatewayUrl, setEngineGatewayUrl] = useState(
    engineGatewayState.suggestedEngineGatewayUrl ?? engineGatewayState.engineGatewayUrl ?? "127.0.0.1:8000"
  )
  const [token, setToken] = useState("")
  const [keepForThisTabOnly, setKeepForThisTabOnly] = useState(false)

  // Sync local state when store value changes (e.g., after localStorage load, or a link's suggestion)
  useEffect(() => {
    const url = engineGatewayState.suggestedEngineGatewayUrl ?? engineGatewayState.engineGatewayUrl
    if (url) {
      setEngineGatewayUrl(url)
    }
  }, [engineGatewayState.engineGatewayUrl, engineGatewayState.suggestedEngineGatewayUrl])

  const handleSave = async () => {
    try {
      const response = await engineFetch(engineGatewayUrl, "/node-flow/capabilities")
      if (!response.ok && response.status !== 404) {
        throw new Error("The target engine gateway URL is not reachable")
      }
    } catch (error) {
      enqueueSnackbar("The target engine gateway URL is not reachable", {
        variant: "error",
      })
      return
    }

    if (token.trim()) {
      await prepareEngine(engineGatewayUrl)
      setEngineToken(engineGatewayUrl, token.trim(), !keepForThisTabOnly)
      const me = await fetchAccessMe(engineGatewayUrl)
      if (me.rejected) {
        enqueueSnackbar("The engine does not know this token", { variant: "error" })
        return
      }
      setToken("")
    }

    props.onClose()
    await engineGatewayStateActions.setEngineGatewayUrl(engineGatewayUrl)
  }

  const styles = useMemo(
    () => ({
      field: css({ marginTop: 8 }),
      note: css({ marginTop: 12, display: "block" }),
    }),
    []
  )

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
    >
      <DialogTitle>Engine Gateway Settings</DialogTitle>
      <DialogContent>
        <TextField
          css={styles.field}
          label="Engine Gateway URL"
          value={engineGatewayUrl}
          onChange={e => setEngineGatewayUrl(e.target.value)}
          fullWidth
        />
        <TextField
          css={styles.field}
          label="Token (when the engine asks for one)"
          type="password"
          autoComplete="off"
          value={token}
          onChange={e => setToken(e.target.value)}
          fullWidth
        />
        <FormControlLabel
          control={
            <Checkbox
              checked={keepForThisTabOnly}
              onChange={e => setKeepForThisTabOnly(e.target.checked)}
            />
          }
          label="Do not keep the token in this browser (this tab only)"
        />
        <Typography variant="caption" css={styles.note}>
          The views of the plugins of an engine run inside this page and can read the tokens it
          keeps: connect only to engines whose plugins you trust.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button
          disabled={engineGatewayState.engineGatewayUrl == undefined}
          onClick={props.onClose}
        >
          Cancel
        </Button>
        <Button onClick={handleSave}>Save</Button>
      </DialogActions>
    </Dialog>
  )
}
