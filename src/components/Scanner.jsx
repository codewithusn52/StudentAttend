import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, ShieldCheck } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'

function cameraMessage(error) {
  const name = error?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Camera permission was denied. Allow camera access in your browser settings, then try again.'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera was found on this device. Use the manual session-code option below.'
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'Your camera is already in use by another app. Close it and try again.'
  if (!window.isSecureContext) return 'Camera access requires HTTPS. Open this site over HTTPS or use localhost.'
  return error?.message || 'The camera could not be started. Use manual session-code entry instead.'
}

export default function Scanner({ onScanned }) {
  const scannerRef = useRef(null)
  const runningRef = useRef(false)
  const startRef = useRef(false)
  const mountedRef = useRef(false)
  const [cameras, setCameras] = useState([])
  const [cameraId, setCameraId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)

  async function stopCamera() {
    const scanner = scannerRef.current
    scannerRef.current = null
    if (scanner && runningRef.current) {
      try { await scanner.stop() } catch (stopError) { console.warn('Unable to stop QR scanner cleanly:', stopError) }
    }
    runningRef.current = false
    if (scanner) {
      try { scanner.clear() } catch { /* The element may already be detached. */ }
    }
    if (mountedRef.current) setScanning(false)
  }

  async function startCamera(selectedId) {
    if (startRef.current) return
    startRef.current = true
    setBusy(true)
    setError('')
    let startingScanner
    try {
      if (!window.isSecureContext && window.location.hostname !== 'localhost') {
        throw new Error('Camera access requires HTTPS. Open this site over HTTPS or use localhost.')
      }
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support camera access. Use manual session-code entry instead.')
      if (scannerRef.current) await stopCamera()
      const available = await Html5Qrcode.getCameras()
      if (!mountedRef.current) return
      if (!available.length) throw Object.assign(new Error('No camera was found on this device. Use the manual session-code option below.'), { name: 'NotFoundError' })
      setCameras(available)
      const targetId = selectedId || available[0].id
      setCameraId(targetId)
      startingScanner = new Html5Qrcode('hazrii-qr-reader', { verbose: false })
      scannerRef.current = startingScanner
      runningRef.current = true
      await startingScanner.start(
        targetId,
        { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
        async (decodedText) => {
          if (!runningRef.current || !mountedRef.current) return
          await stopCamera()
          if (mountedRef.current) onScanned(decodedText)
        },
        () => {},
      )
      if (!mountedRef.current) {
        try { await startingScanner.stop() } catch (stopError) { console.warn('Unable to stop QR scanner after navigation:', stopError) }
        try { startingScanner.clear() } catch { /* The element may already be detached. */ }
        return
      }
      if (scannerRef.current !== startingScanner || !runningRef.current) return
      setScanning(true)
    } catch (cameraError) {
      const message = cameraMessage(cameraError)
      if (mountedRef.current) setError(message)
      if (startingScanner && scannerRef.current !== startingScanner) {
        try { await startingScanner.stop() } catch (stopError) { console.warn('Unable to stop QR scanner after navigation:', stopError) }
        try { startingScanner.clear() } catch { /* The element may already be detached. */ }
      } else {
        await stopCamera()
      }
    } finally {
      startRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const scanner = scannerRef.current
      if (scanner && runningRef.current && !startRef.current) {
        runningRef.current = false
        scanner.stop().catch((stopError) => console.warn('Unable to stop QR scanner during cleanup:', stopError)).finally(() => {
          try { scanner.clear() } catch { /* The element may already be detached. */ }
        })
      }
      scannerRef.current = null
    }
  }, [])

  async function switchCamera(event) {
    const nextId = event.target.value
    setCameraId(nextId)
    if (scanning) await startCamera(nextId)
  }

  return (
    <div className="scanner-card">
      <div className="scanner-header"><div className="scanner-heading-icon"><Camera size={19} /></div><div><h3>Scan your attendance QR</h3><p>Your camera only starts when you choose to scan.</p></div></div>
      <div className="scanner-reader-wrap"><div id="hazrii-qr-reader" className={`scanner-reader ${scanning ? 'scanner-reader-active' : ''}`} />{!scanning && <div className="scanner-placeholder"><div className="scanner-placeholder-icon"><CameraOff size={25} /></div><strong>Camera is off</strong><span>When you start scanning, point your camera at the session QR.</span></div>}</div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="scanner-actions">{!scanning ? <button className="button button-primary" onClick={() => startCamera(cameraId)} disabled={busy}><Camera size={17} />{busy ? 'Starting camera…' : 'Start camera'}</button> : <button className="button button-secondary" onClick={stopCamera}><CameraOff size={17} />Stop camera</button>}
        {cameras.length > 1 && <label className="camera-select-label">Camera<select value={cameraId} onChange={switchCamera} disabled={busy}><option value="">Choose a camera</option>{cameras.map((camera, index) => <option value={camera.id} key={camera.id}>{camera.label || `Camera ${index + 1}`}</option>)}</select></label>}
      </div>
      <div className="scanner-privacy"><ShieldCheck size={15} />Camera access is requested only after you press Start camera.</div>
    </div>
  )
}
