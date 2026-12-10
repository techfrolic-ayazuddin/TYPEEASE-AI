# TypeEase AI diagram assets

Stage 13A keeps each diagram in editable Mermaid (`.mmd`) and an exported SVG with the same basename. The SVGs use simple shapes and text so they can be reused in Markdown, a PDF, or a later website. The Python generator is also included and uses only the standard library.

Run `python docs/diagrams/generate.py` from the repository root after changing diagram labels or sequence steps in `generate.py`. This regenerates every `.mmd` and `.svg` file. Changes made directly to an exported SVG will be overwritten.

The SVG component maps group parts; neighboring cards in those maps do not imply a data transfer. Workflow arrows show reading order. Sequence arrows show messages. The SDD text explains trust boundaries and supported behavior in more detail.

## Required inventory

| Diagram | Editable source | Export |
| --- | --- | --- |
| System architecture | `system-architecture.mmd` | `system-architecture.svg` |
| Component architecture | `component-architecture.mmd` | `component-architecture.svg` |
| Context data flow | `context-data-flow.mmd` | `context-data-flow.svg` |
| Level 1 data flow | `level1-data-flow.mmd` | `level1-data-flow.svg` |
| User journey | `user-journey.mmd` | `user-journey.svg` |
| Writing improvement workflow | `writing-workflow.mmd` | `writing-workflow.svg` |
| Selected-text Apply sequence | `selected-text-sequence.mmd` | `selected-text-sequence.svg` |
| AI provider architecture | `ai-provider-architecture.mmd` | `ai-provider-architecture.svg` |
| Database ER | `database-er.mmd` | `database-er.svg` |
| Voice architecture | `voice-architecture.mmd` | `voice-architecture.svg` |
| Push-to-Talk sequence | `ptt-sequence.mmd` | `ptt-sequence.svg` |
| Recording state | `recording-state.mmd` | `recording-state.svg` |
| Language pipeline | `language-pipeline.mmd` | `language-pipeline.svg` |
| Security boundaries | `security-boundaries.mmd` | `security-boundaries.svg` |
| Windows deployment | `windows-deployment.mmd` | `windows-deployment.svg` |

Additional diagrams cover 12 user workflows and provider setup, shutdown, and disabled update sequences. Their names start with `workflow-` or end with `-sequence`.

## Review notes

The current installer is unsigned and production updates are disabled. The update sequence describes the implemented guarded path if a trusted feed and publisher are configured later; it is not a current release workflow. The recording and insertion diagrams also describe branches that require supported targets and user authorization. The diagrams do not establish physical compatibility or speech accuracy.
