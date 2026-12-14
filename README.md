# ID Photo Front

Next.js front end for the asynchronous ID-photo generation and convenience-store print layout pipeline, optimized for both desktop browsers and **iOS Safari / Add to Home Screen** standalone web app usage.

## Features

- **制作 (`/create`)**: Upload or take a portrait photo and configure one or more ID photo sizes in **millimeters (`mm`)** (`10–300 mm` integers) with one-tap preset chips (`一寸 25×35 mm`, `履歴書 30×40 mm`, `小二寸/护照 35×45 mm`, `二寸 35×49 mm`, `大一寸 33×48 mm`, `签证 51×51 mm`). During inference, the backend preserves the exact `mm` aspect ratio and extracts the **highest native HD pixel resolution** (`result.hd`) instead of downsampling to low-resolution pixels.
- **任务 (`/jobs`)**: View queued, processing, completed, and failed jobs with automatic visibility-aware polling, manually trigger Modal GPU processing (`开始处理`), jump straight to `/results` or `/print` for completed items, and perform bounded history/R2 cleanup (`清空记录`).
- **照片预览与换底 (`/results`)**: Browse completed HD ID photos via a sidebar (desktop) or horizontal touch pill strip (mobile), switch background colors in real time on the client (cached flood-fill mask for instant 60fps updates), zoom / long-press save in an in-app preview modal, save directly to iPhone Photos via the iOS Share Sheet (`navigator.share({ files })`), or jump to **制作打印版照片**.
- **便利店打印排版 (`/print`)**:
  - Adjustable sheet size in `mm`, defaulting to **`89 × 127 mm` (便利店 L 判)** with one-tap preset pills (`L 判`, `2L 判 127×178`, `6 寸 102×152`, `A4 210×297`), custom input (`20–500 mm`), and one-click orientation swap.
  - Uses the selected ID photo's `mm` dimensions from the previous step (with automatic DPI-to-mm conversion for historical pixel jobs) and defaults to **maximum photo count** across upright vs. 90°-rotated grids.
  - **Four-edge flush placement (`上下左右贴边`)**: outer rows and columns align flush with the sheet borders so outer edges require zero scissor trimming.
  - **Scissor cut guide lines (`裁剪辅助线`)**: high-contrast dashed cut lines and edge alignment ticks drawn strictly along internal cut boundaries (toggleable, enabled by default).
  - Smooth Retina preview canvas (capped for low iOS WebKit RAM) with full **600 DPI** offscreen export and embedded physical **`pHYs` DPI metadata** so convenience-store kiosks recognize exact millimeter print dimensions.
- **Mobile Safari & PWA ("添加到主屏幕")**:
  - Dedicated vector tab favicon (`app/icon.svg`), static `180×180` opaque PNG Apple Touch Icon (`app/apple-icon.tsx`), and Web App Manifest (`app/manifest.ts`) exempted from cookie auth so icons load reliably before login and on iOS SpringBoard.
  - Sticky safe-area glass header (`env(safe-area-inset-top)`), floating safe-area bottom tab bar (`env(safe-area-inset-bottom)`), `16px` mobile inputs to prevent iOS Safari focus zoom, dismissible iOS Add-to-Home-Screen guide, and native iOS Share Sheet + long-press image saving.

## Architecture & Performance

1. User submits one portrait photo plus one or more `mm` output sizes on `/create` (transparent PNGs are composited onto white and compressed safely to `<= 2 MB` client-side).
2. Vercel stores the original in Cloudflare R2 inside a worker-state row lock (serializing against `reset`), records `unit = 'mm'` jobs in Neon, and publishes Vercel Queue notifications in parallel.
3. The UI shows the number of queued jobs and does **not** start the backend automatically.
4. The user clicks `开始处理`.
5. Vercel calls the Modal CPU control endpoint with a dedicated server-side Bearer token. Modal is the only processing backend; there is no location picker or Oracle fallback.
6. When accessed through a custom domain (such as `https://photos.example.com`), `/api/jobs/start` uses `WORKER_CALLBACK_ORIGIN` if configured, or automatically falls back to the canonical `.vercel.app` production origin derived from `VERCEL_GIT_REPO_SLUG` if Modal rejects an unlisted custom origin (`ALLOWED_VERCEL_ORIGINS`).
7. Modal starts a detached L4 GPU worker using `birefnet-v1-lite + retinaface` with CUDA. When claiming a `mm` job via `/api/worker/next`, Vercel converts the `mm` ratio into exact-aspect-ratio integer pixel dimensions (`100–3000 px`, short side `≥ 600 px`) so the worker extracts maximum HD pixels while preserving the stored `mm` size for printing. Vercel generates short-lived R2 presigned GET/PUT URLs only when a job is claimed.
8. Modal acknowledges scheduling immediately; GPU heartbeats confirm readiness. The worker processes jobs sequentially, updates status through the worker API, and calls `/api/worker/finish` when the queue is empty.
9. **Request budget & caching**:
   - One submission uploads the original once; each completed job performs 1 R2 GET and 1 R2 PUT.
   - `/results` and `/print` query `/api/jobs/status?status=completed&lite=1`, skipping stale-worker write locks and external Modal `/health` checks, and share a bounded client LRU image cache so `/results` ↔ `/print` transitions are instant.
   - `/api/jobs/image` streams R2 bytes directly with private browser caching (`private, max-age=3600, stale-while-revalidate=86400`); background recoloring and print sheet exports happen entirely client-side with zero R2 requests.
   - `/api/jobs/reset` requires an idle worker, serializes on the worker-state lock, caps R2 deletion at 100 batches, and retains database rows if storage deletion fails.

## Neon

Run `db/schema.sql` once in the connected Neon database (subsequent Vercel builds run `npm run db:migrate` automatically).

The app uses:

```ts
import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { ssl: "verify-full" });
```

## Vercel environment variables

Required:

- `DATABASE_URL`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `VERCEL_QUEUE_NAME`
- `VERCEL_QUEUE_REGION`
- `VERCEL_QUEUE_CONSUMER_GROUP`
- `MODAL_API_URL` (e.g. `https://<your-modal-workspace>--id-photo-gpu-web.modal.run`)
- `MODAL_BACKEND_TOKEN`

Optional (recommended when using custom domains):

- `WORKER_CALLBACK_ORIGIN` (e.g. `https://your-app.vercel.app`): canonical HTTPS origin sent to Modal as `vercel_origin` / `bridge_url` so requests initiated from custom domains (like `https://photos.example.com`) match Modal's `ALLOWED_VERCEL_ORIGINS` on the first request without requiring Modal secret changes.
- `ADMIN_USERNAME` / `ADMIN_PASSWORD`: admin login credentials for cookie authentication middleware.

`MODAL_API_URL` can be the Modal control endpoint root or its full `/process-queue` URL. The Vercel app appends `/process-queue` when needed. New jobs and worker runs default to `modal`; historical location records are preserved.

Example Queue configuration:

```env
VERCEL_QUEUE_NAME=id-photo-jobs
VERCEL_QUEUE_REGION=iad1
VERCEL_QUEUE_CONSUMER_GROUP=lightning-worker
```

## Security

`MODAL_BACKEND_TOKEN` stays in server-side Vercel environment variables and the Modal Secret `id-photo-modal-control`, without a `NEXT_PUBLIC_` prefix. The Modal account token is not needed in Vercel. The worker never receives long-lived R2 credentials. R2 access uses short-lived presigned URLs generated only when a job is claimed. Status and health requests use CPU functions and never allocate a GPU.

## Deploy to Vercel

1. Import this repository in Vercel and keep the framework preset as Next.js.
2. Create all environment variables listed above for Production (and Preview if needed). Keep the Modal token server-only.
3. Deploy the backend's `modal_app.py` to Modal. Set its Secret's `ALLOWED_VERCEL_ORIGINS` to the canonical frontend origin (e.g. `https://your-app.vercel.app`), and optionally set `WORKER_CALLBACK_ORIGIN` in Vercel Production if you attach custom domains.
4. Deploy. The `vercel-build` script runs database migrations before the Next.js production build.
5. After deployment, sign in, submit one photo in `mm`, click Start, verify the job reaches `completed`, and open `/print` via `制作打印版照片` to export a convenience-store print sheet.

For CLI deployment, run `vercel`, add secrets with `vercel env add NAME production`, then run `vercel --prod`.

## Testing & Verification

```bash
npm test
npm run build
```

`npm test` runs Modal dispatch & custom-domain callback fallback tests, worker lifecycle tests, pagination & lite-mode status tests, bounded R2 cleanup tests, background replacement cache tests, and millimeter/print-layout tests (`scripts/test-print-layout.mjs`).
