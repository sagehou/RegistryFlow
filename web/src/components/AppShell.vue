<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowUpRight, CornerDownLeft, Moon, Search, Sun } from 'lucide-vue-next'
import LogoMark from '@/components/LogoMark.vue'
import { modules } from '@/modules'

const STORAGE_KEY = 'theme'
const route = useRoute()
const router = useRouter()
const isDark = ref(false)
const paletteOpen = ref(false)
const paletteQuery = ref('')
const activeIndex = ref(0)
const dialogEl = ref<HTMLDialogElement | null>(null)
const paletteInput = ref<HTMLInputElement | null>(null)

const links = computed(() => ([
  { to: '/', label: '加速' },
  ...(modules.offline ? [{ to: '/images', label: '离线下载' }] : []),
  ...(modules.search ? [{ to: '/search', label: '镜像搜索' }] : []),
] as const))

const commands = computed(() => [
  ...links.value.map(link => ({ id: link.to, title: link.label, hint: '', run: () => router.push(link.to) })),
  { id: 'theme', title: isDark.value ? '切换浅色模式' : '切换深色模式', hint: '', run: () => applyTheme(!isDark.value) },
])

const filteredCommands = computed(() => {
  const q = paletteQuery.value.trim().toLowerCase()
  if (!q) return commands.value
  return commands.value.filter(item => item.title.toLowerCase().includes(q))
})

function applyTheme(dark: boolean) {
  isDark.value = dark
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#101311' : '#f7f6f2')
}

function closePalette() {
  paletteOpen.value = false
}

function runActive() {
  const item = filteredCommands.value[activeIndex.value]
  if (!item) return
  closePalette()
  item.run()
}

function onPaletteKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % Math.max(1, filteredCommands.value.length)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + filteredCommands.value.length) % Math.max(1, filteredCommands.value.length)
  } else if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    runActive()
  }
}

watch([paletteQuery, paletteOpen], () => { activeIndex.value = 0 })
watch(paletteOpen, async (open) => {
  const dialog = dialogEl.value
  if (!dialog) return
  if (open) {
    paletteQuery.value = ''
    if (!dialog.open) dialog.showModal()
    await nextTick()
    paletteInput.value?.focus()
  } else if (dialog.open) {
    dialog.close()
  }
})

function onGlobalKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteOpen.value = !paletteOpen.value
  }
}

onMounted(() => {
  const saved = localStorage.getItem(STORAGE_KEY)
  applyTheme(saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches)
  window.addEventListener('keydown', onGlobalKeydown)
})

onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>

<template>
  <div class="site-shell">
    <a class="skip-link" href="#content">跳至主要内容</a>
    <header class="topbar">
      <div class="topbar-inner">
        <RouterLink to="/" class="brand" aria-label="RegistryFlow 首页">
          <LogoMark />
          <span>RegistryFlow</span>
        </RouterLink>

        <nav class="nav-links" aria-label="主导航">
          <RouterLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="nav-link"
            :class="{ active: route.path === link.to }"
            :aria-current="route.path === link.to ? 'page' : undefined"
          >
            {{ link.label }}
          </RouterLink>
        </nav>

        <div class="topbar-actions">
          <button type="button" class="icon-button" aria-label="快速跳转 (Ctrl+K)" title="快速跳转 (Ctrl+K)" @click="paletteOpen = true">
            <Search class="size-[17px]" />
          </button>
          <button type="button" class="icon-button" :aria-label="isDark ? '切换浅色模式' : '切换深色模式'" @click="applyTheme(!isDark)">
            <Sun v-if="isDark" class="size-[17px]" />
            <Moon v-else class="size-[17px]" />
          </button>
        </div>
      </div>
    </header>

    <main id="content" tabindex="-1" class="page-main outline-none">
      <slot />
    </main>

    <footer class="site-footer">
      <a href="https://github.com/sagehou/RegistryFlow" target="_blank" rel="noopener noreferrer" aria-label="GitHub 仓库">
        GitHub <ArrowUpRight class="size-3.5" />
      </a>
    </footer>

    <dialog
      ref="dialogEl"
      class="palette-dialog"
      aria-label="快速跳转"
      @cancel.prevent="closePalette"
      @close="paletteOpen = false"
      @click="(e) => { const r = dialogEl?.getBoundingClientRect(); if (r && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) closePalette() }"
    >
      <div class="palette-input-row">
        <Search class="size-4 text-muted-foreground" />
        <input
          ref="paletteInput"
          v-model="paletteQuery"
          type="text"
          placeholder="跳转到…"
          aria-label="搜索页面"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-listbox"
          :aria-activedescendant="filteredCommands[activeIndex] ? `cmd-${filteredCommands[activeIndex].id}` : undefined"
          @keydown="onPaletteKeydown"
        >
      </div>
      <div id="palette-listbox" class="palette-list" role="listbox" aria-label="可跳转页面">
        <div v-if="!filteredCommands.length" class="palette-empty">无匹配项</div>
        <button
          v-for="(item, i) in filteredCommands"
          :id="`cmd-${item.id}`"
          :key="item.id"
          type="button"
          role="option"
          :aria-selected="i === activeIndex"
          :data-selected="i === activeIndex"
          class="palette-item w-full text-left"
          @mouseenter="activeIndex = i"
          @click="closePalette(); item.run()"
        >
          <span>{{ item.title }}</span>
          <CornerDownLeft v-if="i === activeIndex" class="ml-auto size-3.5 opacity-60" />
        </button>
      </div>
    </dialog>
  </div>
</template>
