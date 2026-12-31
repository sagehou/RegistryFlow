<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowUpRight, Container, CornerDownLeft, FileCode2, Menu, Moon, Search, Sun, X } from 'lucide-vue-next'
import ThemeToggle from '@/components/ThemeToggle.vue'
import LogoMark from '@/components/LogoMark.vue'
import ToastStack from '@/components/ToastStack.vue'
import { modules } from '@/modules'

const STORAGE_KEY = 'theme'
const route = useRoute()
const router = useRouter()
const isDark = ref(false)
const menuOpen = ref(false)
const paletteOpen = ref(false)
const paletteQuery = ref('')
const activeIndex = ref(0)
const dialogEl = ref<HTMLDialogElement | null>(null)
const paletteInput = ref<HTMLInputElement | null>(null)

const links = computed(() => ([
  { to: '/', label: '加速与配置', short: '加速', icon: FileCode2, desc: 'GitHub、Git 与仓库客户端配置' },
  { to: '/images', label: '离线镜像', short: '离线下载', icon: Container, desc: '打包导出可在本地 docker load 的镜像' },
  { to: '/search', label: '镜像搜索', short: '搜索', icon: Search, desc: '检索 Docker Hub 镜像与标签' },
] as const).filter(link => link.to === '/' || (link.to === '/images' ? modules.offline : modules.search)))

const commands = computed(() => [
  ...links.value.map(link => ({ id: link.to, title: link.label, hint: link.desc, icon: link.icon, run: () => router.push(link.to) })),
  { id: 'theme', title: isDark.value ? '切换为浅色主题' : '切换为深色主题', hint: '外观', icon: isDark.value ? Sun : Moon, run: () => applyTheme(!isDark.value) },
])

const filteredCommands = computed(() => {
  const q = paletteQuery.value.trim().toLowerCase()
  if (!q) return commands.value
  return commands.value.filter(item => `${item.title} ${item.hint}`.toLowerCase().includes(q))
})

const currentPath = computed(() => route.path)

function applyTheme(dark: boolean) {
  isDark.value = dark
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111512' : '#f5f4ef')
}

function toggleTheme() {
  applyTheme(!isDark.value)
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

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
})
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

        <nav class="nav-links desktop-nav" aria-label="主导航">
          <RouterLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="nav-link"
            :class="{ active: currentPath === link.to }"
            :aria-current="currentPath === link.to ? 'page' : undefined"
          >
            {{ link.label }}
          </RouterLink>
        </nav>

        <div class="topbar-actions">
          <button
            type="button"
            class="hidden h-9 items-center gap-2 rounded-lg border border-[var(--line)] px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
            aria-label="打开快速导航"
            @click="paletteOpen = true"
          >
            <Search class="size-3.5" />
            <span>快速跳转</span>
            <kbd class="ml-2 rounded border border-[var(--line)] px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
          </button>
          <ThemeToggle :is-dark="isDark" @toggle="toggleTheme" />
          <button
            type="button"
            class="icon-button md:hidden"
            :aria-label="menuOpen ? '关闭菜单' : '打开菜单'"
            :aria-expanded="menuOpen"
            @click="menuOpen = !menuOpen"
          >
            <X v-if="menuOpen" class="size-5" />
            <Menu v-else class="size-5" />
          </button>
        </div>
      </div>

      <Transition name="menu">
        <nav v-if="menuOpen" class="mobile-nav md:hidden" aria-label="移动端导航">
          <RouterLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="nav-link"
            :class="{ active: currentPath === link.to }"
            @click="menuOpen = false"
          >
            <component :is="link.icon" class="size-4" />
            {{ link.label }}
          </RouterLink>
        </nav>
      </Transition>
    </header>

    <main id="content" tabindex="-1" class="page-main outline-none">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="site-footer-inner">
        <span>RegistryFlow · 流式转发，无需数据库或磁盘镜像缓存</span>
        <div class="footer-links">
          <a href="/ready" target="_blank" rel="noopener noreferrer">健康检查</a>
          <a href="https://github.com/sagehou/RegistryFlow" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1">
            GitHub <ArrowUpRight class="size-3.5" />
          </a>
        </div>
      </div>
    </footer>

    <dialog
      ref="dialogEl"
      class="palette-dialog"
      aria-label="快速导航"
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
          placeholder="搜索页面或切换主题…"
          aria-label="搜索命令"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-listbox"
          :aria-activedescendant="filteredCommands[activeIndex] ? `cmd-${filteredCommands[activeIndex].id}` : undefined"
          @keydown="onPaletteKeydown"
        >
        <kbd class="rounded border border-[var(--line)] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">ESC</kbd>
      </div>
      <div id="palette-listbox" class="palette-list" role="listbox" aria-label="命令列表">
        <div v-if="!filteredCommands.length" class="palette-empty">没有匹配的命令</div>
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
          <component :is="item.icon" class="size-4 opacity-70" />
          <span>{{ item.title }}</span>
          <kbd class="truncate max-w-[180px] font-sans">{{ item.hint }}</kbd>
        </button>
      </div>
      <div class="palette-footer">
        <span class="inline-flex items-center gap-1.5"><CornerDownLeft class="size-3" /> 选择 · ↑↓ 移动 · Esc 关闭</span>
        <span>RegistryFlow</span>
      </div>
    </dialog>
    <ToastStack />
  </div>
</template>
