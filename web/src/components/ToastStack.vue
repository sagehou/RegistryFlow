<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { toasts, dismissToast } from '@/toast'
</script>

<template>
  <div class="fixed bottom-5 right-5 z-[110] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="toast">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="flex items-start justify-between gap-3 rounded-xl border border-[var(--line-strong)] bg-[var(--surface-raised)] px-4 py-3 shadow-[var(--shadow-pop)]"
      >
        <div class="min-w-0">
          <p class="m-0 text-sm font-semibold">{{ item.title }}</p>
          <p v-if="item.description" class="m-0 mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{{ item.description }}</p>
        </div>
        <button type="button" class="icon-button -mr-1 -mt-1 size-7" aria-label="关闭通知" @click="dismissToast(item.id)">
          <X class="size-3.5" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .toast-enter-active,
  .toast-leave-active {
    transition: opacity 0.25s var(--ease-out), transform 0.25s var(--ease-out);
  }
  .toast-enter-from {
    opacity: 0;
    transform: translateY(12px) scale(0.98);
  }
  .toast-leave-to {
    opacity: 0;
    transform: translateY(6px);
  }
  .toast-move {
    transition: transform 0.25s var(--ease-out);
  }
}
</style>
