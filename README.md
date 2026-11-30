# Proofshift
**Developer Workflow · Agentware 2026**

A green filename is not evidence. Proofshift watches a local CI intake, checks each release receipt against the trusted run manifest, and writes a release handoff your next tool can consume. A receipt with the right name from the wrong build is **stale**. Missing evidence is **absent**. A present but unparsable, misbound, or changed receipt is **invalid**. Only matching run, receipt ID, and exact SHA-256 yields **valid**.

## Reproduce it
 
The complete source tree is in [proofshift-source.zip](proofshift-source.zip). After cloning, run `unzip -q proofshift-source.zip -d project` and `cd project` before the commands below. The [15-second MP4](proofshift-demo.mp4) is a recording of those actual commands.
From the repository root on Linux with Node.js 20+:

```sh
npm test
npm run demo
```

No installation, API keys, credentials, test account, deployment, or paid tier. The demo starts a real watcher in a disposable workspace; a synthetic CI producer then delivers current receipts. You get actual decision transitions **BLOCKED → READY → CANCELLED**, not prerecorded output. For manual inspection:

```sh
node src/cli.mjs --workspace demo
cat demo/out/handoff.json
node src/cli.mjs --workspace demo --watch
```

The bundled dry run deliberately exits 2 because one receipt is stale and another is absent. The demo runner exits 0 after checking the expected sequence. To stop a running watcher, use Ctrl+C or `touch demo/STOP`. Remove STOP before restarting. Exit codes: 0 ready, 1 usage/runtime error, 2 blocked, 3 cancelled.

## What gets written
- `out/handoff.json`: current decision, run, manifest digest, expected/observed evidence digests, status/reason, and the referenced trace filename.
- `out/trace-*.ndjson`: immutable-by-convention event snapshots (plan, manifest validation, evidence checks and outcomes). A run's trace is written before the handoff that references it. The system does not delete past traces; rotate them through your normal storage policy.
- Terminal monitor: live scope, checks, outcome, and zero model/network cost.

The handoff is a decision artifact, not a deploy instruction. An actual deployment, when desired, belongs to a separately authorized pipeline that verifies the relevant run and treats any decision other than ready as blocking.

## Trust boundary
Deliver `manifest.json` from a trusted build coordinator that knows the expected bytes. The sandbox demonstrates a trusted manifest and independently staged evidence. A writer that can replace both manifest and receipt is out of scope; SHA-256 is a byte binding, not a signature or identity check. The intake workspace is local and must not be writable by an untrusted OS-level actor who can race directory replacement. Use one watcher per workspace. The agent has no model, network capabilities or external side effects at runtime. See [SAFETY.md](SAFETY.md) and [AGENT.md](AGENT.md).
