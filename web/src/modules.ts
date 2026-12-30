import { reactive } from 'vue'

export const modules = reactive({
  git: false, github: false, huggingface: false, registry: false, offline: false, search: false,
})
fetch('/api/modules').then(async response => {
  if (response.ok) Object.assign(modules, await response.json())
}).catch(() => console.warn('无法读取模块状态'))
