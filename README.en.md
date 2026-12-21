# DSH Mobile QA

> AI test automation plugin for DeepSeek Harness: Android real devices · WeChat mini programs · Web (Playwright + Lighthouse) · white-box coverage · client delivery packages

[中文](README.md) | [English](README.en.md)

**Keywords**: DeepSeek Harness plugin · DSH plugin · AI testing · AI QA · test automation · mobile testing · Android real device · ADB · WeChat mini program automation · miniprogram coverage · Playwright · web testing · Lighthouse · performance testing · visual regression · YAML test cases · test report · defect management · requirement traceability · deliverable generation

**DSH Mobile QA** is an AI test-automation plugin for **DeepSeek Harness (DSH)**. It brings **Android real devices** (ADB + UI dump with OCR fallback), **WeChat mini programs** (WeChat DevTools automation) and **web pages** (Chrome/Edge + Playwright) into one DSH-native toolkit: black-box actions and assertions, YAML test execution and exploration recording, white-box coverage (instrumented mini program source / V8 JS coverage), performance testing (page metrics, Lighthouse scores and threshold assertions), visual regression, screen recording, log evidence, defect and requirement tracking, multi-device execution, and Word/Excel/ZIP client delivery packages. Test teams can use natural language to drive the Harness Agent to connect devices or browsers, run cases, preserve failure evidence, manage defects, and generate deliverables.

The plugin does **not** embed an LLM. It reuses the DSH Agent, model, session, and tool runtime; a usable model must be configured in the DSH profile.

Current status:

- The Android real-device path has been validated on a Xiaomi 18 (Android 17 / HyperOS 4.0.6).
- Windows OCR was validated on real Android screenshots and is integrated into the automatic `tapText` fallback chain.
- The WeChat mini program path (DevTools automation, instrumented source coverage, screen recording) has been validated on a real project; the web path (Playwright black-box, V8 JS coverage, Lighthouse performance and thresholds) was validated on gracedesktop.com.
- iOS includes a WebDriverAgent client and status/screenshot/tap tools, but has not yet been validated on a real iOS device.
- The repository is actively maintained; the current plugin version is `0.19.1`.

Basic information:

- Package: `dsh-mobile-qa`
- Cordis plugin id: `ai-phone-qa` (kept for existing profile-config compatibility)
- Repositories: Gitee <https://gitee.com/wangYi66666/dsh-mobile-qa> / GitHub <https://github.com/wangYi6666/dsh-mobile-qa>
- License: [Apache-2.0](LICENSE)
- Tools: 65

## Project overview

DSH Mobile QA is intended for QA engineers, test developers, delivery engineers, and project teams that want to use AI to assist mobile testing. It addresses these problems:

- Let AI operate real Android devices and preserve screenshots, UI XML, and logcat as evidence for every step.
- Turn exploration sessions into repeatable YAML test cases.
- Connect test execution, defects, requirements, performance, coverage, and client deliverables into one traceable workflow.
- Provide device connection, task center, pairing/disconnection, and run cancellation controls through the DSH settings page.
- Improve real-device stability when UI dumps are unreliable through visual caching, `resourceId` self-healing, and Windows OCR fallback.

It is not a standalone testing platform or an AI product with its own model: **it is a DSH plugin package** and depends on DSH for the model, sessions, and tool runtime. The current iOS support is a WebDriverAgent client foundation; it is not yet integrated into the unified run database or delivery packages.

## Prerequisites

| Prerequisite | Requirement |
|---|---|
| DeepSeek Harness | DSH is installed and the target profile can use a model |
| DSH version | Developed and validated against `0.2.1-rc.5`; `engines.dsh` is `>=0.2.1-rc.5 <0.3.0` |
| Model | The plugin does not include a model; the DSH profile must provide a usable model and credentials |
| Node.js | Node.js 20 or newer; source development and packaging also require pnpm |
| Android | A real Android device with Developer Options and USB/wireless debugging enabled, authorized for the test computer |
| ADB | Google official Android Platform Tools; ADB 37.0.3 was used in development |
| Windows OCR (optional) | Windows 10/11 with an OCR language pack; the validated language is `zh-Hans-CN` |
| iOS (optional) | A self-signed and running WebDriverAgent instance reachable over HTTP |
| White-box coverage (optional) | The project under test has a coverage tool and can produce `coverage-summary.json` |
| Test account | Use only authorized test devices and test accounts; avoid devices with real payments or private data |

## Environment

| Component | Development / validation environment |
|---|---|
| Operating system | Windows 10/11; the core and ADB logic are Node-based, but OCR requires Windows and iOS requires WebDriverAgent |
| Node.js | Node 20+ in development; DSH ships its own Node runtime |
| DSH | `0.2.1-rc.5` |
| Android | Validated on Android 17 / HyperOS 4.0.6 |
| ADB | Google Platform Tools 37.0.3 |
| OCR | Windows built-in OCR with `zh-Hans-CN` |
| iOS | WebDriverAgent HTTP service; not yet validated on a real device |
| Storage | Screenshots, UI XML, logs, run database, and deliverables are stored under `dataDir` |

> `D:\ai-phone-qa` in the reports and scripts is the development workspace path. Replace it with your own directory when deploying.

## Features

### Device control and evidence

- Native DSH plugin registering 52 tools through the Cordis tool mechanism.
- Automatic lookup of Google ADB Platform Tools; device listing, mDNS wireless debugging discovery, and wireless connect/disconnect.
- Read device model, OS, SDK, resolution, and density.
- Capture screenshots as PNG; export UI hierarchy XML with text, descriptions, IDs, bounds, and centers.
- Tap coordinates, tap by text/description, swipe, key events, and ASCII text input.
- Launch apps, read the current foreground app and Activity, and collect logcat.
- iOS status, screenshot, and tap-by-text through an external WebDriverAgent service.

### Cases and execution

- YAML test cases parsed and validated with Zod, with variable interpolation.
- Steps for app launch, tap, text tap, swipe, input, key event, wait, text assertion, foreground app assertion, and screenshot.
- Step retries; automatic screenshot, UI XML, and logcat evidence on failure.
- SQLite (sql.js/WASM) persistence for runs, step results, evidence, defects, performance samples, requirements, and coverage snapshots.
- Synchronous runs, background runs, status queries, run listings, cancellation, and concurrent execution on up to 8 devices.

### Recording and case generation

- Exploration recording: once a draft is started, successful operations and assertions are appended automatically; finishing the draft generates a YAML case.
- Draft recording requires at least one text or app assertion, avoiding cases without expected results.
- Generate editable case drafts for uncovered requirements.
- Import requirements from YAML, JSON, Markdown, text, DOCX, and PDF.

### Defects, requirements, performance, and coverage

- Defect management: manual creation, creation from failed runs, fingerprint deduplication, failure evidence links, P0–P3 severity, lifecycle states, and delivery integration.
- Performance capture: package-level PSS/RSS/Swap, CPU, frame/Janky, and frame/GPU percentiles through dumpsys, persisted as samples.
- White-box coverage: import `coverage-summary.json`; optionally execute allowlisted scripts from the project `package.json` and import coverage after a successful run.
- Requirement trace matrix and coverage reports included in delivery packages.

### Client delivery and Web client

- Generate Word test plan/summary reports, Excel case/execution/defect/requirement/performance/coverage data, YAML automation scripts, evidence attachments, and a ZIP package.
- Settings page with task center, device status, recent runs, defects, deliverables, and ADB device information.
- Wireless debugging pairing/connect/disconnect, run cancellation, and device action forms.
- Pairing codes are entered only in local browser forms or terminal scripts and never enter the model context.

### Stability and self-healing

- `tapText` visual cache based on foreground Activity and screenshot average hashes.
- Cached `resourceId` self-healing when a text label disappears and exactly one matching node remains.
- Windows OCR text localization using OCR word/line bounds.
- Automatic OCR fallback when the UI dump fails or text is missing, while preserving the original error cause.

### Real-device validation record

Validated on a Xiaomi 18 (Android 17 / HyperOS 4.0.6) over WiFi:

- Device info, screenshot, UI hierarchy, `phone_tap_text`, swipe, key events, text input, app launch, current app, and logcat.
- Case `TC-CALC-001` (7×8=56) passed all 9 steps.
- Recorded case `TC-REC-CALC-001` executed successfully.
- Windows OCR recognized and located `计算` and `56` on a real screenshot.

## Cautions

- **Run only on authorized test devices.** Do not run automation on a primary phone, real payment flows, private messages, or important data.
- **Do not send pairing codes to the model or paste them into chat.** Use the local pairing form on the DSH settings page or the local `pnpm pair:device` script.
- **The plugin does not include a model.** Without a usable DSH model, AI cannot plan and invoke these tools automatically; tools would only be callable manually or from scripts.
- **Never change the device input method automatically.** Whether the current IME is 9-key (九键), full pinyin (全拼), or another keyboard, use it as-is. Do not install, enable, switch, or reset an IME. `phone_input_text` sends printable ASCII only; for Chinese/Unicode, prefer tapping keys and candidates on the current IME.
- **OCR supports Windows only** and depends on installed language packs. Resolution, scaling, blur, and complex backgrounds affect accuracy.
- **iOS requires the user to install, sign, and start WebDriverAgent.** The current iOS support covers WDA basics only and has not been validated on a real device or integrated into RunStore/delivery packages.
- **White-box testing executes allowlisted scripts from the project `package.json`.** Enable it only for trusted projects and verify that those scripts cannot perform dangerous actions.
- **Review automation results manually.** Screenshots, UI XML, logcat, and performance data should be interpreted with the business scenario; do not treat OCR or assertion output as the final quality conclusion.
- Test data, screenshots, and deliverables are written under `dataDir`. Remove or ignore real device addresses, accounts, evidence, and deliverables before committing.
- The license is Apache-2.0; retain `LICENSE` and copyright/attribution notices when distributing.

## Usage tutorial

### 1. Get the plugin

**Option A: release package (recommended for test users)**

The maintainer generates `dsh-mobile-qa-0.19.1.tgz` with `pnpm pack --pack-destination dist` and uploads it to a Gitee or GitHub release. Download the tgz from a release, or use Option B if no release asset is available.

**Option B: build from source**

```powershell
git clone git@gitee.com:wangYi66666/dsh-mobile-qa.git
# or
git clone git@github.com:wangYi6666/dsh-mobile-qa.git

cd dsh-mobile-qa
pnpm install
pnpm build
pnpm pack --pack-destination dist
```

Install the package into a DSH profile:

```powershell
dsh plugin --profile my-phone-qa add -w .\dist\dsh-mobile-qa-0.19.1.tgz
```

> Replace `my-phone-qa` with your profile name, for example `desktop`. Some pnpm versions require `-w` and otherwise report `ERR_PNPM_ADDING_TO_ROOT`. After installation DSH appends `dsh-mobile-qa` to the profile's bundle list. The profile must include `@deepseek-ai/dsh-web-app` to display the "AI 真机测试" settings page. To use it in the current desktop DSH, install into the `desktop` profile and restart DSH. The `desktop` profile is managed exclusively by the Electron desktop app; a generic `dsh plugin` CLI may be refused with `profile "desktop" is managed exclusively by the Electron application`. In that case use the desktop **Plugins** page to install the local tgz, or use the desktop app's bundled CLI.

### 2. Configure the plugin

Add this to the profile's `cordis.patch.yml`:

```yaml
- id: ai-phone-qa
  name: dsh-mobile-qa
  config:
    adbPath: 'C:\Android\platform-tools\adb.exe'
    dataDir: 'C:\ai-phone-qa-data'
    casesDir: 'C:\ai-phone-qa-data\cases'
    deliverablesDir: 'C:\ai-phone-qa-data\deliverables'
    requirementsDir: 'C:\ai-phone-qa-data\requirements'
    tapTextCache: true
    iosWdaBaseUrl: 'http://127.0.0.1:8100'
```

For Android-only use, only `adbPath` must be set correctly; other fields use defaults. Windows OCR needs no extra configuration and is invoked automatically during screenshot fallback.

### 3. Start DSH

```powershell
dsh --profile my-phone-qa
```

For a DSH Web profile, you can start a local Web instance with a token:

```powershell
dsh --profile my-phone-qa --no-open --port 0
```

> The profile must have a usable DSH model/credential configuration; the plugin does not provide a model. If using desktop DSH, restart the client after installing into the `desktop` profile.

Open the printed local URL and look for **Settings → AI 真机测试** to see the plugin settings page and task center.

### 4. Connect an Android device

1. Enable Developer Options and USB debugging or wireless debugging on the phone.
2. For USB, connect the cable and authorize the test computer on the phone.
3. For wireless debugging, enable "Pair device with pairing code" on the phone, then enter the address and pairing code in the settings pairing form and connect the device.
4. Confirm device state with read-only tools in the test session:

```text
phone_health_check
phone_list_devices
```

To inspect the current window or screen:

```text
phone_current_app
phone_screenshot
```

#### Input method and Unicode input

Use the device's current input method directly. Do not install, enable, switch, reset, or otherwise change the IME or keyboard layout unless the user explicitly asks for that change.

The plugin registers this policy through a DSH `systemPrompt` section so the model sees it in every session.

- `phone_input_text` sends printable ASCII text only and never changes the IME.
- For Chinese/Unicode text, inspect the current keyboard, then tap visible keys and candidates through `phone_screenshot` / `phone_dump_ui` together with `phone_tap_text` / `phone_ocr_tap_text` / `phone_tap`, and use `phone_keyevent` when necessary.
- Use `allowUnicodeViaAdbKeyboard=true` only when ADBKeyboard is already the active IME; it is not permission to switch the IME.
- If the current IME cannot complete the input, report the limitation and ask the user for permission before changing any keyboard setting.
- When no valid non-ASCII input path exists, `phone_input_text` returns `UNICODE_INPUT_UNSUPPORTED` without silently modifying the IME.

### 5. Prepare a test case

The repository provides a sample case:

```text
cases/calculator-7x8.yaml
```

It targets the Xiaomi calculator `com.miui.calculator`; copy and modify the package name and text matching for other brands. You can also use exploration recording to generate a YAML case:

```text
phone_case_draft_start
phone_tap_text
phone_case_draft_finish
```

Recording only captures successful operations. Finishing a draft requires at least one text or app assertion.

### 6. Run the first case

```text
phone_validate_case({ "casePath": "calculator-7x8.yaml" })
phone_run_case({ "casePath": "calculator-7x8.yaml" })
```

After completion:

```text
phone_get_run_status({ "runId": "..." })
phone_list_runs
```

Use `phone_start_run` for background execution and `phone_cancel_run` to cancel. The client task center also shows recent runs and a cancel button.

### 7. Inspect evidence and generate a delivery package

Each run records step results, screenshots, UI XML, logcat, and other evidence. Generate deliverables:

```text
phone_generate_deliverables
```

The package contains Word test plan/summary reports, Excel case/execution/defect/requirement/performance/coverage data, YAML automation scripts, evidence attachments, and a ZIP. The returned result includes the local path.

### 8. Optional capabilities

- **OCR**: call `phone_ocr_screenshot` to inspect recognized text, then `phone_ocr_tap_text` to tap recognized text.
- **Multi-device**: `phone_run_case_multi` runs the same case concurrently on up to 8 Android devices.
- **White-box**: `phone_import_coverage` imports coverage; `phone_run_project_tests` executes allowlisted project test scripts.
- **iOS**: start WebDriverAgent, configure `iosWdaBaseUrl`, then use `ios_wda_status`, `ios_wda_screenshot`, and `ios_wda_tap_text`.

## Current limitations

The Android testing path is usable today; these capabilities are still being improved:

- Client start/stop task buttons and real-time log streaming.
- AI generation of a complete test-case set (exploration recording and requirement drafts are available).
- Page graph, selector reuse, and a full tap-failure undo/retry self-healing state machine.
- Background run resume and a complete cooperative pause/resume state machine.
- Enforced defect transition rules, manual deduplication review, and automatic regression links after a fix.
- Mini-program `wx.getPerformance` and custom instrumentation (performance data is currently Android package-level, not mini-program-level attribution).
- Coverage thresholds, incremental coverage, and coverage traced to requirements.
- Real iOS device validation and unified iOS run-store/delivery integration.
- Real-device video recording (screenshots, UI XML, and logcat are available).

## Reports

Detailed per-feature reports are currently written in Chinese.

Development plan: [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)  
Phase 1 implementation and real-device report: [docs/PHASE1_REPORT.md](docs/PHASE1_REPORT.md)  
Phase 2 report: [docs/PHASE2_REPORT.md](docs/PHASE2_REPORT.md)  
Phase 3 delivery package report: [docs/PHASE3_REPORT.md](docs/PHASE3_REPORT.md)  
Phase 4 performance report: [docs/PHASE4_REPORT.md](docs/PHASE4_REPORT.md)  
Requirements report: [docs/REQUIREMENTS_REPORT.md](docs/REQUIREMENTS_REPORT.md)  
White-box coverage report: [docs/WHITEBOX_REPORT.md](docs/WHITEBOX_REPORT.md)  
Client UI report: [docs/CLIENT_UI_REPORT.md](docs/CLIENT_UI_REPORT.md)  
Operation cache report: [docs/OPERATION_CACHE_REPORT.md](docs/OPERATION_CACHE_REPORT.md)  
Task center report: [docs/TASK_CENTER_REPORT.md](docs/TASK_CENTER_REPORT.md)  
Wireless pairing report: [docs/PAIRING_REPORT.md](docs/PAIRING_REPORT.md)  
Multi-device report: [docs/MULTI_DEVICE_REPORT.md](docs/MULTI_DEVICE_REPORT.md)  
OCR report: [docs/OCR_REPORT.md](docs/OCR_REPORT.md)  
iOS WebDriverAgent report: [docs/IOS_WDA_REPORT.md](docs/IOS_WDA_REPORT.md)

## Development and testing

```powershell
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Install ADB:

```powershell
pnpm bootstrap:adb
```

Alternatively, install Android Platform Tools manually and set `adbPath` in the plugin configuration.

Install the checkout as a bundle into a test profile:

```powershell
dsh plugin --profile ai-phone-qa-test add -w D:\ai-phone-qa
```

> Some pnpm versions require `-w` to avoid `ERR_PNPM_ADDING_TO_ROOT`. After installation DSH appends `dsh-mobile-qa` to the profile's bundle list.

Check the composed config:

```powershell
dsh --profile ai-phone-qa-test --dump-config
```

Confirm that the output contains `# == dsh-mobile-qa` and `id: ai-phone-qa`. Restart or start that DSH profile and the tools will appear in the AI tool list.

## Configuration reference

| Field | Default | Description |
|---|---|---|
| `adbPath` | empty | Path to the ADB executable; when empty, the plugin searches its data directory, Android SDK environment variables, and PATH |
| `defaultDevice` | empty | Device serial used when a tool omits `serial` |
| `dataDir` | `~/.ai-phone-qa` | Screenshots, UI XML, logs, temporary files, run database, and default case directory |
| `casesDir` | `<dataDir>/cases` | YAML case directory used when a relative case path is supplied |
| `deliverablesDir` | `<dataDir>/deliverables` | Client delivery package output directory |
| `requirementsDir` | `<dataDir>/requirements` | Requirement file directory for relative paths |
| `commandTimeoutMs` | `20000` | Single ADB command timeout |
| `allowUnicodeViaAdbKeyboard` | `false` | Allow Chinese/Unicode input through ADBKeyboard only when it is already the active IME; the plugin never installs or switches IMEs |
| `adbKeyboardPackage` | `com.android.adbkeyboard` | Package name of an already-active ADBKeyboard-compatible IME |
| `tapTextCache` | `true` | Reuse visually verified `tapText` coordinates |
| `tapTextCacheTtlMs` | `1800000` | Maximum cache age (30 minutes) |
| `iosWdaBaseUrl` | `http://127.0.0.1:8100` | WebDriverAgent HTTP base URL |
| `iosWdaTimeoutMs` | `30000` | WebDriverAgent request timeout |

## Tool reference

### Device and evidence tools

| Tool | Purpose |
|---|---|
| `phone_health_check` | Check ADB, start the ADB server, and list devices |
| `phone_list_devices` | List device states, models, and connection types |
| `phone_discover_services` | Discover mDNS wireless debugging endpoints |
| `phone_connect_device` | Connect to a wireless debugging address |
| `phone_disconnect_device` | Disconnect a wireless debugging address |
| `phone_get_device_info` | Read model, OS, resolution, and density |
| `phone_screenshot` | Capture the screen and save a PNG |
| `phone_dump_ui` | Export UI XML and return interactive elements |
| `phone_tap` | Tap raw screen coordinates |
| `phone_tap_text` | Find and tap an element by text/description |
| `phone_swipe` | Swipe the screen |
| `phone_input_text` | Input printable ASCII text; does not switch the IME |
| `phone_keyevent` | Send HOME/BACK/ENTER and other key events |
| `phone_start_app` | Launch an app |
| `phone_current_app` | Read the current foreground app and Activity |
| `phone_collect_logcat` | Collect and save logcat |
| `phone_assert_text` | Poll until text appears; record `assertText` during recording |
| `phone_assert_app` | Poll until the foreground app matches; record `assertApp` |
| `phone_wait` | Wait a number of milliseconds; record `sleep` |
| `phone_ocr_image` | Recognize an existing PNG using Windows OCR |
| `phone_ocr_screenshot` | Capture an Android screenshot and run OCR |
| `phone_ocr_tap_text` | Locate and tap text using OCR |

### iOS WebDriverAgent tools

| Tool | Purpose |
|---|---|
| `ios_wda_status` | Read WebDriverAgent `/status` |
| `ios_wda_screenshot` | Capture an iOS screenshot through WebDriverAgent |
| `ios_wda_tap_text` | Find an iOS element and tap by text through WebDriverAgent |

### Exploration recording tools

| Tool | Purpose |
|---|---|
| `phone_case_draft_start` | Start a draft, with case ID, name, tags, and preconditions |
| `phone_case_draft_status` | Inspect the current draft, step count, and assertion count |
| `phone_case_draft_finish` | Validate and save a YAML case; requires at least one assertion |
| `phone_case_draft_cancel` | Discard the current draft |

All device tools accept an optional `serial` except `phone_health_check`, `phone_list_devices`, and `phone_discover_services`.

### Test execution tools

| Tool | Purpose |
|---|---|
| `phone_validate_case` | Load and validate a YAML case; return summary and resolved path |
| `phone_run_case` | Run a case synchronously and return run, steps, and evidence |
| `phone_run_case_multi` | Run one case concurrently on multiple Android devices |
| `phone_start_run` | Start a case in the background and return `runId` |
| `phone_get_run_status` | Query run status, step details, and evidence |
| `phone_list_runs` | List recent runs |
| `phone_cancel_run` | Request cancellation of an active run |
| `phone_generate_deliverables` | Generate the client delivery package from cases and runs |

### Defect tools

| Tool | Purpose |
|---|---|
| `phone_create_defect` | Create a defect manually with severity, status, expected/actual, steps, and evidence |
| `phone_create_defect_from_run` | Create a defect from a failed run step |
| `phone_list_defects` | Filter defects by status, severity, or case |
| `phone_get_defect` | Get defect details |
| `phone_update_defect` | Update title, severity, status, result, evidence, or analysis |

### Performance tools

| Tool | Purpose |
|---|---|
| `phone_collect_performance` | Collect package-level PSS/RSS/Swap, CPU, frame statistics, and percentiles |
| `phone_list_performance` | Query persisted performance samples by package, device, run, or case |

### Requirement tools

| Tool | Purpose |
|---|---|
| `phone_import_requirements` | Import YAML/JSON/Markdown/text requirements by requirement ID |
| `phone_list_requirements` | List imported requirements |
| `phone_get_requirement` | Read requirement details and acceptance criteria |
| `phone_generate_case_drafts` | Generate editable YAML case drafts for uncovered requirements |

### White-box coverage tools

| Tool | Purpose |
|---|---|
| `phone_import_coverage` | Import Istanbul/Jest/Vitest `coverage-summary.json` |
| `phone_list_coverage` | Query persisted coverage snapshots |
| `phone_run_project_tests` | Execute defined test scripts from a project `package.json` and persist results |
| `phone_list_project_test_runs` | Query persisted white-box test runs |

## License

This project is licensed under the [Apache License 2.0](LICENSE).

- Commercial use, modification, distribution, and private use are permitted.
- When distributing, retain the license text and relevant copyright/attribution notices.
- The license includes an express patent grant.
- See [LICENSE](LICENSE) for the full terms.
