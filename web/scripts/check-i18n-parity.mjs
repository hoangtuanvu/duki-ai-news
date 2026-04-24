import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptPath = fileURLToPath(import.meta.url)
const projectRoot = path.resolve(path.dirname(scriptPath), '..')
const enPath = path.join(projectRoot, 'src/lib/locales/en.ts')
const viPath = path.join(projectRoot, 'src/lib/locales/vi.ts')

function extractKeys(filePath) {
  const source = fs.readFileSync(filePath, 'utf8')
  const keyRegex = /^\s*'([^']+)'\s*:/gm
  const keys = new Set()
  const duplicates = new Set()

  let match
  while ((match = keyRegex.exec(source)) !== null) {
    const key = match[1]
    if (keys.has(key)) duplicates.add(key)
    keys.add(key)
  }

  return { keys, duplicates }
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b))
}

function printList(label, values) {
  if (values.length === 0) return
  console.error(`${label} (${values.length}):`)
  for (const value of values) {
    console.error(`  - ${value}`)
  }
}

function main() {
  const en = extractKeys(enPath)
  const vi = extractKeys(viPath)

  const missingInVi = sorted([...en.keys].filter((k) => !vi.keys.has(k)))
  const missingInEn = sorted([...vi.keys].filter((k) => !en.keys.has(k)))
  const duplicateEn = sorted(en.duplicates)
  const duplicateVi = sorted(vi.duplicates)

  const hasIssues =
    missingInVi.length > 0 ||
    missingInEn.length > 0 ||
    duplicateEn.length > 0 ||
    duplicateVi.length > 0

  if (hasIssues) {
    console.error('i18n parity check failed.')
    printList('Missing in vi.ts', missingInVi)
    printList('Missing in en.ts', missingInEn)
    printList('Duplicate keys in en.ts', duplicateEn)
    printList('Duplicate keys in vi.ts', duplicateVi)
    process.exit(1)
  }

  console.log(`i18n parity check passed (${en.keys.size} keys).`)
}

main()
