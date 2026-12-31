<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    variant?: 'default' | 'secondary' | 'outline' | 'ghost'
    size?: 'default' | 'sm' | 'icon' | 'lg'
    disabled?: boolean
    type?: 'button' | 'submit'
    class?: HTMLAttributes['class']
  }>(),
  { variant: 'default', size: 'default', type: 'button' },
)

const variants: Record<NonNullable<typeof props.variant>, string> = {
  default: 'bg-primary text-primary-foreground hover:opacity-90 shadow-[0_1px_2px_rgba(20,30,22,0.12)]',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground',
  outline: 'border border-[var(--line-strong)] bg-transparent text-foreground hover:bg-muted',
  ghost: 'text-[var(--ink-soft)] hover:bg-muted hover:text-foreground',
}

const sizes: Record<NonNullable<typeof props.size>, string> = {
  default: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-[15px]',
  sm: 'h-9 px-3 text-xs',
  icon: 'size-11',
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :class="cn(
      'inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] font-semibold tracking-[-0.01em] outline-none transition-[background-color,border-color,color,opacity,transform] duration-200 ease-out active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-45',
      variants[variant],
      sizes[size],
      props.class,
    )"
  >
    <slot />
  </button>
</template>
