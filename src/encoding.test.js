import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const textExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.html', '.json', '.md', '.txt', '.sql', '.yml', '.yaml', '.toml', '.xml', '.svg', '.sh', '.ps1'])
const ignoredDirectories = new Set(['.git', '.codex', '.aws', 'node_modules', 'dist', 'build', '.vercel', '.next'])
const c2 = String.fromCodePoint(0x00c2)
const c3 = String.fromCodePoint(0x00c3)
const ca = String.fromCodePoint(0x00e2)
const dEth = String.fromCodePoint(0x00f0)
const yDia = String.fromCodePoint(0x0178)
const iDia = String.fromCodePoint(0x00ef)
const knownMojibakeMarkers = [
  `${c3}${String.fromCodePoint(0x00a2)}`,
  `${c3}${c2}`,
  `${dEth}${yDia}`,
  `${ca}${String.fromCodePoint(0x20ac)}`,
  `${iDia}\u00bf\u00bd`,
  String.fromCodePoint(0xfffd),
]
const mojibakeMarkers = [
  new RegExp(`${c3}[\\u00a0-\\u00bf]`, 'u'),
  new RegExp(`${c2}[\\u00a0-\\u00bf]`, 'u'),
  new RegExp(`${c3}[${[0x0192, 0x201a, 0x00a2, 0x00af].map((point) => String.fromCodePoint(point)).join('')}]`, 'u'),
  new RegExp(`${ca}[${[0x20ac, 0x201a, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178].map((point) => String.fromCodePoint(point)).join('')}]`, 'u'),
  new RegExp(`${dEth}${yDia}`, 'u'),
  new RegExp(`${iDia}\\u00bf\\u00bd`, 'u'),
]

function textFiles(directory) {
  const files = []
  for (const entry of readdirSync(directory)) {
    if (ignoredDirectories.has(entry)) continue
    const fullPath = path.join(directory, entry)
    if (entry.toLowerCase().startsWith('.env')) continue
    if (statSync(fullPath).isDirectory()) files.push(...textFiles(fullPath))
    else if (textExtensions.has(path.extname(entry).toLowerCase())) files.push(fullPath)
  }
  return files
}

describe('project text encoding', () => {
  it('keeps scanned project text valid UTF-8 and free of common mojibake markers', () => {
    const findings = []
    const decoder = new TextDecoder('utf-8', { fatal: true })

    for (const file of textFiles(root)) {
      let content
      try {
        content = decoder.decode(readFileSync(file))
      } catch {
        findings.push(`${path.relative(root, file)}: invalid UTF-8`)
        continue
      }

      const lines = content.split(/\r?\n/)
      lines.forEach((line, index) => {
        if (/[\u0080-\u009f\ufffd]/u.test(line)
          || knownMojibakeMarkers.some((marker) => line.includes(marker))
          || mojibakeMarkers.some((marker) => marker.test(line))) {
          findings.push(`${path.relative(root, file)}:${index + 1}`)
        }
      })
    }

    expect(findings).toEqual([])
  })
})
