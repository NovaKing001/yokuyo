import { run } from '../proc'

export interface Gpu {
  name: string
  /** which one to ask for, when it isn't the first */
  device?: number
}

/** Reads what the program says about graphics cards while it starts. */
export function readGpu(log: string): Gpu | undefined {
  // "ggml_vulkan: 0 = AMD Radeon RX 9060 XT (RADV GFX1200) (radv) | uma: 0 | fp16: 1 | ..."
  const vulkan = [...log.matchAll(/^ggml_vulkan: (\d+) = (.+?) \([^()]*\) \|(.*)$/gm)]
    .map(([, i, name, about]) => ({ device: Number(i), name: name.replace(/ \([^()]*\)$/, ''), shared: /\buma: 1\b/.test(about) }))
  if (vulkan.length) {
    // A card with memory of its own is much faster than the graphics inside a processor.
    const best = vulkan.find((d) => !d.shared) ?? vulkan[0]
    return { name: best.name, ...(best.device > 0 ? { device: best.device } : {}) }
  }
  // a program of the user's own, built for NVIDIA or a Mac
  const cuda = /^\s*Device 0: ([^,]+),/m.exec(log)?.[1]
  if (/found \d+ CUDA devices/.test(log)) return { name: cuda ?? 'NVIDIA graphics card' }
  // "ggml_metal_device_init: GPU name:   MTL0 (Apple M1)", and only the name before whisper.cpp 1.8
  const metal = /ggml_metal\w*: (?:GPU name:|picking default device:)\s*(.+)/.exec(log)?.[1].trim()
  return metal ? { name: /^MTL\d+ \((.+)\)$/.exec(metal)?.[1] ?? metal } : undefined
}

/** Starts the program with an empty model: it looks for graphics cards, finds nothing to load and stops, all within a moment. */
export async function findGpu(program: string, empty: string): Promise<Gpu | undefined> {
  const { stderr } = await run(program, ['-m', empty, '-f', empty], { timeoutMs: 15_000 })
  return readGpu(stderr)
}
