import { reactive } from 'vue'

export const modules = reactive({
  registries: {} as Record<string, boolean>,
  target: '',
  git: false, github: false, huggingface: false, registry: false, offline: false, search: false,
})

let request = 0
async function refresh() {
  const id = ++request
  try {
    const response = await fetch('/api/modules', { cache: 'no-store' })
    if (!response.ok) throw new Error('modules unavailable')
    const state = await response.json()
    if (id === request) Object.assign(modules, state)
  } catch {
    console.warn('无法读取模块状态')
  }
}
void refresh()
window.addEventListener('focus', refresh)
window.setInterval(() => { if (!document.hidden) void refresh() }, 30000)
