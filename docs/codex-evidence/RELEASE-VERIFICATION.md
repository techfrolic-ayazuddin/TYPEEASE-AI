# Release verification

Stage 13D.1 rehashed the same installer and all 405 payload files in both saved trees. The source comparison checked all 341 manifest paths against published source at `440de88` after line-ending normalization. The documentation allowlist in `.gitignore` was the only content difference from the build manifest. The manifest records the original build inputs.

**REL-001.** Canonical local installer verified on 10 December 2026.

| Field | Verified value |
| --- | --- |
| Artifact | `release/TypeEase-AI-Setup-1.0.0.exe` |
| Product version and installer | 1.0.0, Windows x64, NSIS, per-user |
| Size | 180,137,013 bytes, 171.792 MiB |
| Build timestamp | 10 December 2026, 12:42:27 IST |
| SHA-256 | `d956cdb87263b7c85204733c3202a8d56cfeae42ed572c426767d44c2db72fe3` |
| Authenticode | `NotSigned` |
| Native helper | 0.6.0, protocol 4, self-contained .NET 10.0.15 |
| Helper executable SHA-256 | `f6e224d7d346f73f9485f870194484eb52081f08e4c5696007c72bf670137e81` |
| Helper DLL SHA-256 | `1ab4809b984090955d54a4f755536b7e2d84b7cd67f16495e9cc3d58284fed2f` |
| Build-time source-manifest SHA-256 | `ad170d7f9df56278f6bf1b61c3b6fe0ee0d5ba116ae3c17880cd904e8fe02d75` |

**REL-002.** The Stage 13B.15 extraction compared 405 application payload files against unpacked output by path and SHA-256. Stage 13C independently rehashed the saved extraction and unpacked tree against that inventory. All 405 files matched in both directories. The distribution verifier separately checked 5,744 ASAR entries and 222 native publish files. It covered renderer, popup, voice overlay and preloads, migration and runtime dependencies. The packaged notices cover 78 production packages and .NET.

**REL-003.** The packaged fresh-profile check showed 12 provider entries with no configured credential and no actual provider fetch attempts. History and personalization began empty. The artifact scan found no recognized key pattern in the payload and one synthetic fixture in the public candidate source. Actual credentials are managed through the Windows-backed local credential store. A retained profile can still have prior settings.

The build-time source inventory includes the working tree as well as the Git baseline. All 341 hashes matched the worktree before the documentation allowlist was added. The repeat check then identified the `.gitignore` change.

An unauthenticated download on 11 December 2026 matched the size and SHA-256 above. The GitHub API asset metadata, direct download response size and published checksum were also checked on 11 December 2026. [Public v1.0.0 prerelease](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.0.0) · [Installer download](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/TypeEase-AI-Setup-1.0.0.exe) · [SHA256SUMS.txt](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/SHA256SUMS.txt).

Physical install, upgrade, uninstall, production microphone acceptance and production update remain pending. The candidate has no Authenticode signature and no configured production update feed. See the [owner checklist](SUBMISSION-CHECKLIST.md) and [known limitations](KNOWN-LIMITATIONS.md).
