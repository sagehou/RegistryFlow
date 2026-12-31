<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const checked = defineModel<boolean>('checked', { default: false })

const props = defineProps<{
  id?: string
  label?: string
  class?: HTMLAttributes['class']
  disabled?: boolean
}>()

function toggle() {
  if (props.disabled) return
  checked.value = !checked.value
}
</script>

<template>
  <button
    :id="id"
    type="button"
    role="switch"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    :class="cn(
      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-45',
      checked ? 'bg-primary border-primary' : 'bg-[var(--surface-subtle)] border-[var(--line-strong)]',
      props.class,
    )"
    @click="toggle"
  >
    <span
      :class="cn(
        'pointer-events-none block size-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out dark:bg-[#121713]',
        checked ? 'translate-x-[21px]' : 'translate-x-[2px]',
      )"
    />
  </button>
</template>
