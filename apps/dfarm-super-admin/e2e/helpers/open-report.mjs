import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const artifactRoot = (process.env.DFARM_QA_ARTIFACT_DIR || '').trim() || path.join(os.tmpdir(), 'dfarm-qa-super-admin')
const reportDir = path.join(artifactRoot, 'html-report')

if (!fs.existsSync(reportDir)) {
  console.error(`Playwright HTML report directory not found: ${reportDir}`)
  console.error('Run `npm run test:e2e --workspace=apps/dfarm-super-admin` first.')
  process.exit(1)
}

const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const child = spawn(cmd, ['playwright', 'show-report', reportDir], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

child.on('exit', (code) => {
  process.exit(code ?? 0)
})
