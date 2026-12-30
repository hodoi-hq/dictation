# Third-Party Notices

HODOI Dictation is licensed under Apache-2.0. It uses the following direct open-source dependencies.
All are MIT and/or Apache-2.0 licensed. Copyright remains with their respective authors. Full license
texts are available in each package distribution and at the upstream repositories.

## JavaScript / TypeScript packages

| Package | License | Purpose |
| --- | --- | --- |
| `react` | MIT | UI library |
| `react-dom` | MIT | React DOM renderer |
| `phonemize` | MIT | Phonemization dependency |
| `@tauri-apps/api` | Apache-2.0 OR MIT | Tauri frontend API |
| `@tauri-apps/plugin-fs` | MIT OR Apache-2.0 | Filesystem access |
| `@tauri-apps/plugin-dialog` | MIT OR Apache-2.0 | Native file and folder picker |
| `@tauri-apps/plugin-opener` | MIT OR Apache-2.0 | Open vault folders and OAuth links |
| `@tauri-apps/plugin-store` | MIT OR Apache-2.0 | Persistent session store |
| `@tauri-apps/plugin-updater` | MIT OR Apache-2.0 | Signed in-app update checker and installer |
| `@tauri-apps/plugin-process` | MIT OR Apache-2.0 | Relaunch desktop app after installing an update |
| `@fabianlars/tauri-plugin-oauth` | MIT OR Apache-2.0 | OAuth loopback JS bindings |
| `@tauri-apps/cli` | Apache-2.0 OR MIT | Tauri CLI (development) |
| `vite` | MIT | Build tool (development) |
| `@vitejs/plugin-react` | MIT | Vite React plugin (development) |
| `typescript` | Apache-2.0 | Type checker (development) |
| `@types/react` | MIT | React type definitions (development) |
| `@types/react-dom` | MIT | React DOM type definitions (development) |
| `tailwindcss` | MIT | CSS framework (development) |
| `@tailwindcss/vite` | MIT | Tailwind Vite plugin (development) |

## Rust crates

| Crate | License | Purpose |
| --- | --- | --- |
| `tauri` | Apache-2.0 OR MIT | Desktop application shell |
| `tauri-build` | Apache-2.0 OR MIT | Tauri build script |
| `tauri-plugin-fs` | Apache-2.0 OR MIT | Filesystem commands |
| `tauri-plugin-dialog` | Apache-2.0 OR MIT | Native file/folder selection dialogs |
| `tauri-plugin-opener` | Apache-2.0 OR MIT | Open folders and authorization URLs |
| `tauri-plugin-store` | Apache-2.0 OR MIT | Persistent session storage |
| `tauri-plugin-oauth` | MIT OR Apache-2.0 | Localhost OAuth loopback server |
| `tauri-plugin-updater` | Apache-2.0 OR MIT | Signed desktop auto-update verification and download |
| `tauri-plugin-process` | Apache-2.0 OR MIT | Restart app after update installation |
| `serde` | MIT OR Apache-2.0 | Serialization |
| `serde_json` | MIT OR Apache-2.0 | JSON serialization |
| `url` | MIT OR Apache-2.0 | OAuth, AI endpoint, and YouTube URL validation |
| `reqwest` | MIT OR Apache-2.0 | Bounded HTTPS requests for YouTube subtitles and optional BYOK AI translation (`rustls-tls`, `json`) |
| `tokio` | MIT | Async runtime and non-blocking disk I/O |
| `zip` | MIT | Community vault `.zip` archive export and hardened import |

Transitive dependencies retain their own licenses as declared in their package metadata. No
GPL/AGPL/SSPL dependencies are direct dependencies of this project.
