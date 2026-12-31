import { reactive } from 'vue'

export type ToastItem = { id: number; title: string; description?: string }
export const toasts = reactive<ToastItem[]>([])
let nextId = 1

export function pushToast(title: string, description?: string) {
  const id = nextId++
  toasts.push({ id, title, description })
  if (toasts.length > 3) toasts.shift()
  window.setTimeout(() => dismissToast(id), 3200)
}

export function dismissToast(id: number) {
  const index = toasts.findIndex((item) => item.id === id)
  if (index >= 0) toasts.splice(index, 1)
}
