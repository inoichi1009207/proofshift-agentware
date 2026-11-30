# Agent contract

Track: Developer Workflow. Model used to build: OpenAI Codex. Runtime inference: none. This agent intentionally uses a deterministic policy: an untrusted receipt cannot choose the next tool or override the release decision. The goal, observations, actions and closed loop are explicit.

1. **Trigger:** start on a selected local workspace or use the watcher, which checks for changes in the manifest and intake.
2. **Observe:** read only a short manifest and its bounded, named receipt files. Detect mismatched release IDs, wrong bytes, and gaps.
3. **Act:** write a run-specific audit snapshot and atomically publish a handoff. Later input changes automatically replace the current decision after recomputing it.
4. **Stop:** stop after one decision in one-shot mode. In watch mode use STOP, Ctrl+C, or SIGTERM. Interrupted work publishes a cancelled decision, not a ready decision.

Runtime tools: Node.js standard library filesystem, cryptographic hash and process/signal API. Reads: selected root manifest, directory metadata, requested intake files, STOP presence. Writes: only `out/` inside the selected workspace. The demonstration producer is a separate process and is not a tool available to the agent. No cloud calls, subprocesses from the agent, shell execution, deploys, identities, human approvals or API spend.
