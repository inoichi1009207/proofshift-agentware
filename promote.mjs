import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const maxBytes = 16 * 1024 * 1024;

async function readPackage(file) {
  const fd = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await fd.stat();
    if (!before.isFile() || before.size === 0 || before.size > maxBytes) throw Error('Expected a regular, nonempty package of at most 16 MiB');
    const bytes = Buffer.alloc(before.size);
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await fd.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw Error('Package changed during read');
      offset += bytesRead;
    }
    const after = await fd.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw Error('Package changed during read');
    return bytes;
  } finally { await fd.close(); }
}

export async function promote(root, expectedRun, packageFile, destination) {
  const stopPath = path.join(root, 'STOP');
  const requireActive = async () => {
    try { await fs.lstat(stopPath); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    throw Error('Promotion cancelled');
  };
  await requireActive();
  const handoffPath = path.join(root, 'out', 'handoff.json');
  const handoffBefore = await fs.readFile(handoffPath);
  const handoff = JSON.parse(handoffBefore);
  if (handoff.decision !== 'ready' || handoff.run !== expectedRun) throw Error('No ready handoff for ' + expectedRun);
  const items = handoff.items.filter(x => x.id === 'package' && x.status === 'valid');
  if (items.length !== 1 || !hex.test(items[0].expectedSha256 ?? '')) throw Error('Handoff has no valid package receipt');
  const receiptBytes = await fs.readFile(path.join(root, 'intake', 'package.json'));
  if (digest(receiptBytes) !== items[0].expectedSha256) throw Error('Package receipt changed after handoff');
  const receipt = JSON.parse(receiptBytes);
  if (receipt.run !== expectedRun || receipt.id !== 'package' || !hex.test(receipt.result?.sha256 ?? '')) throw Error('Package receipt does not identify expected run and bytes');
  const bytes = await readPackage(packageFile);
  if (digest(bytes) !== receipt.result.sha256) throw Error('Received package bytes do not match the verified receipt');
  // Publish the exact verified bytes, never reopen the package by name.
  await fs.mkdir(destination, { recursive: true });
  const target = path.join(destination, receipt.result.sha256 + '.tar');
  const tmp = path.join(destination, '.' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(tmp, bytes, {flag:'wx', mode:0o600});
    await requireActive();
    if (!(await fs.readFile(handoffPath)).equals(handoffBefore)) throw Error('Handoff changed during promotion');
    await fs.rename(tmp, target);
    return { run: expectedRun, path: target, sha256: receipt.result.sha256 };
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
