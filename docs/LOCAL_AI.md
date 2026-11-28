# Local image analysis

CivicScan uses Ollama with `gemma3:4b` by default when live image analysis is enabled. The backend sends the selected JPEG to Ollama through its OpenAI-compatible chat API. Ollama runs inference on the machine that hosts it. The phone and ESP32 connect to CivicScan.

## Install Ollama

**Linux.** Install from the official [Linux setup guide](https://docs.ollama.com/linux). Start the installed Ollama service with `sudo systemctl start ollama`, or run `ollama serve` in a separate terminal if using a manual installation. For AMD, use the driver and ROCm stack supported for your GPU. If ROCm lacks support, check whether Ollama can use the GPU via Vulkan. On installs where Vulkan needs to be enabled, set `OLLAMA_VULKAN=1` on the Ollama server environment and restart it. CPU inference is available. [GPU compatibility](https://docs.ollama.com/gpu)

**Windows.** Run the official [Ollama installer](https://ollama.com/download/windows), launch the application, and open PowerShell. Install a supported NVIDIA driver. `nvidia-smi` can confirm Windows sees the GPU. [Windows requirements](https://docs.ollama.com/windows)

On either platform, download the vision model once:

```sh
ollama pull gemma3:4b
ollama list
```

After the first inference completes, run `ollama ps`. The `PROCESSOR` column shows whether the model is on GPU, CPU, or split across both. Test photo latency on the actual demo machine, especially on the first request when the model loads. [Ollama GPU verification](https://docs.ollama.com/faq#how-can-i-tell-if-my-model-was-loaded-onto-the-gpu)

## Configure CivicScan

Add these values to your ignored `.env.local` file and restart CivicScan:

```dotenv
CIVICSCAN_ANALYSIS_ENABLED=true
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_MODEL=gemma3:4b
AI_TIMEOUT_SECONDS=120
```

Demo sessions always use the existing synthetic fixture. Live analysis is opt-in and uses the selected provider only. OpenAI is an explicit alternative for an authorized project operator through `AI_PROVIDER=openai`, `OPENAI_API_KEY`, and the existing optional `CIVICSCAN_OPENAI_MODEL` setting. A failed Ollama request returns an error and the user can still file a manual report. Keep keys and local settings out of Git.

Keep Ollama bound to loopback for same-machine development. The Ollama port needs to be reachable only by the CivicScan backend. Use a local model tag and, if you want to disable Ollama's cloud features at the server, set `OLLAMA_NO_CLOUD=1`. Avoid photographing faces and plates when collecting field evidence.

### Docker connectivity

The repository runs natively by default. For a backend container with a host Ollama installation, `localhost` is the container. On Docker Desktop use `OLLAMA_BASE_URL=http://host.docker.internal:11434/v1` and verify that the host service is reachable from the container. If needed, restrict the host listener and firewall to the private container network. On native Linux, host networking can reach a loopback-bound host Ollama, or a bridge setup can use a private host endpoint. A containerized Ollama service on the same private network can use `OLLAMA_BASE_URL=http://ollama:11434/v1`. Leave port 11434 unpublished for a private service and keep any host listener off public interfaces.

## Smoke checks

Run from the repository root after `npm ci` and after pulling the model. The optional smoke test calls the same provider used by the app, checks the configured model, and validates a real response to the bundled synthetic JPEG. It forces Ollama selection and accepts an optional local JPEG path.

```sh
node --import tsx scripts/smoke-ollama.ts
node --import tsx scripts/smoke-ollama.ts public/demo-evidence.jpg
ollama ps
```

With `npm run dev` running and live analysis enabled, check both health routes:

```sh
curl http://localhost:3000/api/health
curl http://localhost:3000/api/health/ai
```

Use `curl.exe` in Windows PowerShell, or use `Invoke-RestMethod http://localhost:3000/api/health/ai`. AI health looks up the configured model with a short timeout and does not perform inference. To exercise the end-to-end route, start a Live scan, capture a JPEG, and choose **Send for analysis**. The model returns qualitative evidence and a severity estimate for review. Sensor readings, GPS matching, and Human Impact calculations still come from their existing deterministic paths.
