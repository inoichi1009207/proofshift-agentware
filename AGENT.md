# Tooling

Proofshift was built with OpenAI Codex during Agentware. The runtime is
deterministic Node.js; it uses no model API. The release demo uses Python only
to orchestrate local fixtures and capture the check results. Verification
requires no keys, installation, third-party accounts, or spend.

The watcher reads a build coordinator's manifest and writes a handoff
when the requested evidence matches. The downstream release job verifies
the received archive and promotes its checked bytes. Reproduction and
scope are in the README.
