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
| `@tauri-apps/plugin-dialog` | MIT OR Apache-2.0 | Native folder picker |
| `@tauri-apps/plugin-opener` | MIT OR Apache-2.0 | Open system browser for OAuth |
| `@tauri-apps/plugin-store` | MIT OR Apache-2.0 | Persistent session store |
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
| `tauri-plugin-dialog` | Apache-2.0 OR MIT | Folder selection dialog |
| `tauri-plugin-opener` | Apache-2.0 OR MIT | Open authorization URL in browser |
| `tauri-plugin-store` | Apache-2.0 OR MIT | Persistent session storage |
| `tauri-plugin-oauth` | MIT OR Apache-2.0 | Localhost OAuth loopback server |
| `serde` | MIT OR Apache-2.0 | Serialization |
| `serde_json` | MIT OR Apache-2.0 | JSON serialization |
| `url` | MIT OR Apache-2.0 | OAuth and YouTube URL parsing |
| `reqwest` | MIT OR Apache-2.0 | On-demand download of yt-dlp and checksums (rustls-tls) |
| `sha2` | MIT OR Apache-2.0 | SHA-256 verification of downloaded yt-dlp binary |
| `hex` | MIT OR Apache-2.0 | Lowercase hex encoding for SHA-256 digests |
| `tokio` | MIT OR Apache-2.0 | Async process and filesystem operations for YouTube import |

## External tools

| Tool | License | Purpose |
| --- | --- | --- |
| `yt-dlp` | Unlicense | Downloaded on demand from the official release page, verified against SHA-256 checksums before use, to import single YouTube videos (audio + subtitles) into a vault |
| `quickjs-ng` | MIT | Downloaded on demand from the pinned official release (`v0.19.0`), verified against its pinned SHA-256 checksum, as a lightweight JavaScript runtime for `yt-dlp` when Deno/Node 22+ is not installed |

Transitive dependencies retain their own licenses as declared in their package metadata. No
GPL/AGPL/SSPL dependencies are direct dependencies of this project.
