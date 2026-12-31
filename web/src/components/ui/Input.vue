<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const model = defineModel<string>({ default: '' })

const props = defineProps<{
  class?: HTMLAttributes['class']
  type?: string
  id?: string
  name?: string
  placeholder?: string
  disabled?: boolean
}>()
</script>

<template>
  <input
    :id="id"
    v-model="model"
    :type="type || 'text'"
    :name="name"
    :placeholder="placeholder"
    :disabled="disabled"
    autocorrect="off"
    autocapitalize="off"
    spellcheck="false"
    :class="cn(
      'h-11 w-full min-w-0 rounded-[10px] border border-input bg-[var(--surface-raised)] px-3.5 text-sm text-foreground outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/15 disabled:opacity-50',
      props.class,
    )"
  >
</template>
