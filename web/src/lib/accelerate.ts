export type ModuleFlags = {
  github: boolean
  git: boolean
  huggingface: boolean
}

export type AccelerateResult =
  | { kind: 'download'; text: string; label: string }
  | { kind: 'git'; text: string; label: string }
  | { kind: 'error'; message: string }

const GITHUB_DOWNLOAD_RE = /^(?:github\.com\/[^/\s]+\/[^/\s]+\/(?:releases\/download|archive|blob|raw)\/[^\s]+|raw\.github(?:usercontent|)\.com\/[^/\s]+\/[^/\s]+\/.+|gist\.(?:githubusercontent|github)\.com\/[^/\s]+\/.+|api\.github\.com\/repos\/[^/\s]+\/[^/\s]+\/.+)/i
const HF_DOWNLOAD_RE = /^(?:huggingface\.co\/(?:spaces\/)?[^/\s]+\/[^/\s]+\/(?:resolve|raw)\/.+|cdn-lfs\.hf\.co\/.+)/i
const GITHUB_REPO_RE = /^(?:github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?)$/i

export function normalizeBareInput(raw: string): string {
  return raw.trim().replace(/^(?:git\s+clone\s+)?https?:\/\//i, '').replace(/^https?:\/\//i, '')
}

export function buildAccelerateResult(rawInput: string, origin: string, flags: ModuleFlags): AccelerateResult {
  const bare = normalizeBareInput(rawInput)
  if (!bare) {
    return { kind: 'error', message: '请粘贴 GitHub 或 Hugging Face 文件链接、Release 直链或仓库地址' }
  }
  if (/\s/.test(bare)) {
    return { kind: 'error', message: '链接中不能包含空格，请检查是否粘贴完整' }
  }

  const repoMatch = bare.match(GITHUB_REPO_RE)
  if (repoMatch) {
    if (!flags.git) {
      return { kind: 'error', message: '当前实例未开启 Git 只读拉取模块，可在仓库的 archive 链接或 Release 附件中使用文件加速' }
    }
    const owner = repoMatch[1]!
    const repo = repoMatch[2]!
    const proxyUrl = `${origin}/github.com/${owner}/${repo}.git`
    return {
      kind: 'git',
      label: 'Git 克隆命令已就绪',
      text: `git clone ${proxyUrl}`,
    }
  }

  if (GITHUB_DOWNLOAD_RE.test(bare)) {
    if (!flags.github) {
      return { kind: 'error', message: '当前实例未开启 GitHub 文件加速模块' }
    }
    // /blob/ URLs are converted to raw files by the backend
    return {
      kind: 'download',
      label: '加速下载链接已就绪',
      text: `${origin}/https://${bare}`,
    }
  }

  if (HF_DOWNLOAD_RE.test(bare)) {
    if (!flags.huggingface) {
      return { kind: 'error', message: '当前实例未开启 Hugging Face 下载模块' }
    }
    return {
      kind: 'download',
      label: '加速下载链接已就绪',
      text: `${origin}/https://${bare}`,
    }
  }

  if (/^github\.com\//i.test(bare)) {
    return {
      kind: 'error',
      message: '网页地址不支持直接代理下载。请使用 Release 附件直链（/releases/download/…）、源码归档（/archive/…）或具体文件链接',
    }
  }
  if (/^huggingface\.co\//i.test(bare)) {
    return {
      kind: 'error',
      message: '请使用具体模型文件的下载链接（路径包含 /resolve/），而不是模型介绍页地址',
    }
  }

  return {
    kind: 'error',
    message: '目前支持 GitHub（Release 附件、归档、Raw 文件、Git 仓库）与 Hugging Face 文件链接',
  }
}
