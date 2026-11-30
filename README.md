# Proofshift

**Release the package you verified.** A previous build can finish after a new
release starts. If both write to a directory named `latest`, an automated
release can pick up the wrong package. Proofshift waits for the requested run
and checks the bytes the release job actually receives before promoting them.

[Watch the demo (MP4)](proofshift-demo.mp4)

| What arrives | Proofshift |
| --- | --- |
| Build 103 completes while build 104 is pending | Keeps build 104 blocked |
| Build 104's receipt arrives, but its archive is truncated in transfer | Refuses the archive |
| The complete build 104 archive arrives | Releases the verified bytes under their SHA-256 name |

## Try a release
On Linux with Node.js 20+, Python 3 and tar:
```sh
unzip -q proofshift-source.zip -d project
cd project
npm test
npm run demo
bash tools/ci-release.sh local
```

The complete source is in [proofshift-source.zip](proofshift-source.zip).

The demo starts two overlapping jobs, packages executable Node modules and
drives the watcher and the release command. The CI workflow uses separate
build and release-check jobs and transfers the package as a GitHub Actions
artifact. Check the [workflow runs](https://github.com/inoichi1009207/proofshift-agentware/actions/workflows/proofshift.yml).
The release output is a local, content-addressed tar or a CI artifact; no
production deployment is needed to reproduce it.

## Integration notes

The build coordinator supplies the run manifest and expected receipt digests.
The release job supplies its expected run, not a user-provided filename.
`src/cli.mjs` writes the handoff and an audit trace.
`tools/verify-release.mjs` checks the exact receipt and package bytes, then
publishes the same verified buffer with an atomic rename.
`npm run demo:stop` demonstrates cancellation separately.

The coordinator, release job and workspace must be trusted. See
[SAFETY.md](SAFETY.md) for scope and [AGENT.md](AGENT.md) for tooling disclosure.
