<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { Moon, Sun } from 'lucide-vue-next'
import { cn } from '@/lib/utils'

defineProps<{
  isDark: boolean
  buttonClass?: HTMLAttributes['class']
}>()

const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    :class="cn('icon-button', buttonClass)"
    :aria-label="isDark ? '切换为浅色主题' : '切换为深色主题'"
    :title="isDark ? '浅色主题' : '深色主题'"
    @click="emit('toggle')"
  >
    <Transition name="fade" mode="out-in">
      <Sun v-if="isDark" key="sun" class="size-4" />
      <Moon v-else key="moon" class="size-4" />
    </Transition>
  </button>
</template>
